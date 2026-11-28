import { chromium } from 'playwright-core';

async function main() {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    serviceWorkers: 'block'
  });
  const page = await context.newPage();
  await page.goto(`https://recall.recall-flashcards.workers.dev/?v=${Date.now()}#study/all/silversurfer`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: 'live_start_v3.png' });

  const btn = await page.$('[data-testid="silversurfer-start-btn"]');
  if (btn) {
    await btn.click();
    console.log('Clicked start button');
  } else {
    console.log('Start button not found');
  }
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'live_gameplay_v3.png' });
  console.log('Saved live_gameplay_v3.png');

  await browser.close();
}

main().catch(console.error);
