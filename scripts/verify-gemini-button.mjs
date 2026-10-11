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
  console.log('🚀 Starting Verification: Explain with Gemini button & keyboard shortcut...');

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  try {
    console.log('📍 1. Loading app at http://127.0.0.1:5173 ...');
    await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);

    // Mock window.open to verify destination URL without opening real external windows
    await page.evaluate(() => {
      window.lastOpenedUrl = null;
      window.open = (url) => {
        window.lastOpenedUrl = url;
        return { focus: () => {} };
      };
    });

    // -------------------------------------------------------------------------
    // TEST 1: Check in GlobalReviewMode ("Start Daily SRS Review")
    // -------------------------------------------------------------------------
    console.log('\n📍 2. Testing Explain with Gemini in SRS Review...');
    const startDailyBtn = page.locator('button:has-text("Start Daily SRS Review")').first();
    await startDailyBtn.waitFor({ state: 'visible', timeout: 5000 });
    await startDailyBtn.click();
    await page.waitForTimeout(600);

    // Verify "Explain with Gemini" button is present at top of flashcard
    const geminiBtn = page.locator('button[aria-label*="Explain with Gemini"]').first();
    await geminiBtn.waitFor({ state: 'visible', timeout: 3000 });
    const btnText = await geminiBtn.innerText();
    console.log(`Found Gemini button with text: "${btnText}"`);

    // Screenshot showing the button at the top of the card
    const srsScreenshot = path.join(SCREENSHOT_DIR, 'gemini-button-review.png');
    await page.screenshot({ path: srsScreenshot });
    console.log(`📸 Saved screenshot: ${srsScreenshot}`);

    // Click the button and check window.lastOpenedUrl
    await geminiBtn.click();
    await page.waitForTimeout(400);

    let openedUrl = await page.evaluate(() => window.lastOpenedUrl);
    console.log('Opened URL from click:', openedUrl);
    if (!openedUrl || !openedUrl.startsWith('https://gemini.google.com/app?prompt=')) {
      throw new Error(`Expected Gemini URL with prompt parameter, got: ${openedUrl}`);
    }
    console.log('✅ Button successfully opened Gemini URL with prompt parameter!');

    // -------------------------------------------------------------------------
    // TEST 2: Test Keyboard Shortcut 'G'
    // -------------------------------------------------------------------------
    console.log('\n📍 3. Testing Keyboard Shortcut "G"...');
    await page.evaluate(() => { window.lastOpenedUrl = null; });
    await page.keyboard.press('KeyG');
    await page.waitForTimeout(400);

    openedUrl = await page.evaluate(() => window.lastOpenedUrl);
    console.log('Opened URL from hotkey G:', openedUrl);
    if (!openedUrl || !openedUrl.startsWith('https://gemini.google.com/app?prompt=')) {
      throw new Error(`Expected Gemini URL with prompt parameter from hotkey G, got: ${openedUrl}`);
    }
    console.log('✅ Keyboard shortcut "G" successfully opened Gemini with context!');

    // -------------------------------------------------------------------------
    // TEST 3: Check in Casual Flashcards Mode
    // -------------------------------------------------------------------------
    console.log('\n📍 4. Testing Casual Flashcards Mode...');
    const exitBtn = page.locator('button:has-text("Exit to")').first();
    await exitBtn.click();
    await page.waitForTimeout(500);

    // Open casual flashcards from deck card
    const flipBtn = page.locator('button[title="Casual Flipcards"]').first();
    await flipBtn.click();
    await page.waitForTimeout(600);

    const flashcardGeminiBtn = page.locator('button[aria-label*="Explain with Gemini"]').first();
    await flashcardGeminiBtn.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✅ Gemini button visible in Casual Flashcard mode.');

    const flashcardScreenshot = path.join(SCREENSHOT_DIR, 'gemini-button-flashcards.png');
    await page.screenshot({ path: flashcardScreenshot });
    console.log(`📸 Saved screenshot: ${flashcardScreenshot}`);

    console.log('\n🎉 ALL CHECKS PASSED: Explain with Gemini button & shortcut verified successfully!');
  } catch (err) {
    console.error('❌ Verification failed:', err);
    process.exit(1);
  } finally {
    await browser.close();
  }
}

runVerification();
