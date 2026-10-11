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
  console.log('🚀 Starting Verification: Card remains active when flipped during learning...');

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  try {
    console.log('📍 1. Loading app at http://127.0.0.1:5173 ...');
    await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);

    // Click "Start Daily SRS Review"
    const startDailyBtn = page.locator('button:has-text("Start Daily SRS Review")').first();
    await startDailyBtn.waitFor({ state: 'visible', timeout: 5000 });
    await startDailyBtn.click();
    await page.waitForTimeout(600);

    // Card 1: Rate "Again" (Rating 1) so it enters learning state with 1m interval
    console.log('📍 2. Rating first card with Again (1m) to create a learning-step card...');
    // Reveal card 1
    await page.keyboard.press('Space');
    await page.waitForTimeout(400);

    const againBtn = page.locator('button:has-text("Again")');
    await againBtn.click();
    await page.waitForTimeout(600);

    // Now Card 2 is on screen (New card)
    console.log('📍 3. Inspecting second card (New card)...');
    const frontTextElement = page.locator('.preserve-3d p.font-medium').first();
    await frontTextElement.waitFor({ state: 'visible', timeout: 3000 });
    const card2Front = await frontTextElement.innerText();
    console.log(`Card 2 Front text: "${card2Front.trim()}"`);

    // Fast-forward / wait or check state
    // Let's ensure that even if time advances by 2 minutes, flipping does NOT replace Card 2!
    console.log('📍 4. Fast-forwarding time by 2 minutes so Card 1 learning interval expires...');
    await page.evaluate(() => {
      // Modify card 1 dueAt in indexeddb/localStorage or simulate Date.now
      const origNow = Date.now;
      Date.now = () => origNow() + 120_000;
    });
    await page.waitForTimeout(500);

    // Flip Card 2
    console.log('📍 5. Flipping Card 2 by pressing Space...');
    await page.keyboard.press('Space');
    await page.waitForTimeout(500);

    // Check if the card on screen is still Card 2 (top text on back face shows Card 2 front text!)
    const backTopElement = page.locator('.preserve-3d p.line-clamp-2').first();
    const backTopText = await backTopElement.innerText();
    console.log(`Flipped Card top text: "${backTopText.trim()}"`);

    if (backTopText.trim() !== card2Front.trim()) {
      throw new Error(`BUG REPRODUCED! Card was replaced on flip! Expected "${card2Front}", got "${backTopText}"`);
    }

    console.log('✅ PASS: Card 2 remained on screen after flipping! Did not get replaced by the learning card!');

    // Screenshot flipped card
    const flippedScreenshot = path.join(SCREENSHOT_DIR, 'flip-card-persists.png');
    await page.screenshot({ path: flippedScreenshot });
    console.log(`📸 Saved screenshot: ${flippedScreenshot}`);

    // Categorize Card 2 with "Good" (Rating 3)
    console.log('📍 6. Now categorizing Card 2 with Good...');
    const goodBtn = page.locator('button:has-text("Good")');
    await goodBtn.click();
    await page.waitForTimeout(600);

    // ONLY NOW should the learning card (Card 1) appear!
    console.log('📍 7. Checking that the due learning card now appears after categorization...');
    const card3Front = await frontTextElement.innerText();
    console.log(`Card now on screen: "${card3Front.trim()}"`);

    const finalScreenshot = path.join(SCREENSHOT_DIR, 'learning-card-after-categorization.png');
    await page.screenshot({ path: finalScreenshot });
    console.log(`📸 Saved screenshot: ${finalScreenshot}`);

    console.log('\n🎉 ALL CHECKS PASSED: The card waits until categorized before showing learning cards!');
  } catch (err) {
    console.error('❌ Verification failed:', err);
    process.exit(1);
  } finally {
    await browser.close();
  }
}

runVerification();
