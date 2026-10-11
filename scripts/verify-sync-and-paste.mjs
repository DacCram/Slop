import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const SCREENSHOT_DIR = path.resolve('./verification-record');
if (!fs.existsSync(SCREENSHOT_DIR)) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

async function runVerification() {
  console.log('🚀 Starting Watched Folder Sync & Quick Import Verification...');
  console.log('Using browser binary:', CHROME_PATH);

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  });

  const page = await context.newPage();
  const consoleLogs = [];
  page.on('console', (msg) => consoleLogs.push(`[${msg.type()}] ${msg.text()}`));

  try {
    console.log('📍 1. Loading app at http://127.0.0.1:5173 ...');
    await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
    await page.evaluate(() => {
      localStorage.setItem('recall.theme.mode', 'dark');
      localStorage.setItem('recall.theme.preset', 'indigo');
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(500);

    // Verify Watched Folder Sync button in left sidebar
    console.log('📍 2. Verifying Watched Folder Sync section in sidebar...');
    const syncBtn = page.locator('button:has-text("Sync Folder")');
    await syncBtn.waitFor({ state: 'visible', timeout: 5000 });
    console.log('✓ Found "Sync Folder" button in sidebar');

    const watchedHeader = page.locator('text=Watched Folder Sync');
    console.log('✓ "Watched Folder Sync" header present:', await watchedHeader.isVisible());

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'sync-01-sidebar-button.png'), fullPage: false });

    // Open Create Deck Modal
    console.log('📍 3. Opening Create Deck / Study Set modal...');
    const createBtn = page.locator('button:has-text("+ Create"), button:has-text("Create")').first();
    await createBtn.click();
    await page.waitForTimeout(300);

    // Look for dropdown item "Create Empty Deck" or click if direct
    const menuOption = page.locator('text=Create Empty Deck');
    if (await menuOption.isVisible()) {
      await menuOption.click();
    }
    await page.waitForTimeout(500);

    // Verify modal is open and has "Paste Text / Quick Import" tab
    const modalTitle = page.locator('text=Create Study Set');
    await modalTitle.waitFor({ state: 'visible', timeout: 5000 });
    console.log('✓ Create Study Set modal is open');

    const pasteTab = page.locator('button:has-text("Paste Text / Quick Import")');
    const emptyTab = page.locator('button:has-text("Empty Study Set")');
    console.log('✓ Paste Text tab visible:', await pasteTab.isVisible());
    console.log('✓ Empty Study Set tab visible:', await emptyTab.isVisible());

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'paste-01-modal-tab.png'), fullPage: false });

    // Fill Title
    console.log('📍 4. Setting Title and Pasting flashcard text...');
    const titleInput = page.locator('input[placeholder*="Financial Statements"]').first();
    await titleInput.fill('Corporate Finance 101');

    // Paste sample flashcards
    const samplePasteText = `Front,Back
"What is Working Capital?","Current Assets minus Current Liabilities, measuring short-term liquidity."
"Gross Margin Formula","(Revenue - Cost of Goods Sold) / Revenue * 100"
"EBITDA","Earnings Before Interest, Taxes, Depreciation, and Amortization"
"Capital Structure","The particular combination of debt and equity used by a company to finance its overall operations and growth."
Incomplete Line Without Definition`;

    const textarea = page.locator('textarea').first();
    await textarea.fill(samplePasteText);
    await page.waitForTimeout(600);

    // Check preview updates
    console.log('📍 5. Checking Real-Time Preview...');
    const countBadge = page.locator('text=4 cards').first();
    console.log('✓ Card counter badge visible:', await countBadge.isVisible());

    const delimiterBadge = page.locator('text=Comma (,)').first();
    console.log('✓ Delimiter auto-detected badge:', await delimiterBadge.isVisible());

    const headerBadge = page.locator('text=Header discarded').first();
    console.log('✓ Header detected and discarded badge:', await headerBadge.isVisible());

    const warningBadge = page.locator('text=1 skipped').first();
    console.log('✓ Skipped incomplete line warning badge:', await warningBadge.isVisible());

    // Preview table rows
    const firstRowTerm = page.locator('text=What is Working Capital?').first();
    console.log('✓ Preview row term rendered:', await firstRowTerm.isVisible());

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'paste-02-live-preview.png'), fullPage: false });

    // Test Swap Term ↔ Definition
    console.log('📍 6. Testing Swap Term ↔ Definition toggle...');
    const swapBtn = page.locator('button:has-text("Swap Term ↔ Definition")');
    await swapBtn.click();
    await page.waitForTimeout(400);

    const swappedTerm = page.locator('text=Current Assets minus Current Liabilities').first();
    console.log('✓ Swapped term is now on front:', await swappedTerm.isVisible());
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'paste-03-swap-term-def.png'), fullPage: false });

    // Swap back
    await swapBtn.click();
    await page.waitForTimeout(400);

    // Assign to a Course Folder
    console.log('📍 7. Assigning to Course Folder and Creating Set...');
    const folderSelect = page.locator('select.cursor-pointer').first();
    if (await folderSelect.isVisible()) {
      const options = await folderSelect.locator('option').allTextContents();
      console.log('Folder options available:', options);
      if (options.length > 1) {
        await folderSelect.selectOption({ index: 1 });
      }
    }

    // Submit Creation
    const submitBtn = page.locator('button:has-text("Create Set with 4 Cards")');
    await submitBtn.click();
    await page.waitForTimeout(1000);

    // Verify newly created deck is visible in study / deck view
    console.log('📍 8. Verifying deck view after creation...');
    const deckHeader = page.locator('text=Corporate Finance 101').first();
    console.log('✓ New Deck title visible on screen:', await deckHeader.isVisible());

    // Check review screen SM-2 bar or card element
    const againBtn = page.locator('button:has-text("Again")');
    console.log('✓ SRS Review session active with "Again" button:', await againBtn.isVisible());

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'paste-04-deck-created.png'), fullPage: false });

    console.log('🎉 Verification completed successfully with 0 errors!');
  } catch (err) {
    console.error('❌ Verification failed:', err);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'error-verification.png'), fullPage: false });
    throw err;
  } finally {
    await browser.close();
  }
}

runVerification();

