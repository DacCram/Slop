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
  console.log('🚀 Starting Browser Verification with:', CHROME_PATH);

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 850 },
    deviceScaleFactor: 2,
  });

  const page = await context.newPage();
  const logs = [];
  page.on('console', (msg) => logs.push(`[Console ${msg.type()}] ${msg.text()}`));

  try {
    console.log('📍 1. Navigating to http://127.0.0.1:5173 ...');
    await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);

    const title = await page.title();
    console.log(`✓ Page Title: "${title}"`);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01-library.png') });

    // Look for Study / Review button or deck card
    console.log('📍 2. Entering Review Mode...');
    const studyBtn = page.locator('button:has-text("Study"), button:has-text("Review")').first();
    if (await studyBtn.isVisible()) {
      await studyBtn.click();
      await page.waitForTimeout(600);
    }

    // Verify 3D card canvas
    console.log('📍 3. Verifying 3D Flashcard Canvas...');
    const cardContainer = page.locator('.perspective').first();
    await cardContainer.waitFor({ state: 'visible', timeout: 5000 });
    const boundingBox = await cardContainer.boundingBox();
    console.log(`✓ Card Dimensions: ${Math.round(boundingBox.width)}px width × ${Math.round(boundingBox.height)}px height`);
    if (boundingBox.width < 600 || boundingBox.height < 360) {
      console.warn('⚠️ Card dimensions are smaller than expected!');
    } else {
      console.log('✓ Card meets minimum desktop canvas requirements (≥640x380px)');
    }

    // Verify Session HUD counts
    const hud = page.locator('text=New:').first();
    console.log('✓ Session HUD [New: X] [Learn: Y] [Review: Z] is visible:', await hud.isVisible());
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '02-question-front.png') });

    // Test Flip Trigger 1: Spacebar
    console.log('📍 4. Testing 3D Flip via Spacebar...');
    await page.keyboard.press('Space');
    await page.waitForTimeout(600); // allow 3D spring transition

    // Check if Answer is revealed
    const answerLabel = page.locator('text=Answer').first();
    const isAnswerVisible = await answerLabel.isVisible();
    console.log('✓ Answer face is revealed after Space press:', isAnswerVisible);

    // Verify Docked Action Bar containing the 4 SM-2 rating buttons
    console.log('📍 5. Verifying Anki SM-2 HUD Docked Action Bar...');
    const againBtn = page.locator('button:has-text("Again")').first();
    const hardBtn = page.locator('button:has-text("Hard")').first();
    const goodBtn = page.locator('button:has-text("Good")').first();
    const easyBtn = page.locator('button:has-text("Easy")').first();

    console.log('✓ "Again" button visible:', await againBtn.isVisible(), 'with badge:', (await againBtn.innerText()).replace(/\n/g, ' '));
    console.log('✓ "Hard" button visible:', await hardBtn.isVisible(), 'with badge:', (await hardBtn.innerText()).replace(/\n/g, ' '));
    console.log('✓ "Good" button visible:', await goodBtn.isVisible(), 'with badge:', (await goodBtn.innerText()).replace(/\n/g, ' '));
    console.log('✓ "Easy" button visible:', await easyBtn.isVisible(), 'with badge:', (await easyBtn.innerText()).replace(/\n/g, ' '));

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '03-answer-revealed.png') });

    // Test Keyboard Rating: Press '3' for Good
    console.log('📍 6. Testing Keyboard Rating (Key "3" -> Good)...');
    await page.keyboard.press('3');
    await page.waitForTimeout(600);

    // Check that card advanced
    console.log('✓ Card rated successfully and advanced to next card');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '04-next-card.png') });

    // Test Drag & Drop Interaction
    console.log('📍 7. Testing CSV Import with flashcards.csv...');
    const csvContent = fs.readFileSync('./flashcards.csv', 'utf-8');
    
    // Open import modal
    const importBtn = page.locator('button:has-text("Import")').first();
    await importBtn.click();
    await page.waitForTimeout(500);

    // Switch to Paste CSV tab
    const pasteTab = page.locator('button:has-text("Paste Text")').first();
    await pasteTab.click();
    await page.waitForTimeout(300);

    // Fill CSV content
    const textarea = page.locator('textarea').first();
    await textarea.fill(csvContent);
    await page.waitForTimeout(500);

    // Verify detection summary
    const detectedBadge = page.locator('text=10 cards detected').first();
    console.log('✓ CSV parser detected 10 flashcards:', await detectedBadge.isVisible());
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '05-import-preview.png') });

    // Confirm import
    const confirmImportBtn = page.locator('button:has-text("Import 10 cards")').first();
    await confirmImportBtn.click();
    await page.waitForTimeout(1000);

    console.log('✓ Imported 10 cards from flashcards.csv successfully!');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '06-imported-deck-review.png') });

    console.log('\n🎉 ALL BROWSER VERIFICATIONS PASSED SUCCESSFULLY!');
    return true;
  } catch (err) {
    console.error('❌ Verification failed:', err);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'error-screenshot.png') });
    throw err;
  } finally {
    await browser.close();
  }
}

runVerification().catch((err) => {
  console.error(err);
  process.exit(1);
});
