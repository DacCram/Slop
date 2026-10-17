/**
 * Dual-Viewport Layout & Casual Wheel Regression E2E Test Suite
 * Desktop (1440x900) and Mobile iPhone 12 Safari (390x664)
 */
import { chromium } from 'playwright-core';
import fs from 'fs';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

export async function testDesktopAndMobileRegression(overrideUrl?: string) {
  const BASE_URL = overrideUrl || process.env.BASE_URL || 'http://127.0.0.1:5188';
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  try {
    // -------------------------------------------------------------------------
    // 1. DESKTOP VIEWPORT (1440 x 900)
    // -------------------------------------------------------------------------
    const seedScript = `
      try {
        const seedData = {
          version: 1,
          decks: [
            {
              id: 'deck-sample',
              name: 'Accounting Principles',
              description: 'Debits, credits, and financial statements',
              folderId: 'folder-1',
              createdAt: Date.now(),
              updatedAt: Date.now(),
              settings: { newPerDay: 20, reviewsPerDay: 50 },
              daily: { date: '2026-10-17', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
              matchScores: [],
              cards: [
                {
                  id: 'card-1',
                  front: 'What is an asset?',
                  back: 'A resource with economic value that an individual or corporation owns or controls.',
                  reps: 2,
                  interval: 5,
                  easeFactor: 2.5,
                  dueDate: '2026-10-17',
                  state: 'review',
                },
                {
                  id: 'card-2',
                  front: 'What is a liability?',
                  back: 'Something a person or company owes, usually a sum of money.',
                  reps: 0,
                  interval: 0,
                  easeFactor: 2.5,
                  dueDate: '2026-10-17',
                  state: 'new',
                },
              ],
            },
          ],
          folders: [{ id: 'folder-1', name: 'AC116', color: 'indigo', deckIds: ['deck-sample'], createdAt: '2026-10-01' }],
          stats: { days: { '2026-10-17': 5 } },
        };
        localStorage.setItem('recall.data.v1', JSON.stringify(seedData));
      } catch (e) {}
    `;

    const desktopPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await desktopPage.addInitScript(seedScript);
    await desktopPage.goto(BASE_URL, { waitUntil: 'networkidle' });
    await desktopPage.waitForTimeout(800);

    // Verify Desktop Home widgets
    const forecastChart = desktopPage.locator('text=7-Day Forecast').first();
    await forecastChart.waitFor({ state: 'visible', timeout: 5000 });

    const activityHeatmap = desktopPage.locator('text=12-Week Activity').first();
    const isHeatmapVisible = await activityHeatmap.isVisible();
    if (!isHeatmapVisible) {
      throw new Error('12-Week Activity Heatmap is not visible on desktop home!');
    }

    // Verify Sidebar width is 256px
    const sidebar = desktopPage.locator('aside').first();
    const sidebarBox = await sidebar.boundingBox();
    if (!sidebarBox || Math.round(sidebarBox.width) !== 256) {
      throw new Error(`Desktop sidebar width expected 256px, got ${sidebarBox?.width}px`);
    }

    // Navigate to Library
    await desktopPage.locator('aside button:has-text("Library")').click();
    await desktopPage.waitForTimeout(500);

    // Verify Grid / Table view toggle buttons visible on Desktop
    await desktopPage.locator('button[aria-label="Grid View"]').waitFor({ state: 'visible', timeout: 3000 });
    await desktopPage.locator('button[aria-label="Compact Table View"]').waitFor({ state: 'visible', timeout: 3000 });

    // Verify DeckGridCard 3-column inset well [NEW | LEARN | DUE]
    await desktopPage.locator('text="NEW"').first().waitFor({ state: 'visible', timeout: 3000 });
    await desktopPage.locator('text="LEARN"').first().waitFor({ state: 'visible', timeout: 3000 });
    await desktopPage.locator('text="DUE"').first().waitFor({ state: 'visible', timeout: 3000 });

    // Open StudyOptionsModal
    const deckCard = desktopPage.locator('h3:has-text("Accounting Principles")').first();
    await deckCard.click();
    await desktopPage.waitForTimeout(500);

    const studyModal = desktopPage.locator('[data-modal="study-options"]');
    await studyModal.waitFor({ state: 'visible', timeout: 5000 });

    // Modal scrollHeight <= clientHeight on desktop (no scrollbar)
    const modalScrollInfo = await studyModal.evaluate((el) => ({
      modalScrollHeight: el.scrollHeight,
      modalClientHeight: el.clientHeight,
    }));
    if (modalScrollInfo.modalScrollHeight > modalScrollInfo.modalClientHeight + 2) {
      throw new Error(`StudyOptionsModal has vertical scrollbar on desktop: scrollHeight=${modalScrollInfo.modalScrollHeight} > clientHeight=${modalScrollInfo.modalClientHeight}`);
    }

    // Verify untruncated descriptions
    await desktopPage.locator('text="Scheduled reviews with Again, Hard, Good, and Easy rating buttons to build long-term memory."').waitFor({ state: 'visible', timeout: 3000 });
    await desktopPage.locator('text="Free study with 3D flips, circular wheel carousel, shuffle, and no rating pressure."').waitFor({ state: 'visible', timeout: 3000 });
    await desktopPage.locator('text="Timed scatter challenge to match terms and definitions as fast as possible."').waitFor({ state: 'visible', timeout: 3000 });

    // Start SRS Review
    await desktopPage.locator('button:has-text("Start Session")').click();
    await desktopPage.waitForTimeout(600);

    // In ReviewMode, Exit button must have boundingBox.x >= 256 (not covered by 256px sidebar)
    const reviewExitBtn = desktopPage.locator('button:has-text("Exit to")').first();
    await reviewExitBtn.waitFor({ state: 'visible', timeout: 5000 });
    const reviewExitBox = await reviewExitBtn.boundingBox();
    if (!reviewExitBox || reviewExitBox.x < 256) {
      throw new Error(`ReviewMode Exit button is covered by sidebar! x=${reviewExitBox?.x} < 256`);
    }

    // Card stage proportions on desktop
    const srsFlipCard = desktopPage.locator('.perspective').first();
    const srsCardBox = await srsFlipCard.boundingBox();
    if (!srsCardBox || srsCardBox.height > 540) {
      throw new Error(`ReviewMode Flashcard stretched too tall! height=${srsCardBox?.height}px`);
    }

    // Exit back to Library
    await reviewExitBtn.click();
    await desktopPage.waitForTimeout(600);

    // Open Casual Flashcard Mode
    await desktopPage.locator('aside button:has-text("Library")').click();
    await desktopPage.waitForTimeout(500);

    const deckCardAgain = desktopPage.locator('h3:has-text("Accounting Principles")').first();
    await deckCardAgain.click();
    await desktopPage.waitForTimeout(500);

    const casualOption = desktopPage.locator('text="Casual Flashcards"').first();
    await casualOption.waitFor({ state: 'visible', timeout: 5000 });
    await casualOption.click();
    await desktopPage.waitForTimeout(200);

    await desktopPage.locator('button:has-text("Start Session")').click();
    await desktopPage.waitForTimeout(600);

    // Verify Casual Exit button position (x >= 256)
    const casualExitBtn = desktopPage.locator('button:has-text("Exit to Library")').first();
    await casualExitBtn.waitFor({ state: 'visible', timeout: 5000 });
    const casualExitBox = await casualExitBtn.boundingBox();
    if (!casualExitBox || casualExitBox.x < 256) {
      throw new Error(`FlashcardMode Exit button is covered by sidebar! x=${casualExitBox?.x} < 256`);
    }

    // Verify Casual card stage proportions on desktop
    const casualCard = desktopPage.locator('.perspective').first();
    const casualCardBox = await casualCard.boundingBox();
    if (!casualCardBox || casualCardBox.height > 540) {
      throw new Error(`FlashcardMode card stretched too tall! height=${casualCardBox?.height}px`);
    }

    // Test Space flip, ArrowRight advance, and wheel dispatch
    await desktopPage.keyboard.press('Space');
    await desktopPage.waitForTimeout(160);
    await desktopPage.keyboard.press('ArrowRight');
    await desktopPage.waitForTimeout(250);
    const stage = desktopPage.locator('[data-swipeable-card="true"]').first();
    await stage.dispatchEvent('wheel', { deltaY: 60, deltaX: 0 });

    // Exit back
    await casualExitBtn.click();
    await desktopPage.waitForTimeout(600);

    // -------------------------------------------------------------------------
    // 2. MOBILE IPHONE 12 SAFARI (390 x 664)
    // -------------------------------------------------------------------------
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 664 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
    });
    await mobileContext.addInitScript(seedScript);
    const mobilePage = await mobileContext.newPage();
    await mobilePage.goto(BASE_URL, { waitUntil: 'networkidle' });
    await mobilePage.waitForTimeout(800);

    // Zero horizontal overflow
    const mobileScrollWidth = await mobilePage.evaluate(() => document.documentElement.scrollWidth);
    if (mobileScrollWidth > 391) {
      throw new Error(`Mobile page has horizontal overflow: ${mobileScrollWidth} > 390`);
    }

    // Navigate to Library on mobile via BottomNav
    const mobileLibraryNav = mobilePage.locator('nav[aria-label="Bottom Navigation"] button[aria-label="Library"]');
    await mobileLibraryNav.waitFor({ state: 'visible', timeout: 5000 });
    await mobileLibraryNav.click();
    await mobilePage.waitForTimeout(600);

    // Open StudyOptionsModal on Mobile
    const mobileDeckCard = mobilePage.locator('h3:has-text("Accounting Principles")').first();
    await mobileDeckCard.click();
    await mobilePage.waitForTimeout(500);

    const mobileModal = mobilePage.locator('[data-modal="study-options"]');
    await mobileModal.waitFor({ state: 'visible', timeout: 5000 });
    const mobileModalBox = await mobileModal.boundingBox();
    if (!mobileModalBox || mobileModalBox.height > 664) {
      throw new Error(`Mobile modal exceeds 664px screen height! height=${mobileModalBox?.height}px`);
    }

    // Start SRS Review on Mobile
    await mobilePage.locator('button:has-text("Start Session")').click();
    await mobilePage.waitForTimeout(600);

    // Verify ReviewMode zero vertical page scroll (scrollHeight <= 664)
    const mobileReviewDocHeight = await mobilePage.evaluate(() => document.documentElement.scrollHeight);
    if (mobileReviewDocHeight > 665) {
      throw new Error(`ReviewMode caused vertical page scrolling! docScrollHeight=${mobileReviewDocHeight} > 664`);
    }

    // Exit back
    const mobileExitReview = mobilePage.locator('button:has-text("Exit to")').first();
    await mobileExitReview.click();
    await mobilePage.waitForTimeout(600);

    // Enter Casual Flashcards on Mobile
    const mobileLibraryNav2 = mobilePage.locator('nav[aria-label="Bottom Navigation"] button[aria-label="Library"]');
    await mobileLibraryNav2.waitFor({ state: 'visible', timeout: 5000 });
    await mobileLibraryNav2.click();
    await mobilePage.waitForTimeout(600);

    const mobileDeckCard2 = mobilePage.locator('h3:has-text("Accounting Principles")').first();
    await mobileDeckCard2.click();
    await mobilePage.waitForTimeout(500);

    const mobileCasualOption = mobilePage.locator('text="Casual Flashcards"').first();
    await mobileCasualOption.waitFor({ state: 'visible', timeout: 5000 });
    await mobileCasualOption.click();
    await mobilePage.waitForTimeout(200);

    await mobilePage.locator('button:has-text("Start Session")').click();
    await mobilePage.waitForTimeout(600);

    // Verify FlashcardMode zero vertical page scroll (scrollHeight <= 664)
    const mobileCasualDocHeight = await mobilePage.evaluate(() => document.documentElement.scrollHeight);
    if (mobileCasualDocHeight > 665) {
      throw new Error(`FlashcardMode caused vertical page scrolling! docScrollHeight=${mobileCasualDocHeight} > 664`);
    }
  } finally {
    await browser.close();
  }
}
