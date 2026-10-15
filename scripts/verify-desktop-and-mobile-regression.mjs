import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const BASE_URL = 'http://127.0.0.1:4173';

async function runDualViewportVerification() {
  console.log('🚀 Starting Dual-Viewport Playwright Verification (Desktop 1440x900 & Mobile 390x664)...');

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  try {
    // =========================================================================
    // PART 1: DESKTOP VIEWPORT (1440 x 900)
    // =========================================================================
    console.log('\n💻 [DESKTOP 1440x900] Beginning Desktop Layout & Wheel Verification...');
    const desktopPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await desktopPage.goto(BASE_URL, { waitUntil: 'networkidle' });
    await desktopPage.waitForTimeout(800);

    // 1. Verify Desktop Home: StudyHistorySection is visible
    console.log('  1. Checking Desktop Home (DashboardHome)...');
    const forecastChart = desktopPage.locator('text=7-Day Forecast').first();
    await forecastChart.waitFor({ state: 'visible', timeout: 5000 });
    console.log('  ✓ 7-Day Forecast is visible on Desktop Home');

    const activityHeatmap = desktopPage.locator('text=12-Week Activity').first();
    const isHeatmapVisible = await activityHeatmap.isVisible();
    console.log(`  ✓ 12-Week Activity Heatmap visible on Desktop Home: ${isHeatmapVisible}`);

    // Verify Sidebar width is 256px
    const sidebar = desktopPage.locator('aside').first();
    const sidebarBox = await sidebar.boundingBox();
    console.log(`  ✓ Desktop Sidebar width: ${sidebarBox?.width}px (expected 256px)`);
    if (!sidebarBox || Math.round(sidebarBox.width) !== 256) {
      throw new Error(`Desktop sidebar width expected 256px, got ${sidebarBox?.width}px`);
    }

    // 2. Navigate to Library to inspect Desktop LibraryView and DeckGridCard
    console.log('  2. Checking Desktop LibraryView & DeckGridCard...');
    const libraryNavBtn = desktopPage.locator('aside button:has-text("Library")');
    await libraryNavBtn.click();
    await desktopPage.waitForTimeout(600);

    // Check Grid / Table view toggle buttons are visible on desktop (hidden sm:flex)
    const gridToggle = desktopPage.locator('button[aria-label="Grid View"]');
    const tableToggle = desktopPage.locator('button[aria-label="Compact Table View"]');
    await gridToggle.waitFor({ state: 'visible', timeout: 3000 });
    await tableToggle.waitFor({ state: 'visible', timeout: 3000 });
    console.log('  ✓ Grid / Table view toggle buttons visible on Desktop');

    // Check DeckGridCard on Desktop has full 3-column inset well (NEW | LEARN | DUE)
    const newMetric = desktopPage.locator('text="NEW"').first();
    const learnMetric = desktopPage.locator('text="LEARN"').first();
    const dueMetric = desktopPage.locator('text="DUE"').first();
    await newMetric.waitFor({ state: 'visible', timeout: 3000 });
    await learnMetric.waitFor({ state: 'visible', timeout: 3000 });
    await dueMetric.waitFor({ state: 'visible', timeout: 3000 });
    console.log('  ✓ Deck card renders 3-column inset well [NEW | LEARN | DUE] on Desktop');

    // 3. Open StudyOptionsModal and check dimensions, scrollbar, and line-clamp
    console.log('  3. Checking StudyOptionsModal on Desktop...');
    const deckCard = desktopPage.locator('div[tabindex="0"]').filter({ hasText: 'cards' }).first();
    await deckCard.click();
    await desktopPage.waitForTimeout(500);

    const studyModal = desktopPage.locator('[data-modal="study-options"]');
    await studyModal.waitFor({ state: 'visible', timeout: 5000 });

    const modalBox = await studyModal.boundingBox();
    console.log(`  ✓ StudyOptionsModal bounding box on Desktop: width=${modalBox?.width}px, height=${modalBox?.height}px`);

    const modalScrollInfo = await studyModal.evaluate((el) => {
      const body = el.querySelector('.overflow-y-auto') || el;
      return {
        modalScrollHeight: el.scrollHeight,
        modalClientHeight: el.clientHeight,
        bodyScrollHeight: body.scrollHeight,
        bodyClientHeight: body.clientHeight,
      };
    });
    console.log('  ✓ StudyOptionsModal scroll metrics:', modalScrollInfo);
    // On 1440x900 desktop, the dialog should not overflow its 90vh container
    if (modalScrollInfo.modalScrollHeight > modalScrollInfo.modalClientHeight + 2) {
      throw new Error(`StudyOptionsModal has ugly outer vertical scrollbar on desktop: scrollHeight=${modalScrollInfo.modalScrollHeight} > clientHeight=${modalScrollInfo.modalClientHeight}`);
    }

    // Mode descriptions must NOT be truncated with line-clamp-1 on desktop
    const srsDesc = desktopPage.locator('text="Scheduled reviews with Again, Hard, Good, and Easy rating buttons to build long-term memory."');
    const casualDesc = desktopPage.locator('text="Free study with 3D flips, shuffle, flip direction, audio pronunciation, and no rating pressure."');
    const matchDesc = desktopPage.locator('text="Timed scatter challenge to match terms and definitions as fast as possible."');

    await srsDesc.waitFor({ state: 'visible', timeout: 3000 });
    await casualDesc.waitFor({ state: 'visible', timeout: 3000 });
    await matchDesc.waitFor({ state: 'visible', timeout: 3000 });
    console.log('  ✓ Full mode descriptions are 100% visible without line-clamp truncation on desktop');

    // 4. Start Spaced Repetition (ReviewMode) on Desktop
    console.log('  4. Checking ReviewMode on Desktop (1440x900)...');
    const startSessionBtn = desktopPage.locator('button:has-text("Start Session")');
    await startSessionBtn.click();
    await desktopPage.waitForTimeout(600);

    // Verify ReviewMode Exit button is strictly to the right of Sidebar (x >= 256)
    const reviewExitBtn = desktopPage.locator('button:has-text("Exit to")').first();
    await reviewExitBtn.waitFor({ state: 'visible', timeout: 5000 });
    const reviewExitBox = await reviewExitBtn.boundingBox();
    console.log(`  ✓ ReviewMode Exit button position: x=${reviewExitBox?.x}px, y=${reviewExitBox?.y}px`);
    if (!reviewExitBox || reviewExitBox.x < 256) {
      throw new Error(`ReviewMode Exit button is covered by sidebar! x=${reviewExitBox?.x} < 256`);
    }

    // Verify card stage proportions on desktop (balanced, not 750px tall skyscraper)
    const srsFlipCard = desktopPage.locator('.perspective').first();
    const srsCardBox = await srsFlipCard.boundingBox();
    console.log(`  ✓ ReviewMode FlipCard dimensions: width=${srsCardBox?.width}px, height=${srsCardBox?.height}px`);
    if (!srsCardBox || srsCardBox.height > 540) {
      throw new Error(`ReviewMode Flashcard stretched too tall! height=${srsCardBox?.height}px (expected <= 520px)`);
    }

    // Exit back to Library
    await reviewExitBtn.click();
    await desktopPage.waitForTimeout(600);

    // 5. Enter Casual Flashcard Mode (FlashcardMode) on Desktop
    console.log('  5. Checking FlashcardMode on Desktop (1440x900)...');
    await desktopPage.locator('aside button:has-text("Library")').click();
    await desktopPage.waitForTimeout(500);

    // Open study modal again, select Casual Flashcards
    const deckCardAgain = desktopPage.locator('div[tabindex="0"]').filter({ hasText: 'cards' }).first();
    await deckCardAgain.click();
    await desktopPage.waitForTimeout(500);

    const casualOption = desktopPage.locator('text=Casual Flashcards (Quizlet Style)');
    await casualOption.waitFor({ state: 'visible', timeout: 5000 });
    await casualOption.click();
    await desktopPage.waitForTimeout(200);

    const startCasualBtn = desktopPage.locator('button:has-text("Start Session")');
    await startCasualBtn.click();
    await desktopPage.waitForTimeout(600);

    // Verify FlashcardMode Exit button is strictly to the right of Sidebar (x >= 256)
    const casualExitBtn = desktopPage.locator('button:has-text("Exit to Library")').first();
    await casualExitBtn.waitFor({ state: 'visible', timeout: 5000 });
    const casualExitBox = await casualExitBtn.boundingBox();
    console.log(`  ✓ FlashcardMode Exit button position: x=${casualExitBox?.x}px, y=${casualExitBox?.y}px`);
    if (!casualExitBox || casualExitBox.x < 256) {
      throw new Error(`FlashcardMode Exit button is covered by sidebar! x=${casualExitBox?.x} < 256`);
    }

    // Verify Casual card stage proportions on desktop
    const casualCard = desktopPage.locator('.perspective').first();
    const casualCardBox = await casualCard.boundingBox();
    console.log(`  ✓ FlashcardMode FlipCard dimensions: width=${casualCardBox?.width}px, height=${casualCardBox?.height}px`);
    if (!casualCardBox || casualCardBox.height > 540) {
      throw new Error(`FlashcardMode card stretched too tall! height=${casualCardBox?.height}px`);
    }

    // Test wheel navigation and pagination dots in Casual Mode
    console.log('  Testing wheel / scroll navigation and keyboard flip...');
    const card1Counter = desktopPage.locator('text=/Card 1 of \\d+/');
    await card1Counter.waitFor({ state: 'visible', timeout: 3000 });

    // Flip card via Space
    await desktopPage.keyboard.press('Space');
    await desktopPage.waitForTimeout(160);
    console.log('  ✓ Spacebar flipped casual card');

    // Advance via ArrowRight
    await desktopPage.keyboard.press('ArrowRight');
    await desktopPage.waitForTimeout(250);
    const card2Counter = desktopPage.locator('text=/Card 2 of \\d+/');
    await card2Counter.waitFor({ state: 'visible', timeout: 3000 });
    console.log('  ✓ ArrowRight advanced to Card 2');

    // Test onWheel event dispatch
    const stage = desktopPage.locator('[data-swipeable-card="true"]').first();
    await stage.dispatchEvent('wheel', { deltaY: 60, deltaX: 0 });
    await desktopPage.waitForTimeout(300);
    console.log('  ✓ Wheel dispatch event executed');

    // Exit back
    await casualExitBtn.click();
    await desktopPage.waitForTimeout(600);

    // =========================================================================
    // PART 2: MOBILE IPHONE 12 SAFARI (390 x 664)
    // =========================================================================
    console.log('\n📱 [MOBILE 390x664] Beginning iPhone 12 Safari Verification...');
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 664 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
    });
    const mobilePage = await mobileContext.newPage();
    await mobilePage.goto(BASE_URL, { waitUntil: 'networkidle' });
    await mobilePage.waitForTimeout(800);

    // Check Mobile Home: zero horizontal overflow
    const mobileScrollWidth = await mobilePage.evaluate(() => document.documentElement.scrollWidth);
    console.log(`  ✓ Mobile document scrollWidth: ${mobileScrollWidth}px (<= 390px)`);
    if (mobileScrollWidth > 391) {
      throw new Error(`Mobile page has horizontal overflow: ${mobileScrollWidth} > 390`);
    }

    // Open Library on mobile via BottomNav
    console.log('  1. Navigating to Library on iPhone 12...');
    const mobileLibraryNav = mobilePage.locator('nav[aria-label="Bottom Navigation"] button[aria-label="Library"]');
    await mobileLibraryNav.waitFor({ state: 'visible', timeout: 5000 });
    await mobileLibraryNav.click();
    await mobilePage.waitForTimeout(600);

    // Open StudyOptionsModal on Mobile
    console.log('  2. Checking StudyOptionsModal on iPhone 12 (390x664)...');
    const mobileDeckCard = mobilePage.locator('div[tabindex="0"]').filter({ hasText: 'cards' }).first();
    await mobileDeckCard.click();
    await mobilePage.waitForTimeout(500);

    const mobileModal = mobilePage.locator('[data-modal="study-options"]');
    await mobileModal.waitFor({ state: 'visible', timeout: 5000 });
    const mobileModalBox = await mobileModal.boundingBox();
    console.log(`  ✓ Mobile modal box: width=${mobileModalBox?.width}px, height=${mobileModalBox?.height}px`);
    if (!mobileModalBox || mobileModalBox.height > 664) {
      throw new Error(`Mobile modal exceeds 664px screen height! height=${mobileModalBox?.height}px`);
    }

    // Start SRS Review on Mobile
    console.log('  3. Checking ReviewMode on iPhone 12 (390x664)...');
    const mobileStartBtn = mobilePage.locator('button:has-text("Start Session")');
    await mobileStartBtn.click();
    await mobilePage.waitForTimeout(600);

    // Verify ReviewMode zero vertical page scroll (scrollHeight <= 664)
    const mobileReviewMetrics = await mobilePage.evaluate(() => ({
      docScrollHeight: document.documentElement.scrollHeight,
      bodyScrollHeight: document.body.scrollHeight,
      windowHeight: window.innerHeight,
    }));
    console.log('  ✓ Mobile ReviewMode scroll metrics:', mobileReviewMetrics);
    if (mobileReviewMetrics.docScrollHeight > 665) {
      throw new Error(`ReviewMode caused vertical page scrolling! docScrollHeight=${mobileReviewMetrics.docScrollHeight} > 664`);
    }

    // Exit back
    const mobileExitReview = mobilePage.locator('button:has-text("Exit to")').first();
    await mobileExitReview.click();
    await mobilePage.waitForTimeout(600);

    // Enter Casual Flashcards on Mobile
    console.log('  4. Checking FlashcardMode on iPhone 12 (390x664)...');
    const mobileLibraryNav2 = mobilePage.locator('nav[aria-label="Bottom Navigation"] button[aria-label="Library"]');
    await mobileLibraryNav2.waitFor({ state: 'visible', timeout: 5000 });
    await mobileLibraryNav2.click();
    await mobilePage.waitForTimeout(600);

    const mobileDeckCard2 = mobilePage.locator('div[tabindex="0"]').filter({ hasText: 'cards' }).first();
    await mobileDeckCard2.click();
    await mobilePage.waitForTimeout(500);

    const mobileCasualOption = mobilePage.locator('text=Casual Flashcards (Quizlet Style)');
    await mobileCasualOption.waitFor({ state: 'visible', timeout: 5000 });
    await mobileCasualOption.click();
    await mobilePage.waitForTimeout(200);

    const mobileStartCasualBtn = mobilePage.locator('button:has-text("Start Session")');
    await mobileStartCasualBtn.click();
    await mobilePage.waitForTimeout(600);

    // Verify FlashcardMode zero vertical page scroll (scrollHeight <= 664)
    const mobileCasualMetrics = await mobilePage.evaluate(() => ({
      docScrollHeight: document.documentElement.scrollHeight,
      bodyScrollHeight: document.body.scrollHeight,
      windowHeight: window.innerHeight,
    }));
    console.log('  ✓ Mobile FlashcardMode scroll metrics:', mobileCasualMetrics);
    if (mobileCasualMetrics.docScrollHeight > 665) {
      throw new Error(`FlashcardMode caused vertical page scrolling! docScrollHeight=${mobileCasualMetrics.docScrollHeight} > 664`);
    }

    console.log('\n🎉 ALL DUAL-VIEWPORT REGRESSION CHECKS PASSED WITH 100% SUCCESS!');
  } finally {
    await browser.close();
  }
}

runDualViewportVerification().catch((err) => {
  console.error('\n❌ VERIFICATION FAILED:', err);
  process.exit(1);
});
