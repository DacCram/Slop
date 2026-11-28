import { chromium } from 'playwright-core';
import fs from 'fs';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const LIVE_URL = 'https://recall.recall-flashcards.workers.dev';

async function testHub() {
  console.log('Testing Games Hub select on live URL...');
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();

  await page.goto(`${LIVE_URL}/?v=${Date.now()}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);

  // Click games button
  const gamesBtn = page.locator('button[aria-label="Games"], button[aria-label="Games Hub"]').first();
  await gamesBtn.click();
  await page.waitForTimeout(1000);

  // Wait for games hub modal
  const select = page.locator('#games-hub-source-select');
  await select.waitFor({ state: 'visible', timeout: 5000 });
  console.log('Found games-hub-source-select!');

  const options = await select.evaluate((sel) => Array.from(sel.options).map(o => ({ value: o.value, text: o.text })));
  console.log('Options:', options);

  if (options.length > 1) {
    const target = options[1].value;
    console.log(`Selecting option with mouse: ${target} (${options[1].text})`);
    
    // Test mouse click on select and change
    await select.selectOption(target);
    await page.waitForTimeout(500);

    const valBeforeReload = await select.evaluate((sel) => sel.value);
    console.log('Value before reload:', valBeforeReload);

    // Reload
    console.log('Reloading page...');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(2000);

    // Reopen Games Hub
    await page.locator('button[aria-label="Games"], button[aria-label="Games Hub"]').first().click();
    await page.waitForTimeout(1000);

    const selectAfter = page.locator('#games-hub-source-select');
    await selectAfter.waitFor({ state: 'visible', timeout: 5000 });
    const valAfterReload = await selectAfter.evaluate((sel) => sel.value);
    console.log('Value after reload:', valAfterReload);

    console.log('Match?', valAfterReload === target ? 'YES! PERSISTED' : 'NO');
  } else {
    console.log('Only 1 option available (All Courses)');
  }

  await browser.close();
}

testHub().catch(console.error);
