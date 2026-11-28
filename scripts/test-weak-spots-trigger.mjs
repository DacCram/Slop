import { chromium } from 'playwright-core';

async function run() {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const page = await browser.newPage();
  await page.goto('https://recall.recall-flashcards.workers.dev/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // Click Review in sidebar
  const reviewBtn = page.locator('aside a[href*="review"], aside button:has-text("Review")').first();
  await reviewBtn.click();
  await page.waitForTimeout(1000);

  // Click "Again"
  const againBtn = page.locator('button:has-text("Again"), button[data-rating="1"], button[aria-label*="Again"]').first();
  if (await againBtn.count()) {
    console.log('Found Again button, clicking...');
    await againBtn.click();
    await page.waitForTimeout(1000);
  }

  // Go Home
  const homeBtn = page.locator('aside a[href*="home"], aside button:has-text("Home"), [aria-label="Home"]').first();
  await homeBtn.click();
  await page.waitForTimeout(1000);

  // Check Weak Spots widget
  const fixWeakSpotsBtn = page.locator('button:has-text("Fix Weak Spots"), [data-testid="weak-spots-nudge-action"]').first();
  const text = await fixWeakSpotsBtn.textContent();
  console.log('Weak spots button text after Again rating:', text);
  const mendSvg = fixWeakSpotsBtn.locator('svg.menu-icon-mend');
  console.log('Mend SVG count:', await mendSvg.count());

  await browser.close();
}
run();
