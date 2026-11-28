import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const BASE_URL = process.argv[2] || 'http://localhost:5199';
const OUT = process.argv[3] || './shots';
fs.mkdirSync(OUT, { recursive: true });

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('Content Security Policy')) errors.push(m.text());
  });

  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await page.locator('button[aria-label="Games"]').first().click();
  const card = page.locator('[role="button"]:has-text("Play Roadster")').first();
  await card.waitFor({ state: 'attached', timeout: 15000 });
  await card.scrollIntoViewIfNeeded();
  await card.click();

  await page.waitForSelector('canvas', { timeout: 15000 });
  await page.waitForTimeout(400);

  // Test 1: Plant a chip on row 2 col 4 and row 3 col 4, make invulnerable, and rapidly mash ArrowUp 6 times
  await page.evaluate(() => {
    const eng = window.__roadsterEngine;
    if (!eng) throw new Error('__roadsterEngine not found');
    eng.invuln = 999;
    eng.invulnerableTimer = 999;
    for (const r of [1, 2, 3, 4]) {
      const lane = eng.lanes.get(r);
      if (lane) {
        lane.type = 'plaza';
        lane.trees = [];
        lane.obstacles = [];
        lane.items = [1, 2, 3].includes(r) ? [{ col: 4, kind: 'chip', collected: false }] : [];
      }
    }
  });

  const rafCheck = await page.evaluate(() => new Promise((r) => {
    let c = 0;
    const t0 = performance.now();
    const f = () => { c++; if (c >= 10) r({ c, ms: performance.now() - t0 }); else requestAnimationFrame(f); };
    requestAnimationFrame(f);
  }));
  console.log('rafCheck:', JSON.stringify(rafCheck));
  const beforeParticles = await page.evaluate(() => ({
    particles: window.__roadsterEngine.particles.length,
    obstacles1: window.__roadsterEngine.lanes.get(4)?.obstacles?.[0]?.x,
  }));
  // Mash ArrowUp 6 times within ~120ms (faster than 190ms hop duration)
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(20);
  }

  // Wait for any queued hops to settle (software-rendered RAF may run slower than 60fps)
  await page.waitForFunction(
    () => {
      const eng = window.__roadsterEngine;
      return eng && eng.hopProgress >= 1 && eng.inputQueue.length === 0 && eng.playerRow >= 1;
    },
    null,
    { timeout: 15000 },
  );
  // Wait 2 extra frames to confirm no hidden extra hops fire
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

  const afterRapid = await page.evaluate(() => {
    const eng = window.__roadsterEngine;
    return {
      playerRow: eng.playerRow,
      hopToRow: eng.hopToRow,
      hopProgress: eng.hopProgress,
      renderRow: eng.renderRow,
      bonusScore: eng.bonusScore,
      score: eng.score,
      queueLen: eng.inputQueue.length,
      queue: eng.inputQueue,
      obstacles1: eng.lanes.get(4)?.obstacles?.[0]?.x,
      chip2Collected: eng.lanes.get(2)?.items?.[0]?.collected,
      chip3Collected: eng.lanes.get(3)?.items?.[0]?.collected,
    };
  });
  console.log('before:', JSON.stringify(beforeParticles));
  await page.screenshot({ path: path.join(OUT, 'roadster-debug.png') });

  console.log('afterRapid:', JSON.stringify(afterRapid));
  // With 1-slot buffer (and no 4-hop runaway), 6 mashes in 120ms should advance at most 2-3 rows, NOT 6 rows!
  assert(afterRapid.playerRow <= 3, `Expected no cumulative 6-hop runaway, got playerRow=${afterRapid.playerRow}`);
  assert(afterRapid.queueLen === 0, `Expected queue drained, got ${afterRapid.queueLen}`);
  if (afterRapid.playerRow >= 2) {
    assert(afterRapid.chip2Collected === true, 'Chip on row 2 should be collected even during rapid hopping!');
  }
  if (afterRapid.playerRow >= 3) {
    assert(afterRapid.chip3Collected === true, 'Chip on row 3 should be collected even during rapid hopping!');
  }
  assert(afterRapid.bonusScore >= 5, `Expected bonusScore >= 5 from collected chips, got ${afterRapid.bonusScore}`);

  // Test 2: Chaining past 55% hop progress (tap at ~120ms intervals) across a chip
  await page.evaluate(() => {
    const eng = window.__roadsterEngine;
    const nextR = eng.playerRow + 1;
    const nextR2 = eng.playerRow + 2;
    for (const r of [nextR, nextR2]) {
      const lane = eng.lanes.get(r);
      if (lane) {
        lane.type = 'plaza';
        lane.trees = [];
        lane.obstacles = [];
      }
    }
    const l1 = eng.lanes.get(nextR);
    if (l1) l1.items = [{ col: eng.playerCol, kind: 'chip', collected: false }];
  });

  const bonusBeforeChain = await page.evaluate(() => window.__roadsterEngine.bonusScore);
  const startRowChain = await page.evaluate(() => window.__roadsterEngine.playerRow);
  // Put engine at 60% of a hop onto the chip row, then immediately press ArrowUp to trigger >= 0.55 snap & chain!
  await page.evaluate((r) => {
    const eng = window.__roadsterEngine;
    eng.hopFromRow = r;
    eng.hopToRow = r + 1;
    eng.hopFromCol = eng.playerCol;
    eng.hopToCol = eng.playerCol;
    eng.hopProgress = 0.6;
    eng.inputQueue.length = 0;
  }, startRowChain);
  await page.keyboard.press('ArrowUp');
  await page.waitForFunction(
    (targetRow) => {
      const eng = window.__roadsterEngine;
      return eng && eng.playerRow >= targetRow && eng.hopProgress >= 1 && eng.inputQueue.length === 0;
    },
    startRowChain + 2,
    { timeout: 10000 },
  );

  const bonusAfterChain = await page.evaluate(() => window.__roadsterEngine.bonusScore);
  console.log('chain bonus:', bonusBeforeChain, '->', bonusAfterChain);
  assert(bonusAfterChain >= bonusBeforeChain + 5, `Chip skipped during >=0.55 fast chain! ${bonusBeforeChain} -> ${bonusAfterChain}`);

  await page.screenshot({ path: path.join(OUT, 'roadster-hop-verified.png') });
  console.log('PASS all roadster movement & chip collection checks');
} finally {
  console.log('errors:', JSON.stringify(errors));
  await browser.close();
}
