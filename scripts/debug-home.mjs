import { chromium } from 'playwright-core';

(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    serviceWorkers: 'block',
  });
  const page = await context.newPage();

  page.on('console', msg => console.log('PAGE LOG:', msg.text()));

  await page.goto('https://recall.recall-flashcards.workers.dev/#/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);

  const loc = page.locator('button[aria-label="Games"]').first();
  console.log('Clicking button...');
  await loc.click();
  await page.waitForTimeout(1000);

  const sel = await page.$('#games-hub-source-select');
  console.log('Found select?', Boolean(sel));
  if (sel) {
    console.log('Select options:', await sel.$$eval('option', opts => opts.map(o => o.text)));
  }

  await browser.close();
})();
