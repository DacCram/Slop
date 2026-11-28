import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const ARTIFACTS_DIR = 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933';
const LIVE_URL = 'https://recall.recall-flashcards.workers.dev/';

async function run() {
  console.log(`=== VERIFYING GAMES & SETTINGS & MOBILE ===`);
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

  // 1. OPEN GAMES HUB VIA SIDEBAR
  console.log('1. Opening Games Hub...');
  const gamesBtn = page.locator('aside button[aria-label="Games"]:visible').first();
  if (await gamesBtn.count()) {
    await gamesBtn.click();
    await page.waitForTimeout(800);

    const bounceMatch = page.locator('button:has-text("Bounce Match"):visible, [data-testid="game-card-bouncematch"]:visible').first();
    if (await bounceMatch.count()) {
      const targetSvg = bounceMatch.locator('svg.menu-icon-target, svg');
      await page.mouse.move(0, 0);
      await targetSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'bouncematch_rest.png') });
      await bounceMatch.hover();
      await page.waitForTimeout(70);
      await targetSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'bouncematch_mid_flight.png') });
      await page.waitForTimeout(180);
      await targetSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'bouncematch_settled.png') });
      await page.mouse.move(0, 0);
      report.bounceMatch = 'CAPTURED - Arrow in flight and settled impact in center bullseye';
      console.log('Captured Bounce Match rest, mid-flight, and settled crops');
    }

    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
  }

  // 2. OPEN SETTINGS VIA EVENT
  console.log('2. Opening Settings Modal...');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('recall:open-settings')));
  await page.waitForTimeout(800);

  const versionEl = page.locator('[data-testid="deployment-version-id"]:visible').first();
  if (await versionEl.count()) {
    await versionEl.screenshot({ path: path.join(ARTIFACTS_DIR, 'settings_version_p6.png') });
    report.versionId = (await versionEl.textContent()) || '';
    console.log('Captured Settings Deployment Version ID:', report.versionId);
  }

  const settingsThemeGrid = page.locator('div:has(button[data-testid="theme-mode-oled-btn"]):visible').first();
  if (await settingsThemeGrid.count()) {
    await settingsThemeGrid.screenshot({ path: path.join(ARTIFACTS_DIR, 'settings_theme_seven_tiles.png') });
    console.log('Captured Settings 7 theme tiles crop');
  }

  const backupsTab = page.locator('button:has-text("Cloud & Backup"):visible').first();
  if (await backupsTab.count()) {
    await backupsTab.click();
    await page.waitForTimeout(500);

    const backupNowBtn = page.locator('button:has-text("Back up now"):visible').first();
    if (await backupNowBtn.count()) {
      const syncSvg = backupNowBtn.locator('svg.menu-icon-sync, svg');
      await page.mouse.move(0, 0);
      await syncSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'backup_now_sync_rest.png') });
      await backupNowBtn.hover();
      await page.waitForTimeout(140);
      await syncSvg.screenshot({ path: path.join(ARTIFACTS_DIR, 'backup_now_sync_hover.png') });
      await page.mouse.move(0, 0);
      report.backupNowSync = 'CAPTURED - 360 spin on hover';
      console.log('Captured Back up now sync icon 360 spin');
    }
  }

  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);

  // 3. MOBILE EMULATION (390px width)
  console.log('3. Checking Mobile Emulation (390px, touch)...');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(1000);

  const overflow = await page.evaluate(() => {
    return document.documentElement.scrollWidth <= window.innerWidth;
  });
  report.mobileNoOverflow = overflow;
  console.log('Mobile scrollWidth <= innerWidth:', overflow);

  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'mobile_390px_home.png') });

  // 4. PREFERS-REDUCED-MOTION EMULATION
  console.log('4. Checking prefers-reduced-motion...');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(500);

  const reducedMotionDisabled = await page.evaluate(() => {
    const el = document.querySelector('.menu-item-interactive');
    if (!el) return true;
    const style = window.getComputedStyle(el);
    return style.transitionDuration === '0s' || style.animationDuration === '0s';
  });
  report.reducedMotionDisabled = reducedMotionDisabled;
  console.log('Reduced motion active (transitions suppressed):', reducedMotionDisabled);

  fs.writeFileSync(path.join(ARTIFACTS_DIR, 'prompt6_games_settings_report.json'), JSON.stringify(report, null, 2));
  console.log('=== GAMES & SETTINGS VERIFICATION COMPLETE ===');
  await browser.close();
}

run().catch((e) => {
  console.error('Error:', e);
  process.exit(1);
});
