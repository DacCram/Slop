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
  console.log('🚀 Starting Verification: Dim White Primary Buttons & Sleek Unboxed SRS Counters...');

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  try {
    console.log('📍 1. Loading app at http://127.0.0.1:5173 ...');
    await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);

    // Force Dark Mode with Linear theme first
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-mode', 'dark');
      localStorage.setItem('recall_mode', 'dark');
    });
    await page.waitForTimeout(500);

    // -------------------------------------------------------------------------
    // TEST 1: Check "Start Daily SRS Review" Button Styling
    // -------------------------------------------------------------------------
    console.log('\n📍 2. Verifying Start Daily SRS Review button styling...');
    const startDailyBtn = page.locator('button:has-text("Start Daily SRS Review")').first();
    const isStartVisible = await startDailyBtn.isVisible();

    if (isStartVisible) {
      const startBtnClass = await startDailyBtn.getAttribute('class');
      console.log('Start Daily SRS Review button classes:', startBtnClass);

      if (!startBtnClass.includes('bg-zinc-200') || !startBtnClass.includes('text-zinc-900')) {
        throw new Error(`Start Daily SRS Review button missing dim white classes! Found: ${startBtnClass}`);
      }
      console.log('✅ Start Daily SRS Review button uses refined dim-white palette (bg-zinc-200, text-zinc-900).');
    } else {
      console.log('ℹ️ Hero banner shows caught up state or different state, checking deck card buttons.');
    }

    // -------------------------------------------------------------------------
    // TEST 2: Check Deck Card "Study" Button Styling
    // -------------------------------------------------------------------------
    console.log('\n📍 3. Verifying Deck Card Study button styling...');
    const deckStudyBtn = page.locator('main button:has-text("Study")').first();
    await deckStudyBtn.waitFor({ state: 'visible', timeout: 5000 });
    const deckStudyClass = await deckStudyBtn.getAttribute('class');
    console.log('Deck card Study button classes:', deckStudyClass);

    if (!deckStudyClass.includes('bg-zinc-200') || !deckStudyClass.includes('text-zinc-900')) {
      throw new Error(`Deck card Study button missing dim white classes! Found: ${deckStudyClass}`);
    }
    console.log('✅ Deck card Study button uses refined dim-white palette.');

    // -------------------------------------------------------------------------
    // TEST 3: Verify Unboxed "New / Learn / Due" Counter Redesign
    // -------------------------------------------------------------------------
    console.log('\n📍 4. Verifying unboxed SRS counters layout...');
    
    // Check for dot indicators and labels
    const newLabels = page.locator('span:text-is("New")');
    const newCount = await newLabels.count();
    console.log(`Found ${newCount} "New" indicators.`);

    const dueLabels = page.locator('span:text-is("Due")');
    const dueCount = await dueLabels.count();
    console.log(`Found ${dueCount} "Due" indicators.`);

    const separators = page.locator('span:text-is("•")');
    const sepCount = await separators.count();
    console.log(`Found ${sepCount} bullet separators.`);

    if (newCount === 0 || dueCount === 0 || sepCount === 0) {
      throw new Error('Unboxed SRS counters indicators or separators not found!');
    }

    // Verify enclosing pill container is completely removed
    const clunkyPills = page.locator('.rounded-full.border.p-1');
    const pillCount = await clunkyPills.count();
    console.log(`Clunky enclosing pills found: ${pillCount}`);
    if (pillCount > 0) {
      throw new Error('Old enclosing pill container still exists!');
    }
    console.log('✅ Enclosing pill box removed and unboxed dot counters rendered cleanly.');

    // -------------------------------------------------------------------------
    // SCREENSHOT: Dark Mode Dashboard
    // -------------------------------------------------------------------------
    const darkScreenshot = path.join(SCREENSHOT_DIR, 'dim-buttons-counters-dark.png');
    await page.screenshot({ path: darkScreenshot, fullPage: false });
    console.log(`📸 Saved dark mode screenshot: ${darkScreenshot}`);

    // Switch to Light Mode and verify
    console.log('\n📍 5. Testing Light Mode appearance...');
    const themeBtn = page.locator('button[title*="Theme"], button[aria-label*="Theme"]').first();
    if (await themeBtn.isVisible()) {
      await themeBtn.click();
      await page.waitForTimeout(400);

      // Click Light mode button if menu opens
      const lightModeOption = page.locator('button:has-text("Light"), [role="menuitem"]:has-text("Light")').first();
      if (await lightModeOption.isVisible()) {
        await lightModeOption.click();
        await page.waitForTimeout(500);
      }
    } else {
      // Toggle directly via evaluation
      await page.evaluate(() => {
        document.documentElement.setAttribute('data-mode', 'light');
      });
      await page.waitForTimeout(500);
    }

    const lightScreenshot = path.join(SCREENSHOT_DIR, 'dim-buttons-counters-light.png');
    await page.screenshot({ path: lightScreenshot, fullPage: false });
    console.log(`📸 Saved light mode screenshot: ${lightScreenshot}`);

    console.log('\n🎉 ALL CHECKS PASSED: Dim white buttons & unboxed counters verified successfully!');
  } catch (err) {
    console.error('❌ Verification failed:', err);
    process.exit(1);
  } finally {
    await browser.close();
  }
}

runVerification();
