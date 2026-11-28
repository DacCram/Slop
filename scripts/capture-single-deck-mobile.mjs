import { chromium } from 'playwright-core';
import path from 'path';

const ARTIFACTS_DIR = 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933';
const LIVE_URL = 'https://recall.recall-flashcards.workers.dev/';

async function run() {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });

  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  const page = await mobileContext.newPage();
  // Go directly to single deck review (e.g. deck 1 / ac116)
  await page.goto(`${LIVE_URL}#/review`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);

  const secBar = page.locator('div:has(button[data-testid*="review-filter-"])').first();
  if (await secBar.count()) {
    const barFitting = await secBar.evaluate((el) => {
      return {
        clientWidth: el.clientWidth,
        scrollWidth: el.scrollWidth,
        overflows: el.scrollWidth > el.clientWidth + 2,
      };
    });
    console.log('Single Deck ReviewMode bar fitting:', barFitting);
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'live_iphone12_single_deck_review.png') });
  }

  await browser.close();
}

run();
