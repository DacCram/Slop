import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const ARTIFACTS_DIR = 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933';
const LIVE_URL = 'https://recall.recall-flashcards.workers.dev/';

async function run() {
  console.log(`=== FULL EVIDENCE RUN: PROMPT #6 ===`);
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

  const report = {};

  // Helper
  async function cropHover(locator, restFile, hoverFile, waitMs = 150) {
    const el = locator.first();
    if (!(await el.isVisible())) return false;
    await el.scrollIntoViewIfNeeded();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(100);
    await el.screenshot({ path: path.join(ARTIFACTS_DIR, restFile) });
    await el.hover();
    await page.waitForTimeout(waitMs);
    await el.screenshot({ path: path.join(ARTIFACTS_DIR, hoverFile) });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(100);
    return true;
  }

  // 1. HOME: Search Glint (clean at rest, -10deg tilt, glint sweeps)
  console.log('1. Checking Search Glint...');
  const searchBtn = page.locator('header button:visible:has(svg.menu-icon-search)').first();
  if (await searchBtn.count()) {
    const searchSvg = searchBtn.locator('svg.menu-icon-search');
    await page.mouse.move(0, 0);
    await searchSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'search_home_rest.png') });
    await searchBtn.hover();
    await page.waitForTimeout(80);
    await searchSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'search_home_mid_glint.png') });
    await page.waitForTimeout(160);
    await searchSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'search_home_settled.png') });
    await page.mouse.move(0, 0);
  }

  // 2. THEMEPICKER: Paintbrush & 7 Surface Tiles
  console.log('2. Checking Paintbrush & Surface Palette...');
  const themePicker = page.locator('button[aria-label="Theme & palette settings"]:visible').first();
  if (await themePicker.count()) {
    const brushSvg = themePicker.locator('svg.menu-icon-paintbrush, svg');
    await page.mouse.move(0, 0);
    await brushSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'palette_trigger_rest.png') });
    await themePicker.hover();
    await page.waitForTimeout(90);
    await brushSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'palette_trigger_mid_stroke.png') });
    await page.waitForTimeout(140);
    await brushSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'palette_trigger_settled.png') });

    await themePicker.click();
    await page.waitForTimeout(400);
    const popover = page.locator('div:has-text("Surface Mode"):visible').first();
    if (await popover.count()) {
      await popover.screenshot({ path: path.join(ARTIFACTS_DIR, 'palette_seven_tiles_popover.png') });
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }

  // 3. BRAIN: Sidebar Review
  console.log('3. Checking Brain Redesign...');
  const sidebarReview = page.locator('aside a[href*="review"]:visible, aside button:has-text("Review"):visible').first();
  if (await sidebarReview.count()) {
    const brainSvg = sidebarReview.locator('svg.menu-icon-brain');
    await page.mouse.move(0, 0);
    await brainSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'brain_prompt6_rest_20px.png') });
    await sidebarReview.hover();
    await page.waitForTimeout(140);
    await brainSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'brain_prompt6_hover_parted.png') });
    await page.mouse.move(0, 0);
  }

  // 4. HELD PRESS: Study Button ~0.97x
  console.log('4. Checking Held Press on Study Button...');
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
      report.pressTransform = pressTransform;
      console.log('Press transform:', pressTransform);
    }
  }

  // 5. PRACTICE TEST: Check-Draw
  console.log('5. Checking Practice Test Check-Draw...');
  const testBtn = page.locator('button:has-text("Test"):visible, button:has-text("Practice Test"):visible').first();
  if (await testBtn.count()) {
    await testBtn.screenshot({ path: path.join(ARTIFACTS_DIR, 'checkdraw_test_rest.png') });
    await testBtn.hover();
    await page.waitForTimeout(120);
    await testBtn.screenshot({ path: path.join(ARTIFACTS_DIR, 'checkdraw_test_mid.png') });
    await page.mouse.move(0, 0);
    await testBtn.focus();
    await page.waitForTimeout(140);
    await testBtn.screenshot({ path: path.join(ARTIFACTS_DIR, 'checkdraw_test_focus.png') });
    await page.evaluate(() => document.activeElement?.blur());
  }

  // 6. FOLDER PEEK: Sidebar and Deck Card
  console.log('6. Checking Folder Peek...');
  const sidebarFolder = page.locator('aside button:visible:has(svg.menu-icon-folder), aside a:visible:has(svg.menu-icon-folder)').first();
  if (await sidebarFolder.count()) {
    await cropHover(sidebarFolder, 'folder_sidebar_rest.png', 'folder_sidebar_hover.png');
  }

  // 7. NAVIGATE TO GLOBAL REVIEW MODE
  console.log('7. Navigating to Global Review Mode via Sidebar Review...');
  await sidebarReview.click();
  await page.waitForTimeout(1500);

  // ROW 1 CONTROLS
  console.log('Checking Global Review Row 1 Controls...');
  const r1Exit = page.locator('header button:has-text("Exit"):visible').first();
  await cropHover(r1Exit, 'topbar_r1_exit_rest.png', 'topbar_r1_exit_hover.png');

  const r1Course = page.locator('header span.menu-item-interactive:has(svg.menu-icon-folder):visible').first();
  await cropHover(r1Course, 'topbar_r1_course_rest.png', 'topbar_r1_course_hover.png');

  const r1Scheduler = page.locator('[data-testid="global-review-scheduler-indicator"]:visible').first();
  await cropHover(r1Scheduler, 'topbar_r1_scheduler_rest.png', 'topbar_r1_scheduler_hover.png');

  const r1Remaining = page.locator('[data-testid="global-review-progress"]:visible').first();
  await cropHover(r1Remaining, 'topbar_r1_remaining_rest.png', 'topbar_r1_remaining_hover.png');

  const r1Focus = page.locator('header button:has-text("Focus"):visible').first();
  await cropHover(r1Focus, 'topbar_r1_focus_rest.png', 'topbar_r1_focus_hover.png');

  // ROW 2 CARDS PILLS
  console.log('Checking Global Review Row 2 Cards Pills...');
  const r2All = page.locator('button.menu-item-interactive:has-text("All"):not(:has-text("All Folders")):visible').first();
  await cropHover(r2All, 'topbar_r2_cards_all_rest.png', 'topbar_r2_cards_all_hover.png');

  const r2Learned = page.locator('button.menu-item-interactive:has-text("Learned"):visible').first();
  await cropHover(r2Learned, 'topbar_r2_cards_learned_rest.png', 'topbar_r2_cards_learned_hover.png');

  const r2New = page.locator('button.menu-item-interactive:has-text("New"):visible').first();
  await cropHover(r2New, 'topbar_r2_cards_new_rest.png', 'topbar_r2_cards_new_hover.png');

  // ROW 2 FOLDER PILLS
  console.log('Checking Global Review Folder Pills...');
  const r2AllFolders = page.locator('button.menu-item-interactive:has-text("All Folders"):visible').first();
  await cropHover(r2AllFolders, 'topbar_r2_all_folders_rest.png', 'topbar_r2_all_folders_hover.png');

  const r2FolderPills = page.locator('button.menu-item-interactive[title*="Toggle"]:visible');
  const fpCount = await r2FolderPills.count();
  for (let i = 0; i < fpCount; i++) {
    const pill = r2FolderPills.nth(i);
    await cropHover(pill, `topbar_folder_${i}_rest.png`, `topbar_folder_${i}_hover.png`);
  }

  // ROW 2 MODE PILLS: SHUFFLE & REVERSE & ENDLESS & TYPE-IN
  console.log('Checking Global Review Mode Pills...');
  const shuffleBtn = page.locator('[data-testid="global-review-shuffle-button"]:visible').first();
  if (await shuffleBtn.count()) {
    const shuffleSvg = shuffleBtn.locator('svg.menu-icon-shuffle, svg');
    await page.mouse.move(0, 0);
    await shuffleSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'shuffle_rest.png') });
    await shuffleBtn.hover();
    await page.waitForTimeout(80);
    await shuffleSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'shuffle_mid_crossover.png') });
    await page.waitForTimeout(160);
    await shuffleSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'shuffle_settled.png') });
    await page.mouse.move(0, 0);
  }

  const endlessBtn = page.locator('[data-testid="global-review-endless-toggle"]:visible').first();
  await cropHover(endlessBtn, 'topbar_r2_mode_endless_rest.png', 'topbar_r2_mode_endless_hover.png');

  const reverseBtn = page.locator('button.menu-item-interactive:has(svg.menu-icon-reverse):visible').first();
  if (await reverseBtn.count()) {
    const reverseSvg = reverseBtn.locator('svg.menu-icon-reverse, svg');
    await page.mouse.move(0, 0);
    await reverseSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'reverse_rest.png') });
    await reverseBtn.hover();
    await page.waitForTimeout(90);
    await reverseSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'reverse_mid.png') });
    await page.waitForTimeout(150);
    await reverseSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'reverse_settled.png') });
    await page.mouse.move(0, 0);
  }

  const typeInBtn = page.locator('button.menu-item-interactive:has(svg.menu-icon-typein):visible, button.menu-item-interactive:has-text("Type-In"):visible').first();
  if (await typeInBtn.count()) {
    await cropHover(typeInBtn, 'topbar_r2_mode_typein_rest.png', 'topbar_r2_mode_typein_hover.png');
  }

  // BADGE POP (rate Good -> capture mid-pop -> settled -> undo)
  console.log('Checking Badge Pop...');
  const ratingBtn = page.locator('button:has-text("Good"):visible, button:has-text("Known"):visible').first();
  if (await ratingBtn.count() && await r1Remaining.count()) {
    await r1Remaining.screenshot({ path: path.join(ARTIFACTS_DIR, 'badge_pop_rest.png') });
    await ratingBtn.click();
    await page.waitForTimeout(70);
    await r1Remaining.screenshot({ path: path.join(ARTIFACTS_DIR, 'badge_pop_mid.png') });
    await page.waitForTimeout(300);
    await r1Remaining.screenshot({ path: path.join(ARTIFACTS_DIR, 'badge_pop_settled.png') });

    const undoBtn = page.locator('button[aria-label*="Undo"]:visible, button:has-text("Undo"):visible').first();
    if (await undoBtn.count()) {
      await undoBtn.click();
      await page.waitForTimeout(300);
    }
  }

  // EXIT REVIEW
  if (await r1Exit.count()) {
    await r1Exit.click();
    await page.waitForTimeout(1000);
  }

  // 8. GAMES HUB & BOUNCE MATCH ARROW FLIGHT
  console.log('8. Checking Games Hub & Bounce Match...');
  const gamesNav = page.locator('button:has-text("Games"):visible, a[href*="games"]:visible').first();
  if (await gamesNav.count()) {
    await gamesNav.click();
    await page.waitForTimeout(800);
    const bounceMatch = page.locator('[data-testid="game-card-bouncematch"]:visible, button:has-text("Bounce Match"):visible').first();
    if (await bounceMatch.count()) {
      const targetSvg = bounceMatch.locator('svg.menu-icon-target, svg');
      await targetSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'bouncematch_rest.png') });
      await bounceMatch.hover();
      await page.waitForTimeout(70);
      await targetSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'bouncematch_mid_flight.png') });
      await page.waitForTimeout(180);
      await targetSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'bouncematch_settled.png') });
      await page.mouse.move(0, 0);
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  }

  // 9. SETTINGS: VERSION ID & 7 THEMES & BACK UP NOW
  console.log('9. Checking Settings & Version ID...');
  const settingsBtn = page.locator('button[aria-label="Settings"]:visible, button:has-text("Settings"):visible').first();
  if (await settingsBtn.count()) {
    await settingsBtn.click();
    await page.waitForTimeout(800);

    const versionEl = page.locator('[data-testid="deployment-version-id"]:visible').first();
    if (await versionEl.count()) {
      await versionEl.screenshot({ path: path.join(ARTIFACTS_DIR, 'settings_version_p6.png') });
      report.versionId = await versionEl.textContent();
      console.log('Reported version in Settings:', report.versionId);
    }

    const settingsThemeGrid = page.locator('div:has(button[data-testid="theme-mode-oled-btn"]):visible').first();
    if (await settingsThemeGrid.count()) {
      await settingsThemeGrid.screenshot({ path: path.join(ARTIFACTS_DIR, 'settings_theme_seven_tiles.png') });
    }

    const backupsTab = page.locator('button:has-text("Cloud & Backup"):visible').first();
    if (await backupsTab.count()) {
      await backupsTab.click();
      await page.waitForTimeout(400);
      const backupBtn = page.locator('button:has-text("Back up now"):visible').first();
      if (await backupBtn.count()) {
        const syncSvg = backupBtn.locator('svg.menu-icon-sync, svg');
        await page.mouse.move(0, 0);
        await syncSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'backup_now_sync_rest.png') });
        await backupBtn.hover();
        await page.waitForTimeout(120);
        await syncSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'backup_now_sync_hover.png') });
        await page.mouse.move(0, 0);
      }
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  }

  // 10. SIDEBAR SYNC / OFFLINE
  console.log('10. Checking Sidebar Sync Spin...');
  const sidebarSync = page.locator('aside button:has-text("Offline"):visible, aside button:has(svg.menu-icon-sync):visible').first();
  if (await sidebarSync.count()) {
    await cropHover(sidebarSync, 'sidebar_sync_rest.png', 'sidebar_sync_hover.png');
  }

  console.log('\n=== EVIDENCE RUN COMPLETE ===');
  fs.writeFileSync(path.join(ARTIFACTS_DIR, 'prompt6_full_results.json'), JSON.stringify(report, null, 2));
  await browser.close();
}

run().catch((e) => {
  console.error('Evidence run error:', e);
  process.exit(1);
});
