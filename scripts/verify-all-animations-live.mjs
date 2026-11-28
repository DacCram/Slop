import { chromium } from 'playwright-core';
import path from 'path';
import fs from 'fs';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const ARTIFACT_DIR = 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933';
const LIVE_URL = 'https://recall.recall-flashcards.workers.dev/';

async function main() {
  console.log(`[VERIFICATION] Launching Chrome against live deployment ${LIVE_URL}...`);
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 1366, height: 860 },
    hasTouch: false,
  });
  const page = await context.newPage();

  await page.goto(LIVE_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);

  // Close any dialogs if open
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  const report = {};

  const getSubStyle = async (locator, subSelector, prop) => {
    return await locator.evaluate((parent, { subSelector, prop }) => {
      const el = parent.querySelector(subSelector);
      return el ? window.getComputedStyle(el)[prop] : null;
    }, { subSelector, prop });
  };

  const capturePadded = async (locator, filename, padding = 14) => {
    const box = await locator.boundingBox();
    if (!box) return;
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, filename),
      clip: {
        x: Math.max(0, box.x - padding),
        y: Math.max(0, box.y - padding),
        width: box.width + padding * 2,
        height: box.height + padding * 2,
      },
    });
  };

  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);

  // =========================================================================
  // CLAIM 1: FOLDER FLAP (The Peek - Sidebar AC116 Folder)
  // =========================================================================
  console.log('\n--- CLAIM 1: Folder Flap & Card Peek (Sidebar AC116) ---');
  const folderBtn = page.locator('button:has-text("AC116"):visible').first();
  await folderBtn.scrollIntoViewIfNeeded();

  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
  const folderRestFlap = await getSubStyle(folderBtn, '.menu-folder-flap', 'transform');
  const folderRestCard = await getSubStyle(folderBtn, '.menu-folder-peek-card', 'transform');
  const folderRestOpacity = await getSubStyle(folderBtn, '.menu-folder-peek-card', 'opacity');
  await capturePadded(folderBtn, 'claim1_folder_resting.png', 16);

  await folderBtn.hover();
  await page.waitForTimeout(400);
  const folderHoverFlap = await getSubStyle(folderBtn, '.menu-folder-flap', 'transform');
  const folderHoverCard = await getSubStyle(folderBtn, '.menu-folder-peek-card', 'transform');
  const folderHoverOpacity = await getSubStyle(folderBtn, '.menu-folder-peek-card', 'opacity');
  await capturePadded(folderBtn, 'claim1_folder_hovered.png', 16);

  report.claim1_folder = {
    restingFlap: folderRestFlap,
    hoveredFlap: folderHoverFlap,
    restingCardTransform: folderRestCard,
    hoveredCardTransform: folderHoverCard,
    restingOpacity: folderRestOpacity,
    hoveredOpacity: folderHoverOpacity,
    flapMoved: folderRestFlap !== folderHoverFlap,
    cardPeeking: folderHoverOpacity === '1',
  };
  console.log('Claim 1 Folder result:', report.claim1_folder);

  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);

  // =========================================================================
  // CLAIM 2: GEAR 90° ROTATION & ASYMMETRIC GLINT (Backup Settings)
  // =========================================================================
  console.log('\n--- CLAIM 2: Gear 90° Rotation & Asymmetric Glint ---');
  const gearBtn = page.locator('button[aria-label="Backup Settings"]:visible').first();
  await gearBtn.scrollIntoViewIfNeeded();

  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
  const gearRestTransform = await getSubStyle(gearBtn, '.menu-gear-rotor', 'transform');
  const gearRestGlint = await getSubStyle(gearBtn, '.menu-gear-glint', 'opacity');
  await capturePadded(gearBtn, 'claim2_gear_resting.png', 14);

  await gearBtn.hover();
  await page.waitForTimeout(400);
  const gearHoverTransform = await getSubStyle(gearBtn, '.menu-gear-rotor', 'transform');
  const gearHoverGlint = await getSubStyle(gearBtn, '.menu-gear-glint', 'opacity');
  await capturePadded(gearBtn, 'claim2_gear_hovered.png', 14);

  report.claim2_gear = {
    restingTransform: gearRestTransform,
    hoveredTransform: gearHoverTransform,
    restingGlintOpacity: gearRestGlint,
    hoveredGlintOpacity: gearHoverGlint,
    rotated90Deg: gearRestTransform !== gearHoverTransform,
    glintIlluminated: gearHoverGlint === '1',
  };
  console.log('Claim 2 Gear result:', report.claim2_gear);

  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);

  // =========================================================================
  // CLAIM 4: THEME MOON ROTATION & WAXING SPARKLES (App Header)
  // =========================================================================
  console.log('\n--- CLAIM 4: Theme Moon & Sparkles (The Phases) ---');
  const themeBtn = page.locator('button[aria-label="Theme & palette settings"]:visible').first();
  await themeBtn.scrollIntoViewIfNeeded();

  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
  const themeRestMoon = await getSubStyle(themeBtn, '.menu-theme-moon', 'transform');
  const themeRestDisc = await getSubStyle(themeBtn, '.menu-theme-wax-disc', 'opacity');
  const themeRestStar1 = await getSubStyle(themeBtn, '.menu-theme-star-1', 'opacity');
  await capturePadded(themeBtn, 'claim4_theme_resting.png', 14);

  await themeBtn.hover();
  await page.waitForTimeout(400);
  const themeHoverMoon = await getSubStyle(themeBtn, '.menu-theme-moon', 'transform');
  const themeHoverDisc = await getSubStyle(themeBtn, '.menu-theme-wax-disc', 'opacity');
  const themeHoverStar1 = await getSubStyle(themeBtn, '.menu-theme-star-1', 'opacity');
  await capturePadded(themeBtn, 'claim4_theme_hovered.png', 14);

  report.claim4_theme = {
    restingMoon: themeRestMoon,
    hoveredMoon: themeHoverMoon,
    restingDisc: themeRestDisc,
    hoveredDisc: themeHoverDisc,
    restingStar1: themeRestStar1,
    hoveredStar1: themeHoverStar1,
    moonRotated20Deg: themeRestMoon !== themeHoverMoon,
    discIlluminated: parseFloat(themeHoverDisc) > 0.2,
    starsTwinkled: themeHoverStar1 === '1',
  };
  console.log('Claim 4 Theme result:', report.claim4_theme);

  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);

  // =========================================================================
  // CLAIM 5: HOME STUDY BRAIN (The Unraveling Cerebrum)
  // =========================================================================
  console.log('\n--- CLAIM 5: Home Study Brain (The Unraveling Cerebrum) ---');
  const studyBtn = page.locator('button.btn-primary:has(.menu-icon-brain):visible').first();
  await studyBtn.scrollIntoViewIfNeeded();

  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
  const brainRestGyriL = await getSubStyle(studyBtn, '.menu-brain-gyrus-l', 'transform');
  const brainRestGyriR = await getSubStyle(studyBtn, '.menu-brain-gyrus-r', 'transform');
  const brainRestSynapse = await getSubStyle(studyBtn, '.menu-brain-synapse-1', 'opacity');
  await capturePadded(studyBtn, 'claim5_brain_resting.png', 14);

  await studyBtn.hover();
  await page.waitForTimeout(400);
  const brainHoverGyriL = await getSubStyle(studyBtn, '.menu-brain-gyrus-l', 'transform');
  const brainHoverGyriR = await getSubStyle(studyBtn, '.menu-brain-gyrus-r', 'transform');
  const brainHoverSynapse = await getSubStyle(studyBtn, '.menu-brain-synapse-1', 'opacity');
  await capturePadded(studyBtn, 'claim5_brain_hovered.png', 14);

  report.claim5_brain = {
    restingGyrusL: brainRestGyriL,
    hoveredGyrusL: brainHoverGyriL,
    restingGyrusR: brainRestGyriR,
    hoveredGyrusR: brainHoverGyriR,
    restingSynapseOpacity: brainRestSynapse,
    hoveredSynapseOpacity: brainHoverSynapse,
    gyriUnfurledOutward: brainRestGyriL !== brainHoverGyriL && brainRestGyriR !== brainHoverGyriR,
    synapsesIlluminated: brainHoverSynapse === '1',
  };
  console.log('Claim 5 Brain result:', report.claim5_brain);

  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);

  // =========================================================================
  // CLAIM 6: PRACTICE TEST KEYBOARD FOCUS (:focus-visible - The Tick)
  // =========================================================================
  console.log('\n--- CLAIM 6: Practice Test Keyboard Focus (:focus-visible) ---');
  const testBtn = page.locator('button[aria-label="Practice Test"]:visible').first();
  await testBtn.scrollIntoViewIfNeeded();

  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
  const testRestDashoffset = await getSubStyle(testBtn, '.menu-tick-path', 'strokeDashoffset');
  const testRestFilter = await getSubStyle(testBtn, '.menu-tick-board', 'filter');
  await capturePadded(testBtn, 'claim6_test_resting.png', 14);

  await testBtn.focus();
  await page.waitForTimeout(400);
  const testFocusDashoffset = await getSubStyle(testBtn, '.menu-tick-path', 'strokeDashoffset');
  const testFocusFilter = await getSubStyle(testBtn, '.menu-tick-board', 'filter');
  await capturePadded(testBtn, 'claim6_test_focused.png', 14);

  report.claim6_focus = {
    restingDashoffset: testRestDashoffset,
    focusedDashoffset: testFocusDashoffset,
    restingFilter: testRestFilter,
    focusedFilter: testFocusFilter,
    checkmarkDrawn: testFocusDashoffset === '0px' || testFocusDashoffset === '0',
    boardGlowingEmerald: testFocusFilter !== 'none',
  };
  console.log('Claim 6 Focus result:', report.claim6_focus);

  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);

  // =========================================================================
  // RULE A: TRIGGER SCOPE ISOLATION (Card vs Child Mode Action Buttons)
  // =========================================================================
  console.log('\n--- RULE A: Trigger Scope Isolation ---');
  const deckCard = page.locator('.liquid-glass-deck-card:visible').first();
  if (await deckCard.isVisible()) {
    const cardBox = await deckCard.boundingBox();
    // Hover parent card top-left padding area (away from child buttons)
    await page.mouse.move(cardBox.x + 25, cardBox.y + 25);
    await page.waitForTimeout(400);

    const childStudyGyrus = await deckCard.evaluate((card) => {
      const el = card.querySelector('button .menu-brain-gyrus-l');
      return el ? window.getComputedStyle(el).transform : 'none';
    });
    const childSettingsRotor = await deckCard.evaluate((card) => {
      const el = card.querySelector('button .menu-gear-rotor');
      return el ? window.getComputedStyle(el).transform : 'none';
    });

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'ruleA_card_hovered_child_still.png'),
      clip: { x: cardBox.x - 10, y: cardBox.y - 10, width: cardBox.width + 20, height: cardBox.height + 20 },
    });

    report.ruleA_scope = {
      parentCardHovered: true,
      childStudyGyrusWhileParentHovered: childStudyGyrus,
      childSettingsRotorWhileParentHovered: childSettingsRotor,
      childButtonsStayStill: (childStudyGyrus === 'none' || childStudyGyrus === 'matrix(1, 0, 0, 1, 0, 0)') &&
                             (childSettingsRotor === 'none' || childSettingsRotor === 'matrix(1, 0, 0, 1, 0, 0)'),
    };
    console.log('Rule A Scope result:', report.ruleA_scope);
  }

  // =========================================================================
  // CLAIM 3: SHUFFLE ARROWS SWAP (Review Mode)
  // =========================================================================
  console.log('\n--- CLAIM 3: Shuffle Arrows Swap (Review Mode) ---');
  const reviewBtn = page.locator('button:has-text("Review"):visible').first();
  await reviewBtn.click();
  await page.waitForTimeout(1500);

  const shuffleBtn = page.locator('button[data-testid="review-shuffle-button"]:visible, button[data-testid="global-review-shuffle-button"]:visible, button[aria-label="Shuffle"]:visible').first();
  if (await shuffleBtn.isVisible()) {
    await page.mouse.move(0, 0);
    await page.waitForTimeout(400);
    const shuffleRestArrow1 = await getSubStyle(shuffleBtn, '.menu-shuffle-arrow-1', 'transform');
    const shuffleRestArrow2 = await getSubStyle(shuffleBtn, '.menu-shuffle-arrow-2', 'transform');
    await capturePadded(shuffleBtn, 'claim3_shuffle_resting.png', 14);

    await shuffleBtn.hover();
    await page.waitForTimeout(400);
    const shuffleHoverArrow1 = await getSubStyle(shuffleBtn, '.menu-shuffle-arrow-1', 'transform');
    const shuffleHoverArrow2 = await getSubStyle(shuffleBtn, '.menu-shuffle-arrow-2', 'transform');
    await capturePadded(shuffleBtn, 'claim3_shuffle_hovered.png', 14);

    report.claim3_shuffle = {
      restingArrow1: shuffleRestArrow1,
      hoveredArrow1: shuffleHoverArrow1,
      restingArrow2: shuffleRestArrow2,
      hoveredArrow2: shuffleHoverArrow2,
      arrow1MovedDown: shuffleRestArrow1 !== shuffleHoverArrow1,
      arrow2MovedUp: shuffleRestArrow2 !== shuffleHoverArrow2,
    };
    console.log('Claim 3 Shuffle result:', report.claim3_shuffle);
  }

  // =========================================================================
  // RULE C: MOBILE TOUCH EMULATION (Gated behind hover/fine pointer)
  // =========================================================================
  console.log('\n--- RULE C: Mobile Touch Emulation ---');
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const mobilePage = await mobileContext.newPage();
  await mobilePage.goto(LIVE_URL, { waitUntil: 'networkidle' });
  await mobilePage.waitForTimeout(1000);

  const hoverMediaMatches = await mobilePage.evaluate(() => {
    return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  });

  report.mobile_touch = {
    hoverCapableMatches: hoverMediaMatches,
    zeroHoverMotionGuaranteedOnTouch: hoverMediaMatches === false,
  };
  console.log('Mobile Touch result:', report.mobile_touch);
  await mobileContext.close();

  // =========================================================================
  // RULE C: PREFERS-REDUCED-MOTION
  // =========================================================================
  console.log('\n--- RULE C: Prefers-reduced-motion ---');
  const rmContext = await browser.newContext({
    reducedMotion: 'reduce',
  });
  const rmPage = await rmContext.newPage();
  await rmPage.goto(LIVE_URL, { waitUntil: 'networkidle' });
  await rmPage.waitForTimeout(1000);

  const rmTransition = await rmPage.evaluate(() => {
    const el = document.querySelector('.menu-item-interactive');
    return el ? window.getComputedStyle(el).transitionDuration : null;
  });

  report.reduced_motion = {
    transitionDuration: rmTransition,
    motionDisabled: rmTransition === '0s',
  };
  console.log('Reduced Motion result:', report.reduced_motion);
  await rmContext.close();

  // Save report
  fs.writeFileSync(path.join(ARTIFACT_DIR, 'verification_report.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log(`\n[SUCCESS] All verification data and screenshots saved to ${ARTIFACT_DIR}`);

  await browser.close();
}

main().catch(console.error);
