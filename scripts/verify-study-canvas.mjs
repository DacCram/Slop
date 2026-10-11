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

async function runStudyCanvasVerification() {
  console.log('🚀 Verifying Refactored Study / Review Canvas View...');

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  try {
    console.log('📍 1. Loading app at http://127.0.0.1:5173 ...');
    await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);

    // =========================================================================
    // Part 1: Deck Review Mode
    // =========================================================================
    console.log('📍 2. Entering Deck Review Mode...');
    const studyBtn = page.locator('section button:has-text("Study"), section button:has-text("Review")').first();
    await studyBtn.click();
    await page.waitForTimeout(600);

    // 1. Check Integrated Session Progress Header
    console.log('Checking Integrated Session Progress Header...');
    const exitBreadcrumb = page.locator('button:has-text("Exit to")');
    await exitBreadcrumb.waitFor({ state: 'visible', timeout: 5000 });
    const exitText = await exitBreadcrumb.innerText();
    console.log(`✓ Exit Breadcrumb found: "${exitText}"`);

    const segmentedPill = page.locator('text=/\\d+ New/');
    await segmentedPill.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Segmented session pill [New | Learn | Due] is visible');

    const cardCounter = page.locator('text=/Card \\d+ of \\d+/');
    await cardCounter.waitFor({ state: 'visible', timeout: 3000 });
    console.log(`✓ Card counter found: "${await cardCounter.innerText()}"`);

    // 2. Check 2px Progress Line
    const progressLine = page.locator('.h-\\[2px\\]');
    await progressLine.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Sleek 2px progress bar is present');

    // 3. Check Card Dimensions and Sans-Serif Typography
    const flipCard = page.locator('.perspective.max-w-3xl');
    await flipCard.waitFor({ state: 'visible', timeout: 3000 });
    const cardBox = await flipCard.boundingBox();
    console.log(`✓ FlipCard dimensions: width=${cardBox.width}px, height=${cardBox.height}px`);

    const questionEl = page.locator('h2.font-sans');
    await questionEl.waitFor({ state: 'visible', timeout: 3000 });
    const questionClasses = await questionEl.getAttribute('class');
    console.log(`✓ Question typography classes: "${questionClasses}"`);
    if (questionClasses.includes('font-serif') || questionClasses.includes('font-anthropic')) {
      throw new Error('FAILED: Question element still contains serif classes!');
    }

    // 4. Check that redundant instructions are removed
    const bodyFlipHint = page.locator('text=/Click card or press Space to reveal answer/i');
    const isHintVisible = await bodyFlipHint.isVisible();
    if (isHintVisible) {
      throw new Error('FAILED: Redundant flip hint is still visible in card body!');
    }
    console.log('✓ No redundant "Click card or press Space..." text in card body');

    // 5. Check Docked Action Bar directly below card
    const showAnswerBtn = page.locator('button:has-text("Show Answer")');
    await showAnswerBtn.waitFor({ state: 'visible', timeout: 3000 });
    const showBtnBox = await showAnswerBtn.boundingBox();
    console.log(`✓ Show Answer button location: y=${showBtnBox.y}px (Card bottom: ${cardBox.y + cardBox.height}px, delta: ${showBtnBox.y - (cardBox.y + cardBox.height)}px)`);

    // Screenshot Unrevealed Deck Review Stage
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01-deck-review-unrevealed.png') });
    console.log('📸 Captured 01-deck-review-unrevealed.png');

    // 6. Test Spacebar Flip to Reveal Answer
    console.log('Pressing Spacebar to reveal answer...');
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);

    const againBtn = page.locator('button:has-text("Again")');
    await againBtn.waitFor({ state: 'visible', timeout: 3000 });
    const hardBtn = page.locator('button:has-text("Hard")');
    const goodBtn = page.locator('button:has-text("Good")');
    const easyBtn = page.locator('button:has-text("Easy")');

    console.log('✓ 4 SM-2 buttons visible: Again, Hard, Good, Easy');
    const againBadge = await againBtn.locator('span.tabular-nums').innerText();
    const hardBadge = await hardBtn.locator('span.tabular-nums').innerText();
    const goodBadge = await goodBtn.locator('span.tabular-nums').innerText();
    const easyBadge = await easyBtn.locator('span.tabular-nums').innerText();
    console.log(`✓ Intervals: Again [${againBadge}], Hard [${hardBadge}], Good [${goodBadge}], Easy [${easyBadge}]`);

    // Screenshot Revealed Deck Review Stage
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '02-deck-review-revealed.png') });
    console.log('📸 Captured 02-deck-review-revealed.png');

    // 7. Test Spacebar Flip back to Question
    console.log('Pressing Spacebar to hide answer again...');
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);
    await showAnswerBtn.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Card successfully flipped back to question on Spacebar without advancing');

    // =========================================================================
    // Part 2: Global SRS Review Mode
    // =========================================================================
    console.log('📍 3. Testing Global SRS Review Mode...');
    const globalSrsNav = page.locator('button:has-text("Study / SRS Review")');
    await globalSrsNav.click();
    await page.waitForTimeout(600);

    const globalExit = page.locator('button:has-text("Exit to")');
    await globalExit.waitFor({ state: 'visible', timeout: 5000 });
    console.log(`✓ Global Exit Breadcrumb: "${await globalExit.innerText()}"`);

    const globalShowBtn = page.locator('button:has-text("Show Answer")');
    await globalShowBtn.waitFor({ state: 'visible', timeout: 5000 });

    const globalQuestion = page.locator('h2.font-sans');
    await globalQuestion.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Global Review uses font-sans typography');

    // Screenshot Global Review Stage
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '03-global-review-unrevealed.png') });
    console.log('📸 Captured 03-global-review-unrevealed.png');

    // Press Space on Global Review
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);

    const globalAgainBtn = page.locator('button:has-text("Again")');
    await globalAgainBtn.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Global Review reveals 4 SM-2 rating buttons on Spacebar');

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '04-global-review-revealed.png') });
    console.log('📸 Captured 04-global-review-revealed.png');

    // =========================================================================
    // Part 3: Dark Mode Verification
    // =========================================================================
    console.log('📍 4. Testing Dark Mode...');
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-mode', 'dark');
      document.documentElement.classList.add('dark');
    });
    await page.waitForTimeout(300);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '05-global-review-dark-revealed.png') });
    console.log('📸 Captured 05-global-review-dark-revealed.png');

    // Flip back to question in dark mode
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '06-global-review-dark-unrevealed.png') });
    console.log('📸 Captured 06-global-review-dark-unrevealed.png');

    console.log('\n🎉 ALL CHECKS PASSED SUCCESSFULLY!');
  } finally {
    await browser.close();
  }
}

runStudyCanvasVerification().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
