import { chromium } from 'playwright-core';

async function testSelectOption() {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  await page.goto('https://recall.recall-flashcards.workers.dev', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  await page.click('div:not(.hidden) > button:has-text("Games")');
  await page.waitForTimeout(1000);

  // Click the select
  await page.click('[data-testid="games-hub-source-select"]');
  await page.waitForTimeout(500);

  // Find options in listbox
  const optionButtons = await page.$$('[data-testid^="games-hub-option-"]');
  console.log('Options found:', optionButtons.length);

  // Click the second option (e.g., folder or deck)
  if (optionButtons[1]) {
    await optionButtons[1].click();
    console.log('Clicked option 1');
  }
  await page.waitForTimeout(500);

  let val = await page.$eval('[data-testid="games-hub-source-select"]', el => el.value);
  console.log('Select value after option click:', val);

  // Close Games Hub
  await page.click('button[aria-label="Close Games Hub"]');
  await page.waitForTimeout(500);

  // Reload page
  console.log('Reloading page...');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // Re-open Games Hub
  await page.click('div:not(.hidden) > button:has-text("Games")');
  await page.waitForTimeout(1000);

  val = await page.$eval('[data-testid="games-hub-source-select"]', el => el.value);
  console.log('Select value after reload:', val);

  await browser.close();
}

testSelectOption().catch(console.error);
