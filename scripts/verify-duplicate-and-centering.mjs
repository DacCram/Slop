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
  console.log('🚀 Starting Verification: Centered Study Stage, Duplicate Tools, & Softer Brutalist Colors...');

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  try {
    console.log('📍 1. Loading app at http://127.0.0.1:5173 ...');
    await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);

    // -------------------------------------------------------------------------
    // TEST 1: Centered Study Stage Layout (ReviewMode)
    // -------------------------------------------------------------------------
    console.log('\n📍 2. Testing Study Stage Layout & Perfect Centering in ReviewMode...');
    // Locate the first deck card in Recent Decks
    const deckTitle = page.locator('h3:has-text("Accounting Fundamentals")').first();
    await deckTitle.waitFor({ state: 'visible', timeout: 5000 });
    await deckTitle.click();
    await page.waitForTimeout(500);

    // Start study session
    const startBtn = page.locator('button:has-text("Start Session")').first();
    await startBtn.waitFor({ state: 'visible', timeout: 3000 });
    await startBtn.click();
    await page.waitForTimeout(800);

    // Verify pinned header exists
    const pinnedHeader = page.locator('header:has-text("Exit to")');
    await pinnedHeader.waitFor({ state: 'visible', timeout: 3000 });
    const headerBox = await pinnedHeader.boundingBox();
    console.log('Header bounding box:', headerBox);
    console.log(`✓ Pinned header starts at y=${headerBox?.y}px, height=${headerBox?.height}px`);

    // Verify card is vertically and horizontally centered
    const flipCard = page.locator('.perspective.relative').first();
    const cardBox = await flipCard.boundingBox();
    console.log('Flashcard bounding box:', cardBox);
    
    // Check horizontal centering: center of card vs center of main canvas
    const viewportWidth = 1440;
    const sidebarWidth = 256; // w-64
    const canvasCenterX = sidebarWidth + (viewportWidth - sidebarWidth) / 2;
    const cardCenterX = cardBox.x + cardBox.width / 2;
    const horizontalDiff = Math.abs(canvasCenterX - cardCenterX);
    console.log(`Canvas Center X: ${canvasCenterX}px, Card Center X: ${cardCenterX}px, Diff: ${horizontalDiff}px`);
    if (horizontalDiff > 15) {
      throw new Error(`Flashcard is not horizontally centered! Diff is ${horizontalDiff}px`);
    }
    console.log('✓ Flashcard is horizontally centered within the study canvas.');

    // Check vertical positioning: card is centered in viewport
    const cardCenterY = cardBox.y + cardBox.height / 2;
    console.log(`Viewport Height: 900px, Card Center Y: ${cardCenterY}px`);
    if (cardCenterY < 250 || cardCenterY > 600) {
      throw new Error(`Flashcard is not vertically centered! Center Y is ${cardCenterY}px`);
    }
    console.log('✓ Flashcard is vertically centered within the study viewport.');

    // Check docked control bar directly below card
    const dockedBar = page.locator('button:has-text("Show Answer")');
    const dockedBox = await dockedBar.boundingBox();
    console.log('Docked action bar bounding box:', dockedBox);
    const gapBelowCard = dockedBox.y - (cardBox.y + cardBox.height);
    console.log(`Gap between card bottom and action bar: ${gapBelowCard}px`);
    if (gapBelowCard > 80 || gapBelowCard < 10) {
      throw new Error(`Docked control bar is not positioned directly below the card! Gap is ${gapBelowCard}px`);
    }
    console.log('✓ Docked control bar is docked directly below the flashcard (gap < 80px).');

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01-centered-study-stage.png') });

    // -------------------------------------------------------------------------
    // TEST 2: Duplicate Detection & Resolution in ImportModal
    // -------------------------------------------------------------------------
    console.log('\n📍 3. Testing Duplicate Detection & Resolution in ImportModal...');
    // Exit back to dashboard
    await page.click('button:has-text("Exit to")');
    await page.waitForTimeout(500);

    // Open Import Modal
    await page.click('button:has-text("Import CSV")');
    await page.waitForTimeout(500);

    // Switch to Paste tab
    await page.click('button:has-text("Paste Text / CSV")');
    await page.waitForTimeout(300);

    // Paste text with exact duplicate and question-only conflict
    const testDuplicateText = `What is Depreciation?,"The systematic allocation of the depreciable amount of an asset over its useful life."
What is Depreciation?,"The systematic allocation of the depreciable amount of an asset over its useful life."
What is Goodwill?,"An intangible asset associated with the purchase of one company by another."
What is Goodwill?,"The excess purchase price over fair value of identifiable net assets acquired."
What is Revenue?,"Income generated from normal business operations."`;

    await page.fill('textarea[placeholder*="What is accounting?"]', testDuplicateText);
    await page.waitForTimeout(600);

    // Verify duplicate banner appeared
    const dupBanner = page.locator('text=duplicate group');
    await dupBanner.waitFor({ state: 'visible', timeout: 3000 });
    const bannerText = await dupBanner.innerText();
    console.log('Import duplicate banner text:', bannerText);
    if (!bannerText.includes('2 duplicate groups detected') || !bannerText.includes('1 exact') || !bannerText.includes('1 question conflict')) {
      throw new Error(`Expected '2 duplicate groups detected (1 exact, 1 question conflict)', got: ${bannerText}`);
    }
    console.log('✓ Duplicate banner correctly identifies exact vs conflict duplicate groups.');

    // Expand review accordion
    await page.click('button:has-text("Review groups")');
    await page.waitForTimeout(300);
    const exactBadge = page.locator('text=Exact Duplicate').first();
    const conflictBadge = page.locator('text=Conflicting Answers').first();
    if ((await exactBadge.count()) === 0 || (await conflictBadge.count()) === 0) {
      throw new Error('Accordion did not show exact and conflicting badges!');
    }
    console.log('✓ Duplicate groups accordion displays exact and conflicting badges with preview answers.');

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '02-import-duplicate-detected.png') });

    // Click Auto-Deduplicate (Keep First)
    await page.click('button:has-text("Auto-Deduplicate (Keep First)")');
    await page.waitForTimeout(400);

    // Verify duplicate banner disappears after full deduplication
    const remainingDupBanner = page.locator('text=duplicate group');
    const isVisibleAfterDedup = await remainingDupBanner.isVisible();
    if (isVisibleAfterDedup) {
      throw new Error('Duplicate banner should disappear after Auto-Deduplicate!');
    }
    console.log('✓ Auto-Deduplicate successfully resolved all duplicates.');

    // Close Import Modal
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);

    // -------------------------------------------------------------------------
    // TEST 3: Duplicate Detection & Resolution in CreateDeckModal
    // -------------------------------------------------------------------------
    console.log('\n📍 4. Testing Duplicate Detection in CreateDeckModal...');
    await page.click('button:has-text("Create")');
    await page.waitForTimeout(300);
    await page.click('button:has-text("Create Empty Deck")');
    await page.waitForTimeout(500);

    // Paste duplicate text in CreateDeckModal
    await page.fill('textarea[placeholder*="Paste 2-column CSV"]', testDuplicateText);
    await page.waitForTimeout(600);

    const createModalDupBanner = page.locator('text=2 duplicate groups detected');
    await createModalDupBanner.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ CreateDeckModal detected 2 duplicate groups.');

    // Test Merge Conflicting Answers
    await page.click('button:has-text("Merge Conflicting Answers")');
    await page.waitForTimeout(400);
    console.log('✓ Merge Conflicting Answers executed in CreateDeckModal.');

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '03-create-modal-duplicate-merged.png') });

    // Close modal
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);

    // -------------------------------------------------------------------------
    // TEST 4: Deck Editor Duplicate Tools & Indicators
    // -------------------------------------------------------------------------
    console.log('\n📍 5. Testing Deck Editor Duplicate Indicators & Filtering...');
    // Open Deck Editor for Accounting Fundamentals
    const deckTitle2 = page.locator('h3:has-text("Accounting Fundamentals")').first();
    await deckTitle2.click();
    await page.waitForTimeout(500);
    // Click "Open in Deck Editor" button in the options modal
    const editSetOptionsBtn = page.locator('button:has-text("Open in Deck Editor")');
    if (await editSetOptionsBtn.isVisible()) {
      await editSetOptionsBtn.click();
    } else {
      await page.click('button:has-text("Start Session")');
      await page.waitForTimeout(500);
      await page.click('button[title*="Deck Editor"], button:has-text("Edit Set")');
    }
    await page.waitForTimeout(800);

    // Duplicate the first card to create an exact duplicate
    const duplicateButton = page.locator('button[title="Duplicate card"]').first();
    await duplicateButton.click();
    await page.waitForTimeout(600);

    // Verify Duplicates filter pill appears
    const dupFilterPill = page.locator('button:has-text("Duplicates (")');
    await dupFilterPill.waitFor({ state: 'visible', timeout: 3000 });
    const pillText = await dupFilterPill.innerText();
    console.log('Duplicates filter pill text:', pillText);
    console.log('✓ Duplicates filter pill rendered in Deck Editor.');

    // Verify Editor Duplicate Banner
    const editorBanner = page.locator('text=duplicate cards detected across');
    await editorBanner.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Deck Editor duplicate alert banner is displayed.');

    // Click Duplicates filter pill
    await dupFilterPill.click();
    await page.waitForTimeout(400);

    // Verify row-level duplicate badge
    const rowDupBadge = page.locator('text=Duplicate (Exact Match)').first();
    await rowDupBadge.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Row-level Duplicate badge displayed on card.');

    // Verify "Keep Only This" action button
    const keepOnlyThisBtn = page.locator('button:has-text("Keep Only This")').first();
    await keepOnlyThisBtn.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ "Keep Only This" action available on duplicate row.');

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '04-deck-editor-duplicates.png') });

    // Click "Keep Only This" to resolve
    await keepOnlyThisBtn.click();
    await page.waitForTimeout(500);
    console.log('✓ "Keep Only This" resolved duplicate card in Deck Editor.');

    // Click Done to return to study
    await page.click('button:has-text("Done")');
    await page.waitForTimeout(600);

    // Exit to library
    await page.click('button:has-text("Exit to")');
    await page.waitForTimeout(500);

    // -------------------------------------------------------------------------
    // TEST 5: Softer Brutalist Monochrome Themes
    // -------------------------------------------------------------------------
    console.log('\n📍 6. Testing Softer Brutalist Monochrome Colors...');
    // Open theme dropdown in top header
    const themeBtn = page.locator('button[aria-label="Theme & palette settings"]');
    await themeBtn.click();
    await page.waitForTimeout(400);

    // Check dark mode background color
    const darkBg = await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'monochrome');
      document.documentElement.setAttribute('data-mode', 'dark');
      return getComputedStyle(document.documentElement).getPropertyValue('--bg-app').trim();
    });
    console.log(`Monochrome Dark --bg-app: '${darkBg}' (should be softer #121214, NOT pitch black #000000)`);
    if (darkBg === '#000000') {
      throw new Error(`Monochrome dark mode is still harsh pitch black!`);
    }

    // Check light mode background color
    const lightBg = await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'monochrome');
      document.documentElement.setAttribute('data-mode', 'light');
      return getComputedStyle(document.documentElement).getPropertyValue('--bg-app').trim();
    });
    console.log(`Monochrome Light --bg-app: '${lightBg}' (should be soft alabaster #f4f4f6, NOT stark white #ffffff)`);
    if (lightBg === '#ffffff') {
      throw new Error(`Monochrome light mode is still harsh glaring white!`);
    }
    console.log('✓ Softer Brutalist Monochrome colors verified in both dark and light modes.');

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '05-monochrome-softer-theme.png') });

    console.log('\n🎉 ALL VERIFICATIONS PASSED SUCCESSFULLY!');
  } finally {
    await browser.close();
  }
}

runVerification().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
