import { chromium } from 'playwright-core';
import fs from 'fs';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const LIVE_URL = 'https://recall.recall-flashcards.workers.dev';

async function verifyLiveGrazeSurvival() {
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
  await page.waitForTimeout(1000);

  const grazeReport = await page.evaluate(async () => {
    const eng = window.__roadsterEngine;
    if (!eng) return null;

    // Reset player to safe row 0, col 4
    eng.playerRow = 0;
    eng.playerCol = 4;
    eng.renderRow = 0;
    eng.renderCol = 4;
    eng.hopProgress = 1;
    eng.invulnerableTimer = 0;

    // Set up highway lane 1 with a car whose bumper overlaps tile 4's boundary (tile 4 spans [3.5, 4.5])
    // In engine collision check, player hitbox is [4.20, 4.80]
    // A coupe has width 1.15. If x = 4.70, raw left edge of obstacle is 4.70 (overlaps 4.80 by 0.10 units)
    // With OBSTACLE_FORGIVENESS_MARGIN = 0.12, trimmed obsLeft is 4.70 + 0.12 = 4.82 > 4.80 -> Player survives graze!
    const highwayLane = {
      index: 1,
      type: 'highway',
      speed: 0, // static so position is perfectly pinned at edge
      obstacles: [
        { x: 4.70, width: 1.15, kind: 'coupe', color: '#e11d48' },
      ],
      trees: [],
      warningTimer: 0,
      trainActive: false,
    };
    eng.lanes.set(1, highwayLane);

    // Hop into lane 1 directly at col 4
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', code: 'Space', bubbles: true }));

    // Wait for hop to complete and land on lane 1
    await new Promise((r) => setTimeout(r, 260));

    // Confirm player is on row 1, col 4 and check survival
    const landedRow = eng.playerRow;
    const landedCol = eng.playerCol;
    const aliveAfterLanding = eng.hp > 0;
    const gameStatus = document.querySelector('[data-testid="roadster-gameover-modal"]') || document.querySelector('[data-testid="roadster-revive-modal"]') ? 'dead' : 'alive';

    return {
      landedRow,
      landedCol,
      aliveAfterLanding,
      gameStatus,
      carX: 4.70,
      carWidth: 1.15,
      carOverlapIntoTileCols: 0.10,
      obstacleForgivenessMargin: 0.12,
      playerHitboxMargin: 0.20,
      totalEffectiveForgiveness: 0.32,
    };
  });

  console.log('Live Graze Survival Report:', JSON.stringify(grazeReport, null, 2));

  await browser.close();
}

verifyLiveGrazeSurvival();
