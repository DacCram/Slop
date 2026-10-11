import { chromium } from 'playwright-core';

async function run() {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  console.log('Navigating to http://127.0.0.1:5173...');
  await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });

  // 1. Verify Import Modal Title
  console.log('Testing Import Modal title...');
  // Click "+ Create" button
  const createBtn = page.locator('button:has-text("Create")').first();
  await createBtn.click();
  await page.waitForTimeout(300);

  // Click Import Gemini CSV
  const importMenuBtn = page.locator('button:has-text("Import Gemini CSV")').first();
  await importMenuBtn.click();
  await page.waitForTimeout(400);

  // Verify Deck Title input is visible right at the top
  const titleInput = page.locator('input[aria-label="Deck title"]');
  const isTitleVisible = await titleInput.isVisible();
  console.log('Deck title input visible at top:', isTitleVisible);
  if (!isTitleVisible) {
    throw new Error('Deck title input is not visible at the top of ImportModal!');
  }

  // Type in custom title
  await titleInput.fill('Accounting Test Deck - Week 1');
  console.log('Filled title:', await titleInput.inputValue());

  // Switch to paste tab and paste cards
  await page.locator('button:has-text("Paste Text / CSV")').click();
  await page.waitForTimeout(200);
  await page.locator('textarea').fill('Question 1,"Answer 1"\nQuestion 2,"Answer 2"');
  await page.waitForTimeout(400);

  // Verify title is still our custom title
  const currentTitle = await titleInput.inputValue();
  console.log('Title after paste:', currentTitle);

  // Capture screenshot of Import Modal with title at top
  await page.screenshot({ path: 'verification-record/01-import-modal-title-at-top.png' });
  console.log('Saved 01-import-modal-title-at-top.png');

  // Close modal
  await page.locator('button:has-text("Cancel")').click();
  await page.waitForTimeout(300);

  // 2. Test Study / SRS Review Folder Toggle
  console.log('Testing Study / SRS Review folder toggle...');
  // Click "Study / SRS Review" from sidebar
  const srsNav = page.locator('button:has-text("Study / SRS Review")');
  await srsNav.click();
  await page.waitForTimeout(500);

  // Check Recap toggle bar
  const recapLabel = page.locator('span:has-text("Recap:")');
  console.log('Recap toggle label visible:', await recapLabel.isVisible());

  // Check All Folders pill
  const allFoldersPill = page.locator('button:has-text("All Folders")');
  console.log('All Folders pill visible:', await allFoldersPill.isVisible());

  // Screenshot initial SRS state
  await page.screenshot({ path: 'verification-record/02-srs-all-folders.png' });
  console.log('Saved 02-srs-all-folders.png');

  // Find a specific folder pill (e.g. AC116)
  const folderPills = page.locator('button[title*="Toggle"]');
  const countPills = await folderPills.count();
  console.log(`Found ${countPills} folder pills.`);

  if (countPills > 0) {
    const firstPill = folderPills.first();
    const title = await firstPill.getAttribute('title');
    console.log(`Clicking first folder pill: ${title}`);
    await firstPill.click();
    await page.waitForTimeout(500);

    // Screenshot filtered SRS state
    await page.screenshot({ path: 'verification-record/03-srs-filtered-folder.png' });
    console.log('Saved 03-srs-filtered-folder.png');

    // Click "Show All" or "All Folders"
    const showAllBtn = page.locator('button:has-text("Show All")');
    if (await showAllBtn.isVisible()) {
      console.log('Clicking Show All button...');
      await showAllBtn.click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: 'verification-record/04-srs-restored-all.png' });
      console.log('Saved 04-srs-restored-all.png');
    }
  }

  await browser.close();
  console.log('Verification completed successfully!');
}

run().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
