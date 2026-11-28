import { chromium } from 'playwright-core';
import path from 'node:path';

const ARTIFACTS_DIR = 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933';
const LIVE_URL = 'https://recall.recall-flashcards.workers.dev';
const CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

async function main() {
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });

  // 1. Desktop PC verification (1280x800)
  console.log('--- 1. DESKTOP PC (1280x800) ---');
  const pcContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    hasTouch: false,
  });
  const pcPage = await pcContext.newPage();
  await pcPage.goto(LIVE_URL, { waitUntil: 'networkidle' });
  await pcPage.evaluate(() => document.fonts.ready);
  await pcPage.waitForTimeout(1000);

  // Click primary study button to enter review mode
  const studyBtn = pcPage.locator('[data-testid="home-primary-study-btn"]:visible').first();
  await studyBtn.click();
  await pcPage.waitForTimeout(1200);

  // Take Desktop unrevealed screenshot
  await pcPage.screenshot({
    path: path.join(ARTIFACTS_DIR, 'live_desktop_review_unrevealed.png'),
    fullPage: false,
  });
  console.log('Saved live_desktop_review_unrevealed.png');

  // Measure PC gap between card and action button
  const pcMetrics = await pcPage.evaluate(() => {
    const card = document.querySelector('[data-swipeable-card="true"]');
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
      gap: Math.round(btnRect.top - cardRect.bottom),
      windowHeight: window.innerHeight,
    };
  });
  console.log('Desktop PC Metrics:', pcMetrics);

  // Click Show Answer
  const pcShowBtn = pcPage.locator('button:has-text("Show Answer"):visible').first();
  await pcShowBtn.click();
  await pcPage.waitForTimeout(600);

  await pcPage.screenshot({
    path: path.join(ARTIFACTS_DIR, 'live_desktop_review_revealed.png'),
    fullPage: false,
  });
  console.log('Saved live_desktop_review_revealed.png');

  await pcContext.close();

  // 2. Mobile iPhone 12 (390x844)
  console.log('\n--- 2. MOBILE IPHONE 12 (390x844) ---');
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  const mobilePage = await mobileContext.newPage();
  await mobilePage.goto(LIVE_URL, { waitUntil: 'networkidle' });
  await mobilePage.evaluate(() => document.fonts.ready);
  await mobilePage.waitForTimeout(1000);

  // Click primary study button on mobile
  const mStudyBtn = mobilePage.locator('[data-testid="home-primary-study-btn"]:visible').first();
  await mStudyBtn.click();
  await mobilePage.waitForTimeout(1200);

  // Take mobile unrevealed screenshot
  await mobilePage.screenshot({
    path: path.join(ARTIFACTS_DIR, 'live_iphone12_review_unrevealed.png'),
    fullPage: false,
  });
  console.log('Saved live_iphone12_review_unrevealed.png');

  // Measure Mobile unrevealed metrics
  const mUnrevealed = await mobilePage.evaluate(() => {
    const card = document.querySelector('[data-swipeable-card="true"]');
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
      hasHorizontalScroll: middleBar ? (middleBar.scrollWidth > middleBar.clientWidth) : false
    };
  });
  console.log('Mobile Unrevealed Metrics:', mUnrevealed);

  // Click Show Answer on mobile
  const mShowBtn = mobilePage.locator('button:has-text("Show Answer"):visible').first();
  await mShowBtn.click();
  await mobilePage.waitForTimeout(600);

  // Take mobile revealed screenshot
  await mobilePage.screenshot({
    path: path.join(ARTIFACTS_DIR, 'live_iphone12_review_revealed.png'),
    fullPage: false,
  });
  console.log('Saved live_iphone12_review_revealed.png');

  // Measure rating buttons elevation
  const mRatingMetrics = await mobilePage.evaluate(() => {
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
  console.log('Mobile Rating Buttons Elevation:', mRatingMetrics);

  // Open Edit Card modal on mobile
  const editBtn = mobilePage.locator('button[aria-label="Edit card (E)"]:visible').first();
  if (await editBtn.isVisible()) {
    await editBtn.click();
    await mobilePage.waitForTimeout(800);
    await mobilePage.screenshot({
      path: path.join(ARTIFACTS_DIR, 'live_iphone12_edit_modal_apple.png'),
      fullPage: false,
    });
    console.log('Saved live_iphone12_edit_modal_apple.png');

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
  console.log('\n--- VERIFICATION FINISHED SUCCESSFULLY ---');
}

main().catch(console.error);
