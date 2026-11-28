import { chromium } from 'playwright-core';

async function main() {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto('https://recall.recall-flashcards.workers.dev', { waitUntil: 'networkidle' });
  
  const data = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('button, a')).map(b => ({
      tag: b.tagName,
      text: b.innerText.trim().replace(/\n/g, ' '),
      ariaLabel: b.getAttribute('aria-label'),
      title: b.getAttribute('title'),
      className: b.className
    })).filter(b => b.text || b.ariaLabel || b.title);
  });
  
  console.log(JSON.stringify(data, null, 2));
  await browser.close();
}

main().catch(console.error);
