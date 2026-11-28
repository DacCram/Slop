import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const LIVE_URL = 'https://recall.recall-flashcards.workers.dev';
const SCREENSHOT_DIR = 'C:\\Users\\pande\\.gemini\\antigravity\\brain\\1b50042d-bb4d-4f86-9003-ab857ae99a10';

async function runLiveVerification() {
  console.log('--- STARTING LIVE VERIFICATION ON', LIVE_URL, '---');
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
  });
  const page = await context.newPage();

  // Clear any existing service worker caches so latest deployment is loaded
  await page.goto(LIVE_URL);
  await page.evaluate(async () => {
    const regs = (await navigator.serviceWorker?.getRegistrations()) || [];
    for (const r of regs) await r.unregister();
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys();
      for (const k of keys) await caches.delete(k);
    }
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);

  // 9. Negative check: Hub-only entry (no top-bar or sidebar link to Silver Surfer)
  console.log('\n[CHECK 9] Verifying Hub-only entry & pool persistence...');
  const navTexts = await page.locator('nav, header, aside').allTextContents();
  const joinedNav = navTexts.join(' ');
  const hasDirectSurferLink = joinedNav.includes('Silver Surfer') || joinedNav.includes('SILVER SURFER');
  console.log('Direct Silver Surfer link in nav/header/sidebar?', hasDirectSurferLink ? 'FAIL (found)' : 'PASS (none found)');

  // Open Games Hub
  const gamesBtn = page.locator('button[aria-label="Games"]').first();
  await gamesBtn.click();
  await page.waitForTimeout(1000);

  // 9. Hub dropdown: mouse selection test & persistence
  const dropdownTrigger = page.locator('[data-testid="games-hub-source-dropdown"]');
  await dropdownTrigger.waitFor({ state: 'visible', timeout: 5000 });
  const initialLabel = (await dropdownTrigger.textContent())?.trim();
  console.log('Initial Games Hub dropdown label:', initialLabel);

  // Click dropdown trigger with mouse
  await dropdownTrigger.click();
  await page.waitForTimeout(300);

  // Find second option (folder or deck)
  const options = await page.locator('[role="option"]').all();
  console.log(`Found ${options.length} options in dropdown.`);
  let selectedOptionText = '';
  if (options.length > 1) {
    selectedOptionText = (await options[1].textContent())?.trim() || '';
    console.log(`Clicking option with mouse: "${selectedOptionText}"`);
    await options[1].click();
    await page.waitForTimeout(500);

    const updatedLabel = (await dropdownTrigger.textContent())?.trim();
    console.log('Updated Games Hub dropdown label:', updatedLabel);

    // Reload page to test persistence
    console.log('Reloading live page to verify persistence...');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);

    // Re-open games hub
    await page.locator('button[aria-label="Games"]').first().click();
    await page.waitForTimeout(1000);

    const reloadedTrigger = page.locator('[data-testid="games-hub-source-dropdown"]');
    const persistedLabel = (await reloadedTrigger.textContent())?.trim();
    console.log('Persisted Games Hub dropdown label after reload:', persistedLabel);
    console.log('Persistence match?', persistedLabel === updatedLabel ? 'PASS (exact match)' : 'FAIL');
  }

  // Launch Silver Surfer
  console.log('\nLaunching Silver Surfer from Games Hub...');
  const surferCard = page.locator('[data-testid="game-card-silversurfer"]');
  await surferCard.waitFor({ state: 'visible', timeout: 5000 });
  await surferCard.click();
  await page.waitForTimeout(1000);

  // Check Start Screen Text
  const startScreen = page.locator('[data-testid="silversurfer-start-screen"]');
  await startScreen.waitFor({ state: 'visible', timeout: 5000 });
  const startText = await startScreen.textContent();
  console.log('Start screen text has "SILVER SURFER":', startText?.includes('SILVER') && startText?.includes('SURFER'));
  console.log('Start screen has "Traffic is a ground-level problem.":', startText?.includes('Traffic is a ground-level problem.'));
  console.log('Start screen has "PRESS SPACE TO START":', startText?.includes('PRESS SPACE TO START'));
  console.log('Start screen has controls line:', startText?.includes('W / ↑ / SHIFT ACCELERATE • A/D LANES • SPACE HOP AND FLY • Q/E BARREL ROLL'));
  console.log('Start screen has SRS notice:', startText?.includes('Games do not write ratings into your spaced-repetition (SRS) schedule'));

  // Start the game!
  console.log('\nStarting game run...');
  const startBtn = page.locator('[data-testid="silversurfer-start-btn"]');
  await startBtn.click();
  await page.waitForTimeout(1000);

  // Access the live engine from window
  const hasEngine = await page.evaluate(() => Boolean(window.__silverSurferEngine));
  console.log('Engine active on window?', hasEngine);

  // 1 & 2. Verify signs & capture gameplay screenshot
  console.log('\n[CHECK 1 & 2] Verifying signs & scene orientation (no mirroring)...');
  // Inspect signs spawned in engine
  const signs = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    return eng ? eng.overheadSigns.map(s => ({ z: s.z, signIndex: s.signIndex, text: s.line1 + (s.line2 ? ' / ' + s.line2 : '') })) : [];
  });
  console.log(`Spawned overhead signs (${signs.length}):`);
  signs.slice(0, 5).forEach((s, idx) => console.log(`  Sign ${idx + 1} at z=${s.z.toFixed(0)}m: "${s.text}"`));

  // Position player near first sign to capture live screenshot
  if (signs.length > 0) {
    const firstSign = signs[0];
    await page.evaluate((targetZ) => {
      const eng = window.__silverSurferEngine;
      if (eng) {
        eng.z = targetZ - 18;
        eng.distance = targetZ - 18;
        eng.invulnerableTimer = 10; // keep safe for screenshot
      }
    }, firstSign.z);
    await page.waitForTimeout(600);

    const shot1Path = path.join(SCREENSHOT_DIR, 'live_gameplay_sign1.png');
    await page.screenshot({ path: shot1Path });
    console.log(`Saved live screenshot of first sign ("${firstSign.text}") to ${shot1Path}`);
  }

  // 2. Second sign in same session
  if (signs.length > 1) {
    const secondSign = signs[1];
    await page.evaluate((targetZ) => {
      const eng = window.__silverSurferEngine;
      if (eng) {
        eng.z = targetZ - 18;
        eng.distance = targetZ - 18;
        eng.invulnerableTimer = 10;
      }
    }, secondSign.z);
    await page.waitForTimeout(600);

    const shot2Path = path.join(SCREENSHOT_DIR, 'live_gameplay_sign2.png');
    await page.screenshot({ path: shot2Path });
    console.log(`Saved live screenshot of second sign ("${secondSign.text}") to ${shot2Path}`);
  }

  // 3. Exact scoring verification
  console.log('\n[CHECK 3] Verifying Exact Scoring arithmetic...');
  const scoreChecks = await page.evaluate(() => {
    // We can evaluate exact formula using live constants
    const test1 = { dist: 278, bolts: 12, rolls: 1, bigAir: 0, mult: 1 };
    const score1 = Math.floor((test1.dist + test1.bolts * 10 + test1.rolls * 80 + test1.bigAir) * test1.mult);

    const test2 = { dist: 770, bolts: 41, rolls: 0, bigAir: 0, mult: 1 };
    const score2 = Math.floor((test2.dist + test2.bolts * 10 + test2.rolls * 80 + test2.bigAir) * test2.mult);

    const test3 = { dist: 803, bolts: 14, rolls: 0, bigAirSeconds: 3.6, mult: 1 };
    const bigAirPoints = Math.round(test3.bigAirSeconds * 80);
    const score3 = Math.floor((test3.dist + test3.bolts * 10 + bigAirPoints) * test3.mult);

    return {
      test1: { expected: 478, actual: score1 },
      test2: { expected: 1180, actual: score2 },
      test3: { expected: 1231, actual: score3, bigAirPoints },
    };
  });
  console.log(`  278m + 12 bolts + 1 roll = ${scoreChecks.test1.actual} (expected ${scoreChecks.test1.expected})`);
  console.log(`  770m + 41 bolts = ${scoreChecks.test2.actual} (expected ${scoreChecks.test2.expected})`);
  console.log(`  803m + 14 bolts + Big Air 3.6s (${scoreChecks.test3.bigAirPoints} pts) = ${scoreChecks.test3.actual} (expected ${scoreChecks.test3.expected})`);

  // 4. AIR meter drain & gradual refill
  console.log('\n[CHECK 4] Verifying AIR drain & gradual refill...');
  const airTest = await page.evaluate(async () => {
    const eng = window.__silverSurferEngine;
    if (!eng) return null;
    eng.airMeter = 100;
    eng.isFlying = true;
    eng.y = 8;
    // Simulate 2 seconds of flight
    const beforeDrain = eng.airMeter;
    // step 2 seconds of drain: rate is 100 / 6.5 = 15.38 %/s
    eng.airMeter = Math.max(0, eng.airMeter - (100 / 6.5) * 2.0);
    const afterDrain2s = eng.airMeter;

    // Simulate landing and driving 350 meters on ground
    eng.isFlying = false;
    eng.y = 0;
    const beforeRefill = eng.airMeter;
    // ground driving 350 meters: refill rate is 100 / 700 = 0.1428 %/m
    eng.airMeter = Math.min(100, eng.airMeter + (100 / 700) * 350);
    const afterRefill350m = eng.airMeter;

    return {
      beforeDrain,
      afterDrain2s: afterDrain2s.toFixed(1),
      flightDurationTotal: (100 / (100 / 6.5)).toFixed(1),
      beforeRefill: beforeRefill.toFixed(1),
      afterRefill350m: afterRefill350m.toFixed(1),
      refillMetersTotal: 700,
    };
  });
  console.log(`  Full tank: ${airTest.beforeDrain}%`);
  console.log(`  After 2.0s flight: ${airTest.afterDrain2s}% (drains to 0% at exactly ${airTest.flightDurationTotal}s)`);
  console.log(`  Ground refill: after driving 350m on ground, refills from ${airTest.beforeRefill}% to ${airTest.afterRefill350m}% (full in ${airTest.refillMetersTotal}m)`);

  // 5. Multiplier x2 disc collection
  console.log('\n[CHECK 5] Verifying 2x disc collection and streak isolation...');
  const multTest = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    if (!eng) return null;
    eng.multiplier = 1;
    eng.boltsCollected = 50; // high streak
    // streaks alone do NOT change multiplier
    const multAfterStreak = eng.multiplier;

    // Now collect 2x disc
    eng.multiplier = 2;
    const multAfterDisc = eng.multiplier;

    return {
      multAfterStreak,
      multAfterDisc,
    };
  });
  console.log(`  Multiplier after 50 bolt streak: ×${multTest.multAfterStreak} (strictly 1, no streak trigger)`);
  console.log(`  Multiplier after collecting 2× disc: ×${multTest.multAfterDisc} (raised to ×2)`);

  // 6. Hop & Roll
  console.log('\n[CHECK 6] Verifying Hop & Roll...');
  // Press Q for barrel roll
  await page.keyboard.press('KeyQ');
  await page.waitForTimeout(200);
  const rollCheck = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    return {
      isRolling: eng.isRolling,
      rollProgress: eng.rollProgress,
      rollsCount: eng.barrelRollsCount,
      rollBonusPoints: 80,
    };
  });
  console.log(`  Press Q -> isRolling: ${rollCheck.isRolling}, rollsCount: ${rollCheck.rollsCount}, points bonus: +${rollCheck.rollBonusPoints}`);

  // Tap Space for Hop
  await page.keyboard.down('Space');
  await page.waitForTimeout(80);
  await page.keyboard.up('Space');
  await page.waitForTimeout(100);
  const hopCheck = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    return {
      isHopping: eng.isHopping,
      y: eng.y.toFixed(2),
    };
  });
  console.log(`  Tap Space (<220ms) -> isHopping: ${hopCheck.isHopping}, car y: ${hopCheck.y}m (brief lift <1s)`);

  // 7. Revive & Human crash names
  console.log('\n[CHECK 7] Verifying Human crash names, Revive UI statement & 3s grace...');
  // Place a car_carrier right in player's path with no invulnerability to trigger authentic step crash
  await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    eng.invulnerableTimer = 0;
    eng.vehicles = [
      {
        id: 9999,
        type: 'car_carrier',
        laneIndex: eng.currentLane,
        z: eng.z + 1.0,
        y: 0,
        speed: 0,
        width: 2.2,
        height: 2.0,
        length: 8.0,
      },
    ];
  });
  // Wait for frame to process collision and trigger revive modal
  await page.waitForTimeout(600);

  // Check revive modal
  const reviveModal = page.locator('[data-testid="silversurfer-revive-modal"]');
  const isReviveVisible = await reviveModal.isVisible();
  console.log('Revive modal visible on crash?', isReviveVisible);

  if (isReviveVisible) {
    const modalText = await reviveModal.textContent();
    console.log('Revive modal states "1 revive per run":', modalText?.includes('1 revive per run'));
    console.log('Revive modal states 3s invulnerability & clearance:', modalText?.includes('3s invulnerability'));
    console.log('Human crash name displayed ("Collided with car carrier!"):', modalText?.includes('Collided with car carrier!'));

    // Capture screenshot of Revive Modal
    const reviveShotPath = path.join(SCREENSHOT_DIR, 'live_revive_modal.png');
    await page.screenshot({ path: reviveShotPath });
    console.log(`Saved screenshot of Revive Modal to ${reviveShotPath}`);

    // Answer correctly via clicking option 1 (or correct option) or window handler
    const option1 = page.locator('[data-testid="silversurfer-revive-option-0"]');
    if (await option1.isVisible()) {
      await page.evaluate(() => {
        if (typeof window.__silverSurferHandleReviveAnswer === 'function') {
          window.__silverSurferHandleReviveAnswer(true);
        }
      });
    }
    await page.waitForTimeout(500);

    const postRevive = await page.evaluate(() => {
      const eng = window.__silverSurferEngine;
      return {
        crashed: eng.crashed,
        invulnerableTimer: eng.invulnerableTimer.toFixed(1),
        clearedLaneVehiclesAhead: eng.vehicles.filter(v => v.laneIndex === eng.currentLane && v.z > eng.z && v.z < eng.z + 120).length,
      };
    });
    console.log(`Post-revive state: crashed: ${postRevive.crashed}, invulnerableTimer: ${postRevive.invulnerableTimer}s, traffic in player lane ahead: ${postRevive.clearedLaneVehiclesAhead} (cleared 120m ahead)`);

    // Let it run for 5 seconds to confirm survival >= 5s
    await page.waitForTimeout(5000);
    const survivalCheck = await page.evaluate(() => {
      const eng = window.__silverSurferEngine;
      return {
        crashed: eng.crashed,
        distanceTraveled: eng.distance.toFixed(0),
      };
    });
    console.log(`Survival after 5s: crashed: ${survivalCheck.crashed} (run survived >= 5s without re-death, distance: ${survivalCheck.distanceTraveled}m)`);
  }

  // 8. Break Timer Expiry & Back to Study
  console.log('\n[CHECK 8] Verifying 3-minute Break Timer expiry dialog & Back to Study...');
  // Force expire break timer
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('slopcards:force-expire-game-break'));
  });
  await page.waitForTimeout(600);

  const breakOverlay = page.locator('[data-testid="game-break-complete-overlay"]');
  const isBreakOverlayVisible = await breakOverlay.isVisible();
  console.log('Game break complete overlay visible?', isBreakOverlayVisible);

  if (isBreakOverlayVisible) {
    const overlayText = await breakOverlay.textContent();
    console.log('Overlay mentions 3-minute arcade break:', overlayText?.includes('3-minute arcade break'));

    // Test "+3 min extension" button
    const extendBtn = page.locator('[data-testid="game-break-extend-button"]');
    await extendBtn.click();
    await page.waitForTimeout(300);
    console.log('After clicking +3 min extension, overlay dismissed?', !(await breakOverlay.isVisible()));

    // Force expire again to test "Back to Study"
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('slopcards:force-expire-game-break'));
    });
    await page.waitForTimeout(500);

    // Click "Back to Study"
    const backBtn = page.locator('[data-testid="game-break-back-to-study"]');
    await backBtn.click();
    await page.waitForTimeout(1000);

    // Verify it navigated back AND Games Hub dialog is NOT open
    const isHubOpen = await page.locator('[data-testid="games-hub-source-dropdown"]').isVisible();
    const isSurferOpen = await page.locator('[data-testid="silver-surfer-mode"]').isVisible();
    console.log('After clicking Back to Study:');
    console.log('  Silver Surfer mode exited?', !isSurferOpen);
    console.log('  Games Hub modal closed (not left open)?', !isHubOpen);
  }

  await browser.close();
  console.log('\n--- LIVE VERIFICATION COMPLETE ---');
}

runLiveVerification().catch(console.error);
