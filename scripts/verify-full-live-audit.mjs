import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const LIVE_URL = 'https://recall.recall-flashcards.workers.dev/';
const ARTIFACTS_DIR = 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933';

function saveArtifact(filename, buffer) {
  const p = path.join(ARTIFACTS_DIR, filename);
  fs.writeFileSync(p, buffer);
  console.log(`Saved artifact: ${filename}`);
  return p;
}

async function run() {
  console.log(`Starting live verification against ${LIVE_URL}`);
  const results = {};

  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true
  });

  /* ============================================================================================== */
  /* PART 1: DESKTOP AUDIT (1280x800)                                                               */
  /* ============================================================================================== */
  const desktopContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    hasTouch: false
  });
  const page = await desktopContext.newPage();

  // Initialize storage cleanly
  await page.goto(LIVE_URL, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.setItem('recall.onboarding.completed', 'true');
    localStorage.setItem('recall.dailyGoal.dismissed', 'true');
  });
  await page.reload({ waitUntil: 'networkidle' });

  // 1. SECTION 0: FOLDER PEEK (Sidebar, Library Course Card, Deck-card pill)
  console.log('--- SECTION 0: Folder Peek ---');
  
  // (a) Sidebar AC116 Folder
  const sidebarFolder = page.locator('button:has-text("AC116"):visible').first();
  await sidebarFolder.scrollIntoViewIfNeeded();
  const sideFolderBox = await sidebarFolder.boundingBox();
  
  // Resting
  saveArtifact('folder_sidebar_resting.png', await page.screenshot({ clip: sideFolderBox }));
  
  // Mid-animation (hover and capture at ~100ms)
  await page.mouse.move(sideFolderBox.x + sideFolderBox.width / 2, sideFolderBox.y + sideFolderBox.height / 2);
  await page.waitForTimeout(100);
  saveArtifact('folder_sidebar_mid.png', await page.screenshot({ clip: sideFolderBox }));
  
  // Settled hover
  await page.waitForTimeout(150);
  saveArtifact('folder_sidebar_settled.png', await page.screenshot({ clip: sideFolderBox }));

  // Move away
  await page.mouse.move(10, 10);
  await page.waitForTimeout(200);

  // Click AC116 sidebar folder to activate AC116 course so that its deck card and folder pill are rendered!
  await sidebarFolder.click();
  await page.waitForTimeout(600);
  await page.waitForSelector('.liquid-glass-deck-card');

  // (b) Deck-card folder pill
  const deckCardPill = page.locator('.liquid-glass-deck-card span:has(.menu-icon-folder), .liquid-glass-deck-card span:has-text("AC116")').first();
  await deckCardPill.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  saveArtifact('folder_deckpill_resting.png', await deckCardPill.screenshot());

  // Hover deck card -> deck pill peeks
  const deckCard = page.locator('.liquid-glass-deck-card').first();
  await deckCard.hover();
  await page.waitForTimeout(100);
  saveArtifact('folder_deckpill_mid.png', await deckCardPill.screenshot());
  await page.waitForTimeout(150);
  saveArtifact('folder_deckpill_settled.png', await deckCardPill.screenshot());

  // Move away
  await page.mouse.move(10, 10);
  await page.waitForTimeout(250);

  // (c) Library Course Card
  await page.click('button:has-text("Library"):visible');
  await page.waitForTimeout(500);
  const libCourseCard = page.locator('.liquid-glass-card:has-text("AC116"), button:has-text("AC116"):visible').first();
  await libCourseCard.scrollIntoViewIfNeeded();
  const libBox = await libCourseCard.boundingBox();
  saveArtifact('folder_library_resting.png', await page.screenshot({ clip: libBox }));

  await page.mouse.move(libBox.x + libBox.width / 2, libBox.y + libBox.height / 2);
  await page.waitForTimeout(100);
  saveArtifact('folder_library_mid.png', await page.screenshot({ clip: libBox }));
  await page.waitForTimeout(150);
  saveArtifact('folder_library_settled.png', await page.screenshot({ clip: libBox }));

  // 2. SECTION 1: THE BRAIN (Sidebar Review & Home Study)
  console.log('--- SECTION 1: The Brain ---');
  await page.mouse.move(10, 10);
  await page.waitForTimeout(250);

  const reviewBtn = page.locator('button:has-text("Review"):visible').first();
  await reviewBtn.scrollIntoViewIfNeeded();
  const reviewBox = await reviewBtn.boundingBox();
  saveArtifact('brain_sidebar_resting.png', await page.screenshot({ clip: reviewBox }));

  await page.mouse.move(reviewBox.x + reviewBox.width / 2, reviewBox.y + reviewBox.height / 2);
  await page.waitForTimeout(100);
  saveArtifact('brain_sidebar_mid.png', await page.screenshot({ clip: reviewBox }));
  await page.waitForTimeout(150);
  saveArtifact('brain_sidebar_settled.png', await page.screenshot({ clip: reviewBox }));

  // Return Home
  await page.click('button:has-text("Home"):visible');
  await page.waitForTimeout(400);

  // Home Study Brain
  const studyBtn = page.locator('[data-testid="home-primary-study-btn"]:visible, button:has-text("Study"):visible').first();
  await studyBtn.scrollIntoViewIfNeeded();
  const studyBox = await studyBtn.boundingBox();
  saveArtifact('brain_home_resting.png', await page.screenshot({ clip: studyBox }));

  await page.mouse.move(studyBox.x + studyBox.width / 2, studyBox.y + studyBox.height / 2);
  await page.waitForTimeout(100);
  saveArtifact('brain_home_mid.png', await page.screenshot({ clip: studyBox }));
  await page.waitForTimeout(150);
  saveArtifact('brain_home_settled.png', await page.screenshot({ clip: studyBox }));

  // 3. SECTION 2: SLOPCARDS LOGO
  console.log('--- SECTION 2: Slopcards Logo ---');
  await page.mouse.move(10, 10);
  await page.waitForTimeout(250);

  const brandBtn = page.locator('button:has-text("Slopcards"):visible, button[aria-label="Slopcards Home"]:visible, .brand-logo-card-back').first();
  const brandParent = page.locator('button:has-text("Slopcards"):visible, button[aria-label="Slopcards Home"]:visible').first();
  const brandBox = await brandParent.boundingBox();
  saveArtifact('logo_resting.png', await page.screenshot({ clip: brandBox }));

  await page.mouse.move(brandBox.x + brandBox.width / 2, brandBox.y + brandBox.height / 2);
  await page.waitForTimeout(180);
  saveArtifact('logo_fanned_hovered.png', await page.screenshot({ clip: brandBox }));

  // 4. SECTION 3: CREATIVE CATALOG SPOTLIGHTS
  console.log('--- SECTION 3: Creative Catalog ---');
  await page.mouse.move(10, 10);
  await page.waitForTimeout(200);

  // (a) Practice Test Check Draw
  const testNavBtn = page.locator('button:has-text("Practice Test"):visible, button:has-text("Test"):visible').first();
  await testNavBtn.scrollIntoViewIfNeeded();
  const testBox = await testNavBtn.boundingBox();
  saveArtifact('test_check_resting.png', await page.screenshot({ clip: testBox }));

  await page.mouse.move(testBox.x + testBox.width / 2, testBox.y + testBox.height / 2);
  await page.waitForTimeout(80); // mid-draw frame
  saveArtifact('test_check_mid_draw.png', await page.screenshot({ clip: testBox }));
  await page.waitForTimeout(150);
  saveArtifact('test_check_settled.png', await page.screenshot({ clip: testBox }));

  // (b) Gear 90deg Rotation
  await page.mouse.move(10, 10);
  await page.waitForTimeout(200);
  const gearBtn = page.locator('button[title*="Settings"]:visible, button[aria-label*="Settings"]:visible, button:has-text("Settings"):visible').first();
  await gearBtn.scrollIntoViewIfNeeded();
  const gearBox = await gearBtn.boundingBox();
  saveArtifact('gear_resting.png', await page.screenshot({ clip: gearBox }));

  await page.mouse.move(gearBox.x + gearBox.width / 2, gearBox.y + gearBox.height / 2);
  await page.waitForTimeout(180);
  saveArtifact('gear_hovered_90deg.png', await page.screenshot({ clip: gearBox }));

  // (c) Learn Mode Cap Toss
  await page.mouse.move(10, 10);
  await page.waitForTimeout(200);
  const learnBtn = page.locator('button:has-text("Learn"):visible').first();
  await learnBtn.scrollIntoViewIfNeeded();
  const learnBox = await learnBtn.boundingBox();
  saveArtifact('learn_cap_resting.png', await page.screenshot({ clip: learnBox }));

  await page.mouse.move(learnBox.x + learnBox.width / 2, learnBox.y + learnBox.height / 2);
  await page.waitForTimeout(180);
  saveArtifact('learn_cap_hovered.png', await page.screenshot({ clip: learnBox }));

  // (d) Layers Fan (Mixed Review / Combine)
  await page.mouse.move(10, 10);
  await page.waitForTimeout(200);
  const layersBtn = page.locator('button:has-text("Mixed"):visible, button:has-text("Combine"):visible').first();
  if (await layersBtn.count() > 0) {
    await layersBtn.scrollIntoViewIfNeeded();
    const lBox = await layersBtn.boundingBox();
    saveArtifact('layers_resting.png', await page.screenshot({ clip: lBox }));
    await page.mouse.move(lBox.x + lBox.width / 2, lBox.y + lBox.height / 2);
    await page.waitForTimeout(180);
    saveArtifact('layers_fanned_hovered.png', await page.screenshot({ clip: lBox }));
  }

  // 5. RULE A TRIGGER-SCOPE CHECK ON A DECK CARD
  console.log('--- RULE A: Trigger Scope on Deck Card ---');
  await page.mouse.move(10, 10);
  await page.waitForTimeout(200);
  
  // Click AC116 in sidebar so AC116 course decks are displayed!
  const ac116SideBtn = page.locator('button:has-text("AC116"):visible').first();
  await ac116SideBtn.click();
  await page.waitForTimeout(500);

  // (a) Hover the card itself -> ONLY folder peeks; Learn/Test/Edit stay still
  const firstDeck = page.locator('.liquid-glass-deck-card').first();
  await firstDeck.scrollIntoViewIfNeeded();
  const deckBounding = await firstDeck.boundingBox();
  await page.mouse.move(deckBounding.x + 40, deckBounding.y + 40);
  await page.waitForTimeout(180);
  saveArtifact('ruleA_card_hovered_mode_btns_still.png', await page.screenshot({ clip: deckBounding }));

  // (b) Hover the Learn button inside the card -> ONLY cap tosses
  const cardLearnBtn = firstDeck.locator('button:has-text("Learn"):visible, button[title*="Learn"]:visible').first();
  if (await cardLearnBtn.count() > 0) {
    const cardLearnBox = await cardLearnBtn.boundingBox();
    await page.mouse.move(cardLearnBox.x + cardLearnBox.width / 2, cardLearnBox.y + cardLearnBox.height / 2);
    await page.waitForTimeout(180);
    saveArtifact('ruleA_child_learn_hovered.png', await page.screenshot({ clip: deckBounding }));
  }

  // 6. SECTION 4 FUNCTIONAL CHECKS
  console.log('--- SECTION 4: Functional Bug Fixes ---');

  // (a) Button labels on deck card: No two buttons share a label
  const deckButtons = await firstDeck.locator('button').all();
  const deckLabels = [];
  for (const btn of deckButtons) {
    const text = (await btn.innerText()).trim();
    const aria = (await btn.getAttribute('aria-label')) || '';
    const title = (await btn.getAttribute('title')) || '';
    deckLabels.push({ text, aria, title });
  }
  console.log('Deck card button labels:', deckLabels);
  results.deckLabels = deckLabels;

  // (b) Streak card Review button relabel
  const streakReviewBtn = page.locator('button:has-text("Review streak"):visible');
  results.streakRelabelPassed = (await streakReviewBtn.count()) > 0;
  console.log('Streak card Review button relabel ("Review streak"):', results.streakRelabelPassed);

  // (c) Theme Popover Dark mode on first click
  await page.evaluate(() => {
    localStorage.setItem('recall.theme.mode', 'sepia');
    document.documentElement.setAttribute('data-mode', 'light');
    document.documentElement.setAttribute('data-tone', 'sepia');
    document.documentElement.classList.add('theme-sepia');
    document.documentElement.classList.remove('dark');
  });
  await page.reload({ waitUntil: 'networkidle' });

  const themeTrigger = page.locator('button[aria-label*="Theme"]:visible').first();
  await themeTrigger.click();
  await page.waitForTimeout(250);

  const darkBtn = page.locator('button:has-text("Dark"):visible').first();
  await darkBtn.click();
  await page.waitForTimeout(350);

  const themeCheck = await page.evaluate(() => ({
    dataMode: document.documentElement.getAttribute('data-mode'),
    dataTone: document.documentElement.getAttribute('data-tone'),
    isDarkClass: document.documentElement.classList.contains('dark'),
    isSepiaClass: document.documentElement.classList.contains('theme-sepia')
  }));
  console.log('Theme popover Dark click result:', themeCheck);
  results.themeFirstClickDark = themeCheck.dataMode === 'dark' && themeCheck.isDarkClass && !themeCheck.dataTone;

  // (d) Held press scale ~0.97x on Study button
  await page.click('button:has-text("Home"):visible');
  await page.waitForTimeout(300);
  const homeStudyBtn = page.locator('[data-testid="home-primary-study-btn"]:visible, button:has-text("Study"):visible').first();
  await homeStudyBtn.scrollIntoViewIfNeeded();
  const unpressedBox = await homeStudyBtn.boundingBox();
  
  // Press down and hold
  await page.mouse.move(unpressedBox.x + unpressedBox.width / 2, unpressedBox.y + unpressedBox.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(100);
  const pressedTransform = await homeStudyBtn.evaluate((el) => window.getComputedStyle(el).transform);
  saveArtifact('press_held_study_button.png', await page.screenshot({ clip: unpressedBox }));
  await page.mouse.up();
  console.log('Study button held-press transform:', pressedTransform);
  results.pressedTransform = pressedTransform;

  // (e) Keyboard tab to Practice Test
  await page.mouse.move(10, 10);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(200);
  saveArtifact('keyboard_focus_tab.png', await page.screenshot());

  await desktopContext.close();

  /* ============================================================================================== */
  /* PART 2: MOBILE AUDIT (390px iPhone & 360px Android)                                            */
  /* ============================================================================================== */
  console.log('--- MOBILE ADDENDUM AUDIT ---');

  const mobileViewports = [
    { width: 390, height: 844, name: '390x844_iOS' },
    { width: 360, height: 740, name: '360x740_Android' }
  ];

  for (const vp of mobileViewports) {
    console.log(`Checking mobile fitting and tap at ${vp.name}...`);
    const mContext = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: true,
      userAgent: vp.name.includes('iOS')
        ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.5 Mobile/15E148 Safari/604.1'
        : 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Mobile Safari/537.36'
    });
    const mPage = await mContext.newPage();
    await mPage.goto(LIVE_URL, { waitUntil: 'networkidle' });
    await mPage.evaluate(() => {
      localStorage.setItem('recall.onboarding.completed', 'true');
      localStorage.setItem('recall.dailyGoal.dismissed', 'true');
    });
    await mPage.reload({ waitUntil: 'networkidle' });

    // (a) Gating check: matchMedia hover is false
    const hoverMatch = await mPage.evaluate(() => window.matchMedia('(hover: hover) and (pointer: fine)').matches);
    console.log(`[${vp.name}] matchMedia (hover: hover) and (pointer: fine):`, hoverMatch);
    results[`hover_false_${vp.name}`] = !hoverMatch;

    // (b) Fitting check on Home
    const homeFit = await mPage.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      overflowing: document.documentElement.scrollWidth > window.innerWidth
    }));
    console.log(`[${vp.name}] Home fit:`, homeFit);
    saveArtifact(`mobile_fitting_home_${vp.name}.png`, await mPage.screenshot());

    // (c) Tap BottomNav Library -> Navigates, Library stays active/on
    const libNavBtn = mPage.locator('nav[aria-label="Bottom Navigation"] button[aria-label="Library"]:visible').first();
    await libNavBtn.tap();
    await mPage.waitForTimeout(400);

    const libFit = await mPage.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      overflowing: document.documentElement.scrollWidth > window.innerWidth,
      isLibraryActive: document.querySelector('nav[aria-label="Bottom Navigation"] button[aria-label="Library"]')?.getAttribute('aria-current') === 'page'
    }));
    console.log(`[${vp.name}] Library fit & active state:`, libFit);
    saveArtifact(`mobile_tap_library_active_${vp.name}.png`, await mPage.screenshot());

    // (d) Tap AC116 course card on Library
    // (d) Open Navigation Drawer on Mobile
    const menuBtn = mPage.locator('button[aria-label="Toggle navigation drawer"]:visible, button[aria-label="Open sidebar menu"]:visible').first();
    if (await menuBtn.count() > 0) {
      await menuBtn.click();
      await mPage.waitForTimeout(400);
      saveArtifact(`mobile_drawer_open_${vp.name}.png`, await mPage.screenshot());

      const drawerFit = await mPage.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        overflowing: document.documentElement.scrollWidth > window.innerWidth
      }));
      console.log(`[${vp.name}] Drawer fit:`, drawerFit);

      // (e) Tap AC116 course folder in drawer
      const drawerFolder = mPage.locator('button:has-text("AC116"):visible').first();
      if (await drawerFolder.count() > 0) {
        await drawerFolder.click();
        await mPage.waitForTimeout(400);
        saveArtifact(`mobile_tap_course_folder_${vp.name}.png`, await mPage.screenshot());
      }

      // (f) Re-open drawer and tap Settings
      if (await menuBtn.count() > 0) {
        await menuBtn.click();
        await mPage.waitForTimeout(400);
      }
      const settingsRow = mPage.locator('button:has-text("Settings"):visible').first();
      if (await settingsRow.count() > 0) {
        await settingsRow.click();
        await mPage.waitForTimeout(400);
        saveArtifact(`mobile_settings_dialog_${vp.name}.png`, await mPage.screenshot());
        const settingsFit = await mPage.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          overflowing: document.documentElement.scrollWidth > window.innerWidth
        }));
        console.log(`[${vp.name}] Settings dialog fit:`, settingsFit);
      }
    }

    await mContext.close();
  }

  // 7. PREFERS-REDUCED-MOTION
  console.log('--- PREFERS-REDUCED-MOTION CHECK ---');
  const prmContext = await browser.newContext({
    reducedMotion: 'reduce',
    viewport: { width: 1280, height: 800 }
  });
  const prmPage = await prmContext.newPage();
  await prmPage.goto(LIVE_URL, { waitUntil: 'networkidle' });
  const prmActive = await prmPage.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  console.log('prefers-reduced-motion active:', prmActive);
  results.prefersReducedMotion = prmActive;
  await prmContext.close();

  await browser.close();

  fs.writeFileSync('scripts/live_audit_summary.json', JSON.stringify(results, null, 2));
  console.log('Verification completed successfully!');
}

run().catch((err) => {
  console.error('Audit failed with error:', err);
  process.exit(1);
});
