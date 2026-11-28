import { chromium } from 'playwright-core';
import path from 'node:path';

const ARTIFACT_DIR = 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933';
const LIVE_URL = 'https://recall.recall-flashcards.workers.dev';
const CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

async function main() {
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  const page = await mobileContext.newPage();
  await page.goto(LIVE_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // Click on Review in bottom nav or sidebar to enter GlobalReviewMode
  const reviewBtn = page.locator('button[aria-label="Study Due Cards (20 due)"], nav[aria-label="Bottom Navigation"] button[aria-label*="Study"]').first();
  if (await reviewBtn.count()) {
    await reviewBtn.click();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'mobile_global_review_debug.png') });
    console.log('Captured mobile_global_review_debug.png');

    // Click show answer
    const showAns = page.locator('button:has-text("Show Answer")').first();
    if (await showAns.count()) {
      await showAns.click();
      await page.waitForTimeout(800);
      await page.screenshot({ path: path.join(ARTIFACT_DIR, 'mobile_global_review_flipped_debug.png') });
      console.log('Captured mobile_global_review_flipped_debug.png');
    }
  }

  await browser.close();
}

main().catch(console.error);
