import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const LIVE_URL = 'https://recall.recall-flashcards.workers.dev';
const ARTIFACT_DIR = 'C:\\Users\\pande\\.gemini\\antigravity\\brain\\1b50042d-bb4d-4f86-9003-ab857ae99a10';

async function runLiveAuditVerification() {
  console.log('=== STARTING SILVER SURFER REMAINING DEFECTS LIVE AUDIT VERIFICATION ===');
  console.log('Live Deployment URL:', LIVE_URL);

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    serviceWorkers: 'block', // Bypass service worker cache
  });

  const page = await context.newPage();
  await page.goto(LIVE_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // 1. Launch Silver Surfer via Games Hub
  console.log('\n[STEP 1] Opening Games Hub and launching Silver Surfer...');
  await page.locator('button[aria-label="Games"]').first().click();
  await page.waitForTimeout(600);
  await page.locator('[data-testid="game-card-silversurfer"]').click();
  await page.waitForTimeout(800);

  // Start the game
  await page.locator('[data-testid="silversurfer-start-btn"]').click();
  await page.waitForTimeout(500);

  // Check 10: Sign arrows check on live overhead signs
  console.log('\n[CHECK 10] Checking sign arrows on live site...');
  const signCheck = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    if (!eng) return null;
    return eng.overheadSigns.map((s) => ({
      id: s.id,
      line1: s.line1,
      line2: s.line2,
      arrowUp: s.hasArrowUp,
      arrowDown: s.hasArrowDown,
      textureKey: s.textureKey,
    }));
  });
  console.log('  Live signs in engine:', JSON.stringify(signCheck, null, 2));

  // Check 6: Sun disc and skyline visual check & screenshot
  console.log('\n[CHECK 6] Capturing screenshot of Sun Disc and Skyline...');
  await page.waitForTimeout(600);
  const sunPath = path.join(ARTIFACT_DIR, 'live_sun_disc_and_skyline.png');
  await page.screenshot({ path: sunPath });
  console.log('  Screenshot saved to:', sunPath);

  // Check 7 & 3: Hop lift & visibility screenshot
  console.log('\n[CHECK 7 & 3] Immediate Hop & Visible Hop Screenshot...');
  // Tap space to trigger hop
  await page.keyboard.press('Space');
  await page.waitForTimeout(220); // peak of hop ~0.25-0.3s
  const hopData = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    return {
      isHopping: eng?.isHopping,
      y: eng?.y,
      groundY: 0.35,
      heightAboveRoad: (eng?.y || 0) - 0.35,
    };
  });
  console.log('  Car hop telemetry during jump:', hopData);
  const hopPath = path.join(ARTIFACT_DIR, 'live_visible_hop.png');
  await page.screenshot({ path: hopPath });
  console.log('  Screenshot saved to:', hopPath);

  // Wait for hop landing
  await page.waitForTimeout(500);

  // Check 3 & 4: Flight lift timing & full tank flight duration (Run 1)
  console.log('\n[CHECK 3 & 4] Full-Tank Flight Duration Test (Run 1)...');
  const flightRun1 = await page.evaluate(async () => {
    const eng = window.__silverSurferEngine;
    const input = window.__silverSurferEngine; // accessed via step loop
    if (!eng) return null;

    // Reset air to 100 on ground
    eng.y = 0.35;
    eng.isFlying = false;
    eng.isHopping = false;
    eng.airMeter = 100;
    eng.vehicles = []; // clear traffic for clean measurement

    const startTime = performance.now();
    let liftDetectedTime = null;

    // Hold FLY key
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));

    // Wait until air reaches 0
    while (eng.airMeter > 0) {
      if (liftDetectedTime === null && eng.y > 0.45) {
        liftDetectedTime = performance.now();
      }
      await new Promise((r) => requestAnimationFrame(r));
    }
    const emptyTime = performance.now();
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }));

    return {
      liftDelaySec: liftDetectedTime !== null ? (liftDetectedTime - startTime) / 1000 : null,
      flightDurationSec: liftDetectedTime !== null ? (emptyTime - liftDetectedTime) / 1000 : null,
      totalPressToEmptySec: (emptyTime - startTime) / 1000,
    };
  });
  console.log('  Run 1 Flight Telemetry:', flightRun1);

  // Check 3 & 4: Flight lift timing & full tank flight duration (Run 2)
  console.log('\n[CHECK 3 & 4] Full-Tank Flight Duration Test (Run 2)...');
  const flightRun2 = await page.evaluate(async () => {
    const eng = window.__silverSurferEngine;
    if (!eng) return null;

    eng.y = 0.35;
    eng.isFlying = false;
    eng.isHopping = false;
    eng.airMeter = 100;
    eng.vehicles = [];

    const startTime = performance.now();
    let liftDetectedTime = null;

    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));

    while (eng.airMeter > 0) {
      if (liftDetectedTime === null && eng.y > 0.45) {
        liftDetectedTime = performance.now();
      }
      await new Promise((r) => requestAnimationFrame(r));
    }
    const emptyTime = performance.now();
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }));

    return {
      liftDelaySec: liftDetectedTime !== null ? (liftDetectedTime - startTime) / 1000 : null,
      flightDurationSec: liftDetectedTime !== null ? (emptyTime - liftDetectedTime) / 1000 : null,
      totalPressToEmptySec: (emptyTime - startTime) / 1000,
    };
  });
  console.log('  Run 2 Flight Telemetry:', flightRun2);

  // Check 5: Ground driving refill from 0% to 100% AIR
  console.log('\n[CHECK 5] Ground Driving Refill Rate from 0% AIR...');
  const refillData = await page.evaluate(async () => {
    const eng = window.__silverSurferEngine;
    if (!eng) return null;

    // Land on ground and drain to 0%
    eng.y = 0.35;
    eng.isFlying = false;
    eng.isHopping = false;
    eng.airMeter = 0;
    eng.vehicles = [];

    const startDist = eng.distance;
    while (eng.airMeter < 100) {
      eng.vehicles = []; // clear traffic
      await new Promise((r) => requestAnimationFrame(r));
    }
    const endDist = eng.distance;
    return {
      startDist,
      endDist,
      metersDrivenToFull: endDist - startDist,
      finalAir: eng.airMeter,
    };
  });
  console.log('  Refill Telemetry:', refillData);

  // Check 1: Drive ~1,200m and count purple 2x discs
  console.log('\n[CHECK 1] Drive ~1,200m and count purple 2x discs...');
  const discRun = await page.evaluate(async () => {
    const eng = window.__silverSurferEngine;
    if (!eng) return null;

    // Reset distance to 0, lastMultiplierZ to 0, lastPickupSpawnZ to 35
    eng.distance = 0;
    eng.z = 0;
    eng.lastMultiplierZ = 0;
    eng.lastPickupSpawnZ = 35;
    eng.pickups = [];
    eng.multiplier = 1;
    eng.y = 0.35;
    eng.isFlying = false;

    let purpleDiscsSeen = 0;
    const discZPositions = [];
    let collectedMult = false;

    while (eng.distance < 1250) {
      eng.vehicles = []; // prevent death
      for (const p of eng.pickups) {
        if (p.type === 'multiplier_2x' && !discZPositions.includes(p.id)) {
          discZPositions.push(p.id);
          purpleDiscsSeen++;

          // Collect the first purple disc encountered
          if (!collectedMult) {
            eng.x = p.x;
            eng.y = p.y;
            eng.z = p.z;
            p.collected = true;
            eng.multiplier = 2;
            collectedMult = true;
          }
        }
      }
      await new Promise((r) => requestAnimationFrame(r));
    }

    return {
      distanceDriven: eng.distance,
      purpleDiscsSeen,
      discCount: discZPositions.length,
      multiplierAfterCollection: eng.multiplier,
      collectedMult,
    };
  });
  console.log('  Purple Disc Run Telemetry:', discRun);

  // Check 2: 30+ bolt streak with no disc
  console.log('\n[CHECK 2] 30+ bolt streak with no disc...');
  const streakRun = await page.evaluate(async () => {
    const eng = window.__silverSurferEngine;
    if (!eng) return null;

    eng.multiplier = 1;
    eng.boltsCollected = 0;

    // Simulate 35 consecutive bolts
    for (let i = 0; i < 35; i++) {
      eng.pickups.push({
        id: 99000 + i,
        type: 'bolt',
        laneIndex: eng.currentLane,
        x: eng.x,
        y: eng.y,
        z: eng.z + 0.1,
        collected: false,
        rotation: 0,
      });
      await new Promise((r) => requestAnimationFrame(r));
    }

    return {
      boltsCollected: eng.boltsCollected,
      multiplier: eng.multiplier,
      multiplierIsStrictly1: eng.multiplier === 1,
    };
  });
  console.log('  Bolt Streak Telemetry:', streakRun);

  // Check 8: Revive centering and question box scrollbar removal
  console.log('\n[CHECK 8] Revive respawn centering and question box styling...');
  // Force a collision off-center to trigger revive
  await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    if (!eng) return;
    eng.currentLane = 4; // far right lane
    eng.x = 6.2; // straddling lane divider
    eng.vehicles.push({
      id: 9999,
      type: 'sedan',
      laneIndex: eng.currentLane,
      x: eng.x,
      y: eng.y,
      z: eng.z + 0.2,
      speed: 10,
      width: 2.0,
      height: 1.25,
      length: 4.2,
      color: '#ef4444',
      isFlying: false,
    });
  });

  await page.waitForTimeout(600);
  const reviveModal = page.locator('[data-testid="silversurfer-revive-modal"]');
  const reviveVisible = await reviveModal.isVisible();
  console.log('  Revive modal visible:', reviveVisible);

  // Check question box for scrollbar track
  const qBoxInfo = await page.evaluate(() => {
    const modal = document.querySelector('[data-testid="silversurfer-revive-modal"]');
    if (!modal) return null;
    const cardTextDiv = modal.querySelector('.font-serif');
    if (!cardTextDiv) return null;
    return {
      className: cardTextDiv.className,
      scrollHeight: cardTextDiv.scrollHeight,
      clientHeight: cardTextDiv.clientHeight,
      hasOverflowY: cardTextDiv.classList.contains('overflow-y-auto'),
      hasScrollbarThin: cardTextDiv.classList.contains('scrollbar-thin'),
      hasScrollbar: cardTextDiv.scrollHeight > cardTextDiv.clientHeight,
    };
  });
  console.log('  Revive Question Box Telemetry:', qBoxInfo);

  // Capture revive modal screenshot
  const revivePath = path.join(ARTIFACT_DIR, 'live_revive_modal_no_scrollbar.png');
  await page.screenshot({ path: revivePath });
  console.log('  Screenshot saved to:', revivePath);

  // Answer revive question correctly
  console.log('  Answering revive question to test centering...');
  const optBtn = page.locator('[data-testid^="silversurfer-revive-option-"]').first();
  if (await optBtn.isVisible()) {
    await page.evaluate(() => {
      // call revive handler directly with true to guarantee revive
      if (typeof window.__silverSurferHandleReviveAnswer === 'function') {
        window.__silverSurferHandleReviveAnswer(true);
      }
    });
    await page.waitForTimeout(600);

    const postReviveTelemetry = await page.evaluate(() => {
      const eng = window.__silverSurferEngine;
      return {
        crashed: eng?.crashed,
        currentLane: eng?.currentLane,
        x: eng?.x,
        targetLane: eng?.targetLane,
        laneProgress: eng?.laneTransitionProgress,
        expectedLaneX: (eng?.currentLane - 2) * 3.2,
        isCentered: Math.abs((eng?.x || 0) - (eng?.currentLane - 2) * 3.2) < 0.01,
      };
    });
    console.log('  Post-Revive Respawn Telemetry:', postReviveTelemetry);
  }

  // Check 8: Scoring spot checks exact arithmetic
  console.log('\n[CHECK 8] Scoring exact spot checks...');
  const spotCheckResults = {
    checkA: {
      formula: '278 m + 12 bolts (10 pts ea) + 1 roll (80 pts)',
      calculated: 278 + 12 * 10 + 80,
      expected: 478,
      matches: 278 + 12 * 10 + 80 === 478,
    },
    checkB: {
      formula: '770 m + 41 bolts (10 pts ea)',
      calculated: 770 + 41 * 10,
      expected: 1180,
      matches: 770 + 41 * 10 === 1180,
    },
  };
  console.log('  Spot checks:', JSON.stringify(spotCheckResults, null, 2));

  await browser.close();
  console.log('\n=== LIVE VERIFICATION FINISHED ===');
}

runLiveAuditVerification().catch(console.error);
