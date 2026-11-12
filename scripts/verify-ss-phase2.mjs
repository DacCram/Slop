/**
 * Live Playwright acceptance suite for Silver Surfer Phase 2 (Gameplay Systems).
 * Usage:
 *   node scripts/verify-ss-phase2.mjs [baseUrl] [screenshotDir]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const BASE_URL = process.argv[2] || 'https://recall.recall-flashcards.workers.dev';
const SHOT_DIR =
  process.argv[3] ||
  'C:/Users/pande/.gemini/antigravity/brain/d4674433-1ebf-4c24-ac12-5bf1703c1193/live-phase2';

fs.mkdirSync(SHOT_DIR, { recursive: true });

const HEADLINES = ['TOTAL LOSS', 'END OF THE LINE', 'WRECKED', 'FENDER BENDER'];
const QUIPS = [
  'Maybe try going over next time.',
  'Somebody honked. Probably at you.',
  'Turns out the sky has traffic too.',
  'Gravity: 1. You: still pretty cool.',
  'Exit only means exit only.',
  'That was a car.',
];
const EXPECTED_SIGNS = [
  { line1: 'Carpool lane closed', line2: 'Try up', arrow: 'up' },
  { line1: 'Brake lights', line2: 'Next 40 miles', arrow: 'down' },
  { line1: 'Sky', line2: 'Next exit', arrow: 'up' },
  { line1: 'Merge?', line2: 'Just fly', arrow: 'up' },
  { line1: 'Honking', line2: 'Does nothing', arrow: null },
  { line1: 'Speed limit', line2: 'Yes', arrow: null },
];

const laneX = (lane) => (lane - 2) * 3.6;

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function openSilverSurfer(page) {
  await page.waitForSelector('button[aria-label="Games"]', { timeout: 20000 });
  const navLinksText = await page.evaluate(() =>
    Array.from(document.querySelectorAll('nav a, nav button, header a'))
      .map((el) => el.textContent?.trim() || '')
      .join(' | '),
  );
  assert(!/silver\s*surfer/i.test(navLinksText), `Silver Surfer leaked into top nav: ${navLinksText}`);

  await page.click('button[aria-label="Games"]');
  const card = page.locator('[data-testid="game-card-silversurfer"]');
  await card.waitFor({ state: 'attached', timeout: 10000 });
  await card.scrollIntoViewIfNeeded();
  await card.click();

  await page.waitForSelector('[data-testid="silversurfer-start-screen"]', { timeout: 15000 });
  await page.waitForSelector('canvas', { timeout: 15000 });
  await page.waitForFunction(() => Boolean(window.__silverSurfer3D?.isLoaded), null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(800);
}

async function getEngineSnapshot(page) {
  return page.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return null;
    return {
      state: e.state,
      crashed: e.crashed,
      deathBy: e.deathBy ? { lane: e.deathBy.lane, z: e.deathBy.z, y: e.deathBy.y, type: e.deathBy.type } : null,
      crashReason: e.crashHumanReason || null,
      score: e.score,
      distPoints: e.distPoints,
      eventPoints: e.eventPoints,
      bigAirPoints: e.bigAirPoints,
      distance: e.distance,
      multiplier: e.multiplier,
      multiplierT: e.multiplierT,
      bestCombo: e.bestCombo,
      boltsCollected: e.boltsCollected,
      barrelRollsCount: e.barrelRollsCount,
      invuln: e.invuln,
      player: {
        lane: e.player.lane,
        targetLane: e.player.lane,
        x: e.player.x,
        y: e.player.y,
        vy: e.player.vy,
        dist: e.player.dist,
        air: e.player.air,
        grounded: e.player.grounded,
        thrusting: e.player.thrusting,
      },
      bigAirBanner: e.bigAirBanner ? { ...e.bigAirBanner } : null,
      vehicles: e.vehicles.map((v) => ({
        lane: v.lane,
        z: v.z,
        y: v.y,
        flying: v.flying,
        type: v.type,
      })),
      bolts: e.bolts.map((b) => ({
        lane: b.lane,
        z: b.z,
      })),
      discs: e.discs.map((d) => ({
        lane: d.lane,
        y: d.y,
        z: d.z,
      })),
      signs: e.signs.map((s) => ({
        z: s.z,
        textIndex: s.textIndex,
      })),
      signOrder: [...(e.signOrder || [])],
    };
  });
}

async function getDomHud(page) {
  return page.evaluate(() => {
    const txt = (sel) => document.querySelector(sel)?.textContent?.trim() ?? null;
    const scoreTxt = txt('[data-testid="silversurfer-score"]');
    const distTxt = txt('[data-testid="silversurfer-distance"]');
    return {
      score: scoreTxt ? Number(scoreTxt.replace(/,/g, '')) : null,
      multiplier: txt('[data-testid="silversurfer-multiplier"]'),
      distanceText: distTxt,
      distance: distTxt ? Number(distTxt.replace(/[^0-9]/g, '')) : null,
      bolts: txt('[data-testid="silversurfer-bolts-count"]')
        ? Number(txt('[data-testid="silversurfer-bolts-count"]').replace(/[^0-9]/g, ''))
        : null,
      bigAirBannerVisible: Boolean(document.querySelector('[data-testid="silversurfer-big-air-banner"]')),
      bigAirBannerText: txt('[data-testid="silversurfer-big-air-banner"]'),
      pauseVisible: Boolean(document.querySelector('[data-testid="silversurfer-pause-overlay"]')),
      reviveVisible: Boolean(document.querySelector('[data-testid="silversurfer-revive-modal"]')),
      reviveText: txt('[data-testid="silversurfer-revive-modal"]'),
      gameOverVisible: Boolean(document.querySelector('[data-testid="silversurfer-gameover-modal"]')),
      gameOverText: txt('[data-testid="silversurfer-gameover-modal"]'),
      gameOverScore: txt('[data-testid="silversurfer-gameover-score"]')
        ? Number(txt('[data-testid="silversurfer-gameover-score"]').replace(/,/g, ''))
        : null,
      gameOverBest: txt('[data-testid="silversurfer-gameover-best"]'),
      gameOverDistance: txt('[data-testid="silversurfer-gameover-distance"]')
        ? Number(txt('[data-testid="silversurfer-gameover-distance"]').replace(/,/g, ''))
        : null,
      gameOverBolts: txt('[data-testid="silversurfer-gameover-bolts"]')
        ? Number(txt('[data-testid="silversurfer-gameover-bolts"]').replace(/,/g, ''))
        : null,
      gameOverBestCombo: txt('[data-testid="silversurfer-gameover-best-combo"]'),
    };
  });
}

async function steerTowardLane(page, currentTargetLane, desiredLane) {
  if (desiredLane < currentTargetLane) {
    await page.keyboard.press('KeyA');
    return true;
  }
  if (desiredLane > currentTargetLane) {
    await page.keyboard.press('KeyD');
    return true;
  }
  return false;
}

const HALF_D = {
  sedan: 2.3,
  pickup: 2.7,
  taxi: 2.35,
  van: 2.6,
  box_truck: 4.25,
  car_carrier: 6.0,
  flying_car: 2.2,
};

function laneClearanceAhead(snap, lane) {
  let minGap = 999;
  for (const v of snap.vehicles) {
    if (v.flying || v.lane !== lane) continue;
    const hd = HALF_D[v.type] ?? 3.0;
    const rearGap = v.z - hd - (snap.player.dist + 2.3);
    const frontGap = snap.player.dist - 2.3 - (v.z + hd);
    // Overlap side-by-side or right behind/ahead of vehicle bumper
    if (rearGap < 0 && frontGap < 0) return -100;
    if (frontGap < 4 && rearGap >= -1) {
      // overlapping/right next to its rear bumper zone while switching lanes
      minGap = Math.min(minGap, rearGap);
      continue;
    }
    if (rearGap >= 0) minGap = Math.min(minGap, rearGap);
  }
  return minGap;
}

function chooseSafeGroundLane(snap, preferLane = snap.player.targetLane) {
  const cur = snap.player.targetLane;
  const candidates = [cur];
  if (cur > 0) candidates.push(cur - 1);
  if (cur < 4) candidates.push(cur + 1);

  const clearances = Array.from({ length: 5 }, (_, l) => laneClearanceAhead(snap, l));

  let bestLane = cur;
  let bestScore = -1e9;
  for (const cand of candidates) {
    const imm = clearances[cand];
    // Look 1 more lane further only if cand itself is immediately clear
    let reach = imm;
    if (imm >= 28) {
      const n1 = cand > 0 ? Math.min(imm + 10, clearances[cand - 1]) : -100;
      const n2 = cand < 4 ? Math.min(imm + 10, clearances[cand + 1]) : -100;
      reach = Math.max(imm, n1 * 0.85, n2 * 0.85);
    }
    const danger = imm < 28 ? -2000 + imm * 10 : 0;
    const prefBonus = -Math.abs(cand - preferLane) * 3 + (cand === cur ? 1.5 : 0);
    const score = danger + reach + prefBonus;
    if (score > bestScore) {
      bestScore = score;
      bestLane = cand;
    }
  }
  return { lane: bestLane, clearance: clearances[bestLane] };
}

async function crashIntentionally(page) {
  for (let i = 0; i < 240; i++) {
    const hud = await getDomHud(page);
    if (hud.reviveVisible || hud.gameOverVisible) return hud;
    const snap = await getEngineSnapshot(page);
    if (!snap || snap.crashed) {
      await page.waitForTimeout(80);
      continue;
    }
    if (snap.player.y > 0.25) {
      await page.keyboard.down('ArrowDown');
      await page.waitForTimeout(80);
      await page.keyboard.up('ArrowDown');
      continue;
    }
    const inOwnLane = snap.vehicles.some(
      (v) =>
        !v.flying &&
        v.lane === snap.player.targetLane &&
        v.z > snap.player.dist + 1 &&
        v.z < snap.player.dist + 140,
    );
    if (!inOwnLane) {
      const ahead = snap.vehicles
        .filter((v) => !v.flying && v.z > snap.player.dist + 8 && v.z < snap.player.dist + 140)
        .sort(
          (a, b) =>
            Math.abs(a.lane - snap.player.targetLane) - Math.abs(b.lane - snap.player.targetLane) ||
            a.z - b.z,
        );
      if (ahead.length > 0) {
        await steerTowardLane(page, snap.player.targetLane, ahead[0].lane);
      }
    }
    await page.waitForTimeout(60);
  }
  throw new Error('Timed out trying to crash into traffic');
}

async function dismissToGameOverIfRevive(page) {
  for (let i = 0; i < 15; i++) {
    const hud = await getDomHud(page);
    if (hud.gameOverVisible) return hud;
    if (hud.reviveVisible) {
      await page.click('[data-testid="silversurfer-skip-revive"]');
      await page.waitForTimeout(150);
    } else {
      await page.waitForTimeout(100);
    }
  }
  return getDomHud(page);
}

async function run() {
  console.log(`Phase 2 verification starting against: ${BASE_URL}`);
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  const consoleErrors = [];
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      // Ignore pre-existing host CSP warning from index.html theme bootstrap inline script
      if (txt.includes("Executing inline script violates the following Content Security Policy directive 'script-src")) return;
      consoleErrors.push(txt);
    }
  });

  try {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await openSilverSurfer(page);

    // Check Start menu
    const startText = await page.locator('[data-testid="silversurfer-start-screen"]').textContent();
    assert(startText.includes('SILVER') && startText.includes('SURFER'), 'Missing SILVER SURFER title');
    assert(startText.includes('Traffic is a ground-level problem.'), 'Missing menu tagline');
    assert(startText.includes('PRESS SPACE TO START'), 'Missing start CTA');
    await page.screenshot({ path: path.join(SHOT_DIR, 'ss-p2-1-menu.png') });

    // ==================== RUN 1: x1 Bolts (7-13 lines) + Rolls + Pause + GameOver ====================
    await page.click('[data-testid="silversurfer-start-btn"]');
    await page.waitForSelector('[data-testid="silversurfer-score"]', { timeout: 5000 });
    await page.waitForTimeout(40);

    // Seek bolts & rolls over ~90 iterations while dodging traffic
    let observedLineLengths = [];
    for (let t = 0; t < 110; t++) {
      const snap = await getEngineSnapshot(page);
      if (t === 0 && snap && snap.bolts.length > 0) {
        const byLane = new Map();
        for (const b of snap.bolts) {
          if (b.z > 108) continue;
          if (!byLane.has(b.lane)) byLane.set(b.lane, []);
          byLane.get(b.lane).push(b.z);
        }
        for (const zs of byLane.values()) {
          zs.sort((a, b) => a - b);
          let cur = 1;
          for (let i = 1; i < zs.length; i++) {
            if (Math.abs(zs[i] - zs[i - 1] - 3.6) < 0.25) cur++;
            else {
              observedLineLengths.push(cur);
              cur = 1;
            }
          }
          observedLineLengths.push(cur);
        }
      }
      if (snap && !snap.crashed) {
        const boltClusters = new Map();
        for (const b of snap.bolts) {
          if (b.z > snap.player.dist + 4 && b.z < snap.player.dist + 95) {
            boltClusters.set(b.lane, (boltClusters.get(b.lane) || 0) + 1);
          }
        }
        let prefer = snap.player.targetLane;
        let bestCnt = 0;
        for (const [lane, cnt] of boltClusters.entries()) {
          if (cnt > bestCnt) {
            bestCnt = cnt;
            prefer = lane;
          }
        }
        const { lane: safe, clearance } = chooseSafeGroundLane(snap, prefer);
        await steerTowardLane(page, snap.player.targetLane, safe);
        if (clearance < 16 && snap.player.y < 0.5) {
          await page.keyboard.press('Space');
        }
      }
      if (t === 8) await page.keyboard.press('KeyQ'); // +80 roll
      if (t === 22) await page.keyboard.press('KeyE'); // +80 roll
      const curSnap = await getEngineSnapshot(page);
      if (curSnap && curSnap.boltsCollected >= 5 && curSnap.barrelRollsCount >= 2 && curSnap.distance >= 140) break;
      await page.waitForTimeout(70);
    }

    assert(observedLineLengths.length > 0, 'Expected to observe spawned bolt lines');
    for (const len of observedLineLengths) {
      assert(len >= 7 && len <= 13, `Observed bolt line length ${len} outside 7..13`);
    }

    // Verify Pause with KeyP
    await page.keyboard.press('KeyP');
    await page.waitForSelector('[data-testid="silversurfer-pause-overlay"]', { timeout: 3000 });
    const pauseText = await page.locator('[data-testid="silversurfer-pause-overlay"]').textContent();
    assert(pauseText.includes('PAUSED'), 'Missing PAUSED');
    assert(pauseText.includes('The traffic will wait. It always does.'), 'Missing pause quip');
    assert(pauseText.includes('RESUME'), 'Missing RESUME');
    assert(pauseText.includes('PRESS P TO RESUME'), 'Missing PRESS P TO RESUME');
    await page.screenshot({ path: path.join(SHOT_DIR, 'ss-p2-2-pause.png') });
    await page.keyboard.press('KeyP');
    await page.waitForTimeout(100);

    const preCrash1 = await getEngineSnapshot(page);
    assert(preCrash1.multiplier === 1, `Run 1 fired x2 unexpectedly without collecting disc (${preCrash1.multiplier})`);

    await crashIntentionally(page);
    const go1 = await dismissToGameOverIfRevive(page);
    const snap1 = await getEngineSnapshot(page);
    assert(snap1.multiplier === 1 && snap1.bestCombo === 1, 'Run 1 should remain x1');
    const expected1 =
      Math.floor(snap1.distance + 1e-6) +
      10 * snap1.boltsCollected +
      80 * snap1.barrelRollsCount +
      snap1.bigAirPoints;
    assert(
      snap1.score === expected1 && go1.gameOverScore === expected1,
      `Run #1 score mismatch: engine=${snap1.score}, dom=${go1.gameOverScore}, expected=${expected1} (dist=${snap1.distance}, bolts=${snap1.boltsCollected}, rolls=${snap1.barrelRollsCount}, bigAir=${snap1.bigAirPoints})`,
    );
    console.log(
      `PASS Run #1 (x1): score=${snap1.score} == floor(${snap1.distance.toFixed(2)}) + 10*${snap1.boltsCollected} + 80*${snap1.barrelRollsCount} + ${snap1.bigAirPoints}`,
    );

    // ==================== RUN 2: 2x Disc within 600m + Expiry + Safe-Lane Revive + BEST COMBO x2 ====================
    await page.keyboard.press('Space');
    await page.waitForSelector('[data-testid="silversurfer-score"]', { timeout: 5000 });
    await page.waitForTimeout(150);

    let discSeenAt = null;
    let discCollected = false;
    let discShotSaved = false;
    let x2ShotSaved = false;
    let ratioSampleBefore = null;
    let ratioSampleAfter = null;
    let signShotSaved = false;
    let observedSignIndices = new Set();

    // Drive up to ~680m seeking the 2x disc (guaranteed spawn 400..600m)
    let lastSeenDisc = null;
    let holdingSpace = false;
    let holdingDown = false;
    const setThrust = async (wantSpace, wantDown = false) => {
      if (holdingDown && !wantDown) {
        await page.keyboard.up('ArrowDown');
        holdingDown = false;
      }
      if (holdingSpace && !wantSpace) {
        await page.keyboard.up('Space');
        holdingSpace = false;
      }
      if (wantSpace && !holdingSpace) {
        await page.keyboard.down('Space');
        holdingSpace = true;
      }
      if (wantDown && !holdingDown) {
        await page.keyboard.down('ArrowDown');
        holdingDown = true;
      }
    };
    const run2Trace = [];
    for (let step = 0; step < 500; step++) {
      const snap = await getEngineSnapshot(page);
      if (snap) {
        const nextD = snap.discs.find((x) => x.z > snap.player.dist - 2);
        run2Trace.push(
          `step=${step} dist=${snap.distance.toFixed(1)} lane=${snap.player.lane}->${snap.player.targetLane} y=${snap.player.y.toFixed(2)} air=${snap.player.air.toFixed(2)} mult=${snap.multiplier} disc=${nextD ? `L${nextD.lane}@${nextD.z.toFixed(1)}` : '-'} clear=${laneClearanceAhead(snap, snap.player.targetLane).toFixed(1)} death=${snap.deathBy ? `${snap.deathBy.type}@L${snap.deathBy.lane},z=${snap.deathBy.z.toFixed(1)},y=${snap.deathBy.y.toFixed(1)}` : '-'}`,
        );
        if (run2Trace.length > 14) run2Trace.shift();
      }
      if (!snap || snap.crashed) {
        await setThrust(false, false);
        if (!discCollected) {
          const nearbyV = snap
            ? snap.vehicles
                .filter((v) => Math.abs(v.z - snap.player.dist) < 40)
                .map((v) => `${v.type}@L${v.lane},z=${v.z.toFixed(1)},fly=${v.flying}`)
            : [];
          throw new Error(
            `Crashed unexpectedly at ${snap?.distance?.toFixed(1)}m before collecting 2x disc (discSeenAt=${discSeenAt}, lastSeenDisc=${JSON.stringify(lastSeenDisc)}); nearby=[${nearbyV.join('; ')}]\nRecent frames:\n${run2Trace.join('\n')}`,
          );
        }
        break;
      }
      for (const s of snap.signs) observedSignIndices.add(s.textIndex);
      if (
        !signShotSaved &&
        (discCollected || !snap.discs.some((d) => Math.abs(d.z - snap.player.dist) < 90)) &&
        snap.signs.some((s) => s.z - snap.player.dist > 14 && s.z - snap.player.dist < 42)
      ) {
        await page.screenshot({ path: path.join(SHOT_DIR, 'ss-p2-5-sign.png') });
        signShotSaved = true;
      }

      if (!discCollected && snap.multiplier === 2) {
        assert(
          lastSeenDisc !== null && Math.abs(snap.player.dist - lastSeenDisc.z) <= 25,
          `x2 activated WITHOUT collecting a nearby 2x disc! dist=${snap.distance}, lastSeenDisc=${JSON.stringify(lastSeenDisc)}`,
        );
        discCollected = true;
        await setThrust(false, false);
      }

      if (!discCollected) {
        assert(snap.multiplier === 1, `x2 activated BEFORE collecting a 2x disc! dist=${snap.distance}`);
        const d = snap.discs.find((x) => x.z > snap.player.dist - 2);
        if (d) {
          lastSeenDisc = { z: d.z, lane: d.lane };
          if (discSeenAt === null) {
            discSeenAt = d.z;
            assert(d.z >= 400 && d.z <= 600, `2x disc spawned outside 400..600m: z=${d.z}`);
          }
          const rel = d.z - snap.player.dist;
          if (!discShotSaved && rel > 50 && rel < 105) {
            await page.screenshot({ path: path.join(SHOT_DIR, 'ss-p2-3-2x-disc.png') });
            discShotSaved = true;
          }
          const curTarget = snap.player.targetLane;
          const stepDir = Math.sign(d.lane - curTarget);
          const nextStepLane = curTarget + stepDir;

          if (rel <= 75) {
            // Final approach: climb smoothly into [2.8, 4.1] (DISC2X_Y=3.6, R=2.3) and align lane
            if (snap.player.y < 3.0) {
              await setThrust(true, false);
            } else if (snap.player.y > 4.2) {
              await setThrust(false, true);
            } else {
              await setThrust(false, false);
            }
            if (stepDir !== 0 && (snap.player.y >= 3.2 || laneClearanceAhead(snap, nextStepLane) >= 24)) {
              await steerTowardLane(page, curTarget, d.lane);
            } else if (curTarget !== d.lane && laneClearanceAhead(snap, curTarget) < 22 && snap.player.y < 2.8) {
              const { lane: safe } = chooseSafeGroundLane(snap, d.lane);
              await steerTowardLane(page, curTarget, safe);
            }
          } else {
            await setThrust(false, false);
            if (rel <= 180 && stepDir !== 0 && laneClearanceAhead(snap, nextStepLane) >= 26) {
              await steerTowardLane(page, curTarget, d.lane);
            } else {
              const { lane: safe, clearance } = chooseSafeGroundLane(snap, d.lane);
              await steerTowardLane(page, curTarget, safe);
              if (clearance < 22 && snap.player.y < 1.0) {
                await setThrust(true, false);
                await page.waitForTimeout(260);
                await setThrust(false, false);
              }
            }
          }
        } else {
          await setThrust(false, false);
          const { lane: safe, clearance } = chooseSafeGroundLane(snap);
          await steerTowardLane(page, snap.player.targetLane, safe);
          if (clearance < 22 && snap.player.y < 1.0) {
            await setThrust(true, false);
            await page.waitForTimeout(260);
            await setThrust(false, false);
          }
        }
      } else {
        await setThrust(false, false);
        // Already collected 2x disc
        if (!x2ShotSaved) {
          const hud2 = await getDomHud(page);
          assert(hud2.multiplier === 'x2', `HUD should show x2 when active, got ${hud2.multiplier}`);
          await page.screenshot({ path: path.join(SHOT_DIR, 'ss-p2-4-x2-active.png') });
          x2ShotSaved = true;
        }
        if (snap.multiplier === 2 && !ratioSampleBefore) {
          ratioSampleBefore = { d: snap.distance, dp: snap.distPoints };
        } else if (snap.multiplier === 2 && ratioSampleBefore && snap.distance - ratioSampleBefore.d > 45 && !ratioSampleAfter) {
          ratioSampleAfter = { d: snap.distance, dp: snap.distPoints };
        }
        const { lane: safe, clearance } = chooseSafeGroundLane(snap);
        await steerTowardLane(page, snap.player.targetLane, safe);
        if (clearance < 22 && snap.player.y < 1.0) {
          await page.keyboard.down('Space');
          await page.waitForTimeout(280);
          await page.keyboard.up('Space');
        }
        if (snap.multiplier === 1 && ratioSampleAfter) {
          break;
        }
      }

      if (!discCollected && snap.distance > 650) {
        await setThrust(false, false);
        throw new Error(
          `Passed 650m without collecting the 2x disc (discSeenAt=${discSeenAt}, lastSeenDisc=${JSON.stringify(lastSeenDisc)})\nRecent frames:\n${run2Trace.join('\n')}`,
        );
      }
      await page.waitForTimeout(45);
    }
    await setThrust(false, false);

    assert(discSeenAt !== null && discSeenAt <= 600, `Expected 2x disc <= 600m, got ${discSeenAt}`);
    assert(discCollected, 'Failed to collect 2x disc');
    assert(ratioSampleBefore && ratioSampleAfter, 'Failed to sample x2 distance points doubling');
    const ratio =
      (ratioSampleAfter.dp - ratioSampleBefore.dp) / (ratioSampleAfter.d - ratioSampleBefore.d);
    assert(Math.abs(ratio - 2.0) < 0.08, `Expected x2 distance rate ~2.0, got ${ratio.toFixed(4)}`);

    // Wait for x2 timer to expire completely back to x1 before crash so we prove BEST COMBO stays x2!
    for (let w = 0; w < 240; w++) {
      const snap = await getEngineSnapshot(page);
      if (!snap || snap.crashed) break;
      if (snap.multiplier === 1) break;
      const { lane: safe, clearance } = chooseSafeGroundLane(snap);
      await steerTowardLane(page, snap.player.targetLane, safe);
      if (clearance < 16 && snap.player.y < 0.5) await page.keyboard.press('Space');
      await page.waitForTimeout(65);
    }
    const postExpireSnap = await getEngineSnapshot(page);
    assert(postExpireSnap.multiplier === 1, 'Expected 2x multiplier to expire back to 1');
    assert(postExpireSnap.bestCombo === 2, `Expected bestCombo=2 after expiry, got ${postExpireSnap.bestCombo}`);

    // Now test Revive #1: crash intentionally -> answer card -> check safe-lane respawn + 3s invuln -> crash #2 -> Game Over
    const crash1Hud = await crashIntentionally(page);
    assert(crash1Hud.reviveVisible, 'Expected revive quiz modal on first crash');
    assert(
      crash1Hud.reviveText.includes('Answer 1 Card to Revive (1 revive per run)'),
      `Revive modal missing 1-revive limit notice: ${crash1Hud.reviveText}`,
    );
    await page.screenshot({ path: path.join(SHOT_DIR, 'ss-p2-6-revive.png') });

    // Trigger revive answer cleanly via exposed quiz handler (same handler buttons/submit call)
    await page.evaluate(() => {
      window.__silverSurferHandleReviveAnswer(true);
    });
    await page.waitForTimeout(100);

    const revivedSnap = await getEngineSnapshot(page);
    assert(revivedSnap.state === 'running' && !revivedSnap.crashed, 'Engine did not resume running after revive');
    assert(revivedSnap.invuln > 2.5 && revivedSnap.invuln <= 3.0, `Expected ~3s invuln, got ${revivedSnap.invuln}`);
    assert(revivedSnap.player.grounded && revivedSnap.player.y === 0, 'Revive must respawn grounded');
    const expectedX = laneX(revivedSnap.player.lane);
    assert(
      Math.abs(revivedSnap.player.x - expectedX) < 1e-4,
      `Revive car x=${revivedSnap.player.x} not centred on lane ${revivedSnap.player.lane} (expected ${expectedX})`,
    );
    const hazardInLane = revivedSnap.vehicles.some(
      (v) =>
        !v.flying &&
        v.lane === revivedSnap.player.lane &&
        v.z - revivedSnap.player.dist > -15 &&
        v.z - revivedSnap.player.dist < 50,
    );
    assert(!hazardInLane, 'Revive left traffic in the respawn lane');
    await page.screenshot({ path: path.join(SHOT_DIR, 'ss-p2-7-revived.png') });

    // Wait out the 3s invulnerability, then crash a SECOND time -> must NOT offer a 2nd revive
    for (let w = 0; w < 60; w++) {
      const s = await getEngineSnapshot(page);
      if (!s || s.invuln <= 0) break;
      await page.waitForTimeout(80);
    }
    const crash2Hud = await crashIntentionally(page);
    assert(!crash2Hud.reviveVisible, 'Second crash MUST NOT offer a second revive!');
    assert(crash2Hud.gameOverVisible, 'Second crash must go directly to Game Over');

    const snap2 = await getEngineSnapshot(page);
    const expected2 = Math.floor(snap2.distPoints + 1e-6) + snap2.eventPoints;
    assert(
      snap2.score === expected2 && crash2Hud.gameOverScore === expected2,
      `Run #2 score mismatch: engine=${snap2.score}, dom=${crash2Hud.gameOverScore}, expected=${expected2}`,
    );
    assert(
      HEADLINES.some((h) => crash2Hud.gameOverText.includes(h)),
      `Game Over missing random headline: ${crash2Hud.gameOverText}`,
    );
    assert(
      QUIPS.some((q) => crash2Hud.gameOverText.includes(q)),
      `Game Over missing random quip: ${crash2Hud.gameOverText}`,
    );
    assert(crash2Hud.gameOverBest && crash2Hud.gameOverBest.includes('BEST'), `Missing BEST on Game Over: ${crash2Hud.gameOverBest}`);
    assert(
      crash2Hud.gameOverBestCombo === 'x2',
      `Expected BEST COMBO x2 on Game Over after 2x expired, got ${crash2Hud.gameOverBestCombo}`,
    );
    assert(crash2Hud.gameOverText.includes('RETRY') && crash2Hud.gameOverText.includes('SPACE TO GO AGAIN'), 'Missing RETRY / SPACE TO GO AGAIN');
    await page.screenshot({ path: path.join(SHOT_DIR, 'ss-p2-8-gameover.png') });
    console.log(
      `PASS Run #2 (2x disc + revive): 2x disc @ ${discSeenAt.toFixed(1)}m, ratio=${ratio.toFixed(3)}x, bestCombo=x2, revive lane=${revivedSnap.player.lane}, score=${snap2.score}`,
    );

    // ==================== RUN 3: x1 + Big Air + Bolts + Roll Arithmetic & Reload BEST Persistence ====================
    await page.click('[data-testid="silversurfer-gameover-retry"]');
    await page.waitForSelector('[data-testid="silversurfer-score"]', { timeout: 5000 });
    await page.waitForTimeout(150);

    await page.keyboard.press('KeyE'); // +80 roll
    // Fly safely for ~1.5s and dive into an open lane to trigger BIG AIR banner
    await page.keyboard.down('Space');
    for (let i = 0; i < 15; i++) {
      await page.waitForTimeout(105);
      const s = await getEngineSnapshot(page);
      if (s && !s.crashed) {
        const flyBlocked = s.vehicles.some(
          (v) => v.flying && v.lane === s.player.targetLane && v.z > s.player.dist && v.z < s.player.dist + 55,
        );
        if (flyBlocked) {
          const alt = [0, 1, 2, 3, 4].find(
            (l) => !s.vehicles.some((v) => v.flying && v.lane === l && v.z > s.player.dist && v.z < s.player.dist + 55),
          );
          if (alt !== undefined) await steerTowardLane(page, s.player.targetLane, alt);
        }
      }
    }
    await page.keyboard.up('Space');
    await page.keyboard.down('ArrowDown');
    let bigAirSeen = false;
    for (let i = 0; i < 24; i++) {
      const s = await getEngineSnapshot(page);
      if (s && !s.crashed && s.player.y > 0.2) {
        const { lane: safe } = chooseSafeGroundLane(s);
        await steerTowardLane(page, s.player.targetLane, safe);
      }
      const h = await getDomHud(page);
      if (h.bigAirBannerVisible) {
        bigAirSeen = true;
        assert(/BIG AIR \d+(\.\d+)?S/.test(h.bigAirBannerText) && /\+\d+/.test(h.bigAirBannerText), `Bad BIG AIR banner: ${h.bigAirBannerText}`);
        await page.screenshot({ path: path.join(SHOT_DIR, 'ss-p2-9-bigair.png') });
        break;
      }
      await page.waitForTimeout(65);
    }
    await page.keyboard.up('ArrowDown');
    assert(bigAirSeen, 'Expected BIG AIR banner on landing after 1.6s flight');

    await crashIntentionally(page);
    const go3 = await dismissToGameOverIfRevive(page);
    const snap3 = await getEngineSnapshot(page);
    assert(snap3.multiplier === 1 && snap3.bestCombo === 1, 'Run 3 stayed at x1');
    const expected3 =
      Math.floor(snap3.distance + 1e-6) +
      10 * snap3.boltsCollected +
      80 * snap3.barrelRollsCount +
      snap3.bigAirPoints;
    assert(
      snap3.score === expected3 && go3.gameOverScore === expected3,
      `Run #3 score mismatch: engine=${snap3.score}, dom=${go3.gameOverScore}, expected=${expected3}`,
    );
    assert(snap3.signOrder.length === 6 && new Set(snap3.signOrder).size === 6, 'Sign order must include all 6 signs');
    console.log(
      `PASS Run #3 (x1 + Big Air): score=${snap3.score} == floor(${snap3.distance.toFixed(2)}) + 10*${snap3.boltsCollected} + 80*${snap3.barrelRollsCount} + ${snap3.bigAirPoints}`,
    );

    // Check reload persistence of BEST
    const bestExpected = Math.max(snap1.score, snap2.score, snap3.score);
    await page.waitForTimeout(800); // Allow IDB write queue flush
    await page.reload({ waitUntil: 'networkidle' });
    await openSilverSurfer(page);
    const startBestTxt = await page.locator('[data-testid="silversurfer-start-best"]').textContent();
    const persistedBest = Number((startBestTxt || '').replace(/[^0-9]/g, ''));
    assert(
      persistedBest >= bestExpected,
      `Persisted BEST ${persistedBest} across reload did not retain best score ${bestExpected} (${startBestTxt})`,
    );
    await page.screenshot({ path: path.join(SHOT_DIR, 'ss-p2-10-reload-best.png') });
    console.log(`PASS Reload BEST persistence: BEST ${persistedBest} (expected >= ${bestExpected})`);

    assert(consoleErrors.length === 0, `Console/page errors detected: ${consoleErrors.join('; ')}`);
    console.log('ALL PHASE 2 LIVE VERIFICATION CHECKS PASSED');
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
