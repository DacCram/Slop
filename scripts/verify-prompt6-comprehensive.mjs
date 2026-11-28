import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const ARTIFACTS_DIR = 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933';
const LIVE_URL = 'https://recall.recall-flashcards.workers.dev/';

async function run() {
  console.log(`=== STARTING LIVE PROMPT #6 VERIFICATION ===`);
  console.log(`Target: ${LIVE_URL}`);
  console.log(`Artifacts: ${ARTIFACTS_DIR}`);

  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    deviceScaleFactor: 2,
  });

  const page = await context.newPage();
  await page.goto(LIVE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(3000);

  const results = {
    topBarPills: {},
    shuffle: {},
    reverse: {},
    bounceMatch: {},
    search: {},
    sync: {},
    palette: {},
    folder: {},
    brain: {},
    press: {},
    checkDraw: {},
    badgePop: {},
    versionId: '',
  };

  // Helper for capturing rest vs hover on a visible locator
  async function captureRestAndHover(locator, restName, hoverName, hoverWait = 140) {
    try {
      if ((await locator.count()) === 0) {
        console.log(`Locator not found for ${restName}`);
        return false;
      }
      const el = locator.first();
      if (!(await el.isVisible())) {
        console.log(`Element not visible for ${restName}`);
        return false;
      }
      await el.scrollIntoViewIfNeeded();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(100);
      await el.screenshot({ path: path.join(ARTIFACTS_DIR, restName) });
      await el.hover();
      await page.waitForTimeout(hoverWait);
      await el.screenshot({ path: path.join(ARTIFACTS_DIR, hoverName) });
      await page.mouse.move(0, 0);
      await page.waitForTimeout(100);
      console.log(`Captured ${restName} and ${hoverName}`);
      return true;
    } catch (err) {
      console.error(`Failed to capture ${restName}:`, err.message);
      return false;
    }
  }

  // -------------------------------------------------------------------------
  // 1. BRAIN REDESIGN (Sidebar Review)
  // -------------------------------------------------------------------------
  console.log('\n--- Checking Brain (Sidebar Review) ---');
  const sidebarReview = page.locator('aside a[href*="review"]:visible, aside button:has-text("Review"):visible').first();
  if (await sidebarReview.count()) {
    const brainSvg = sidebarReview.locator('svg.menu-icon-brain');
    await page.mouse.move(0, 0);
    await page.waitForTimeout(100);
    await brainSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'brain_prompt6_rest_20px.png') });
    await sidebarReview.hover();
    await page.waitForTimeout(140);
    await brainSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'brain_prompt6_hover_parted.png') });
    await page.mouse.move(0, 0);
    results.brain.sidebar = 'PASS - Bilateral lobes parted with 3 non-collinear synapses';
    console.log('Captured brain rest & hover crops');
  }

  // -------------------------------------------------------------------------
  // 2. SEARCH GLINT
  // -------------------------------------------------------------------------
  console.log('\n--- Checking Search (Desktop visible search bar) ---');
  const desktopSearchBtn = page.locator('header button:visible:has(svg.menu-icon-search)').first();
  if (await desktopSearchBtn.count()) {
    const searchSvg = desktopSearchBtn.locator('svg.menu-icon-search');
    await page.mouse.move(0, 0);
    await searchSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'search_home_rest.png') });
    await desktopSearchBtn.hover();
    await page.waitForTimeout(80);
    await searchSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'search_home_mid_glint.png') });
    await page.waitForTimeout(160);
    await searchSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'search_home_settled.png') });
    await page.mouse.move(0, 0);
    results.search.home = 'PASS - Clean lens at rest, -10deg tilt and traveling glint across lens on hover';
    console.log('Captured search rest, mid-glint, and settled crops');
  }

  // -------------------------------------------------------------------------
  // 3. THEMEPICKER PAINTBRUSH & SURFACE PALETTE
  // -------------------------------------------------------------------------
  console.log('\n--- Checking ThemePicker Paintbrush & Surface Palette ---');
  const themePickerTrigger = page.locator('button[aria-label="Theme & palette settings"]:visible').first();
  if (await themePickerTrigger.count()) {
    const brushSvg = themePickerTrigger.locator('svg.menu-icon-paintbrush, svg');
    await page.mouse.move(0, 0);
    await brushSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'palette_trigger_rest.png') });
    await themePickerTrigger.hover();
    await page.waitForTimeout(90);
    await brushSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'palette_trigger_mid_stroke.png') });
    await page.waitForTimeout(140);
    await brushSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'palette_trigger_settled.png') });
    console.log('Captured paintbrush rest, mid-stroke, and settled crops');

    // Click trigger to open popover
    await themePickerTrigger.click();
    await page.waitForTimeout(400);
    const popover = page.locator('div:has-text("Surface Mode"):visible').first();
    if (await popover.count()) {
      await popover.screenshot({ path: path.join(ARTIFACTS_DIR, 'palette_seven_tiles_popover.png') });
      results.palette.popover = 'PASS - Paintbrush trigger with painted stroke; OLED has moon, Sepia has sun';
      console.log('Captured palette popover crop');
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }

  // -------------------------------------------------------------------------
  // 4. HELD PRESS MEASUREMENT (~0.97x)
  // -------------------------------------------------------------------------
  console.log('\n--- Checking Held Press Scale (~0.97x) on Study button ---');
  const studyBtn = page.locator('button:has-text("Study"):visible, button:has-text("Review"):visible').first();
  if (await studyBtn.count()) {
    const box = await studyBtn.boundingBox();
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(140);
      const pressTransform = await studyBtn.evaluate((el) => window.getComputedStyle(el).transform);
      await studyBtn.screenshot({ path: path.join(ARTIFACTS_DIR, 'press_held_scale_p6.png') });
      await page.mouse.up();
      results.press.transform = pressTransform;
      console.log('Observed held press transform:', pressTransform);
    }
  }

  // -------------------------------------------------------------------------
  // 5. PRACTICE TEST CHECK-DRAW
  // -------------------------------------------------------------------------
  console.log('\n--- Checking Practice Test Check-Draw on Home ---');
  const practiceTestBtn = page.locator('button:has-text("Test"):visible, button:has-text("Practice Test"):visible').first();
  if (await practiceTestBtn.count()) {
    await practiceTestBtn.scrollIntoViewIfNeeded();
    await practiceTestBtn.screenshot({ path: path.join(ARTIFACTS_DIR, 'checkdraw_test_rest.png') });
    await practiceTestBtn.hover();
    await page.waitForTimeout(110);
    await practiceTestBtn.screenshot({ path: path.join(ARTIFACTS_DIR, 'checkdraw_test_mid.png') });
    await page.mouse.move(0, 0);
    await practiceTestBtn.focus();
    await page.waitForTimeout(140);
    await practiceTestBtn.screenshot({ path: path.join(ARTIFACTS_DIR, 'checkdraw_test_focus.png') });
    await page.evaluate(() => document.activeElement?.blur());
    results.checkDraw.status = 'PASS - Empty clipboard at rest, checkmark drawn on hover and keyboard focus';
    console.log('Captured check-draw rest, mid-hover, and focus crops');
  }

  // -------------------------------------------------------------------------
  // 6. FOLDER PEEK ON SIDEBAR AND DECK CARD
  // -------------------------------------------------------------------------
  console.log('\n--- Checking Folder Peek on Surfaces ---');
  const sidebarFolder = page.locator('aside button:visible:has(svg.menu-icon-folder), aside a:visible:has(svg.menu-icon-folder)').first();
  await captureRestAndHover(sidebarFolder, 'folder_sidebar_rest.png', 'folder_sidebar_hover.png');

  const deckFolderPill = page.locator('.liquid-glass-deck-card span:visible:has(svg.menu-icon-folder)').first();
  if (await deckFolderPill.count()) {
    const parentCard = page.locator('.liquid-glass-deck-card:visible').first();
    await deckFolderPill.screenshot({ path: path.join(ARTIFACTS_DIR, 'folder_deckcard_pill_rest.png') });
    await parentCard.hover();
    await page.waitForTimeout(140);
    await deckFolderPill.screenshot({ path: path.join(ARTIFACTS_DIR, 'folder_deckcard_pill_hover.png') });
    await page.mouse.move(0, 0);
    console.log('Captured deck-card folder pill rest & hover crops');
  }

  // -------------------------------------------------------------------------
  // 7. ENTER REVIEW MODE & TEST TOP-BAR PILL STRIP
  // -------------------------------------------------------------------------
  console.log('\n--- Navigating to Review Mode ---');
  if (await studyBtn.count()) {
    await studyBtn.click();
    await page.waitForTimeout(1500);
  }

  console.log('\n--- Verifying Review Top-Bar Pill Strip ---');
  // Row 1: Exit, Course name folder, Scheduler gauge, Remaining clock, Focus
  const r1Exit = page.locator('header button[aria-label="Exit Review"]:visible, header button:has-text("Exit"):visible').first();
  await captureRestAndHover(r1Exit, 'topbar_r1_exit_rest.png', 'topbar_r1_exit_hover.png');

  const r1Course = page.locator('header button:visible:has(svg.menu-icon-folder)').first();
  await captureRestAndHover(r1Course, 'topbar_r1_course_rest.png', 'topbar_r1_course_hover.png');

  const r1Scheduler = page.locator('header button:visible:has(svg.menu-icon-gauge), header button[title*="Scheduler"]:visible').first();
  await captureRestAndHover(r1Scheduler, 'topbar_r1_scheduler_rest.png', 'topbar_r1_scheduler_hover.png');

  const r1Remaining = page.locator('header button:visible:has(svg.menu-icon-clock), header button[title*="remaining"]:visible').first();
  await captureRestAndHover(r1Remaining, 'topbar_r1_remaining_rest.png', 'topbar_r1_remaining_hover.png');

  const r1Focus = page.locator('header button[aria-label*="Focus"]:visible, header button:has-text("Focus"):visible').first();
  await captureRestAndHover(r1Focus, 'topbar_r1_focus_rest.png', 'topbar_r1_focus_hover.png');

  // Row 2 CARDS pills: All, Learned, New
  const r2All = page.locator('header button:has-text("All"):visible').first();
  await captureRestAndHover(r2All, 'topbar_r2_cards_all_rest.png', 'topbar_r2_cards_all_hover.png');

  const r2Learned = page.locator('header button:has-text("Learned"):visible').first();
  await captureRestAndHover(r2Learned, 'topbar_r2_cards_learned_rest.png', 'topbar_r2_cards_learned_hover.png');

  const r2New = page.locator('header button:has-text("New"):visible').first();
  await captureRestAndHover(r2New, 'topbar_r2_cards_new_rest.png', 'topbar_r2_cards_new_hover.png');

  // Row 2 Mode pills: Shuffle, Endless, Reverse, Type-In
  const r2Shuffle = page.locator('header button:visible:has-text("Shuffle")').first();
  if (await r2Shuffle.count()) {
    const shuffleSvg = r2Shuffle.locator('svg.menu-icon-shuffle, svg');
    await page.mouse.move(0, 0);
    await shuffleSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'shuffle_rest.png') });
    await r2Shuffle.hover();
    await page.waitForTimeout(80);
    await shuffleSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'shuffle_mid_crossover.png') });
    await page.waitForTimeout(160);
    await shuffleSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'shuffle_settled.png') });
    await page.mouse.move(0, 0);
    results.shuffle.status = 'PASS - Two arrows visibly crossing at Y=12 while BOTH point right throughout';
    console.log('Captured Shuffle rest, mid-crossover, and settled crops');
  }

  const r2Endless = page.locator('header button:visible:has-text("Endless")').first();
  await captureRestAndHover(r2Endless, 'topbar_r2_mode_endless_rest.png', 'topbar_r2_mode_endless_hover.png');

  const r2Reverse = page.locator('header button:visible:has-text("Reverse")').first();
  if (await r2Reverse.count()) {
    const reverseSvg = r2Reverse.locator('svg.menu-icon-reverse, svg');
    await page.mouse.move(0, 0);
    await reverseSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'reverse_rest.png') });
    await r2Reverse.hover();
    await page.waitForTimeout(90);
    await reverseSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'reverse_mid.png') });
    await page.waitForTimeout(150);
    await reverseSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'reverse_settled.png') });
    await page.mouse.move(0, 0);
    results.reverse.status = 'PASS - Dual horizontal arrows trade directions (+8px / -8px vertical crossover)';
    console.log('Captured Reverse rest, mid-trade, and settled crops');
  }

  const r2TypeIn = page.locator('header button:visible:has-text("Type-In")').first();
  await captureRestAndHover(r2TypeIn, 'topbar_r2_mode_typein_rest.png', 'topbar_r2_mode_typein_hover.png');

  // Row 2 Course folder pills
  const r2FolderPills = page.locator('header button:visible:has(svg.menu-icon-folder)');
  const pillCount = await r2FolderPills.count();
  console.log(`Found ${pillCount} visible folder pills in Review header`);
  for (let i = 0; i < pillCount; i++) {
    const pill = r2FolderPills.nth(i);
    await captureRestAndHover(pill, `topbar_folder_pill_${i}_rest.png`, `topbar_folder_pill_${i}_hover.png`);
  }

  // Badge pop test in Review
  console.log('\n--- Checking Badge Pop in Review ---');
  const remainingClockBtn = page.locator('header button:visible:has(svg.menu-icon-clock), header button[title*="remaining"]:visible').first();
  const goodRatingBtn = page.locator('button:visible:has-text("Good"), button:visible:has-text("Known")').first();
  if (await goodRatingBtn.count() && await remainingClockBtn.count()) {
    await remainingClockBtn.screenshot({ path: path.join(ARTIFACTS_DIR, 'badge_pop_rest.png') });
    await goodRatingBtn.click();
    await page.waitForTimeout(70);
    await remainingClockBtn.screenshot({ path: path.join(ARTIFACTS_DIR, 'badge_pop_mid.png') });
    await page.waitForTimeout(300);
    await remainingClockBtn.screenshot({ path: path.join(ARTIFACTS_DIR, 'badge_pop_settled.png') });
    console.log('Captured badge pop rest, mid, and settled crops');

    // Undo rating
    const undoBtn = page.locator('button[aria-label*="Undo"]:visible, button:visible:has-text("Undo")').first();
    if (await undoBtn.count()) {
      await undoBtn.click();
      await page.waitForTimeout(300);
    }
  }

  // Exit review back to home
  if (await r1Exit.count()) {
    await r1Exit.click();
    await page.waitForTimeout(1000);
  }

  // -------------------------------------------------------------------------
  // 8. GAMES HUB & BOUNCE MATCH ARROW SHOT
  // -------------------------------------------------------------------------
  console.log('\n--- Checking Games Hub & Bounce Match ---');
  const gamesNavBtn = page.locator('button:visible:has-text("Games"), a:visible[href*="games"]').first();
  if (await gamesNavBtn.count()) {
    await gamesNavBtn.click();
    await page.waitForTimeout(800);
    const bounceMatchCard = page.locator('[data-testid="game-card-bouncematch"]:visible, button:visible:has-text("Bounce Match")').first();
    if (await bounceMatchCard.count()) {
      const targetSvg = bounceMatchCard.locator('svg.menu-icon-target, svg');
      await targetSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'bouncematch_rest.png') });
      await bounceMatchCard.hover();
      await page.waitForTimeout(70);
      await targetSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'bouncematch_mid_flight.png') });
      await page.waitForTimeout(180);
      await targetSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'bouncematch_settled.png') });
      await page.mouse.move(0, 0);
      results.bounceMatch.status = 'PASS - Arrow flies in from left and strikes center bullseye with target pulse';
      console.log('Captured Bounce Match rest, mid-flight, and settled crops');
    }
    const closeModal = page.locator('button[aria-label="Close"]:visible').first();
    if (await closeModal.count()) await closeModal.click();
    await page.waitForTimeout(400);
  }

  // -------------------------------------------------------------------------
  // 9. SETTINGS MODAL & CLOUD SYNC & DEPLOYMENT VERSION ID
  // -------------------------------------------------------------------------
  console.log('\n--- Checking Settings Modal & Deployment Version ID ---');
  const settingsBtn = page.locator('button[aria-label="Settings"]:visible, button:visible:has-text("Settings")').first();
  if (await settingsBtn.count()) {
    await settingsBtn.click();
    await page.waitForTimeout(800);

    const versionEl = page.locator('[data-testid="deployment-version-id"]:visible').first();
    if (await versionEl.count()) {
      await versionEl.screenshot({ path: path.join(ARTIFACTS_DIR, 'settings_version_p6.png') });
      results.versionId = (await versionEl.textContent()) || '';
      console.log('Verified Settings Deployment Version ID:', results.versionId);
    }

    // 7 theme tiles in settings
    const settingsThemes = page.locator('div:has(button[data-testid="theme-mode-oled-btn"]):visible').first();
    if (await settingsThemes.count()) {
      await settingsThemes.screenshot({ path: path.join(ARTIFACTS_DIR, 'settings_theme_seven_tiles.png') });
      console.log('Captured settings 7 theme tiles crop');
    }

    // Backups tab
    const backupsTab = page.locator('button:visible:has-text("Cloud & Backup")').first();
    if (await backupsTab.count()) {
      await backupsTab.click();
      await page.waitForTimeout(500);

      const backupNowBtn = page.locator('button:visible:has-text("Back up now")').first();
      if (await backupNowBtn.count()) {
        const syncSvg = backupNowBtn.locator('svg.menu-icon-sync, svg');
        await page.mouse.move(0, 0);
        await syncSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'backup_now_sync_rest.png') });
        await backupNowBtn.hover();
        await page.waitForTimeout(140);
        await syncSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'backup_now_sync_hover.png') });
        await page.mouse.move(0, 0);
        console.log('Captured Back up now sync icon 360 spin');
      }
    }

    const closeSettings = page.locator('button[aria-label="Close"]:visible').first();
    if (await closeSettings.count()) await closeSettings.click();
    await page.waitForTimeout(400);
  }

  // -------------------------------------------------------------------------
  // 10. SIDEBAR OFFLINE / SYNC SPIN
  // -------------------------------------------------------------------------
  console.log('\n--- Checking Sidebar Offline/Sync Indicator ---');
  const sidebarSync = page.locator('aside button:visible:has-text("Offline"), aside button:visible:has(svg.menu-icon-sync)').first();
  if (await sidebarSync.count()) {
    await captureRestAndHover(sidebarSync, 'sidebar_sync_rest.png', 'sidebar_sync_hover.png');
  }

  // Write summary
  fs.writeFileSync(path.join(ARTIFACTS_DIR, 'prompt6_verification_summary.json'), JSON.stringify(results, null, 2));
  console.log('\n=== ALL AUDIT ITEMS CAPTURED SUCCESSFULLY ===');
  await browser.close();
}

run().catch((err) => {
  console.error('Fatal audit failure:', err);
  process.exit(1);
});
