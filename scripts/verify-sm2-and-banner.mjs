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
  console.log('🚀 Starting Verification: SM-2 New Card Intervals & Brutalist Filtered Course Banner...');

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
    // TEST 1: SM-2 Learning Steps & Interval Badges for New Cards
    // -------------------------------------------------------------------------
    console.log('\n📍 2. Testing SM-2 Rating Intervals for New Cards (1m, 5m, 1d, 4d)...');
    
    // Open a deck in Review mode (Accounting Fundamentals)
    const deckCard = page.locator('h3:has-text("Accounting Fundamentals")').first();
    await deckCard.click();
    await page.waitForTimeout(500);

    const startBtn = page.locator('button:has-text("Start Session")');
    await startBtn.click();
    await page.waitForTimeout(600);

    // Reveal card answer by pressing Space
    await page.keyboard.press('Space');
    await page.waitForTimeout(400);

    // Verify rating buttons badges
    // Rating 1: Again -> '1m'
    // Rating 2: Hard  -> '5m'
    // Rating 3: Good  -> '1d'
    // Rating 4: Easy  -> '4d'
    const againBtn = page.locator('button:has-text("Again")');
    const hardBtn = page.locator('button:has-text("Hard")');
    const goodBtn = page.locator('button:has-text("Good")');
    const easyBtn = page.locator('button:has-text("Easy")');

    await againBtn.waitFor({ state: 'visible', timeout: 3000 });
    
    const againBadge = await againBtn.locator('.tabular-nums').innerText();
    const hardBadge = await hardBtn.locator('.tabular-nums').innerText();
    const goodBadge = await goodBtn.locator('.tabular-nums').innerText();
    const easyBadge = await easyBtn.locator('.tabular-nums').innerText();

    console.log(`Rating Badges Observed: Again="${againBadge}", Hard="${hardBadge}", Good="${goodBadge}", Easy="${easyBadge}"`);

    if (againBadge !== '1m') throw new Error(`Expected Again badge to be '1m', got '${againBadge}'`);
    if (hardBadge !== '5m') throw new Error(`Expected Hard badge to be '5m', got '${hardBadge}'`);
    if (goodBadge !== '1d') throw new Error(`Expected Good badge to be '1d', got '${goodBadge}'`);
    if (easyBadge !== '4d') throw new Error(`Expected Easy badge to be '4d', got '${easyBadge}'`);

    console.log('✓ All 4 rating interval badges strictly match: 1m, 5m, 1d, 4d.');

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '06-new-card-rating-intervals.png') });

    // Exit back to Dashboard
    await page.click('button:has-text("Exit to")');
    await page.waitForTimeout(600);

    // -------------------------------------------------------------------------
    // TEST 2: Switch to Brutalist Theme & Check Filtered Course Banner
    // -------------------------------------------------------------------------
    console.log('\n📍 3. Testing Filtered Course Banner in Brutalist Theme...');

    // Open theme menu and select Brutalist Monochrome
    await page.click('button[aria-label="Theme & palette settings"]');
    await page.waitForTimeout(400);
    await page.click('button:has-text("Brutalist Mono")');
    await page.waitForTimeout(400);
    // Close theme menu by pressing Escape
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);

    // Click into "Financial Accounting" (or course folder) from sidebar
    const folderNav = page.locator('button:has-text("Financial Accounting")').first();
    await folderNav.click();
    await page.waitForTimeout(600);

    // Verify Filtered Course banner is visible
    const filteredBanner = page.locator('text=Filtered Course').first();
    await filteredBanner.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Filtered Course banner is displayed.');

    // Inspect colors of the Filtered Course banner container and text
    const bannerEvaluation = await page.evaluate(() => {
      const banner = document.querySelector('div[class*="backdrop-blur-md"]:has(h2)');
      if (!banner) return { error: 'Banner not found' };

      const computedStyle = window.getComputedStyle(banner);
      const label = banner.querySelector('span[class*="uppercase"]');
      const labelColor = label ? window.getComputedStyle(label).color : '';
      const h2 = banner.querySelector('h2');
      const h2Color = h2 ? window.getComputedStyle(h2).color : '';
      const button = banner.querySelector('button');
      const buttonBg = button ? window.getComputedStyle(button).backgroundColor : '';

      return {
        bgColor: computedStyle.backgroundColor,
        borderColor: computedStyle.borderColor,
        labelColor,
        h2Color,
        buttonBg,
        classes: banner.className,
      };
    });

    console.log('Banner Evaluation:', bannerEvaluation);

    // Ensure no indigo or violet classes in the banner className
    if (bannerEvaluation.classes.includes('indigo') || bannerEvaluation.classes.includes('violet') || bannerEvaluation.classes.includes('purple')) {
      throw new Error(`Banner still contains hardcoded purple/indigo classes: ${bannerEvaluation.classes}`);
    }

    // Take screenshot of the Brutalist Filtered Course Banner (Light)
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '07-brutalist-filtered-course-banner.png') });
    console.log('✓ Filtered Course banner renders in stark, clean Brutalist styling without any indigo/violet.');

    // Switch to dark mode in Brutalist
    await page.click('button[aria-label="Theme & palette settings"]');
    await page.waitForTimeout(400);
    await page.click('button:has-text("Dark")');
    await page.waitForTimeout(400);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '09-brutalist-dark-filtered-course-banner.png') });
    console.log('✓ Brutalist dark mode screenshot captured.');

    // Click "Show all courses" to verify it works cleanly
    const showAllBtn = page.locator('button:has-text("Show all courses")');
    await showAllBtn.click();
    await page.waitForTimeout(500);

    // Confirm banner dismissed
    const isBannerVisible = await page.locator('text=Filtered Course').isVisible();
    if (isBannerVisible) {
      throw new Error('Banner should be dismissed after clicking Show all courses');
    }
    console.log('✓ "Show all courses" dismissed the filtered view properly.');

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '08-brutalist-home-all-courses.png') });

    console.log('\n🎉 ALL VERIFICATIONS PASSED SUCCESSFULLY!');
  } catch (err) {
    console.error('❌ Verification failed:', err);
    process.exit(1);
  } finally {
    await browser.close();
  }
}

runVerification();
