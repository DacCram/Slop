import { chromium } from 'playwright-core';

async function run() {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });
  const page = await browser.newPage();
  await page.goto('https://recall.recall-flashcards.workers.dev/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);

  const html = await page.content();
  console.log('Page Title:', await page.title());
  
  const buttons = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('button')).map(b => ({
      text: b.textContent?.trim().slice(0, 30),
      ariaLabel: b.getAttribute('aria-label'),
      title: b.getAttribute('title'),
      className: b.className.slice(0, 50)
    }));
  });

  console.log('Buttons count:', buttons.length);
  console.log('Sample buttons:', buttons.slice(0, 15));

  await page.screenshot({ path: 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933/live_home_snapshot.png' });
  await browser.close();
}
run();
