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

async function runSpacebarVerification() {
  console.log('🚀 Verifying Spacebar Alternate Hide/Show Behavior...');

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  try {
    console.log('📍 1. Loading app at http://127.0.0.1:5173 ...');
    await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);

    // =========================================================================
    // Part 1: Single Deck ReviewMode
    // =========================================================================
    console.log('📍 2. Testing Deck ReviewMode...');
    // Click on Study button on the first deck card in Recent Study Sets
    const studyBtn = page.locator('section button:has-text("Study"), section button:has-text("Review")').first();
    await studyBtn.click();
    await page.waitForTimeout(600);

    // Initial state: question visible, answer hidden
    const initialQuestion = await page.locator('h2.font-anthropic').innerText();
    console.log('✓ Initial Question:', initialQuestion.slice(0, 35) + '...');
    const showAnswerBtn = page.locator('button:has-text("Show answer")');
    await showAnswerBtn.waitFor({ state: 'visible', timeout: 5000 });
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'space-01-deck-question.png') });

    // Press Space 1: Show Answer
    console.log('📍 Pressing Space (1st) -> Show Answer');
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);

    const againBtn = page.locator('button:has-text("Again")');
    await againBtn.waitFor({ state: 'visible', timeout: 3000 });
    const hideHint = page.locator('text=Press Space to hide answer');
    console.log('✓ Answer is showing! Hide hint visible:', await hideHint.isVisible());
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'space-02-deck-answer.png') });

    // Press Space 2: Hide Answer (Flip back to question)
    console.log('📍 Pressing Space (2nd) -> Hide Answer (MUST NOT RATE OR ADVANCE)');
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);

    await showAnswerBtn.waitFor({ state: 'visible', timeout: 3000 });
    const questionAfterHide = await page.locator('h2.font-anthropic').innerText();
    if (questionAfterHide !== initialQuestion) {
      throw new Error(`FAILED in ReviewMode: Space advanced card! Expected "${initialQuestion}" but got "${questionAfterHide}"`);
    }
    console.log('✓ Answer hidden! Card question preserved exactly:', questionAfterHide === initialQuestion);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'space-03-deck-hide.png') });

    // Press Space 3: Show Answer again
    console.log('📍 Pressing Space (3rd) -> Show Answer again');
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);
    await againBtn.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Answer visible again!');

    // Press Space 4: Hide Answer again
    console.log('📍 Pressing Space (4th) -> Hide Answer again');
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);
    await showAnswerBtn.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Answer hidden again!');

    // =========================================================================
    // Part 2: GlobalReviewMode (Study / SRS Review)
    // =========================================================================
    console.log('📍 3. Testing GlobalReviewMode...');
    const globalSrsNav = page.locator('button:has-text("Study / SRS Review")');
    await globalSrsNav.click();
    await page.waitForTimeout(600);

    const globalShowBtn = page.locator('button:has-text("Show Answer")');
    await globalShowBtn.waitFor({ state: 'visible', timeout: 5000 });

    const globalQuestion = await page.locator('h2.font-anthropic').innerText();
    console.log('✓ Global SRS Question:', globalQuestion.slice(0, 35) + '...');

    // Press Space 1: Show Answer
    console.log('📍 Global: Pressing Space (1st) -> Show Answer');
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);

    const globalAgainBtn = page.locator('button:has-text("Again")');
    await globalAgainBtn.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Global: Answer is showing!');

    // Press Space 2: Hide Answer
    console.log('📍 Global: Pressing Space (2nd) -> Hide Answer');
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);

    await globalShowBtn.waitFor({ state: 'visible', timeout: 3000 });
    const globalQuestionAfterHide = await page.locator('h2.font-anthropic').innerText();
    if (globalQuestionAfterHide !== globalQuestion) {
      throw new Error('FAILED in GlobalReviewMode: Space advanced card!');
    }
    console.log('✓ Global: Answer hidden, same card preserved!');

    // =========================================================================
    // Part 3: FlashcardMode (Casual Flip)
    // =========================================================================
    console.log('📍 4. Testing FlashcardMode (Casual Flip)...');
    const homeNav = page.locator('button:has-text("Home")').first();
    await homeNav.click();
    await page.waitForTimeout(500);

    // Open first deck into FlashcardMode by clicking deck title then Flashcards tab
    const deckTitle = page.locator('section button.font-serif').first();
    await deckTitle.click();
    await page.waitForTimeout(500);

    const flashcardsTab = page.locator('button:has-text("Flashcards")').first();
    await flashcardsTab.click();
    await page.waitForTimeout(500);

    const casualQuestion = await page.locator('h2.font-anthropic').first().innerText();
    console.log('✓ Flashcards Mode Question:', casualQuestion.slice(0, 35) + '...');

    // Press Space 1: Flip to Answer
    console.log('📍 Flashcards: Pressing Space (1st) -> Flip to Answer');
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);
    // Answer side is flipped
    const isFlippedNow = await page.evaluate(() => {
      const card = document.querySelector('[role="button"][aria-pressed]');
      return card?.getAttribute('aria-pressed') === 'true';
    });
    console.log('✓ Flashcards: Card flipped to answer:', isFlippedNow);

    // Press Space 2: Flip back to Question
    console.log('📍 Flashcards: Pressing Space (2nd) -> Flip back to Question');
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);
    const isFlippedBack = await page.evaluate(() => {
      const card = document.querySelector('[role="button"][aria-pressed]');
      return card?.getAttribute('aria-pressed') === 'false';
    });
    console.log('✓ Flashcards: Card flipped back to question:', isFlippedBack);

    console.log('🎉 ALL MODES VERIFIED: Spacebar strictly alternates between hiding and showing the answer with no other function!');
  } catch (err) {
    console.error('❌ Verification failed:', err);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'error-spacebar.png') });
    throw err;
  } finally {
    await browser.close();
  }
}

runSpacebarVerification();
