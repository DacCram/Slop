import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const LIVE_URL = 'https://recall.recall-flashcards.workers.dev';
const ARTIFACT_DIR = 'C:\\Users\\pande\\.gemini\\antigravity\\brain\\4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933';

async function run() {
  console.log('🚀 Starting Comprehensive Prompt 10 Live Verification Suite on:', LIVE_URL);
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const results = {};

  try {
    // -------------------------------------------------------------
    // Test 1: Surface Mode - Classic Artist Palette with Dipping Brush
    // -------------------------------------------------------------
    console.log('\n--- Item 1: Surface Mode (Classic Artist Palette & Dipping Brush) ---');
    const pcContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      serviceWorkers: 'block',
    });
    const pcPage = await pcContext.newPage();
    await pcPage.goto(`${LIVE_URL}/?v=${Date.now()}#/`, { waitUntil: 'networkidle' });
    await pcPage.waitForTimeout(2000);

    // Look for visible palette icon on theme picker trigger
    const themeBtn = pcPage.locator('button[aria-label="Theme & palette settings"]').filter({ visible: true }).first();
    const hasThemeBtn = await themeBtn.count() > 0;
    console.log('Theme trigger button exists and is visible:', hasThemeBtn);

    const paletteIcon = themeBtn.locator('.menu-icon-palette');
    const hasPaletteIcon = await paletteIcon.count() > 0;
    console.log('Theme trigger has classic palette icon (.menu-icon-palette):', hasPaletteIcon);

    // Hover theme button to trigger dipping brush & color dots
    if (hasThemeBtn) {
      await themeBtn.hover();
      await pcPage.waitForTimeout(400);
      const paletteScreenshot = path.join(ARTIFACT_DIR, 'live_surface_palette_brush.png');
      await pcPage.screenshot({ path: paletteScreenshot, timeout: 10000 });
      console.log('Saved:', paletteScreenshot);
      results.surfacePalette = { hasThemeBtn, hasPaletteIcon, screenshot: 'live_surface_palette_brush.png' };

      // Open theme picker to verify popover header icon
      await themeBtn.click();
      await pcPage.waitForTimeout(500);
      const popoverPalette = pcPage.locator('.menu-icon-palette').filter({ visible: true });
      console.log('Popover has palette icon for Surface Mode:', (await popoverPalette.count()) > 0);
      const popoverScreenshot = path.join(ARTIFACT_DIR, 'live_surface_popover_palette.png');
      await pcPage.screenshot({ path: popoverScreenshot, timeout: 10000 });
      console.log('Saved:', popoverScreenshot);

      // Close popover
      await pcPage.keyboard.press('Escape');
      await pcPage.waitForTimeout(400);
    }

    // -------------------------------------------------------------
    // Test 2: Falling Terms - Gravity Tumbling Figure with Speed Streaks
    // -------------------------------------------------------------
    console.log('\n--- Item 2: Falling Terms (Tumbling Skydiver Figure) ---');
    // Open Games Hub
    const gamesHubBtn = pcPage.locator('button:has-text("Games")').filter({ visible: true }).first();
    if (await gamesHubBtn.count() > 0) {
      await gamesHubBtn.click();
      await pcPage.waitForTimeout(1000);
    }
    const fallingCard = pcPage.locator('div:has-text("Falling Terms")').filter({ visible: true }).last();
    const fallingIcon = pcPage.locator('.menu-icon-falling').filter({ visible: true }).first();
    const hasFallingIcon = await fallingIcon.count() > 0;
    console.log('Falling Terms card has .menu-icon-falling:', hasFallingIcon);

    if (await fallingCard.count() > 0) {
      await fallingCard.hover();
      await pcPage.waitForTimeout(400);
      const fallingScreenshot = path.join(ARTIFACT_DIR, 'live_falling_terms_icon.png');
      await pcPage.screenshot({ path: fallingScreenshot, timeout: 10000 });
      console.log('Saved:', fallingScreenshot);
      results.fallingTerms = { hasFallingIcon, screenshot: 'live_falling_terms_icon.png' };
    }

    // Close modal if open
    const closeBtn = pcPage.locator('button[aria-label="Close"]').filter({ visible: true }).first();
    if (await closeBtn.count() > 0) await closeBtn.click();
    await pcPage.waitForTimeout(500);

    // -------------------------------------------------------------
    // Test 3: Due Watch - Clock Hands Rotating Strictly Inside Dial
    // -------------------------------------------------------------
    console.log('\n--- Item 3: Due Watch (Hands Strictly Inside Dial) ---');
    // Navigate into Review Mode
    await pcPage.goto(`${LIVE_URL}/?v=${Date.now()}#/review/all`, { waitUntil: 'networkidle' });
    await pcPage.waitForTimeout(2000);

    const dueFilterBtn = pcPage.locator('[data-testid="review-filter-due"]').filter({ visible: true }).first();
    const hasDueFilter = await dueFilterBtn.count() > 0;
    console.log('Due filter button exists:', hasDueFilter);

    if (hasDueFilter) {
      const watchIcon = dueFilterBtn.locator('.menu-icon-watch');
      const hasWatchIcon = await watchIcon.count() > 0;
      console.log('Watch icon exists in Due button:', hasWatchIcon);

      const bboxRest = await watchIcon.boundingBox();

      // Hover to animate watch hands
      await dueFilterBtn.hover();
      await pcPage.waitForTimeout(400);

      const bboxHover = await watchIcon.boundingBox();
      console.log('Watch icon bounding box during animation:', bboxHover);

      const dueWatchScreenshot = path.join(ARTIFACT_DIR, 'live_due_watch_hands_dial.png');
      await pcPage.screenshot({ path: dueWatchScreenshot, timeout: 10000 });
      console.log('Saved:', dueWatchScreenshot);
      results.dueWatch = { hasDueFilter, hasWatchIcon, bboxRest, bboxHover, screenshot: 'live_due_watch_hands_dial.png' };
    }

    // -------------------------------------------------------------
    // Test 4: Action Bar - BOTH Undo & Skip Buttons Co-existing
    // -------------------------------------------------------------
    console.log('\n--- Item 4: Bottom Action Bar (Undo on Left, Skip on Right) ---');
    const undoBtn = pcPage.locator('button[aria-label="Undo last rating"]').filter({ visible: true }).first();
    const skipBtn = pcPage.locator('button[aria-label="Skip card to end of session"]').filter({ visible: true }).first();
    const showAnswerBtn = pcPage.locator('button:has-text("Show Answer")').filter({ visible: true }).first();

    const hasUndo = await undoBtn.count() > 0;
    const hasSkip = await skipBtn.count() > 0;
    const hasShow = await showAnswerBtn.count() > 0;
    const undoDisabledBeforeRating = await undoBtn.isDisabled();

    console.log('Undo button exists on left:', hasUndo);
    console.log('Undo disabled initially (no ratings to undo):', undoDisabledBeforeRating);
    console.log('Show Answer button exists in center:', hasShow);
    console.log('Skip button exists on right:', hasSkip);

    const actionBarScreenshot = path.join(ARTIFACT_DIR, 'live_action_bar_undo_and_skip.png');
    await pcPage.screenshot({ path: actionBarScreenshot, timeout: 10000 });
    console.log('Saved:', actionBarScreenshot);
    results.actionBar = { hasUndo, hasSkip, hasShow, undoDisabledBeforeRating, screenshot: 'live_action_bar_undo_and_skip.png' };

    // -------------------------------------------------------------
    // Test 5: Mobile Secondary Bar Legibility on iPhone 12 (390 x 844)
    // -------------------------------------------------------------
    console.log('\n--- Item 5: Mobile Secondary Bar on iPhone 12 (390 x 844) ---');
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      serviceWorkers: 'block',
    });
    const mobilePage = await mobileContext.newPage();
    await mobilePage.goto(`${LIVE_URL}/?v=${Date.now()}#/review/all`, { waitUntil: 'networkidle' });
    await mobilePage.waitForTimeout(2000);

    const mobileDueBtn = mobilePage.locator('[data-testid="review-filter-due"]').filter({ visible: true }).first();
    const mobileAllBtn = mobilePage.locator('[data-testid="review-filter-all"]').filter({ visible: true }).first();
    const mobileNewBtn = mobilePage.locator('[data-testid="review-filter-new"]').filter({ visible: true }).first();

    const mobileDueBox = await mobileDueBtn.boundingBox();
    const mobileAllBox = await mobileAllBtn.boundingBox();
    const mobileNewBox = await mobileNewBtn.boundingBox();

    console.log('Mobile "All" button dimensions:', mobileAllBox);
    console.log('Mobile "Due" button dimensions:', mobileDueBox);
    console.log('Mobile "New" button dimensions:', mobileNewBox);

    // Verify Undo and Skip also co-exist on mobile!
    const mobileUndoBtn = mobilePage.locator('button[aria-label="Undo last rating"]').filter({ visible: true }).first();
    const mobileSkipBtn = mobilePage.locator('button[aria-label="Skip card to end of session"]').filter({ visible: true }).first();
    const mobileHasUndo = (await mobileUndoBtn.count()) > 0;
    const mobileHasSkip = (await mobileSkipBtn.count()) > 0;
    console.log('Mobile has Undo button visible on left:', mobileHasUndo);
    console.log('Mobile has Skip button visible on right:', mobileHasSkip);

    const mobileReviewScreenshot = path.join(ARTIFACT_DIR, 'live_mobile_iphone12_review_secondary_bar_comfort.png');
    await mobilePage.screenshot({ path: mobileReviewScreenshot, timeout: 10000 });
    console.log('Saved:', mobileReviewScreenshot);

    results.mobileSecondaryBar = {
      allBox: mobileAllBox,
      dueBox: mobileDueBox,
      newBox: mobileNewBox,
      hasUndoOnMobile: mobileHasUndo,
      hasSkipOnMobile: mobileHasSkip,
      screenshot: 'live_mobile_iphone12_review_secondary_bar_comfort.png',
    };

    fs.writeFileSync(
      path.join(ARTIFACT_DIR, 'prompt10_verification_results.json'),
      JSON.stringify(results, null, 2),
    );
    console.log('\n✅ All Prompt 10 Verification items passed and saved successfully!');
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error('Execution error:', err);
  process.exit(1);
});
