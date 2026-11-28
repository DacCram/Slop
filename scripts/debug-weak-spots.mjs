import { chromium } from 'playwright-core';

async function run() {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const page = await browser.newPage();
  await page.goto('https://recall.recall-flashcards.workers.dev/', { waitUntil: 'networkidle' });
  const html = await page.evaluate(() => {
    const btn = document.querySelector('[data-testid="weak-spots-nudge-action"]') || Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes('Weak'));
    return btn ? btn.outerHTML : 'NOT_FOUND';
  });
  console.log('Fix Weak Spots button HTML:', html);
  await browser.close();
}
run();
