import { chromium } from 'playwright-core';

async function checkButtons() {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto('https://recall.recall-flashcards.workers.dev', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  const btns = await page.evaluate(() => Array.from(document.querySelectorAll('button, a')).map(b => ({
    tag: b.tagName,
    text: b.textContent?.trim(),
    aria: b.getAttribute('aria-label'),
    testId: b.getAttribute('data-testid')
  })));
  console.log('Buttons/links count:', btns.length);
  const gamesBtns = btns.filter(b => (b.text && b.text.includes('Game')) || (b.aria && b.aria.includes('Game')));
  console.log('Games buttons:', gamesBtns);
  await browser.close();
}

checkButtons().catch(console.error);
