/**
 * Multi-angle 4-panel studio asset review for the 2026 Roadster, Tesla fleet, and open launch ramp.
 * Usage: node scripts/verify-tesla-assets.mjs [baseUrl] [outDir]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const BASE_URL = process.argv[2] || 'http://localhost:5199';
const OUT = process.argv[3] || './shots';
fs.mkdirSync(OUT, { recursive: true });

const TARGETS = [
  { id: 'player_roadster', variant: 0 },
  { id: 'model3', variant: 0 },
  { id: 'models', variant: 1 },
  { id: 'cybertruck', variant: 0 },
  { id: 'modelx', variant: 2 },
  { id: 'modely', variant: 5 },
  { id: 'cybercab', variant: 0 },
  { id: 'semi', variant: 0 },
  { id: 'car_carrier', variant: 0 },
  { id: 'starship', variant: 0 },
];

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
  const card = page.locator('[data-testid="game-card-silversurfer"]');
  await card.waitFor({ state: 'attached', timeout: 15000 });
  await card.scrollIntoViewIfNeeded();
  await card.click();
  await page.waitForSelector('[data-testid="silversurfer-start-btn"]', { timeout: 20000 });
  await page.waitForFunction(() => Boolean(window.__silverSurfer3D?.isLoaded), null, { timeout: 20000 });

  // Hide the blurred start overlay so all 4 studio turntable quadrants are 100% unobstructed & sharp.
  await page.evaluate(() => {
    const startOverlay = document.querySelector('[data-testid="silversurfer-start-screen"]');
    if (startOverlay instanceof HTMLElement) startOverlay.style.display = 'none';
  });

  const canvas = page.locator('[data-testid="silver-surfer-canvas"]');
  for (const t of TARGETS) {
    await page.evaluate(({ id, variant }) => {
      window.__silverSurfer3D?.renderStudioVehicle?.(id, variant);
    }, t);
    await page.waitForTimeout(80);
    await canvas.screenshot({ path: path.join(OUT, `studio-${t.id}.png`) });
    console.log('studio', t.id);
  }
  await page.evaluate(() => {
    window.__silverSurfer3D?.renderStudioVehicle?.(null);
  });
} finally {
  await browser.close();
  console.log('errors', JSON.stringify(errors));
  if (errors.length > 0) process.exitCode = 1;
}
