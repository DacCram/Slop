import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const ARTIFACTS_DIR = 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933';
const LIVE_URL = 'https://recall.recall-flashcards.workers.dev/';

async function run() {
  console.log(`Starting Comprehensive Prompt #6 Live Audit on ${LIVE_URL}...`);
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 2,
  });

  const page = await context.newPage();
  await page.goto(LIVE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(3000);

  const report = {};

  // =========================================================================
  // ITEM 1: Review Top Bar Pill Strip (all controls)
  // =========================================================================
  console.log('\n--- VERIFYING ITEM 1: Review Top Bar ---');
  // Navigate to Review mode by clicking the Study / Review button
  const studyBtn = page.locator('button:has-text("Study"), button:has-text("Review")').first();
  if (await studyBtn.count()) {
    await studyBtn.click();
    await page.waitForTimeout(1500);
  }

  // Row 1 & Row 2 controls in Review top bar
  const topBarPills = [
    { name: 'exit_btn', selector: 'header button[aria-label="Exit Review"], header button:has-text("Exit"), header button:has(svg.menu-icon-exit)' },
    { name: 'course_title_pill', selector: 'header button:has(svg.menu-icon-folder)' },
    { name: 'focus_btn', selector: 'header button[aria-label*="Focus"], header button:has-text("Focus"), header button:has(svg.menu-icon-target)' },
    { name: 'cards_all_pill', selector: 'header button:has-text("All")' },
    { name: 'cards_learned_pill', selector: 'header button:has-text("Learned")' },
    { name: 'cards_new_pill', selector: 'header button:has-text("New")' },
    { name: 'mode_shuffle_pill', selector: 'header button[aria-label*="Shuffle"], header button:has-text("Shuffle")' },
    { name: 'mode_endless_pill', selector: 'header button[aria-label*="Endless"], header button:has-text("Endless")' },
    { name: 'mode_reverse_pill', selector: 'header button[aria-label*="Reverse"], header button:has-text("Reverse")' },
    { name: 'mode_typein_pill', selector: 'header button[aria-label*="Type"], header button:has-text("Type-In")' },
  ];

  for (const item of topBarPills) {
    const el = page.locator(item.selector).first();
    if (await el.count()) {
      await el.scrollIntoViewIfNeeded();
      await el.screenshot({ path: path.join(ARTIFACTS_DIR, `topbar_${item.name}_rest.png`) });
      await el.hover();
      await page.waitForTimeout(150);
      await el.screenshot({ path: path.join(ARTIFACTS_DIR, `topbar_${item.name}_hover.png`) });
      await page.mouse.move(0, 0);
      await page.waitForTimeout(100);
    }
  }

  // ITEM 2: Shuffle crossover
  console.log('\n--- VERIFYING ITEM 2: Shuffle Crossover ---');
  const shuffleBtn = page.locator('header button[aria-label*="Shuffle"], header button:has-text("Shuffle")').first();
  if (await shuffleBtn.count()) {
    const shuffleSvg = shuffleBtn.locator('svg.menu-icon-shuffle, svg');
    await shuffleSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'shuffle_rest.png') });
    await shuffleBtn.hover();
    await page.waitForTimeout(80);
    await shuffleSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'shuffle_mid_crossover.png') });
    await page.waitForTimeout(170);
    await shuffleSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'shuffle_settled.png') });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(100);
  }

  // ITEM 3: Reverse trade
  console.log('\n--- VERIFYING ITEM 3: Reverse Trade ---');
  const reverseBtn = page.locator('header button[aria-label*="Reverse"], header button:has-text("Reverse")').first();
  if (await reverseBtn.count()) {
    const reverseSvg = reverseBtn.locator('svg.menu-icon-reverse, svg');
    await reverseSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'reverse_rest.png') });
    await reverseBtn.hover();
    await page.waitForTimeout(100);
    await reverseSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'reverse_mid.png') });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(100);
  }

  // Return to home
  const exitReview = page.locator('header button[aria-label="Exit Review"], header button:has-text("Exit"), button:has-text("Exit")').first();
  if (await exitReview.count()) {
    await exitReview.click();
    await page.waitForTimeout(1000);
  }

  // ITEM 4: Bounce Match arrow flight
  console.log('\n--- VERIFYING ITEM 4: Bounce Match Target & Arrow ---');
  // Open Games Hub
  const gamesNav = page.locator('button:has-text("Games"), a[href*="games"]').first();
  if (await gamesNav.count()) {
    await gamesNav.click();
    await page.waitForTimeout(800);
    const bounceMatchCard = page.locator('[data-testid="game-card-bouncematch"], button:has-text("Bounce Match")').first();
    if (await bounceMatchCard.count()) {
      await bounceMatchCard.scrollIntoViewIfNeeded();
      await bounceMatchCard.screenshot({ path: path.join(ARTIFACTS_DIR, 'bouncematch_rest.png') });
      await bounceMatchCard.hover();
      await page.waitForTimeout(80);
      await bounceMatchCard.screenshot({ path: path.join(ARTIFACTS_DIR, 'bouncematch_mid_flight.png') });
      await page.waitForTimeout(180);
      await bounceMatchCard.screenshot({ path: path.join(ARTIFACTS_DIR, 'bouncematch_settled.png') });
      await page.mouse.move(0, 0);
    }
    // Close modal if open
    const closeBtn = page.locator('button[aria-label="Close"], button:has-text("Close")').first();
    if (await closeBtn.count()) await closeBtn.click();
    await page.waitForTimeout(500);
  }

  // ITEM 5: Search glint
  console.log('\n--- VERIFYING ITEM 5: Search Glint ---');
  const homeSearch = page.locator('button[aria-label*="Search decks"], button:has-text("Search")').first();
  if (await homeSearch.count()) {
    const homeSearchIcon = homeSearch.locator('svg.menu-icon-search, svg');
    await homeSearchIcon.screenshot({ path: path.join(ARTIFACTS_DIR, 'search_home_rest.png') });
    await homeSearch.hover();
    await page.waitForTimeout(90);
    await homeSearchIcon.screenshot({ path: path.join(ARTIFACTS_DIR, 'search_home_mid_glint.png') });
    await page.mouse.move(0, 0);
  }

  // ITEM 7: Surface Palette & Paintbrush
  console.log('\n--- VERIFYING ITEM 7: Surface Palette & Paintbrush ---');
  const themePickerTrigger = page.locator('button[aria-label="Theme & palette settings"]').first();
  if (await themePickerTrigger.count()) {
    await themePickerTrigger.screenshot({ path: path.join(ARTIFACTS_DIR, 'palette_trigger_rest.png') });
    await themePickerTrigger.hover();
    await page.waitForTimeout(100);
    await themePickerTrigger.screenshot({ path: path.join(ARTIFACTS_DIR, 'palette_trigger_mid_stroke.png') });
    await themePickerTrigger.click();
    await page.waitForTimeout(500);
    
    // Capture the 7 surface tiles
    const surfacePopover = page.locator('div:has-text("Surface Mode")').first();
    if (await surfacePopover.count()) {
      await surfacePopover.screenshot({ path: path.join(ARTIFACTS_DIR, 'palette_seven_tiles_popover.png') });
    }
  }

  // ITEM 9: Brain Redesign
  console.log('\n--- VERIFYING ITEM 9: Brain Rest vs Parted ---');
  const sidebarReviewBrain = page.locator('aside a[href*="review"], aside button:has-text("Review")').first();
  if (await sidebarReviewBrain.count()) {
    const brainSvg = sidebarReviewBrain.locator('svg.menu-icon-brain');
    await brainSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'brain_prompt6_rest_20px.png') });
    await sidebarReviewBrain.hover();
    await page.waitForTimeout(150);
    await brainSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'brain_prompt6_hover_parted.png') });
    await page.mouse.move(0, 0);
  }

  // ITEM 10: Held Press Scale
  console.log('\n--- VERIFYING ITEM 10: Press Scale ---');
  const homeStudyBtn = page.locator('button:has-text("Study"), button:has-text("Review")').first();
  if (await homeStudyBtn.count()) {
    const box = await homeStudyBtn.boundingBox();
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(150);
      const matrix = await homeStudyBtn.evaluate((el) => window.getComputedStyle(el).transform);
      await homeStudyBtn.screenshot({ path: path.join(ARTIFACTS_DIR, 'press_held_scale_p6.png') });
      await page.mouse.up();
      report.pressMatrix = matrix;
      console.log('Held press transform matrix:', matrix);
    }
  }

  // ITEM 8: Folder Peek on Sidebar, Deck Card, and Library
  console.log('\n--- VERIFYING ITEM 8: Folder Peek ---');
  const sidebarCourse = page.locator('aside button:has(svg.menu-icon-folder), aside a:has(svg.menu-icon-folder)').first();
  if (await sidebarCourse.count()) {
    await sidebarCourse.screenshot({ path: path.join(ARTIFACTS_DIR, 'folder_sidebar_rest.png') });
    await sidebarCourse.hover();
    await page.waitForTimeout(150);
    await sidebarCourse.screenshot({ path: path.join(ARTIFACTS_DIR, 'folder_sidebar_hover.png') });
    await page.mouse.move(0, 0);
  }

  // Settings Version ID
  console.log('\n--- VERIFYING ITEM 18: Settings Deployment Version ID ---');
  const settingsBtn = page.locator('button[aria-label="Settings"], button:has-text("Settings")').first();
  if (await settingsBtn.count()) {
    await settingsBtn.click();
    await page.waitForTimeout(600);
    const versionEl = page.locator('text=/Deployment Version|Build ID/i').first();
    if (await versionEl.count()) {
      await versionEl.screenshot({ path: path.join(ARTIFACTS_DIR, 'settings_version_p6.png') });
      report.versionText = await versionEl.textContent();
      console.log('Settings version text:', report.versionText);
    }
    // Also capture Back up now button in Backups tab
    const backupsTab = page.locator('button:has-text("Cloud & Backup")').first();
    if (await backupsTab.count()) {
      await backupsTab.click();
      await page.waitForTimeout(400);
      const backupNowBtn = page.locator('button:has-text("Back up now")').first();
      if (backupNowBtn.count()) {
        await backupNowBtn.screenshot({ path: path.join(ARTIFACTS_DIR, 'backup_now_rest.png') });
        await backupNowBtn.hover();
        await page.waitForTimeout(150);
        await backupNowBtn.screenshot({ path: path.join(ARTIFACTS_DIR, 'backup_now_hover.png') });
        await page.mouse.move(0, 0);
      }
    }
  }

  console.log('\nAudit complete! Saving verification report...');
  fs.writeFileSync(path.join(ARTIFACTS_DIR, 'prompt6_verification_results.json'), JSON.stringify(report, null, 2));
  await browser.close();
}

run().catch((err) => {
  console.error('Audit failed with error:', err);
  process.exit(1);
});
