import { chromium } from 'playwright-core';

async function testBlockSW() {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    serviceWorkers: 'block'
  });
  const page = await context.newPage();
  await page.goto('https://recall.recall-flashcards.workers.dev', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  const btn1 = page.locator('button[aria-label="Games"]').first();
  await btn1.click();
  await page.waitForTimeout(1000);

  const dd = page.locator('[data-testid="games-hub-source-dropdown"]');
  console.log('dd count with serviceWorkers blocked:', await dd.count());
  console.log('dd isVisible:', await dd.isVisible());
  if (await dd.count() > 0) {
    console.log('dd text:', await dd.textContent());
  }

  await browser.close();
}

testBlockSW().catch(console.error);
