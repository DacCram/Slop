/**
 * Screenshot capture for Silver Surfer (Roadster Rush) visual & gameplay verification.
 * Usage: node scripts/capture-roadster-rush.mjs [baseUrl] [outDir] [prefix]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const BASE_URL = process.argv[2] || 'http://localhost:5199';
const OUT = process.argv[3] || './shots';
const PREFIX = process.argv[4] || 'after';
fs.mkdirSync(OUT, { recursive: true });

const waitFrames = async (page, count = 4) => {
  await page.evaluate(
    (n) =>
      new Promise((resolve) => {
        let left = n;
        const step = () => (--left <= 0 ? resolve() : requestAnimationFrame(step));
        requestAnimationFrame(step);
      }),
    count,
  );
};

const shot = async (page, name) => {
  await waitFrames(page, 4);
  const stage = page.locator('[data-testid="silversurfer-stage"]');
  await stage.screenshot({ path: path.join(OUT, `${PREFIX}-${name}.png`) });
  console.log('shot', name);
};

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
  await page.waitForFunction(() => Boolean(window.__silverSurfer3D?.isLoaded), null, { timeout: 20000 }).catch(() => {});
  await waitFrames(page, 8);
  await page.locator('[data-testid="silversurfer-stage"]').screenshot({ path: path.join(OUT, `${PREFIX}-0-menu.png`) });
  console.log('shot 0-menu');

  // Switch Roadster showroom paint finish to Ultra Red, capture, then restore Pearl White
  await page.click('[data-testid="silversurfer-paint-swatch-red"]');
  await waitFrames(page, 6);
  await page.locator('[data-testid="silversurfer-stage"]').screenshot({ path: path.join(OUT, `${PREFIX}-0b-menu-red.png`) });
  console.log('shot 0b-menu-red');
  await page.click('[data-testid="silversurfer-paint-swatch-pearl"]');
  await waitFrames(page, 4);

  // Start run 1 and capture initial randomized spawn signature, then restart once to verify genuine randomness
  await page.click('[data-testid="silversurfer-start-btn"]');
  await page.waitForSelector('[data-testid="silversurfer-score"]', { timeout: 8000 });
  await waitFrames(page, 2);
  const runSig1 = await page.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return '';
    const v = e.vehicles.slice(0, 3).map((x) => `${x.type}@${x.lane}:${Math.round(x.z)}`).join('|');
    return `${e.worldSeed}:${v}:${e.signOrder?.join(',')}`;
  });
  await page.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return;
    e.invuln = 0;
    e.powers.hoverboard = 0;
    e.player.y = 0;
    e.player.grounded = true;
    e.vehicles = [{ id: 9001, type: 'sedan', lane: e.player.lane, x: e.player.x, y: 0, z: e.player.dist + 0.4, speed: 0, flying: false, variant: 0 }];
  });
  await page.waitForSelector('[data-testid="silversurfer-revive-modal"], [data-testid="silversurfer-gameover-modal"]', { timeout: 5000 });
  if (await page.locator('[data-testid="silversurfer-skip-revive"]').isVisible().catch(() => false)) {
    await page.click('[data-testid="silversurfer-skip-revive"]');
  }
  await page.waitForSelector('[data-testid="silversurfer-gameover-modal"]', { timeout: 5000 });
  await page.click('[data-testid="silversurfer-gameover-retry"]');
  await waitFrames(page, 4);
  const runSig2 = await page.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return '';
    const v = e.vehicles.slice(0, 3).map((x) => `${x.type}@${x.lane}:${Math.round(x.z)}`).join('|');
    return `${e.worldSeed}:${v}:${e.signOrder?.join(',')}`;
  });
  console.log('randomizedRunsDistinct', Boolean(runSig1 && runSig2 && runSig1 !== runSig2), 'sig1=', runSig1, 'sig2=', runSig2);

  // 1. Clean Starbase Night driving hero shot + visible COPV Air Canister ahead + night taillight halos
  await page.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return;
    e.invuln = 0;
    e.invulnerableTimer = 0;
    const d = e.player.dist;
    e.vehicles = e.vehicles.filter((v) => v.lane !== e.player.lane || v.z - d > 36);
    e.airCanisters = [
      { id: 9051, lane: 1, x: -3.6, y: 1.05, z: d + 20 },
      { id: 9052, lane: 3, x: 3.6, y: 1.05, z: d + 34 },
    ];
  });
  await page.waitForTimeout(350);
  await shot(page, '1-driving');

  // 2. Tesla fleet showcase ahead on the 5-lane freeway
  await page.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return;
    const d = e.player.dist;
    e.invuln = 0;
    e.vehicles = [
      { id: 9101, type: 'sedan', lane: 0, x: -7.2, y: 0, z: d + 17, speed: e.speed, flying: false, variant: 0 }, // Model 3 Red
      { id: 9102, type: 'sedan', lane: 1, x: -3.6, y: 0, z: d + 20, speed: e.speed, flying: false, variant: 1 }, // Model S Grey
      { id: 9103, type: 'pickup', lane: 2, x: 0, y: 0, z: d + 26, speed: e.speed, flying: false, variant: 0 }, // Cybertruck Stainless
      { id: 9104, type: 'van', lane: 3, x: 3.6, y: 0, z: d + 19, speed: e.speed, flying: false, variant: 2 }, // Model Y White
      { id: 9105, type: 'taxi', lane: 4, x: 7.2, y: 0, z: d + 18, speed: e.speed, flying: false, variant: 0 }, // Cybercab Gold
      { id: 9106, type: 'box_truck', lane: 1, x: -3.6, y: 0, z: d + 42, speed: e.speed, flying: false, variant: 0 }, // Tesla Semi
      { id: 9107, type: 'car_carrier', lane: 3, x: 3.6, y: 0, z: d + 54, speed: e.speed, flying: false, variant: 0 }, // Car Carrier
    ];
  });
  await shot(page, '2-fleet');

  // 3. Mid-flight with cold-gas plumes & downward hover jets
  await page.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return;
    e.invuln = 0;
    e.vehicles = e.vehicles.filter((v) => v.z - e.player.dist > 45 || v.lane !== e.player.lane);
  });
  await page.keyboard.down('Space');
  await page.waitForTimeout(1050);
  await page.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (e) e.invuln = 0;
  });
  await shot(page, '3-flying');
  await page.keyboard.up('Space');
  await page.keyboard.down('ArrowDown');
  for (let i = 0; i < 30; i++) {
    const g = await page.evaluate(() => Boolean(window.__silverSurferEngine?.player.grounded));
    if (g) break;
    await page.waitForTimeout(50);
  }
  await page.keyboard.up('ArrowDown');

  // 4. High-altitude Bellyflop Starship aerial obstacle encounter + HUD alert + ALT telemetry
  await page.keyboard.down('Space');
  await page.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return;
    const d = e.player.dist;
    e.invuln = 2.0;
    e.powers = { jetpack: 0, sneakers: 0, magnet: 0, hoverboard: 0 };
    e.bigAirBanner = null;
    e.powerupBanner = null;
    e.signs = [];
    e.nextSignZ = d + 180;
    e.player.y = 8.4;
    e.player.vy = 0;
    e.player.grounded = false;
    e.player.flown = true;
    e.player.thrusting = true;
    e.vehicles = [
      { id: 9201, type: 'starship', lane: 2, x: 0, y: 8.4, z: d + 42, speed: 11.7, flying: true, variant: 0 },
      { id: 9202, type: 'flying_car', lane: 4, x: 7.2, y: 9.2, z: d + 48, speed: 15, flying: true, variant: 1 },
    ];
    window.__silverSurfer3D?.snapCamera?.(e);
  });
  await waitFrames(page, 6);
  await shot(page, '4-starship-bellyflop');
  await page.keyboard.up('Space');

  // 4b. Active Starship Surfing atop bellyflopped Starship dorsal spine + HUD SURF badge + dorsal COPV Canister
  await page.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return;
    const d = e.player.dist;
    const shipId = 9250;
    e.invuln = 0;
    e.invulnerableTimer = 0;
    e.powers = { jetpack: 0, sneakers: 0, magnet: 0, hoverboard: 0 };
    e.bigAirBanner = null;
    e.powerupBanner = null;
    e.starshipWarning = null;
    e.signs = [];
    e.nextSignZ = d + 180;
    e.player.lane = 2;
    e.player.x = 0;
    e.player.y = 10.5;
    e.player.vy = 0;
    e.player.grounded = false;
    e.player.flown = true;
    e.player.thrusting = false;
    e.player.air = 46;
    e.airMeter = 46;
    e.player.ridingStarshipId = shipId;
    e.starshipSurfActive = true;
    e.starshipsSurfed = Math.max(1, e.starshipsSurfed || 0);
    e.vehicles = [
      { id: shipId, type: 'starship', lane: 2, x: 0, y: 8.4, z: d + 4.2, speed: e.effectiveSpeed * 0.68, flying: true, variant: 0, surfed: true },
    ];
    e.bolts = [
      { id: 9251, lane: 2, x: 0, y: 11.3, z: d + 6.8, followVehicleId: shipId, followOffsetY: 2.9, followOffsetZ: 2.6 },
    ];
    e.airCanisters = [
      { id: 9252, lane: 2, x: 0, y: 11.45, z: d + 9.2, followVehicleId: shipId, followOffsetY: 3.05, followOffsetZ: 5.0 },
    ];
    window.__silverSurfer3D?.snapCamera?.(e);
  });
  await waitFrames(page, 2);
  await shot(page, '4b-starship-surf');

  // 5. Active Jetpack with twin booster pods, flames, sky coin ribbon, and HUD
  await page.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return;
    const d = e.player.dist;
    e.invuln = 0;
    e.player.ridingStarshipId = -1;
    e.starshipSurfActive = false;
    e.powers = { jetpack: 0, sneakers: 0, magnet: 0, hoverboard: 0 };
    e.bigAirBanner = null;
    e.powerups = [{ id: 9301, kind: 'jetpack', lane: e.player.lane, x: e.player.x, y: e.player.y + 0.6, z: d + 1.5 }];
  });
  await page.waitForTimeout(1600);
  await shot(page, '5-jetpack');

  // 6. Active Hoverboard + Magnet pulling coins across lanes + Sneakers springs + HUD
  await page.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return;
    const d = e.player.dist;
    e.powers.jetpack = 0;
    e.player.y = 0;
    e.player.vy = 0;
    e.player.grounded = true;
    e.player.flown = false;
    e.invuln = 0;
    e.powers.hoverboard = 12.4;
    e.powers.magnet = 10.2;
    e.powers.sneakers = 9.5;
    e.powerupBanner = { kind: 'hoverboard', title: 'HOVERBOARD', subtitle: 'CRASH SHIELD', timer: 1.8 };
    e.vehicles = e.vehicles.filter((v) => v.z - d > 55);
    e.bolts = [];
    for (let l = 0; l < 5; l++) {
      for (let k = 0; k < 3; k++) {
        e.bolts.push({ id: 9400 + l * 10 + k, lane: l, x: (l - 2) * 3.6, y: 0.7, z: d + 6 + k * 3.5 });
      }
    }
  });
  await page.waitForTimeout(180);
  await shot(page, '6-hoverboard-magnet');

  // 7. Switch from default Starbase Night to Coast Sunset via Pause UI & KeyN
  await page.click('[data-testid="silversurfer-pause-toggle"]');
  await page.click('[data-testid="silversurfer-pause-biome-toggle"]');
  await page.click('[data-testid="silversurfer-pause-night-toggle"]');
  await page.click('[data-testid="silversurfer-resume-btn"]');
  await page.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return;
    e.invuln = 0;
    e.powers.hoverboard = 0;
    e.powers.magnet = 0;
    e.powers.sneakers = 0;
    e.powerupBanner = null;
    e.vehicles = e.vehicles.filter((v) => v.lane !== e.player.lane || v.z - e.player.dist > 45);
  });
  await page.waitForTimeout(300);
  await shot(page, '7-coast-sunset');

  // 8. Empty open Launch Ramp truck dead ahead in sunset view (zero cars blocking the ramp)
  await page.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return;
    const d = e.player.dist;
    e.invuln = 2.0;
    e.player.y = 0;
    e.player.vy = 0;
    e.player.grounded = true;
    e.player.flown = false;
    e.player.lane = 2;
    e.player.x = 0;
    e.signs = [];
    e.nextSignZ = d + 180;
    e.vehicles = [
      { id: 9501, type: 'car_carrier', lane: 2, x: 0, y: 0, z: d + 17, speed: e.speed, flying: false, variant: 0 },
      { id: 9502, type: 'sedan', lane: 0, x: -7.2, y: 0, z: d + 24, speed: e.speed, flying: false, variant: 0 },
      { id: 9503, type: 'box_truck', lane: 4, x: 7.2, y: 0, z: d + 28, speed: e.speed, flying: false, variant: 0 },
    ];
  });
  await waitFrames(page, 6);
  await shot(page, '8-launch-ramp');

  // 9. Switch back to Starbase Night & verify blur auto-pause + Starbase dusk/night recovery
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForSelector('[data-testid="silversurfer-pause-overlay"]', { timeout: 5000 });
  console.log('verified blur auto-pause');

  await page.click('[data-testid="silversurfer-pause-biome-toggle"]');
  await page.click('[data-testid="silversurfer-resume-btn"]');
  await page.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return;
    e.player.y = 0;
    e.player.vy = 0;
    e.player.grounded = true;
    e.player.flown = false;
    e.player.thrusting = false;
    e.invuln = 0;
    e.vehicles = e.vehicles.filter((v) => v.lane !== e.player.lane || v.z - e.player.dist > 45);
    window.__silverSurfer3D?.snapCamera?.(e);
  });
  await waitFrames(page, 6);
  await shot(page, '9-starbase-dusk');

  // 9a. Switch back to Starbase Night & enable 4K Ultra mode via Pause UI, capture 4K driving & Starship surf
  await page.click('[data-testid="silversurfer-pause-toggle"]');
  await page.click('[data-testid="silversurfer-pause-night-toggle"]');
  await page.click('[data-testid="silversurfer-pause-quality-toggle"]');
  await page.click('[data-testid="silversurfer-resume-btn"]');
  await page.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return;
    const d = e.player.dist;
    e.player.y = 0;
    e.player.vy = 0;
    e.player.grounded = true;
    e.player.flown = false;
    e.player.thrusting = false;
    e.invuln = 0;
    e.draftActive = true;
    e.vehicles = [
      { id: 9701, type: 'sedan', lane: 2, x: 0, y: 0, z: d + 12, speed: e.speed, flying: false, variant: 1 },
      { id: 9702, type: 'pickup', lane: 1, x: -3.6, y: 0, z: d + 20, speed: e.speed, flying: false, variant: 0 },
      { id: 9703, type: 'van', lane: 3, x: 3.6, y: 0, z: d + 25, speed: e.speed, flying: false, variant: 2 },
      { id: 9704, type: 'starship', lane: 3, x: 3.6, y: 8.6, z: d + 48, speed: 12, flying: true, variant: 0 },
    ];
    e.airCanisters = [{ id: 9705, lane: 4, x: 7.2, y: 1.05, z: d + 28 }];
    window.__silverSurfer3D?.snapCamera?.(e);
  });
  await waitFrames(page, 6);
  const desktopPerf4k = await page.evaluate(() => window.__silverSurfer3D?.getPerfStats?.() ?? null);
  console.log('desktopPerf4k', JSON.stringify(desktopPerf4k));
  await shot(page, '9a-4k-driving');

  // 9a2. 4K Ultra Starship Surf shot
  await page.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return;
    const d = e.player.dist;
    const shipId = 9755;
    e.player.lane = 2;
    e.player.x = 0;
    e.player.y = 10.5;
    e.player.vy = 0;
    e.player.grounded = false;
    e.player.flown = true;
    e.player.ridingStarshipId = shipId;
    e.starshipSurfActive = true;
    e.vehicles = [
      { id: shipId, type: 'starship', lane: 2, x: 0, y: 8.4, z: d + 4.2, speed: e.effectiveSpeed * 0.68, flying: true, variant: 0, surfed: true },
    ];
    window.__silverSurfer3D?.snapCamera?.(e);
  });
  await waitFrames(page, 3);
  await shot(page, '9a2-4k-surf');
  await page.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (e) {
      e.player.ridingStarshipId = -1;
      e.starshipSurfActive = false;
    }
  });

  // 9b. Trigger Game Over cleanly & capture modal with 4-column Flight Log telemetry row, then test KeyR restart
  await page.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return;
    e.maxAltitude = 11.4;
    e.starshipsSurfed = 2;
    e.airRefillsCollected = 3;
    e.nearMissCount = 4;
    e.boltsCollected = 18;
    e.bestCombo = 2;
    e.invuln = 0;
    e.invulnerableTimer = 0;
    e.powers.hoverboard = 0;
    e.player.y = 0;
    e.player.grounded = true;
    e.vehicles = [
      { id: 9801, type: 'sedan', lane: e.player.lane, x: e.player.x, y: 0, z: e.player.dist + 1.0, speed: 12, flying: false, variant: 0 },
    ];
  });
  await page.waitForSelector('[data-testid="silversurfer-revive-modal"], [data-testid="silversurfer-gameover-modal"]', { timeout: 5000 });
  if (await page.locator('[data-testid="silversurfer-skip-revive"]').isVisible().catch(() => false)) {
    await page.click('[data-testid="silversurfer-skip-revive"]');
  }
  await page.waitForSelector('[data-testid="silversurfer-gameover-modal"]', { timeout: 5000 });
  await waitFrames(page, 6);
  await page.locator('[data-testid="silversurfer-stage"]').screenshot({ path: path.join(OUT, `${PREFIX}-9b-gameover.png`) });
  console.log('shot 9b-gameover');
  await page.keyboard.press('KeyR');
  await waitFrames(page, 4);

  const summary = await page.evaluate(() => {
    const e = window.__silverSurferEngine;
    return e
      ? {
          dist: Math.round(e.distance),
          score: e.score,
          state: e.state,
          night: window.__silverSurfer3D?.getNightMode?.() ?? false,
          biome: window.__silverSurfer3D?.getBiome?.() ?? 'coast',
          desktopPerf: window.__silverSurfer3D?.getPerfStats?.() ?? null,
        }
      : null;
  });
  console.log('summary', JSON.stringify(summary));
  await ctx.close();

  // 10, 11 & 13. Mobile Retina portrait viewport (375x812 @ 2x DPR) + touch hold-to-boost & swipe gestures + night mode
  const mobCtx = await browser.newContext({
    viewport: { width: 375, height: 812 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  const mobPage = await mobCtx.newPage();
  mobPage.on('pageerror', (e) => errors.push(String(e)));
  mobPage.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('Content Security Policy')) errors.push(m.text());
  });
  await mobPage.goto(BASE_URL, { waitUntil: 'networkidle' });
  await mobPage.locator('button[aria-label="Games Hub"]').first().click();
  const mobCard = mobPage.locator('[data-testid="game-card-silversurfer"]');
  await mobCard.waitFor({ state: 'attached', timeout: 15000 });
  await mobCard.scrollIntoViewIfNeeded();
  const mobT0 = Date.now();
  await mobCard.click();
  await mobPage.waitForSelector('[data-testid="silversurfer-start-btn"]', { timeout: 20000 });
  await mobPage.waitForFunction(() => Boolean(window.__silverSurfer3D?.isLoaded), null, { timeout: 20000 }).catch(() => {});
  const mobLoadMs = Date.now() - mobT0;
  console.log('mobLoadMs', mobLoadMs);
  await waitFrames(mobPage, 6);
  await mobPage.locator('[data-testid="silver-surfer-mode"]').screenshot({ path: path.join(OUT, `${PREFIX}-10-mobile-start.png`) });
  console.log('shot 10-mobile-start');

  await mobPage.click('[data-testid="silversurfer-start-btn"]');
  await mobPage.waitForSelector('[data-testid="silversurfer-score"]', { timeout: 8000 });
  await mobPage.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return;
    e.invuln = 5.0;
    e.vehicles = [
      { id: 9601, type: 'sedan', lane: 0, x: -7.2, y: 0, z: e.player.dist + 22, speed: e.speed, flying: false, variant: 0 },
      { id: 9602, type: 'pickup', lane: 4, x: 7.2, y: 0, z: e.player.dist + 26, speed: e.speed, flying: false, variant: 0 },
    ];
  });
  const mobPerf = await mobPage.evaluate(() => window.__silverSurfer3D?.getPerfStats?.() ?? null);
  console.log('mobPerf', JSON.stringify(mobPerf));

  // Helper to dispatch native touch gestures cleanly on stage and release between gestures
  const mobSwipe = async (id, x0, y0, x1, y1, release = true) => {
    await mobPage.evaluate(
      ({ id, x0, y0, x1, y1, release }) => {
        const el = document.querySelector('[data-testid="silversurfer-stage"]');
        if (!el) return;
        const mk = (x, y) =>
          typeof Touch === 'function' ? new Touch({ identifier: id, target: el, clientX: x, clientY: y }) : { identifier: id, target: el, clientX: x, clientY: y };
        const t0 = mk(x0, y0);
        el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t0], targetTouches: [t0], changedTouches: [t0] }));
        const t1 = mk(x1, y1);
        el.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, cancelable: true, touches: [t1], targetTouches: [t1], changedTouches: [t1] }));
        if (release) {
          el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [t1] }));
        }
      },
      { id, x0, y0, x1, y1, release },
    );
  };
  const mobRelease = async (id, x, y) => {
    await mobPage.evaluate(
      ({ id, x, y }) => {
        const el = document.querySelector('[data-testid="silversurfer-stage"]');
        if (!el) return;
        const mk = (cx, cy) =>
          typeof Touch === 'function' ? new Touch({ identifier: id, target: el, clientX: cx, clientY: cy }) : { identifier: id, target: el, clientX: cx, clientY: cy };
        const t = mk(x, y);
        el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [t] }));
      },
      { id, x, y },
    );
  };

  // 1) Test single 110px swipe left moves exactly 1 lane
  const laneBeforeSwipe = await mobPage.evaluate(() => window.__silverSurferEngine?.player.lane ?? -1);
  await mobSwipe(10, 240, 420, 130, 420, true);
  await waitFrames(mobPage, 4);
  const laneAfterSwipe = await mobPage.evaluate(() => window.__silverSurferEngine?.player.lane ?? -1);
  console.log('mobileSwipeOneLane', laneBeforeSwipe - laneAfterSwipe === 1, laneBeforeSwipe, '->', laneAfterSwipe);

  // 2) Test mid-air swipe up -> quick swipe down fast-fall slam
  await mobSwipe(11, 200, 460, 200, 360, true);
  await waitFrames(mobPage, 8);
  const midAirY = await mobPage.evaluate(() => Number((window.__silverSurferEngine?.player.y ?? 0).toFixed(2)));
  await mobSwipe(12, 200, 360, 200, 450, true);
  await waitFrames(mobPage, 10);
  const mobileFastFallLanded = await mobPage.evaluate(() => Boolean(window.__silverSurferEngine?.player.grounded));
  console.log('mobileFastFallLanded', mobileFastFallLanded, 'fromY', midAirY);

  // 3) Dispatch stationary touch hold >= 200ms + 3 frames to verify hold-to-boost triggers BOOST badge
  await mobSwipe(13, 180, 420, 180, 420, false);
  await mobPage.waitForTimeout(200);
  await waitFrames(mobPage, 3);
  const mobileBoostActive = await mobPage.evaluate(() => Boolean(window.__silverSurferEngine?.accelerating));
  console.log('mobileHoldBoostActive', mobileBoostActive);
  await mobPage.locator('[data-testid="silver-surfer-mode"]').screenshot({ path: path.join(OUT, `${PREFIX}-11-mobile-playing.png`) });
  await mobRelease(13, 180, 420);
  console.log('shot 11-mobile-playing');

  // 12. Mobile Retina Bellyflop Starship high-altitude obstacle encounter in Starbase Night
  await mobPage.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return;
    const d = e.player.dist;
    e.invuln = 4.0;
    e.player.y = 8.4;
    e.player.vy = 0;
    e.player.grounded = false;
    e.player.flown = true;
    e.player.thrusting = true;
    e.signs = [];
    e.nextSignZ = d + 180;
    e.vehicles = [
      { id: 9701, type: 'starship', lane: 2, x: 0, y: 8.2, z: d + 30, speed: 11.7, flying: true, variant: 0 },
    ];
    window.__silverSurfer3D?.snapCamera?.(e);
  });
  await waitFrames(mobPage, 6);
  await mobPage.locator('[data-testid="silver-surfer-mode"]').screenshot({ path: path.join(OUT, `${PREFIX}-12-mobile-bellyflop.png`) });
  console.log('shot 12-mobile-bellyflop');

  // 12b. Mobile Retina Starship Surfing atop dorsal hull
  await mobPage.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return;
    const d = e.player.dist;
    const shipId = 9750;
    e.invuln = 0;
    e.powers = { jetpack: 0, sneakers: 0, magnet: 0, hoverboard: 0 };
    e.starshipWarning = null;
    e.player.lane = 2;
    e.player.x = 0;
    e.player.y = 10.5;
    e.player.vy = 0;
    e.player.grounded = false;
    e.player.flown = true;
    e.player.thrusting = false;
    e.player.ridingStarshipId = shipId;
    e.starshipSurfActive = true;
    e.vehicles = [
      { id: shipId, type: 'starship', lane: 2, x: 0, y: 8.4, z: d + 4.2, speed: e.effectiveSpeed * 0.68, flying: true, variant: 0, surfed: true },
    ];
    e.airCanisters = [
      { id: 9752, lane: 2, x: 0, y: 11.45, z: d + 9.2, followVehicleId: shipId, followOffsetY: 3.05, followOffsetZ: 5.0 },
    ];
    window.__silverSurfer3D?.snapCamera?.(e);
  });
  await waitFrames(mobPage, 2);
  await mobPage.locator('[data-testid="silver-surfer-mode"]').screenshot({ path: path.join(OUT, `${PREFIX}-12b-mobile-surf.png`) });
  console.log('shot 12b-mobile-surf');
  await mobPage.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (e) {
      e.player.ridingStarshipId = -1;
      e.starshipSurfActive = false;
    }
  });

  // 13. Mobile Retina switched to Coast Sunset
  await mobPage.click('[data-testid="silversurfer-pause-toggle"]');
  await mobPage.click('[data-testid="silversurfer-pause-biome-toggle"]');
  await mobPage.click('[data-testid="silversurfer-pause-night-toggle"]');
  await mobPage.click('[data-testid="silversurfer-resume-btn"]');
  await mobPage.evaluate(() => {
    const e = window.__silverSurferEngine;
    if (!e) return;
    e.player.y = 0;
    e.player.vy = 0;
    e.player.grounded = true;
    e.player.flown = false;
    e.player.thrusting = false;
    e.vehicles = [];
    window.__silverSurfer3D?.snapCamera?.(e);
  });
  await waitFrames(mobPage, 6);
  await mobPage.locator('[data-testid="silver-surfer-mode"]').screenshot({ path: path.join(OUT, `${PREFIX}-13-mobile-coast.png`) });
  console.log('shot 13-mobile-coast');

  await mobCtx.close();
} finally {
  await browser.close();
  console.log('errors', JSON.stringify(errors));
  if (errors.length > 0) process.exitCode = 1;
}
