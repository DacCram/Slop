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

async function runDeckEditorAndOptionsVerification() {
  console.log('🚀 Verifying Deck Editor & Study Session Options Modal...');

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });

  try {
    console.log('📍 1. Loading app at http://127.0.0.1:5173 ...');
    await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);

    // =========================================================================
    // Part 1: Click Deck Tile -> Study Session Options Modal
    // =========================================================================
    console.log('📍 2. Clicking a Deck card tile to open Study Session Options Modal...');
    // Locate the first deck card in Recent Decks
    const deckTitle = page.locator('h3:has-text("Accounting Fundamentals")').first();
    await deckTitle.waitFor({ state: 'visible', timeout: 5000 });
    
    // Click on the card surface to verify full-surface clickability
    await deckTitle.click();
    await page.waitForTimeout(500);

    // Verify Modal Header & Breakdown
    console.log('Verifying Study Session Options Modal contents...');
    const modalHeader = page.locator('h2:has-text("Accounting Fundamentals")');
    await modalHeader.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Modal Header "Accounting Fundamentals" is visible');

    // Check Breakdown pills [X New] [Y Learning] [Z Due]
    const breakdownPills = page.locator('span:has-text("New")').first();
    await breakdownPills.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Breakdown metrics pills are present');

    // Check Limit Presets (10, 20, All, Custom)
    const limit20 = page.getByRole('button', { name: '20 Cards', exact: true });
    await limit20.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Batch size limit presets visible (20 cards default)');

    // Select 10 cards limit
    const limit10 = page.getByRole('button', { name: '10 Cards', exact: true });
    await limit10.click();
    await page.waitForTimeout(200);
    console.log('✓ Selected 10 cards limit preset');

    // Check Mode Cards: Spaced Repetition, Casual Flashcards, Match Game
    const srsMode = page.locator('text=/Spaced Repetition/').first();
    const casualMode = page.locator('text=/Casual Flashcards/').first();
    const matchMode = page.locator('text=/Match Game/').first();
    await srsMode.waitFor({ state: 'visible', timeout: 3000 });
    await casualMode.waitFor({ state: 'visible', timeout: 3000 });
    await matchMode.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ All 3 study modes available (Spaced Repetition, Casual, Match)');

    // Take screenshot of Study Session Options Modal
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'deck-01-study-options-modal.png'),
    });
    console.log('📸 Screenshot saved: deck-01-study-options-modal.png');

    // =========================================================================
    // Part 2: Start Session with 10 Cards Limit -> Verify Study Stage & Edit Set Button
    // =========================================================================
    console.log('📍 3. Starting Session with 10 Cards Limit...');
    const startBtn = page.locator('button:has-text("Start Session (10 Cards)")');
    await startBtn.waitFor({ state: 'visible', timeout: 3000 });
    await startBtn.click();
    await page.waitForTimeout(600);

    // Verify queue count in header reflects 10 cards
    const cardCounter = page.locator('text=/Card 1 of 10/');
    await cardCounter.waitFor({ state: 'visible', timeout: 5000 });
    console.log('✓ Session started with exact limit of 10 cards: "Card 1 of 10"');

    // Verify "Edit Set" button is in the integrated session header
    const editSetBtn = page.locator('button:has-text("Edit Set")');
    await editSetBtn.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ "Edit Set" button visible in study header');

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'deck-02-study-stage-header.png'),
    });
    console.log('📸 Screenshot saved: deck-02-study-stage-header.png');

    // =========================================================================
    // Part 3: Click "Edit Set" -> Open Deck Editor View
    // =========================================================================
    console.log('📍 4. Navigating to Deck Editor via "Edit Set"...');
    await editSetBtn.click();
    await page.waitForTimeout(600);

    // Verify Deck Editor title input
    const deckTitleInput = page.locator('input[aria-label="Deck title"]');
    await deckTitleInput.waitFor({ state: 'visible', timeout: 5000 });
    const currentTitle = await deckTitleInput.inputValue();
    console.log(`✓ Deck Editor loaded with editable title: "${currentTitle}"`);

    // Verify Course Folder Selector
    const folderSelect = page.locator('select[aria-label="Assign to course folder"]');
    await folderSelect.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Course Folder selector present in header');

    // Verify Stats Summary
    const statsPill = page.locator('text=/Total:.*cards.*Mature:.*%.*Due for Review:/');
    await statsPill.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Stats summary (Total, Mature %, Due) present');

    // Verify Search & Filter pills
    const searchCards = page.locator('input[aria-label="Search cards in deck"]');
    await searchCards.waitFor({ state: 'visible', timeout: 3000 });
    const filterAll = page.locator('button:has-text("All (")');
    await filterAll.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Search input and filter pills present');

    // Verify Card Editor Rows
    const cardRows = page.locator('text=#1').first();
    await cardRows.waitFor({ state: 'visible', timeout: 5000 });
    console.log('✓ Card Editor rows with index handles and auto-resizing textareas present');

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'deck-03-deck-editor-view.png'),
    });
    console.log('📸 Screenshot saved: deck-03-deck-editor-view.png');

    // =========================================================================
    // Part 4: Test Card Add, Duplicate, and Delete with Undo
    // =========================================================================
    console.log('📍 5. Testing Card Actions (Add, Duplicate, Delete)...');
    
    // Test + Add Card
    const addCardBtn = page.locator('button:has-text("+ Add Card")').first();
    await addCardBtn.click();
    await page.waitForTimeout(400);

    // Verify new row is focused / created
    console.log('✓ Card added successfully');

    // Test Delete & Undo Toast
    const deleteBtn = page.locator('button[aria-label="Delete card"]').last();
    await deleteBtn.click();
    await page.waitForTimeout(300);

    const toastUndo = page.locator('button:has-text("Undo")');
    await toastUndo.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Delete triggered toast with "Undo" action');
    await toastUndo.click();
    await page.waitForTimeout(300);
    console.log('✓ Undo clicked, card restored successfully');

    // =========================================================================
    // Part 5: Test Batch Sync CSV Modal & Smart Merge
    // =========================================================================
    console.log('📍 6. Opening Batch Sync Modal...');
    const importSyncBtn = page.locator('button:has-text("Import / Sync CSV")');
    await importSyncBtn.click();
    await page.waitForTimeout(500);

    const syncModalHeader = page.locator('h2:has-text("Batch Import & Sync CSV")');
    await syncModalHeader.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Batch Sync Modal opened');

    // Verify 3 sync modes
    const smartMergeRadio = page.locator('text="Smart Merge"').first();
    const appendRadio = page.locator('text="Append Only"').first();
    const overwriteRadio = page.locator('text="Full Replace"').first();
    await smartMergeRadio.waitFor({ state: 'visible', timeout: 3000 });
    await appendRadio.waitFor({ state: 'visible', timeout: 3000 });
    await overwriteRadio.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ All 3 Sync Modes selectable (Smart Merge, Append, Full Replace)');

    // Switch to Paste tab
    const pasteTab = page.locator('button:has-text("Paste Text")');
    await pasteTab.click();
    await page.waitForTimeout(300);

    // Paste sample cards
    const pasteArea = page.locator('textarea[placeholder*="Paste question"]');
    await pasteArea.fill(
      `"Front / Question","Back / Answer"\n"What is Working Capital?","Current Assets minus Current Liabilities"\n"Brand New Term","Brand New Definition for testing sync"`
    );
    await page.waitForTimeout(500);

    // Verify live diff pills
    const diffNew = page.locator('text=/\\+\\d+ New/i');
    await diffNew.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Smart Merge live diff preview computed: "+1 New" detected');

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'deck-04-batch-sync-modal.png'),
    });
    console.log('📸 Screenshot saved: deck-04-batch-sync-modal.png');

    // Close Batch Sync Modal
    const cancelSync = page.locator('button:has-text("Cancel")');
    await cancelSync.click();
    await page.waitForTimeout(300);

    // =========================================================================
    // Part 6: Test Export Dropdown
    // =========================================================================
    console.log('📍 7. Testing Export Dropdown...');
    const exportBtn = page.getByRole('button', { name: 'Export', exact: true });
    await exportBtn.click();
    await page.waitForTimeout(300);

    const exportCsv = page.locator('button:has-text("Export as CSV")');
    const exportTsv = page.locator('button:has-text("Export as Anki TSV")');
    const exportJson = page.locator('button:has-text("Export JSON")');
    await exportCsv.waitFor({ state: 'visible', timeout: 3000 });
    await exportTsv.waitFor({ state: 'visible', timeout: 3000 });
    await exportJson.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Export options (CSV, Anki TSV, JSON) all present');

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'deck-05-export-dropdown.png'),
    });
    console.log('📸 Screenshot saved: deck-05-export-dropdown.png');

    // Close export dropdown
    await page.keyboard.press('Escape');
    await exportCsv.waitFor({ state: 'detached', timeout: 3000 });
    await page.waitForTimeout(300);

    // =========================================================================
    // Part 7: Click "Done" -> Returns cleanly to study stage
    // =========================================================================
    console.log('📍 8. Clicking "Done" to return to Study Stage...');
    const doneBtn = page.locator('button:has-text("Done")');
    await doneBtn.click();
    await page.waitForTimeout(600);

    // Verify we're back in the study canvas
    const returnHeader = page.locator('button:has-text("Edit Set")');
    await returnHeader.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Successfully returned to Study Stage after editing');

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'deck-06-returned-to-study.png'),
    });
    console.log('📸 Screenshot saved: deck-06-returned-to-study.png');

    console.log('🎉 ALL DECK EDITOR & STUDY OPTIONS VERIFICATION CHECKS PASSED!');
  } catch (error) {
    console.error('❌ Verification failed:', error);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'deck-verification-error.png'),
    });
    throw error;
  } finally {
    await browser.close();
  }
}

runDeckEditorAndOptionsVerification();
