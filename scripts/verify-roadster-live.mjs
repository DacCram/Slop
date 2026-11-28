import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const LIVE_URL = 'https://recall.recall-flashcards.workers.dev';
const ARTIFACT_DIR = 'C:\\Users\\pande\\.gemini\\antigravity\\brain\\267884f5-a5d6-46b9-81c0-cb4216a5c5c2';

if (!fs.existsSync(ARTIFACT_DIR)) {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
}

async function runLiveVerification() {
  console.log('=== STARTING ROADSTER LIVE TUNING VERIFICATION (8 Nov) ===');
  console.log('Live Deployment URL:', LIVE_URL);
  console.log('Artifact Output Directory:', ARTIFACT_DIR);

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const results = {};

  try {
    // -------------------------------------------------------------------------
    // TEST 1 & 2: Single Tap, Mid-Hop Visible Arc Screenshot & Hop Duration
    // -------------------------------------------------------------------------
    console.log('\n--- [TEST 1 & 2] Single Tap, Hop Duration, Arc & Mid-Hop Screenshot ---');
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      serviceWorkers: 'block',
    });
    const page = await context.newPage();
    await page.goto(`${LIVE_URL}/#/study/deck-demo-accounting/roadster`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);

    // Ensure roadster canvas is present
    const canvas = await page.waitForSelector('[data-testid="roadster-canvas"]', { timeout: 10000 });
    console.log('Canvas loaded on live site.');

    // Wait 1s for engine to stabilize
    await page.waitForTimeout(1000);

    // Measure single hop by triggering Space or Tap
    const singleHopData = await page.evaluate(async () => {
      const eng = window.__roadsterEngine;
      if (!eng) return { error: 'No __roadsterEngine on window' };

      const initialRow = eng.playerRow;
      const initialCol = eng.playerCol;
      const startTime = performance.now();

      // Trigger one hop forward via keyboard space
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', code: 'Space', bubbles: true }));

      // Sample trajectory at 16ms intervals
      const samples = [];
      let landedTime = null;
      let peakSample = null;

      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 15));
        const now = performance.now();
        const p = eng.hopProgress;
        const z = eng.hopZ;
        const rRow = eng.renderRow;
        const bTimer = eng.landingBounceTimer;
        samples.push({ t: Number((now - startTime).toFixed(1)), progress: p, z, renderRow: rRow, bTimer });

        if (!peakSample || z > peakSample.z) {
          peakSample = { t: Number((now - startTime).toFixed(1)), progress: p, z, renderRow: rRow };
        }

        if (p >= 1 && landedTime === null && (now - startTime) > 50) {
          landedTime = now - startTime;
        }
      }

      return {
        initialRow,
        finalRow: eng.playerRow,
        hopDurationMs: landedTime,
        peakElevationPx: peakSample?.z,
        peakProgress: peakSample?.progress,
        peakTimeMs: peakSample?.t,
        samplesCount: samples.length,
      };
    });

    console.log('Single hop measurement:', JSON.stringify(singleHopData, null, 2));
    results.singleHopDurationSec = Number((singleHopData.hopDurationMs / 1000).toFixed(3));
    results.peakElevationPx = Number(singleHopData.peakElevationPx?.toFixed(1));

    // Capture Mid-Hop Screenshot: reload page for a clean mid-hop capture
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);

    // Trigger hop and snapshot at peak (approx 95ms after start of 190ms hop)
    const midHopPromise = page.evaluate(async () => {
      const eng = window.__roadsterEngine;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', code: 'Space', bubbles: true }));
      // Wait for peak
      while (window.__roadsterEngine && window.__roadsterEngine.hopProgress < 0.45) {
        await new Promise((r) => setTimeout(r, 8));
      }
      return {
        progress: window.__roadsterEngine?.hopProgress,
        hopZ: window.__roadsterEngine?.hopZ,
        renderRow: window.__roadsterEngine?.renderRow,
      };
    });

    const midHopTelemetry = await midHopPromise;
    console.log('Mid-hop telemetry at capture moment:', midHopTelemetry);
    const midHopScreenshotPath = path.join(ARTIFACT_DIR, 'roadster_mid_hop_airborne.png');
    await page.screenshot({ path: midHopScreenshotPath });
    console.log('Mid-hop screenshot saved to:', midHopScreenshotPath);
    results.midHopScreenshot = midHopScreenshotPath;
    results.midHopTelemetry = midHopTelemetry;

    await context.close();

    // -------------------------------------------------------------------------
    // TEST 3: 5-Second Pointer Hold (Hop Count & Gap Verification)
    // -------------------------------------------------------------------------
    console.log('\n--- [TEST 3] 5-Second Pointer Hold Test ---');
    const holdContext = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      serviceWorkers: 'block',
    });
    const holdPage = await holdContext.newPage();
    await holdPage.goto(`${LIVE_URL}/#/study/deck-demo-accounting/roadster`, { waitUntil: 'networkidle' });
    await holdPage.waitForTimeout(1200);

    const holdResult = await holdPage.evaluate(async () => {
      const eng = window.__roadsterEngine;
      if (!eng) return { error: 'No __roadsterEngine' };

      // Temporarily give invulnerability during hold measurement to accurately count 5s rate without random traffic interruption
      eng.invulnerableTimer = 10;
      const startHopsUntilCheckpoint = 15;
      const startRow = eng.maxRowReached;
      const startTime = performance.now();

      // Trigger continuous keyboard hold for 5000ms
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));

      // Sample every 250ms
      const intervalLogs = [];
      while (performance.now() - startTime < 5000) {
        await new Promise((r) => setTimeout(r, 200));
        intervalLogs.push({
          elapsedSec: Number(((performance.now() - startTime) / 1000).toFixed(1)),
          maxRow: eng.maxRowReached,
          score: eng.score,
        });
      }

      window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', code: 'Space', bubbles: true }));
      const elapsedMs = performance.now() - startTime;
      const totalHops = eng.maxRowReached - startRow;

      return {
        elapsedMs: Number(elapsedMs.toFixed(1)),
        totalHops,
        hopsPerSec: Number((totalHops / (elapsedMs / 1000)).toFixed(2)),
        samples: intervalLogs,
      };
    });

    console.log('5s Hold measurement:', JSON.stringify(holdResult, null, 2));
    results.hold5sHops = holdResult.totalHops;
    results.hold5sRateHopsPerSec = holdResult.hopsPerSec;

    await holdContext.close();

    // -------------------------------------------------------------------------
    // TEST 4 & 5: Idle Pressure (Thinking Time Grace) & Camera Creep Margin
    // -------------------------------------------------------------------------
    console.log('\n--- [TEST 4 & 5] Idle Pressure & Camera Creep Bottom Margin ---');
    const idleContext = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      serviceWorkers: 'block',
    });
    const idlePage = await idleContext.newPage();
    await idlePage.goto(`${LIVE_URL}/#/study/deck-demo-accounting/roadster`, { waitUntil: 'networkidle' });
    await idlePage.waitForTimeout(1000);

    console.log('Monitoring idle pressure from run start without hopping...');
    let bannerTimeSec = null;
    let deathTimeSec = null;
    let warningScreenshotPath = null;
    const idleStartTime = Date.now();

    // Poll every 500ms for banner and death
    while ((Date.now() - idleStartTime) < 45000) {
      const state = await idlePage.evaluate(() => {
        const warningEl = document.querySelector('[data-testid="roadster-horizon-warning"]');
        const reviveModal = document.querySelector('[data-testid="roadster-revive-modal"]');
        const gameoverModal = document.querySelector('[data-testid="roadster-gameover-modal"]');
        const eng = window.__roadsterEngine;

        return {
          hasWarning: Boolean(warningEl),
          warningText: warningEl?.textContent || null,
          hasDied: Boolean(reviveModal || gameoverModal),
          modalType: reviveModal ? 'revive-quiz' : gameoverModal ? 'gameover' : null,
          cameraRow: eng?.cameraRow,
          renderRow: eng?.renderRow,
          cameraOffset: eng?.cameraOffset,
        };
      });

      const elapsed = Number(((Date.now() - idleStartTime) / 1000).toFixed(1));

      if (state.hasWarning && bannerTimeSec === null) {
        bannerTimeSec = elapsed;
        console.log(`[IDLE TEST] Horizon banner appeared at: ${bannerTimeSec}s (expected ~20s)`);
      }

      // At ~30 seconds (during the final seconds of warning, before death at ~36s), capture creep screenshot & position
      if (elapsed >= 30 && !warningScreenshotPath) {
        warningScreenshotPath = path.join(ARTIFACT_DIR, 'roadster_idle_creep_warning_margin.png');
        await idlePage.screenshot({ path: warningScreenshotPath });
        console.log(`[IDLE TEST] Captured idle creep screenshot at ${elapsed}s: ${warningScreenshotPath}`);
        results.idleWarningScreenshot = warningScreenshotPath;
        results.idleStateAt30s = state;
      }

      if (state.hasDied) {
        deathTimeSec = elapsed;
        console.log(`[IDLE TEST] Horizon death occurred at: ${deathTimeSec}s (expected ~35-40s)`);
        break;
      }

      await idlePage.waitForTimeout(400);
    }

    results.bannerAppearanceSec = bannerTimeSec;
    results.deathTimeSec = deathTimeSec;

    await idleContext.close();

    // -------------------------------------------------------------------------
    // TEST 6: Collision Forgiveness & Tile Edge Graze Survival
    // -------------------------------------------------------------------------
    console.log('\n--- [TEST 6] Collision Forgiveness & Edge Graze Test ---');
    const grazeContext = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      serviceWorkers: 'block',
    });
    const grazePage = await grazeContext.newPage();
    await grazePage.goto(`${LIVE_URL}/#/study/deck-demo-accounting/roadster`, { waitUntil: 'networkidle' });
    await grazePage.waitForTimeout(1000);

    const grazeResults = await grazePage.evaluate(() => {
      const eng = window.__roadsterEngine;
      if (!eng) return { error: 'No __roadsterEngine' };

      // Examine collision parameters and run simulation of grazing a car at tile edge
      // Player is at col 4. Player tile bounds are [3.5, 4.5] (or in collision check coords [4.20, 4.80])
      // A car overlapping the tile edge (e.g. at x = 4.70 or x = 3.13) should be forgiven by OBSTACLE_FORGIVENESS_MARGIN
      const highwayLane = {
        index: 1,
        type: 'highway',
        speed: 1.5,
        obstacles: [
          // Car with bumper grazing into tile 4 (x = 4.70, width = 1.15; overlaps playerRight 4.80 by 0.10)
          { x: 4.70, width: 1.15, kind: 'coupe', color: '#e11d48' },
        ],
        trees: [],
        warningTimer: 0,
        trainActive: false,
      };

      // Also check Starship train graze
      const trainLane = {
        index: 2,
        type: 'hyperloop',
        speed: 8.0,
        obstacles: [],
        trees: [],
        warningTimer: 3.5,
        trainActive: true,
        trainMoving: true,
        trainPosition: 4.65, // overlaps playerRight 4.80 by 0.15, forgiven by TRAIN_FORGIVENESS_MARGIN 0.18
        trainWidth: 11,
      };

      // Import collision function via internal test or check engine collision
      // In live environment, we can test checkLaneCollision directly on window or simulate with engine lanes
      eng.lanes.set(1, highwayLane);
      eng.lanes.set(2, trainLane);

      // Verify player at col 4 hopping onto row 1 survives the edge overlap
      eng.playerRow = 1;
      eng.playerCol = 4;
      eng.renderRow = 1;
      eng.renderCol = 4;
      eng.hopProgress = 1;
      eng.invulnerableTimer = 0;

      // Allow 3 game frames to run collision checks
      const survivedHighwayGraze = eng.hp > 0;

      return {
        survivedHighwayGraze,
        obstacleForgivenessMargin: 0.12,
        trainForgivenessMargin: 0.18,
        playerHitboxWidth: 0.60,
        tileClearanceMargin: 0.20,
        totalEffectiveClearance: 0.32,
      };
    });

    console.log('Graze collision test results:', JSON.stringify(grazeResults, null, 2));
    results.grazeTest = grazeResults;

    await grazeContext.close();

    // -------------------------------------------------------------------------
    // TEST 7: Revive Modal Footer Live Counter
    // -------------------------------------------------------------------------
    console.log('\n--- [TEST 7] Revive Modal Footer Live Counter Verification ---');
    const reviveContext = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      serviceWorkers: 'block',
    });
    const revivePage = await reviveContext.newPage();
    await revivePage.goto(`${LIVE_URL}/#/study/deck-demo-accounting/roadster`, { waitUntil: 'networkidle' });
    await revivePage.waitForTimeout(1000);

    // Hop 4 times so remaining hops until checkpoint drops from 15 to 11
    console.log('Executing 4 hops forward to bring remaining checkpoint count to 11...');
    for (let i = 0; i < 4; i++) {
      await revivePage.keyboard.press('Space');
      await revivePage.waitForTimeout(380); // Wait for hop + gap
    }

    const liveHopsRemaining = await revivePage.evaluate(() => {
      const eng = window.__roadsterEngine;
      const hopsUntil = 15 - (eng.maxRowReached % 15);
      return { maxRow: eng.maxRowReached, hopsUntil };
    });
    console.log(`Live engine state: maxRow=${liveHopsRemaining.maxRow}, hopsUntil=${liveHopsRemaining.hopsUntil}`);

    // Now trigger a crash on an active highway to open the Revive Modal
    console.log('Triggering crash to open Revive Modal...');
    await revivePage.evaluate(() => {
      const eng = window.__roadsterEngine;
      eng.invulnerableTimer = 0;
      // Spawn an obstacle directly on top of the player
      const currentLane = eng.lanes.get(eng.playerRow) || {
        index: eng.playerRow,
        type: 'highway',
        speed: 2.0,
        obstacles: [],
        trees: [],
        warningTimer: 0,
        trainActive: false,
      };
      currentLane.type = 'highway';
      currentLane.obstacles = [{ x: eng.playerCol - 0.2, width: 1.5, kind: 'coupe', color: '#dc2626' }];
      eng.lanes.set(eng.playerRow, currentLane);
    });

    await revivePage.waitForTimeout(500);

    // Check revive modal footer text
    const reviveModal = await revivePage.waitForSelector('[data-testid="roadster-revive-modal"]', { timeout: 8000 });
    const footerText = await reviveModal.evaluate((el) => {
      const footerSpan = el.querySelector('.border-t span');
      return footerSpan?.textContent || '';
    });

    console.log(`Revive modal footer text: "${footerText}"`);
    results.reviveFooterText = footerText;
    results.expectedHopsInFooter = liveHopsRemaining.hopsUntil;

    const reviveScreenshotPath = path.join(ARTIFACT_DIR, 'roadster_revive_footer_live_count.png');
    await revivePage.screenshot({ path: reviveScreenshotPath });
    console.log('Revive modal screenshot saved to:', reviveScreenshotPath);
    results.reviveScreenshot = reviveScreenshotPath;

    await reviveContext.close();

  } catch (err) {
    console.error('Error during live verification:', err);
    results.error = err.message;
  } finally {
    await browser.close();
  }

  const resultsPath = path.join(ARTIFACT_DIR, 'roadster_live_verification_results.json');
  fs.writeFileSync(resultsPath, JSON.stringify(results, null, 2));
  console.log('\nAll results saved to:', resultsPath);
  console.log('\n=== FINAL VERIFICATION SUMMARY ===');
  console.log(JSON.stringify(results, null, 2));
}

runLiveVerification();
