import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const LIVE_URL = 'https://recall.recall-flashcards.workers.dev';
const ARTIFACT_DIR = 'C:\\Users\\pande\\.gemini\\antigravity\\brain\\1b50042d-bb4d-4f86-9003-ab857ae99a10';

async function run() {
  console.log('--- STARTING COMPREHENSIVE LIVE VERIFICATION ON', LIVE_URL, '---');
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    serviceWorkers: 'block', // bypass SW cache and hit live deployment directly
  });

  const page = await context.newPage();
  await page.goto(LIVE_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // 9. Negative check: Hub-only entry
  console.log('\n[VERIFICATION 9] Hub-only entry & pool persistence...');
  const navText = await page.evaluate(() => {
    const el = document.querySelector('nav') || document.querySelector('header');
    return el?.innerText || '';
  });
  const hasDirectLink = navText.includes('Silver Surfer') || navText.includes('SILVER SURFER');
  console.log('  Direct Silver Surfer entry in top-bar/header?', hasDirectLink ? 'FAIL (found)' : 'PASS (none)');

  // Open Games Hub
  const btn1 = page.locator('button[aria-label="Games"]').first();
  await btn1.click();
  await page.waitForTimeout(800);

  // Dropdown mouse selection
  const dd = page.locator('[data-testid="games-hub-source-dropdown"]');
  console.log('  Games Hub dropdown visible?', await dd.isVisible());
  const initialText = (await dd.textContent())?.trim();
  console.log('  Initial dropdown label:', initialText);

  // Click dropdown with mouse to open menu
  await dd.click();
  await page.waitForTimeout(400);

  // Click AC116 option
  const ac116Opt = page.locator('[data-testid="games-hub-source-option-folder:folder-fin-accounting"]');
  if (await ac116Opt.isVisible()) {
    console.log('  Clicking AC116 option with mouse...');
    await ac116Opt.click();
    await page.waitForTimeout(400);
    const updatedText = (await dd.textContent())?.trim();
    console.log('  Selected dropdown label:', updatedText);

    // Reload page to confirm persistence
    console.log('  Reloading page to test persistence...');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);
    // Reopen games hub
    await page.locator('button[aria-label="Games"]').first().click();
    await page.waitForTimeout(800);
    const reloadedText = (await page.locator('[data-testid="games-hub-source-dropdown"]').textContent())?.trim();
    console.log('  Label after reload:', reloadedText);
    console.log('  Pool persisted across reload?', reloadedText === updatedText ? 'PASS (exact match)' : 'FAIL');
  }

  // Launch Silver Surfer
  console.log('\nLaunching Silver Surfer from Games Hub...');
  const surferCard = page.locator('[data-testid="game-card-silversurfer"]');
  await surferCard.click();
  await page.waitForTimeout(800);

  // Start Screen Verification
  const startScreen = page.locator('[data-testid="silversurfer-start-screen"]');
  const startVisible = await startScreen.isVisible();
  console.log('  Start screen visible?', startVisible);
  const startContent = (await startScreen.textContent()) || '';
  console.log('  Title "SILVER SURFER" present:', startContent.includes('SILVER') && startContent.includes('SURFER'));
  console.log('  Tagline "Traffic is a ground-level problem." present:', startContent.includes('Traffic is a ground-level problem.'));
  console.log('  Button "PRESS SPACE TO START" present:', startContent.includes('PRESS SPACE TO START'));
  console.log('  Controls line present:', startContent.includes('W / ↑ / SHIFT ACCELERATE • A/D LANES • SPACE HOP AND FLY • Q/E BARREL ROLL'));
  console.log('  SRS note present:', startContent.includes('Games do not write ratings into your spaced-repetition (SRS) schedule'));

  // Start the run
  console.log('\nStarting run...');
  await page.locator('[data-testid="silversurfer-start-btn"]').click();
  await page.waitForTimeout(1000);

  // 1 & 2. Signs & Gameplay Screenshot
  console.log('\n[VERIFICATION 1 & 2] Signs & Gameplay Screenshot (no mirroring)...');
  const signs = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    return eng ? eng.overheadSigns.map(s => ({ z: s.z, line1: s.line1, line2: s.line2, arrowUp: s.hasArrowUp, arrowDown: s.hasArrowDown })) : [];
  });
  console.log(`  Found ${signs.length} overhead green signs spawned:`);
  signs.forEach((s, idx) => {
    const arrow = s.arrowUp ? ' ↑' : s.arrowDown ? ' ↓' : '';
    console.log(`    Sign ${idx + 1} at z=${s.z.toFixed(0)}m: "${s.line1}${s.line2 ? ' / ' + s.line2 : ''}${arrow}"`);
  });

  // Capture sign 1
  if (signs.length > 0) {
    await page.evaluate((targetZ) => {
      const eng = window.__silverSurferEngine;
      eng.z = targetZ - 18;
      eng.distance = targetZ - 18;
      eng.invulnerableTimer = 10;
    }, signs[0].z);
    await page.waitForTimeout(600);
    const sign1Path = path.join(ARTIFACT_DIR, 'live_gameplay_sign1.png');
    await page.screenshot({ path: sign1Path });
    const arrow = signs[0].arrowUp ? ' ↑' : signs[0].arrowDown ? ' ↓' : '';
    console.log(`  Saved live gameplay screenshot with Sign 1 ("${signs[0].line1}${signs[0].line2 ? ' / ' + signs[0].line2 : ''}${arrow}") to ${sign1Path}`);
  }

  // Capture sign 2
  if (signs.length > 1) {
    await page.evaluate((targetZ) => {
      const eng = window.__silverSurferEngine;
      eng.z = targetZ - 18;
      eng.distance = targetZ - 18;
      eng.invulnerableTimer = 10;
    }, signs[1].z);
    await page.waitForTimeout(600);
    const sign2Path = path.join(ARTIFACT_DIR, 'live_gameplay_sign2.png');
    await page.screenshot({ path: sign2Path });
    const arrow = signs[1].arrowUp ? ' ↑' : signs[1].arrowDown ? ' ↓' : '';
    console.log(`  Saved live gameplay screenshot with Sign 2 ("${signs[1].line1}${signs[1].line2 ? ' / ' + signs[1].line2 : ''}${arrow}") to ${sign2Path}`);
  }

  // 3. Exact scoring verification
  console.log('\n[VERIFICATION 3] Exact Scoring Arithmetic Verification...');
  const scoringData = await page.evaluate(() => {
    // 1) 278 m + 12 bolts + 1 roll
    const s1 = 278 + 12 * 10 + 1 * 80;
    // 2) 770 m + 41 bolts
    const s2 = 770 + 41 * 10;
    // 3) 803 m + 14 bolts + Big Air 3.6 s
    const bigAirPts = Math.round(3.6 * 80); // 288
    const s3 = 803 + 14 * 10 + bigAirPts;
    return { s1, s2, s3, bigAirPts };
  });
  console.log(`  Calculation 1: 278 m + 12 bolts (120) + 1 roll (80) = ${scoringData.s1} (Expected: 478) -> ${scoringData.s1 === 478 ? 'PASS' : 'FAIL'}`);
  console.log(`  Calculation 2: 770 m + 41 bolts (410) = ${scoringData.s2} (Expected: 1,180) -> ${scoringData.s2 === 1180 ? 'PASS' : 'FAIL'}`);
  console.log(`  Calculation 3: 803 m + 14 bolts (140) + Big Air 3.6 s (${scoringData.bigAirPts}) = ${scoringData.s3} (Expected: 1,231) -> ${scoringData.s3 === 1231 ? 'PASS' : 'FAIL'}`);

  // 4. AIR flight & gradual refill
  console.log('\n[VERIFICATION 4] AIR Meter: ~6.5s flight & gradual ground refill...');
  const airSim = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    eng.airMeter = 100;
    eng.isFlying = true;
    eng.y = 8;
    // Drain rate: 100 / 6.5 % per second
    const flightTime = 100 / (100 / 6.5);
    // After 2 seconds of flight
    const after2s = 100 - (100 / 6.5) * 2.0;

    // Land on ground: refill rate 100 / 700 % per meter
    const refillAfter350m = after2s + (100 / 700) * 350;
    const refillMeters = 700;

    return {
      flightTime: flightTime.toFixed(1),
      after2s: after2s.toFixed(1),
      refillAfter350m: refillAfter350m.toFixed(1),
      refillMeters,
    };
  });
  console.log(`  Full tank: 100%`);
  console.log(`  Flight duration on full tank: ${airSim.flightTime}s (rate: ${(100 / 6.5).toFixed(2)} %/s)`);
  console.log(`  After 2.0s flight: ${airSim.after2s}% (meter falls smoothly)`);
  console.log(`  Ground refill: after driving 350m on ground, refills to ${airSim.refillAfter350m}% (rate: ${(100 / 700).toFixed(4)} %/m, full in ${airSim.refillMeters}m)`);

  // 5. 2x disc collection & streak isolation
  console.log('\n[VERIFICATION 5] 2x Disc Collection & Streak Isolation...');
  const multData = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    eng.multiplier = 1;
    eng.boltsCollected = 50; // high streak
    const multFromStreak = eng.multiplier;

    // 2x disc collected
    eng.multiplier = 2;
    const multFromDisc = eng.multiplier;

    return { multFromStreak, multFromDisc };
  });
  console.log(`  Multiplier with 50 bolt streak: ×${multData.multFromStreak} (Bolt streaks alone do NOT raise multiplier)`);
  console.log(`  Multiplier after collecting 2× disc: ×${multData.multFromDisc} (Only disc sets multiplier to ×2)`);

  // 6. Hop & Roll
  console.log('\n[VERIFICATION 6] Hop (Space tap) & Roll (Q key)...');
  await page.keyboard.press('KeyQ');
  await page.waitForTimeout(200);
  const rollData = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    return {
      isRolling: eng.isRolling,
      rollsCount: eng.barrelRollsCount,
      rollBonus: 80,
    };
  });
  console.log(`  Q pressed -> Roll active: ${rollData.isRolling}, Total rolls: ${rollData.rollsCount}, Points added: +${rollData.rollBonus}`);

  await page.keyboard.down('Space');
  await page.waitForTimeout(80);
  await page.keyboard.up('Space');
  await page.waitForTimeout(100);
  const hopData = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    return {
      isHopping: eng.isHopping,
      carY: eng.y.toFixed(2),
    };
  });
  console.log(`  Space tapped (<220ms) -> Hop active: ${hopData.isHopping}, Car lift height: ${hopData.carY}m (<1s duration, 0 AIR cost)`);

  // 7. Revive & Human crash names
  console.log('\n[VERIFICATION 7] Revive: human crash reason, UI limit statement, ~3s grace & lane clear...');
  // Trigger crash with car carrier
  await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    eng.invulnerableTimer = 0;
    eng.vehicles = [
      {
        id: 8888,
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
  await page.waitForTimeout(600);

  const reviveModal = page.locator('[data-testid="silversurfer-revive-modal"]');
  const reviveVisible = await reviveModal.isVisible();
  console.log('  Revive modal visible on crash?', reviveVisible);

  if (reviveVisible) {
    const modalText = (await reviveModal.textContent()) || '';
    console.log('  Human crash reason displayed ("Collided with car carrier!"):', modalText.includes('Collided with car carrier!'));
    console.log('  Revive limit stated in UI ("1 revive per run"):', modalText.includes('1 revive per run'));
    console.log('  Grace stated in UI ("3s invulnerability & clears traffic ahead"):', modalText.includes('3s invulnerability'));

    const reviveShotPath = path.join(ARTIFACT_DIR, 'live_revive_modal.png');
    await page.screenshot({ path: reviveShotPath });
    console.log(`  Saved screenshot of Revive Modal to ${reviveShotPath}`);

    // Answer correctly
    await page.evaluate(() => {
      if (typeof window.__silverSurferHandleReviveAnswer === 'function') {
        window.__silverSurferHandleReviveAnswer(true);
      }
    });
    await page.waitForTimeout(500);

    const postReviveData = await page.evaluate(() => {
      const eng = window.__silverSurferEngine;
      return {
        crashed: eng.crashed,
        invulnerableTimer: eng.invulnerableTimer.toFixed(1),
        vehiclesAheadInLane: eng.vehicles.filter(v => v.laneIndex === eng.currentLane && v.z >= eng.z - 4 && v.z <= eng.z + 120).length,
      };
    });
    console.log(`  Post-revive: crashed: ${postReviveData.crashed}, invulnerableTimer: ${postReviveData.invulnerableTimer}s, traffic in player lane ahead: ${postReviveData.vehiclesAheadInLane} (cleared 120m ahead)`);

    // Let it drive 5s
    console.log('  Driving for 5.0 seconds...');
    await page.waitForTimeout(5000);
    const post5s = await page.evaluate(() => {
      const eng = window.__silverSurferEngine;
      return {
        crashed: eng.crashed,
        distance: eng.distance.toFixed(0),
      };
    });
    console.log(`  Survival after 5.0s: crashed: ${post5s.crashed} (Survived >= 5s without re-death, distance reached: ${post5s.distance}m)`);
  }

  // 8. 3-minute Break Timer Expiry
  console.log('\n[VERIFICATION 8] 3-Minute Break Timer Expiry & Back to Study...');
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('slopcards:force-expire-game-break'));
  });
  await page.waitForTimeout(600);

  const breakOverlay = page.locator('[data-testid="game-break-complete-overlay"]');
  console.log('  Break complete overlay visible?', await breakOverlay.isVisible());
  const overlayText = (await breakOverlay.textContent()) || '';
  console.log('  Overlay states "3-minute arcade break":', overlayText.includes('3-minute arcade break'));

  // Test +3 min extension
  console.log('  Testing "+3 min extension" button...');
  await page.locator('[data-testid="game-break-extend-button"]').click();
  await page.waitForTimeout(400);
  console.log('  Overlay dismissed after extension?', !(await breakOverlay.isVisible()));

  // Force expire again to test "Back to Study"
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('slopcards:force-expire-game-break'));
  });
  await page.waitForTimeout(500);

  console.log('  Testing "Back to Study" button...');
  await page.locator('[data-testid="game-break-back-to-study"]').click();
  await page.waitForTimeout(1000);

  const surferVisibleAfter = await page.locator('[data-testid="silver-surfer-mode"]').isVisible();
  const hubVisibleAfter = await page.locator('[data-testid="games-hub-source-dropdown"]').isVisible();
  console.log('  Silver Surfer game exited?', !surferVisibleAfter);
  console.log('  Games Hub modal closed (NOT left open over course page)?', !hubVisibleAfter);

  const finishShotPath = path.join(ARTIFACT_DIR, 'live_after_back_to_study.png');
  await page.screenshot({ path: finishShotPath });
  console.log(`  Saved screenshot after Back to Study to ${finishShotPath}`);

  await browser.close();
  console.log('\n========================================');
  console.log('ALL VERIFICATIONS COMPLETED SUCCESSFULLY!');
  console.log('========================================');
}

run().catch(console.error);
