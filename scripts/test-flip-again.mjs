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

  // Flip the card by pressing Space or clicking the flip card
  await page.keyboard.press('Space');
  await page.waitForTimeout(400);

  // Now the rating buttons are visible! Click "Again"
  const againBtn = page.locator('button:has-text("Again"), button[data-rating="1"]').first();
  console.log('Again button count after flip:', await againBtn.count());
  if (await againBtn.count()) {
    await againBtn.click();
    await page.waitForTimeout(600);
  }

  // Go Home
  const homeBtn = page.locator('aside a[href*="home"], aside button:has-text("Home"), [aria-label="Home"]').first();
  await homeBtn.click();
  await page.waitForTimeout(1000);

  // Check Weak Spots widget
  const fixWeakSpotsBtn = page.locator('button:has-text("Fix Weak Spots"), [data-testid="weak-spots-nudge-action"]').first();
  console.log('Button text on home:', await fixWeakSpotsBtn.textContent());
  const mendSvg = fixWeakSpotsBtn.locator('svg.menu-icon-mend');
  console.log('Mend SVG count:', await mendSvg.count());

  await browser.close();
}
run();
