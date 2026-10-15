import { chromium } from 'playwright-core';
import { spawn } from 'child_process';
import fs from 'fs';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function startServer() {
  const child = spawn('npx', ['vite', 'preview', '--port', String(PORT)], {
    shell: true,
    stdio: 'pipe',
  });

  child.stdout.on('data', (d) => process.stdout.write(`[preview] ${d}`));
  child.stderr.on('data', (d) => process.stderr.write(`[preview err] ${d}`));

  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(BASE_URL);
      if (res.ok) {
        console.log('✓ Preview server is up and responsive on', BASE_URL);
        return child;
      }
    } catch {
      // wait
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  child.kill();
  throw new Error('Server failed to start within 12 seconds');
}

async function run() {
  console.log('🚀 Launching preview server for Phase 6 Verification...');
  const server = await startServer();

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  try {
    // =========================================================================
    // 1. DESKTOP VIEWPORT (1440 x 900)
    // =========================================================================
    console.log('\n💻 [DESKTOP 1440x900] Verifying Master UX Overhaul items...');
    const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await desktop.goto(BASE_URL, { waitUntil: 'networkidle' });
    await desktop.waitForTimeout(600);

    // Navigate to Library
    console.log('  1. Navigating to LibraryView...');
    await desktop.locator('aside button:has-text("Library")').click();
    await desktop.waitForTimeout(600);

    // Check Single Import CSV button in Library
    const importButtons = await desktop.locator('button:has-text("Import CSV")').count();
    console.log(`  ✓ Number of "Import CSV" buttons in Library: ${importButtons} (expected 1)`);
    if (importButtons !== 1) {
      throw new Error(`Expected exactly 1 "Import CSV" button in LibraryView, found ${importButtons}!`);
    }

    // Check Course Cards nowrap card counts
    const courseStats = await desktop.locator('text=/\\d+ (deck|decks) · \\d+ cards/').allTextContents();
    console.log(`  ✓ Found course cards with nowrap stats:`, courseStats.slice(0, 3));
    if (courseStats.length === 0) {
      throw new Error('Course cards stats not found!');
    }

    // Check Desktop Deck Grid columns
    const gridCols = await desktop.locator('.grid.grid-cols-1.md\\:grid-cols-2.xl\\:grid-cols-3').count();
    console.log(`  ✓ Desktop 3-column deck grid present: ${gridCols > 0}`);

    // Open StudyOptionsModal
    const firstDeck = desktop.locator('div[tabindex="0"]').filter({ hasText: 'cards' }).first();
    await firstDeck.click();
    await desktop.waitForTimeout(500);

    // Start SRS Review
    console.log('  2. Testing Desktop SRS ReviewMode layout...');
    await desktop.locator('button:has-text("Start Session")').click();
    await desktop.waitForTimeout(600);

    // Verify ReviewMode card dimensions (width >= 680, height >= 400 and <= 540)
    const srsFlipCard = desktop.locator('.perspective').first();
    const srsBox = await srsFlipCard.boundingBox();
    console.log(`  ✓ ReviewMode FlipCard dimensions: ${srsBox?.width}px x ${srsBox?.height}px`);
    if (!srsBox || srsBox.width < 680 || srsBox.height < 400 || srsBox.height > 540) {
      throw new Error(`ReviewMode card size expected >= 680x400 and height <= 540, got ${srsBox?.width}x${srsBox?.height}`);
    }

    // Check Action Bar is grouped with card (not at bottom bezel)
    const showAnswerBtn = desktop.locator('button:has-text("Show Answer")');
    const answerBox = await showAnswerBtn.boundingBox();
    console.log(`  ✓ ReviewMode Action button y-position: ${answerBox?.y}px (grouped with card)`);
    if (!answerBox || answerBox.y > 800) {
      throw new Error(`ReviewMode Action button pinned to bottom of screen at y=${answerBox?.y}!`);
    }

    // Exit to Library
    await desktop.locator('button:has-text("Exit to")').first().click();
    await desktop.waitForTimeout(600);

    // Start Casual Flashcards
    console.log('  3. Testing Casual FlashcardMode True 3D Circular Wheel...');
    await desktop.locator('aside button:has-text("Library")').click();
    await desktop.waitForTimeout(500);

    const firstDeckAgain = desktop.locator('div[tabindex="0"]').filter({ hasText: 'cards' }).first();
    await firstDeckAgain.click();
    await desktop.waitForTimeout(400);

    await desktop.locator('text=Casual Flashcards (Quizlet Style)').click();
    await desktop.waitForTimeout(200);
    await desktop.locator('button:has-text("Start Session")').click();
    await desktop.waitForTimeout(600);

    // Verify Casual Card dimensions
    const casualCard = desktop.locator('[data-swipeable-card="true"]').first();
    const casualBox = await casualCard.boundingBox();
    console.log(`  ✓ Casual Mode FlipCard dimensions: ${casualBox?.width}px x ${casualBox?.height}px`);
    if (!casualBox || casualBox.width < 680 || casualBox.height < 400 || casualBox.height > 540) {
      throw new Error(`Casual card size expected >= 680x400 and height <= 540, got ${casualBox?.width}x${casualBox?.height}`);
    }

    // Advance to Card 2 to verify Peek cards on BOTH sides
    await desktop.keyboard.press('ArrowRight');
    await desktop.waitForTimeout(300);

    const leftPeek = desktop.locator('div[aria-label="Previous card in wheel"]');
    const rightPeek = desktop.locator('div[aria-label="Next card in wheel"]');
    const isLeftVisible = await leftPeek.isVisible();
    const isRightVisible = await rightPeek.isVisible();
    console.log(`  ✓ Left wheel peek card visible: ${isLeftVisible}`);
    console.log(`  ✓ Right wheel peek card visible: ${isRightVisible}`);
    if (!isLeftVisible || !isRightVisible) {
      throw new Error('Wheel peek cards are not rendered along the circular stage arc!');
    }

    // Verify Single Progress Scrubber
    const sliders = await desktop.locator('div[role="slider"]').count();
    console.log(`  ✓ Number of progress sliders/trackers: ${sliders} (expected exactly 1)`);
    if (sliders !== 1) {
      throw new Error(`Expected exactly 1 unified progress slider, found ${sliders}!`);
    }

    // Test text selection floating pill in Casual Mode
    console.log('  4. Testing Single Unified Floating Selection Pill...');
    const selectable = desktop.locator('[data-selectable-text="true"]').first();
    await selectable.selectText();
    await desktop.waitForTimeout(300);

    const highlightButtons = await desktop.locator('button:has-text("Highlight")').count();
    const copyButtons = await desktop.locator('button:has-text("Copy")').count();
    console.log(`  ✓ Selection floating buttons: Highlight=${highlightButtons}, Copy=${copyButtons}`);
    if (highlightButtons !== 1 || copyButtons !== 1) {
      throw new Error(`Expected exactly 1 Highlight and 1 Copy button, found Highlight=${highlightButtons}, Copy=${copyButtons}!`);
    }

    // Exit to Library
    await desktop.locator('button:has-text("Exit to Library")').first().click();
    await desktop.waitForTimeout(600);

    // =========================================================================
    // 2. MOBILE IPHONE 12 VIEWPORT (390 x 664)
    // =========================================================================
    console.log('\n📱 [MOBILE 390x664] Verifying Mobile Layout, Header, Flush BottomNav & Portrait Cards...');
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 664 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
    });
    const mobile = await mobileContext.newPage();
    await mobile.goto(BASE_URL, { waitUntil: 'networkidle' });
    await mobile.waitForTimeout(600);

    // 1. AppHeader visible at top === 0 and height >= 48
    const headerBox = await mobile.locator('header').first().boundingBox();
    console.log(`  ✓ Mobile AppHeader: top=${headerBox?.y}px, height=${headerBox?.height}px`);
    if (!headerBox || headerBox.y !== 0 || headerBox.height < 48) {
      throw new Error(`AppHeader is sliced or misplaced! top=${headerBox?.y}, height=${headerBox?.height}`);
    }

    // 2. BottomNav flush with bottom 664
    const bottomNavBox = await mobile.locator('nav[aria-label="Bottom Navigation"]').boundingBox();
    const bottomEdge = bottomNavBox ? bottomNavBox.y + bottomNavBox.height : 0;
    console.log(`  ✓ Mobile BottomNav: height=${bottomNavBox?.height}px, bottomEdge=${bottomEdge}px (expected 664px)`);
    if (!bottomNavBox || Math.abs(bottomEdge - 664) > 2) {
      throw new Error(`BottomNav is not flush with bottom edge! bottomEdge=${bottomEdge} != 664`);
    }

    // 3. Navigate to Library
    await mobile.locator('nav[aria-label="Bottom Navigation"] button[aria-label="Library"]').click();
    await mobile.waitForTimeout(500);

    // Open StudyOptionsModal on Mobile
    const mobileCard = mobile.locator('div[tabindex="0"]').filter({ hasText: 'cards' }).first();
    await mobileCard.click();
    await mobile.waitForTimeout(500);

    // Start SRS Review
    console.log('  3. Checking Mobile SRS Full-Height Portrait Card...');
    await mobile.locator('button:has-text("Start Session")').click();
    await mobile.waitForTimeout(600);

    // Check vertical card height >= 360px
    const mobileSrsCard = mobile.locator('.perspective').first();
    const mobileSrsBox = await mobileSrsCard.boundingBox();
    console.log(`  ✓ Mobile SRS Card dimensions: width=${mobileSrsBox?.width}px, height=${mobileSrsBox?.height}px`);
    if (!mobileSrsBox || mobileSrsBox.height < 360) {
      throw new Error(`Mobile SRS card too short! height=${mobileSrsBox?.height}px (expected >= 360px)`);
    }

    // Zero document vertical page scrolling during study
    const srsScrollHeight = await mobile.evaluate(() => document.documentElement.scrollHeight);
    console.log(`  ✓ Document scrollHeight during mobile study: ${srsScrollHeight}px (expected <= 665px)`);
    if (srsScrollHeight > 665) {
      throw new Error(`Mobile SRS caused background scrolling: scrollHeight=${srsScrollHeight} > 664`);
    }

    // Exit back
    await mobile.locator('button:has-text("Exit")').first().click();
    await mobile.waitForTimeout(500);

    // Check Casual Mode on Mobile
    console.log('  4. Checking Mobile Casual Mode Full-Height Portrait Card...');
    await mobile.locator('nav[aria-label="Bottom Navigation"] button[aria-label="Library"]').click();
    await mobile.waitForTimeout(500);

    const mobileCardAgain = mobile.locator('div[tabindex="0"]').filter({ hasText: 'cards' }).first();
    await mobileCardAgain.click();
    await mobile.waitForTimeout(400);

    await mobile.locator('text=Casual Flashcards (Quizlet Style)').click();
    await mobile.waitForTimeout(200);
    await mobile.locator('button:has-text("Start Session")').click();
    await mobile.waitForTimeout(600);

    const mobileCasualCard = mobile.locator('.perspective').first();
    const mobileCasualBox = await mobileCasualCard.boundingBox();
    console.log(`  ✓ Mobile Casual Card dimensions: width=${mobileCasualBox?.width}px, height=${mobileCasualBox?.height}px`);
    if (!mobileCasualBox || mobileCasualBox.height < 360) {
      throw new Error(`Mobile casual card too short! height=${mobileCasualBox?.height}px (expected >= 360px)`);
    }

    const casualScrollHeight = await mobile.evaluate(() => document.documentElement.scrollHeight);
    console.log(`  ✓ Document scrollHeight during casual study: ${casualScrollHeight}px (expected <= 665px)`);
    if (casualScrollHeight > 665) {
      throw new Error(`Mobile Casual Mode caused background scrolling: scrollHeight=${casualScrollHeight} > 664`);
    }

    console.log('\n🌟 ALL DUAL-VIEWPORT VERIFICATIONS PASSED WITH 100% SUCCESS!');
  } finally {
    await browser.close();
    server.kill();
  }
}

run().catch((err) => {
  console.error('\n❌ VERIFICATION FAILED:', err);
  process.exit(1);
});
