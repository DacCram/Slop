import { chromium } from 'playwright-core';

async function main() {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto('https://recall.recall-flashcards.workers.dev', { waitUntil: 'networkidle' });

  // Click Library button in sidebar
  const libraryBtn = page.locator('button[aria-label="Library"]').first();
  await libraryBtn.click();
  await page.waitForTimeout(1000);

  const libraryButtons = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('button')).map(b => ({
      text: b.innerText.trim().replace(/\n/g, ' '),
      ariaLabel: b.getAttribute('aria-label'),
      title: b.getAttribute('title'),
      className: b.className
    })).filter(b => b.text || b.ariaLabel || b.title);
  });

  console.log('Library buttons count:', libraryButtons.length);
  console.log('Sample library buttons:', JSON.stringify(libraryButtons.slice(25, 75), null, 2));

  await browser.close();
}

main().catch(console.error);
