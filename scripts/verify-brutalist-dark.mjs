import { chromium } from 'playwright-core';

async function run() {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });

  // Set theme to Brutalist Dark
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'monochrome');
    document.documentElement.setAttribute('data-mode', 'dark');
    document.documentElement.classList.add('dark');
    localStorage.setItem('recall.theme.preset', 'monochrome');
    localStorage.setItem('recall.theme.mode', 'dark');
  });

  await page.reload({ waitUntil: 'networkidle' });

  // 1. Open Import Modal in Brutalist Dark
  const createBtn = page.locator('button:has-text("Create")').first();
  await createBtn.click();
  await page.waitForTimeout(200);

  const importMenuBtn = page.locator('button:has-text("Import Gemini CSV")').first();
  await importMenuBtn.click();
  await page.waitForTimeout(400);

  await page.screenshot({ path: 'verification-record/05-brutalist-dark-import-title.png' });
  console.log('Saved 05-brutalist-dark-import-title.png');

  await page.locator('button:has-text("Cancel")').click();
  await page.waitForTimeout(300);

  // 2. Open Study / SRS Review in Brutalist Dark
  const srsNav = page.locator('button:has-text("Study / SRS Review")');
  await srsNav.click();
  await page.waitForTimeout(500);

  await page.screenshot({ path: 'verification-record/06-brutalist-dark-srs-all-folders.png' });
  console.log('Saved 06-brutalist-dark-srs-all-folders.png');

  const folderPills = page.locator('button[title*="Toggle"]');
  if (await folderPills.count() > 0) {
    await folderPills.first().click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: 'verification-record/07-brutalist-dark-srs-filtered.png' });
    console.log('Saved 07-brutalist-dark-srs-filtered.png');
  }

  await browser.close();
  console.log('Brutalist test completed successfully!');
}

run().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
