import { chromium } from 'playwright-core';
import fs from 'fs';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const LIVE_URL = 'https://recall.recall-flashcards.workers.dev';

async function measureExactHop() {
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

  const measurement = await page.evaluate(async () => {
    const eng = window.__roadsterEngine;
    if (!eng) return null;

    return new Promise((resolve) => {
      let startTime = 0;
      let frameCount = 0;
      const history = [];

      function checkLoop() {
        const now = performance.now();
        if (startTime > 0) {
          frameCount++;
          history.push({
            t: now - startTime,
            progress: eng.hopProgress,
            hopZ: eng.hopZ,
          });
        }

        if (startTime > 0 && eng.hopProgress >= 1) {
          resolve({
            durationMs: now - startTime,
            frameCount,
            peakZ: Math.max(...history.map((h) => h.hopZ)),
            history,
          });
          return;
        }

        requestAnimationFrame(checkLoop);
      }

      requestAnimationFrame(checkLoop);

      // Trigger space
      setTimeout(() => {
        startTime = performance.now();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
        window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', code: 'Space', bubbles: true }));
      }, 50);
    });
  });

  console.log('Single Hop rAF Measurement:', {
    durationSec: Number((measurement.durationMs / 1000).toFixed(3)),
    durationMs: Math.round(measurement.durationMs),
    frames: measurement.frameCount,
    peakElevationPx: Number(measurement.peakZ.toFixed(1)),
  });

  await browser.close();
}

measureExactHop();
