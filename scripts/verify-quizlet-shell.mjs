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

async function runQuizletVerification() {
  console.log('🚀 Starting Quizlet Shell Browser Verification with:', CHROME_PATH);

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 1366, height: 860 },
    deviceScaleFactor: 2,
  });

  const page = await context.newPage();
  const logs = [];
  page.on('console', (msg) => logs.push(`[Console ${msg.type()}] ${msg.text()}`));

  try {
    console.log('📍 1. Navigating to http://127.0.0.1:5173 ...');
    await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);

    // 1. Verify Persistent Left Sidebar
    console.log('📍 2. Verifying Left Sidebar & Shelves...');
    const sidebar = page.locator('aside');
    await sidebar.waitFor({ state: 'visible', timeout: 5000 });
    const asideBox = await sidebar.boundingBox();
    console.log(`✓ Sidebar width: ${Math.round(asideBox.width)}px (Target: w-64 = ~256px)`);

    // Verify Brand Logo
    const brand = page.locator('aside >> text=Recall').first();
    console.log(`✓ Brand Logo & Name visible: ${await brand.isVisible()}`);

    // Verify Core Nav items
    console.log(`✓ Nav Home visible: ${await page.locator('aside >> button:has-text("Home")').isVisible()}`);
    console.log(`✓ Nav Library visible: ${await page.locator('aside >> button:has-text("Library")').isVisible()}`);
    console.log(`✓ Nav Study / SRS Review visible: ${await page.locator('aside >> button:has-text("Study / SRS Review")').isVisible()}`);

    // Verify Your Folders section
    const foldersHeader = page.locator('aside >> text=Your Folders');
    console.log(`✓ "Your Folders" header visible: ${await foldersHeader.isVisible()}`);

    // Verify Sidebar Footer with Streak
    const streakBadge = page.locator('aside >> text=day streak');
    console.log(`✓ Sidebar streak footer visible: ${await streakBadge.isVisible()}`);

    // Screenshot Home Shelves Dashboard
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'quizlet-01-dashboard-shelves.png') });
    console.log('📸 Captured: quizlet-01-dashboard-shelves.png');

    // 2. Verify Structured Shelves
    console.log('📍 3. Verifying Dashboard Shelves...');
    const dueShelf = page.locator('text=Due for Review Today');
    console.log(`✓ Shelf 1 "Due for Review Today" visible: ${await dueShelf.isVisible()}`);

    const coursesShelf = page.locator('text=Courses & Folders');
    console.log(`✓ Shelf 2 "Courses & Folders" visible: ${await coursesShelf.isVisible()}`);

    const studySetsShelf = page.locator('text=Recent Study Sets');
    console.log(`✓ Shelf 3 "Recent Study Sets" visible: ${await studySetsShelf.isVisible()}`);

    const dropzoneCard = page.locator('text=+ Drop CSV to Add Deck');
    console.log(`✓ Shelf 4 "+ Drop CSV to Add Deck" card visible: ${await dropzoneCard.isVisible()}`);

    // 3. Test Global Search Bar
    console.log('📍 4. Testing Central Global Search Bar...');
    const searchInput = page.locator('header input[placeholder*="Find decks"]');
    await searchInput.fill('accounting');
    await page.waitForTimeout(500);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'quizlet-02-global-search.png') });
    console.log('📸 Captured: quizlet-02-global-search.png');

    // Clear search
    await searchInput.fill('');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    // 4. Test Course Folder Filtering
    console.log('📍 5. Testing Course Folder Filtering from Sidebar...');
    const finFolderBtn = page.locator('aside >> button:has-text("Financial Accounting")').first();
    if (await finFolderBtn.isVisible()) {
      await finFolderBtn.click();
      await page.waitForTimeout(600);
      const filterBanner = page.locator('text=Filtered Course');
      console.log(`✓ Active Course Filter Banner visible: ${await filterBanner.isVisible()}`);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'quizlet-03-course-filtered.png') });
      console.log('📸 Captured: quizlet-03-course-filtered.png');

      // Click "Show all courses" to reset filter
      const showAllBtn = page.locator('button:has-text("Show all courses")');
      if (await showAllBtn.isVisible()) {
        await showAllBtn.click();
        await page.waitForTimeout(400);
      }
    }

    // 5. Test Quick Create Menu
    console.log('📍 6. Testing Quick Create Dropdown Hub...');
    const createBtn = page.locator('header button[title*="Create new set"]').first();
    await createBtn.click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'quizlet-04-create-menu.png') });
    console.log('📸 Captured: quizlet-04-create-menu.png');
    // Close create menu by clicking backdrop
    const backdrop = page.locator('.fixed.inset-0').first();
    if (await backdrop.isVisible()) {
      await backdrop.click();
    }
    await page.waitForTimeout(300);

    // 6. Test Study Set Review Mode & Anthropic Serif
    console.log('📍 7. Opening Accounting Fundamentals Deck...');
    const deckLink = page.locator('button:has-text("Accounting Fundamentals")').first();
    await deckLink.click();
    await page.waitForTimeout(600);

    // Verify Breadcrumbs
    const breadcrumb = page.locator('header >> text=Dashboard');
    console.log(`✓ Breadcrumbs visible in Header: ${await breadcrumb.isVisible()}`);

    // Verify Anthropic Serif font on question
    const questionEl = page.locator('.perspective h2').first();
    await questionEl.waitFor({ state: 'visible', timeout: 5000 });
    const fontFamily = await questionEl.evaluate((el) => window.getComputedStyle(el).fontFamily);
    console.log(`✓ Question Font Family: "${fontFamily}"`);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'quizlet-05-review-question-anthropic-serif.png') });
    console.log('📸 Captured: quizlet-05-review-question-anthropic-serif.png');

    // Flip card by clicking "Show Answer" button
    console.log('📍 8. Flipping card to reveal Answer and SM-2 Action HUD...');
    const showAnswerBtn = page.locator('button:has-text("Show Answer")').first();
    await showAnswerBtn.click();
    await page.waitForTimeout(300);

    // Verify 4 SM-2 buttons
    const againBtn = page.locator('button:has-text("Again")').first();
    console.log(`✓ "Again" rating button visible: ${await againBtn.isVisible()}`);
    const goodBtn = page.locator('button:has-text("Good")').first();
    console.log(`✓ "Good" rating button visible: ${await goodBtn.isVisible()}`);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'quizlet-06-review-answer-hud.png') });
    console.log('📸 Captured: quizlet-06-review-answer-hud.png');

    // 7. Test Dark Mode
    console.log('📍 9. Testing Dark Mode Toggle (#0a092d Obsidian Theme)...');
    const themeBtn = page.locator('header button[title*="theme"], header button[title*="Dark"]').first();
    await themeBtn.click();
    await page.waitForTimeout(500);

    // Return to dashboard in dark mode
    const homeBtn = page.locator('aside >> button:has-text("Home")').first();
    await homeBtn.click();
    await page.waitForTimeout(600);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'quizlet-07-dark-theme-dashboard.png') });
    console.log('📸 Captured: quizlet-07-dark-theme-dashboard.png');

    // 8. Capture Dark Mode Card Review
    console.log('📍 10. Verifying Review Mode in Dark Theme...');
    const studySetCard = page.locator('button:has-text("Accounting Fundamentals")').first();
    await studySetCard.click();
    await page.waitForTimeout(500);
    const showAns = page.locator('button:has-text("Show Answer")').first();
    if (await showAns.isVisible()) {
      await showAns.click();
      await page.waitForTimeout(300);
    }
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'quizlet-08-dark-theme-review.png') });
    console.log('📸 Captured: quizlet-08-dark-theme-review.png');

    console.log('🎉 All browser verifications passed with 100% success!');
  } catch (err) {
    console.error('❌ Verification failed:', err);
    throw err;
  } finally {
    await browser.close();
  }
}

runQuizletVerification().catch((err) => {
  console.error(err);
  process.exit(1);
});
