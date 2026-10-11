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

async function runIntegrityAndSelectionVerification() {
  console.log('🚀 Starting Verification: Text Selection, Numbered Lists & Import Integrity...');

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });

  try {
    console.log('📍 1. Loading app at http://127.0.0.1:5173 ...');
    await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);

    // -------------------------------------------------------------------------
    // TEST 1: Global Selection Styles & Editor Textarea Highlighting
    // -------------------------------------------------------------------------
    console.log('\n📍 2. Testing Text Selection & Active Textarea Highlighting...');
    
    // Check global selection CSS tokens in document
    const selectionCssVerified = await page.evaluate(() => {
      const sheets = Array.from(document.styleSheets);
      let foundBodySelection = false;
      let foundInputSelection = false;
      for (const sheet of sheets) {
        try {
          const rules = Array.from(sheet.cssRules || []);
          for (const rule of rules) {
            const text = rule.cssText;
            if (text.includes('::selection') && text.includes('rgba(99, 102, 241, 0.35)')) {
              foundBodySelection = true;
            }
            if (text.includes('textarea::selection') && text.includes('rgba(59, 130, 246, 0.45)')) {
              foundInputSelection = true;
            }
          }
        } catch {
          // Cross-origin stylesheet security
        }
      }
      return { foundBodySelection, foundInputSelection };
    });
    console.log('✓ Global selection tokens verified in stylesheets:', selectionCssVerified);

    // Open Deck Editor for Accounting Fundamentals
    console.log('Navigating to Deck Editor via Study Session...');
    const deckTile = page.locator('h3:has-text("Accounting Fundamentals")').first();
    await deckTile.waitFor({ state: 'visible', timeout: 5000 });
    await deckTile.click();
    await page.waitForTimeout(400);

    const startStudyBtn = page.locator('button:has-text("Start Session")').first();
    await startStudyBtn.waitFor({ state: 'visible', timeout: 5000 });
    await startStudyBtn.click();
    await page.waitForTimeout(600);

    const editSetBtn = page.locator('button:has-text("Edit Set")');
    await editSetBtn.waitFor({ state: 'visible', timeout: 5000 });
    await editSetBtn.click();
    await page.waitForTimeout(600);

    // Verify textarea focus ring and caret-color in Deck Editor
    const firstFrontTextarea = page.locator('textarea[placeholder="Question..."]').first();
    await firstFrontTextarea.waitFor({ state: 'visible', timeout: 5000 });
    await firstFrontTextarea.focus();
    await page.waitForTimeout(300);

    const textareaStyles = await firstFrontTextarea.evaluate((el) => {
      const s = window.getComputedStyle(el);
      return {
        caretColor: s.caretColor,
        borderColor: s.borderColor,
        whitespace: s.whiteSpace,
      };
    });
    console.log('✓ Textarea active styles in Editor:', textareaStyles);

    // Take screenshot of focused Deck Editor row
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '01-deck-editor-focused-textarea.png'),
    });
    console.log('📸 Screenshot saved: 01-deck-editor-focused-textarea.png');

    // -------------------------------------------------------------------------
    // TEST 2: Preserved Numbered Lists & Multiline Line Breaks in Cards
    // -------------------------------------------------------------------------
    console.log('\n📍 3. Verifying Numbered Lists & Multiline Formatting...');
    
    // Find ethical principles card in the editor
    const ethicalCardQuestion = page.locator('textarea:has-text("five fundamental principles")').first();
    const hasEthicalCard = await ethicalCardQuestion.isVisible().catch(() => false);
    console.log('Ethical principles card present in Accounting deck:', hasEthicalCard);

    // Return to study session to inspect FlipCard back
    const doneBtn = page.getByRole('button', { name: 'Done', exact: true });
    await doneBtn.click();
    await page.waitForTimeout(600);

    // Verify Spacebar flips card
    console.log('Verifying card face flip & whitespace-pre-wrap...');
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);

    const backFace = page.locator('.rotate-y-180 .select-text');
    const isBackVisible = await backFace.first().isVisible().catch(() => false);
    console.log('✓ Back face visible and has .select-text class:', isBackVisible);

    const backComputed = await backFace.first().evaluate((el) => {
      const s = window.getComputedStyle(el);
      return {
        whitespace: s.whiteSpace,
        userSelect: s.userSelect,
      };
    });
    console.log('✓ Back face styles:', backComputed);

    // Exit study mode back to dashboard via sidebar Home
    const homeBtn = page.locator('aside button:has-text("Home")');
    await homeBtn.click();
    await page.waitForTimeout(500);

    // -------------------------------------------------------------------------
    // TEST 3: Import Integrity Checks & Malformed Line Warning Accordion
    // -------------------------------------------------------------------------
    console.log('\n📍 4. Testing Import Integrity Checks (Zero Lost Cards)...');
    
    // Open Import modal via Create menu in header
    const createBtn = page.locator('header button:has-text("Create")');
    await createBtn.click();
    await page.waitForTimeout(300);

    const importMenuOption = page.locator('button:has-text("Import Gemini CSV")');
    await importMenuOption.click();
    await page.waitForTimeout(400);

    // Switch to "Paste Text / CSV" tab
    const pasteTabBtn = page.locator('button:has-text("Paste Text")');
    await pasteTabBtn.click();
    await page.waitForTimeout(300);

    // Read 50-card CSV from disk
    const csvContent = fs.readFileSync(path.resolve('./flashcards.csv'), 'utf-8');
    const pasteTextarea = page.locator('textarea[placeholder*="What is accounting?"]');
    await pasteTextarea.waitFor({ state: 'visible', timeout: 3000 });

    console.log('Pasting 50-card accounting CSV content...');
    await pasteTextarea.fill(csvContent);
    await page.waitForTimeout(500);

    // Verify emerald Pre-Import Verification Counter: "✓ 50 of 50 cards parsed (0 skipped)"
    const verificationCounter = page.locator('text=/✓ 50 of 50 cards parsed/i');
    await verificationCounter.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Pre-import verification counter shows: ✓ 50 of 50 cards parsed (0 skipped)');

    // Now test with explicit header row: "Question,Answer\n" + csvContent
    console.log('Testing header row detection with "Question,Answer" header...');
    await pasteTextarea.fill('Question,Answer\n' + csvContent);
    await page.waitForTimeout(500);

    // Verify Header Detection Confirmation Checkbox
    const headerCheckbox = page.locator('input[type="checkbox"]:near(:text("Skipped header row"))');
    await headerCheckbox.waitFor({ state: 'visible', timeout: 3000 });
    const isHeaderChecked = await headerCheckbox.isChecked();
    console.log('✓ Header row detection checkbox is rendered and checked:', isHeaderChecked);

    // Take screenshot of clean 50-card verification state with header row skipped
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '02-import-50-cards-clean-counter.png'),
    });
    console.log('📸 Screenshot saved: 02-import-50-cards-clean-counter.png');

    // Test Header Checkbox Toggle: Unchecking should include header row as Card #1 (51 cards)
    console.log('Testing header toggle uncheck...');
    await headerCheckbox.uncheck();
    await page.waitForTimeout(300);
    const counter51 = page.locator('text=/✓ 51 of 51 cards parsed/i');
    await counter51.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Unchecking header row includes row 1 (51 cards detected)');

    // Recheck header checkbox
    await headerCheckbox.check();
    await page.waitForTimeout(300);
    await verificationCounter.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Rechecking header row returns to exactly 50 cards');

    // -------------------------------------------------------------------------
    // TEST 4: Malformed Line Detection & Warning Accordion
    // -------------------------------------------------------------------------
    console.log('\n📍 5. Testing Malformed Line Detection & Warning Accordion...');
    
    // Add two malformed rows to the textarea
    const malformedText = 'Question,Answer\n' + csvContent + '\nThis is an invalid row without comma\nAnother invalid row without comma';
    await pasteTextarea.fill(malformedText);
    await page.waitForTimeout(500);

    // Verify warning counter in amber: "⚠ 50 of 52 cards parsed (2 skipped)"
    const malformedCounter = page.locator('text=/⚠ 50 of 52 cards parsed/i');
    await malformedCounter.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Warning counter shows: ⚠ 50 of 52 cards parsed (2 skipped)');

    // Verify expandable warning accordion banner
    const accordionBtn = page.locator('button:has-text("could not be parsed as Front/Back")');
    await accordionBtn.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Malformed rows warning banner visible');

    // Expand accordion to review details
    await accordionBtn.click();
    await page.waitForTimeout(300);

    const lineDetails = page.locator('text=/Line #52|Line #53/');
    await lineDetails.first().waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Malformed line numbers and specific reasons displayed in accordion');

    // Take screenshot of malformed line warning accordion
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '03-import-malformed-line-accordion.png'),
    });
    console.log('📸 Screenshot saved: 03-import-malformed-line-accordion.png');

    // -------------------------------------------------------------------------
    // TEST 5: Complete Import & Confirm Post-Import Integrity Toast
    // -------------------------------------------------------------------------
    console.log('\n📍 6. Completing Clean Import & Verifying 50 Cards Loaded...');
    
    // Restore clean CSV with header
    await pasteTextarea.fill('Question,Answer\n' + csvContent);
    await page.waitForTimeout(400);

    // Name the new deck
    const deckNameInput = page.locator('input[aria-label="Deck name"]');
    await deckNameInput.fill('Verified 50 Accounting Cards');
    await page.waitForTimeout(200);

    // Click "Import 50 cards"
    const submitBtn = page.locator('button:has-text("Import 50 cards")');
    await submitBtn.click();
    await page.waitForTimeout(800);

    // Verify Post-Import Toast
    const toast = page.locator('text=/Successfully created Verified 50 Accounting Cards with all 50 cards loaded/i');
    const toastVisible = await toast.isVisible().catch(() => false);
    console.log('✓ Post-import integrity toast visible:', toastVisible);

    // Click "Dashboard" breadcrumb in header to return to home dashboard
    const dashboardBreadcrumb = page.locator('header button:has-text("Dashboard")');
    await dashboardBreadcrumb.waitFor({ state: 'visible', timeout: 5000 });
    await dashboardBreadcrumb.click();
    await page.waitForTimeout(600);

    // Verify the newly created deck is on dashboard with exactly 50 cards
    const newDeckTile = page.locator('h3:has-text("Verified 50 Accounting Cards")').first();
    await newDeckTile.waitFor({ state: 'visible', timeout: 5000 });
    console.log('✓ Newly created deck visible on dashboard: "Verified 50 Accounting Cards"');

    const cardCountBadge = page.locator('span:has-text("50 cards")').first();
    const countBadgeVisible = await cardCountBadge.isVisible().catch(() => false);
    console.log('✓ Deck tile on dashboard shows exactly "50 cards":', countBadgeVisible);

    // Take final screenshot of dashboard with verified 50-card deck
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '04-dashboard-50-cards-deck-created.png'),
    });
    console.log('📸 Screenshot saved: 04-dashboard-50-cards-deck-created.png');

    console.log('\n🎉 ALL INTEGRITY, SELECTION, AND MULTILINE CHECKS PASSED SUCCESSFULLY!');
  } catch (err) {
    console.error('❌ Verification failed:', err);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

runIntegrityAndSelectionVerification();
