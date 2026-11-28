import { chromium } from 'playwright-core';

async function main() {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  await page.goto('https://recall.recall-flashcards.workers.dev', { waitUntil: 'networkidle' });
  await page.locator('nav[aria-label="Bottom Navigation"] button[aria-label*="Study"]').first().click();
  await page.waitForTimeout(1000);
  await page.locator('button:has-text("Show Answer")').first().click();
  await page.waitForTimeout(800);

  const info = await page.evaluate(() => {
    const card = document.querySelector('[data-swipeable-card="true"]')?.getBoundingClientRect();
    const stage = document.querySelector('.study-stage-aurora')?.getBoundingClientRect();
    const allButtons = Array.from(document.querySelectorAll('button')).map(b => ({
      text: b.innerText.replace(/\n/g, ' '),
      rect: b.getBoundingClientRect()
    })).filter(b => b.rect.y > 600);
    return {
      viewport: { w: window.innerWidth, h: window.innerHeight },
      stage,
      card,
      bottomButtons: allButtons
    };
  });

  console.log(JSON.stringify(info, null, 2));
  await browser.close();
}

main().catch(console.error);
