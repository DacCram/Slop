import { chromium } from 'playwright-core';

async function testSelectMouse() {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: false // Let's test with headful or headless
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto('https://recall.recall-flashcards.workers.dev', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // How to open Games Hub?
  // Let's click the sidebar button or bottom nav button
  const gamesBtn = page.locator('button[title*="Games Hub"], button[aria-label="Games"]').first();
  console.log('Clicking games button...');
  await gamesBtn.click();
  await page.waitForTimeout(500);

  const sel = page.locator('#games-hub-source-select');
  const visible = await sel.isVisible();
  console.log('Select visible?', visible);

  if (visible) {
    const valBefore = await sel.evaluate(s => s.value);
    console.log('Val before:', valBefore);

    // Let's check options
    const options = await sel.evaluate(s => Array.from(s.options).map(o => ({ value: o.value, text: o.text })));
    console.log('Options:', options);

    // Now test mouse click on option or selectOption
    if (options.length > 1) {
      console.log('Testing selectOption...');
      await sel.selectOption(options[1].value);
      const valAfter = await sel.evaluate(s => s.value);
      console.log('Val after selectOption:', valAfter);
    }
  }

  await browser.close();
}

testSelectMouse().catch(console.error);
