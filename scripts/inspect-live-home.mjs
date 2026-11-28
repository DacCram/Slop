import { chromium } from 'playwright-core';

const LIVE_URL = 'https://recall.recall-flashcards.workers.dev';
const CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

async function main() {
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(LIVE_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  const url = page.url();
  console.log('Current URL:', url);

  const buttons = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('button')).map(b => ({
      text: b.textContent?.trim().slice(0, 30),
      aria: b.getAttribute('aria-label'),
      testid: b.getAttribute('data-testid'),
      visible: b.offsetParent !== null
    })).filter(b => b.visible);
  });
  console.log('Visible buttons:', buttons);

  await browser.close();
}

main().catch(console.error);
