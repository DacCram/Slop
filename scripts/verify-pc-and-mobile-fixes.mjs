import { chromium } from 'playwright-core';
import path from 'node:path';

const ARTIFACTS_DIR = 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933';
const LIVE_URL = 'https://recall.recall-flashcards.workers.dev';
const CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

async function run() {
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  console.log('1. Testing Desktop PC layout (1280x800)...');
  const pcContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    hasTouch: false,
  });
  const pcPage = await pcContext.newPage();
  await pcPage.goto(LIVE_URL, { waitUntil: 'networkidle', timeout: 30000 });
  await pcPage.evaluate(() => document.fonts.ready);
  await pcPage.waitForTimeout(1000);

  // Navigate to review mode
  const deck = pcPage.locator('.course-deck-card, [data-testid^="deck-card-"]:visible').first();
  if (await deck.isVisible()) {
    await deck.click();
    await pcPage.waitForTimeout(1500);
  }

  // Desktop unrevealed screenshot
  await pcPage.screenshot({
    path: path.join(ARTIFACTS_DIR, 'live_desktop_review_unrevealed.png'),
    fullPage: false,
    timeout: 10000,
  });
  console.log('Saved live_desktop_review_unrevealed.png');

  // Measure distance between card and Show Answer button on PC
  const pcMetrics = await pcPage.evaluate(() => {
    const card = document.querySelector('[data-swipeable-card="true"]') || document.querySelector('.study-stage-aurora > div');
    const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.includes('Show Answer'));
    if (!card || !btn) return null;
    const cardRect = card.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    return {
      cardTop: Math.round(cardRect.top),
      cardBottom: Math.round(cardRect.bottom),
      cardHeight: Math.round(cardRect.height),
      btnTop: Math.round(btnRect.top),
      btnBottom: Math.round(btnRect.bottom),
      gapBetweenCardAndBtn: Math.round(btnRect.top - cardRect.bottom),
      windowHeight: window.innerHeight
    };
  });
  console.log('Desktop PC Metrics:', pcMetrics);

  // Click Show Answer on Desktop
  const showAnswerBtn = pcPage.locator('button:has-text("Show Answer"):visible').first();
  if (await showAnswerBtn.isVisible()) {
    await showAnswerBtn.click();
    await pcPage.waitForTimeout(600);
    await pcPage.screenshot({
      path: path.join(ARTIFACTS_DIR, 'live_desktop_review_revealed.png'),
      fullPage: false,
      timeout: 10000,
    });
    console.log('Saved live_desktop_review_revealed.png');
  }
  await pcContext.close();

  console.log('2. Testing Mobile iPhone 12 layout (390x844)...');
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  const mobilePage = await mobileContext.newPage();
  await mobilePage.goto(LIVE_URL, { waitUntil: 'networkidle', timeout: 30000 });
  await mobilePage.evaluate(() => document.fonts.ready);
  await mobilePage.waitForTimeout(1000);

  // Go to review mode on mobile via visible deck card
  const mobileDeck = mobilePage.locator('.course-deck-card, [data-testid^="deck-card-"]:visible').first();
  if (await mobileDeck.isVisible()) {
    await mobileDeck.click();
    await mobilePage.waitForTimeout(1500);
  }

  // Mobile unrevealed screenshot
  await mobilePage.screenshot({
    path: path.join(ARTIFACTS_DIR, 'live_iphone12_review_unrevealed.png'),
    fullPage: false,
    timeout: 10000,
  });
  console.log('Saved live_iphone12_review_unrevealed.png');

  // Measure card height, stage height, and middle bar scrolling on mobile
  const mobileMetrics = await mobilePage.evaluate(() => {
    const card = document.querySelector('[data-swipeable-card="true"]') || document.querySelector('.study-stage-aurora > div');
    const stage = document.querySelector('.study-stage-aurora');
    const showBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.includes('Show Answer'));
    const middleBar = document.querySelector('header')?.nextElementSibling;
    const cardRect = card ? card.getBoundingClientRect() : null;
    const stageRect = stage ? stage.getBoundingClientRect() : null;
    const btnRect = showBtn ? showBtn.getBoundingClientRect() : null;
    return {
      windowHeight: window.innerHeight,
      cardHeight: cardRect ? Math.round(cardRect.height) : null,
      cardBottom: cardRect ? Math.round(cardRect.bottom) : null,
      btnTop: btnRect ? Math.round(btnRect.top) : null,
      btnBottom: btnRect ? Math.round(btnRect.bottom) : null,
      stageHeight: stageRect ? Math.round(stageRect.height) : null,
      middleBarScrollWidth: middleBar ? Math.round(middleBar.scrollWidth) : null,
      middleBarClientWidth: middleBar ? Math.round(middleBar.clientWidth) : null,
      middleBarHasScroll: middleBar ? (middleBar.scrollWidth > middleBar.clientWidth) : null
    };
  });
  console.log('Mobile Unrevealed Metrics:', mobileMetrics);

  // Click Show Answer or Flip card on mobile
  const mobileShowBtn = mobilePage.locator('button:has-text("Show Answer"):visible').first();
  if (await mobileShowBtn.isVisible()) {
    await mobileShowBtn.click();
  } else {
    const cardEl = mobilePage.locator('.perspective [role="button"]').first();
    if (await cardEl.isVisible()) {
      await cardEl.click();
    }
  }
  await mobilePage.waitForTimeout(600);

  await mobilePage.screenshot({
    path: path.join(ARTIFACTS_DIR, 'live_iphone12_review_revealed.png'),
    fullPage: false,
    timeout: 10000,
  });
  console.log('Saved live_iphone12_review_revealed.png');

  // Measure rating buttons elevation from bottom
  const ratingMetrics = await mobilePage.evaluate(() => {
    const againBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.includes('Again'));
    if (!againBtn) return null;
    const rect = againBtn.getBoundingClientRect();
    return {
      windowHeight: window.innerHeight,
      btnTop: Math.round(rect.top),
      btnBottom: Math.round(rect.bottom),
      bottomOffset: Math.round(window.innerHeight - rect.bottom),
      btnHeight: Math.round(rect.height)
    };
  });
  console.log('Mobile Rating Buttons offset from screen bottom:', ratingMetrics);

  // Open Edit modal on mobile
  const editBtn = mobilePage.locator('button[title*="Edit card"], button[aria-label*="Edit"]:visible').first();
  if (await editBtn.isVisible()) {
    await editBtn.click();
    await mobilePage.waitForTimeout(800);
    await mobilePage.screenshot({
      path: path.join(ARTIFACTS_DIR, 'live_iphone12_edit_modal_apple.png'),
      fullPage: false,
      timeout: 10000,
    });
    console.log('Saved live_iphone12_edit_modal_apple.png');

    // Check modal styles: rounded corners and insets
    const modalMetrics = await mobilePage.evaluate(() => {
      const modal = document.querySelector('[role="dialog"]');
      if (!modal) return null;
      const computed = window.getComputedStyle(modal);
      const rect = modal.getBoundingClientRect();
      return {
        borderRadius: computed.borderRadius,
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        top: Math.round(rect.top),
        left: Math.round(rect.left),
        windowWidth: window.innerWidth,
        windowHeight: window.innerHeight
      };
    });
    console.log('Mobile Edit Modal Metrics:', modalMetrics);
  }

  await mobileContext.close();
  await browser.close();
  console.log('All verifications complete.');
}

run().catch(err => {
  console.error('Error during verification:', err);
  process.exit(1);
});
