import { chromium } from 'playwright-core';

async function run() {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true
  });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true
  });
  const page = await context.newPage();
  await page.goto('https://recall.recall-flashcards.workers.dev/', { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.setItem('recall.onboarding.completed', 'true');
    localStorage.setItem('recall.dailyGoal.dismissed', 'true');
  });
  await page.reload({ waitUntil: 'networkidle' });
  const libBtn = page.locator('nav[aria-label="Bottom Navigation"] button[aria-label="Library"]:visible');
  await libBtn.tap();
  await page.waitForTimeout(600);
  
  const ac116Btn = page.locator('button:has-text("AC116"):visible').first();
  await ac116Btn.scrollIntoViewIfNeeded();
  await ac116Btn.click();
  await page.waitForTimeout(400);
  console.log('Successfully clicked AC116 on mobile!');
  await browser.close();
}
run();
