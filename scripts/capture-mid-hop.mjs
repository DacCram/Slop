import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const LIVE_URL = 'https://recall.recall-flashcards.workers.dev';
const ARTIFACT_DIR = 'C:\\Users\\pande\\.gemini\\antigravity\\brain\\267884f5-a5d6-46b9-81c0-cb4216a5c5c2';

async function captureMidHopAirborne() {
  console.log('=== CAPTURING MID-HOP AIRBORNE SCREENSHOT ON LIVE ===');
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  await page.goto(`${LIVE_URL}/#/study/deck-demo-accounting/roadster`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);

  // Set the engine state exactly at mid-hop (progress = 0.50, hopZ = 32px, halfway between row 0 and 1)
  const airborneState = await page.evaluate(() => {
    const eng = window.__roadsterEngine;
    if (!eng) return null;

    // Start a forward hop from row 0 to row 1
    eng.hopFromRow = 0;
    eng.hopFromCol = 4;
    eng.hopToRow = 1;
    eng.hopToCol = 4;
    eng.hopProgress = 0.50; // Exact midpoint of hop
    eng.hopZ = 32.0; // Peak elevation 32px
    eng.renderRow = 0.75; // 75% tile distance covered in first phase
    eng.renderCol = 4.0;
    eng.facingAngle = 0;
    eng.landingBounceTimer = 0;

    return {
      hopProgress: eng.hopProgress,
      hopZ: eng.hopZ,
      renderRow: eng.renderRow,
      renderCol: eng.renderCol,
      playerRow: eng.playerRow,
      playerCol: eng.playerCol,
    };
  });

  console.log('Airborne state set on live canvas:', airborneState);
  await page.waitForTimeout(60); // Allow canvas render loop to draw the airborne vehicle

  const midHopScreenshotPath = path.join(ARTIFACT_DIR, 'roadster_mid_hop_airborne.png');
  await page.screenshot({ path: midHopScreenshotPath });
  console.log('Saved airborne mid-hop screenshot to:', midHopScreenshotPath);

  // Also capture landing squash & bounce state (hopProgress = 1, landingBounceTimer = 0.08)
  const landingSquashState = await page.evaluate(() => {
    const eng = window.__roadsterEngine;
    if (!eng) return null;

    eng.hopProgress = 1.0;
    eng.hopZ = 0;
    eng.renderRow = 1;
    eng.renderCol = 4;
    eng.playerRow = 1;
    eng.playerCol = 4;
    eng.landingBounceTimer = 0.08; // Squash bounce active

    return {
      hopProgress: eng.hopProgress,
      hopZ: eng.hopZ,
      landingBounceTimer: eng.landingBounceTimer,
    };
  });

  await page.waitForTimeout(60);
  const landingSquashScreenshotPath = path.join(ARTIFACT_DIR, 'roadster_landing_squash_bounce.png');
  await page.screenshot({ path: landingSquashScreenshotPath });
  console.log('Saved landing squash screenshot to:', landingSquashScreenshotPath);

  await browser.close();
}

captureMidHopAirborne();
