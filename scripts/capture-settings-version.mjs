import { chromium } from 'playwright-core';
import path from 'path';

const ARTIFACTS_DIR = 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933';
const LIVE_URL = 'https://recall.recall-flashcards.workers.dev/';

async function run() {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  await page.goto(LIVE_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);

  const btn = page.locator('aside button[title*="Settings"]:visible').first();
  console.log('Settings button count:', await btn.count());
  await btn.click();
  await page.waitForTimeout(1000);

  const versionEl = page.locator('[data-testid="deployment-version-id"]').first();
  console.log('Version element count:', await versionEl.count());
  if (await versionEl.count()) {
    await versionEl.scrollIntoViewIfNeeded();
    const text = await versionEl.textContent();
    console.log('Version Text:', text);
    await versionEl.screenshot({ path: path.join(ARTIFACTS_DIR, 'settings_version_p6.png') });
  }

  // Also capture the 7 theme tiles in settings
  const themeGrid = page.locator('div:has(button[data-testid="theme-mode-oled-btn"]):visible').first();
  if (await themeGrid.count()) {
    await themeGrid.screenshot({ path: path.join(ARTIFACTS_DIR, 'settings_theme_seven_tiles.png') });
    console.log('Saved settings_theme_seven_tiles.png');
  }

  // Switch to backups tab and capture Back up now button
  const backupsTab = page.locator('button:has-text("Cloud & Backup"):visible').first();
  if (await backupsTab.count()) {
    await backupsTab.click();
    await page.waitForTimeout(500);
    const backupBtn = page.locator('button:has-text("Back up now"):visible').first();
    if (await backupBtn.count()) {
      await backupBtn.screenshot({ path: path.join(ARTIFACTS_DIR, 'backup_now_sync_rest.png') });
      await backupBtn.hover();
      await page.waitForTimeout(140);
      await backupBtn.screenshot({ path: path.join(ARTIFACTS_DIR, 'backup_now_sync_hover.png') });
      await page.mouse.move(0, 0);
      console.log('Saved backup_now_sync_rest and backup_now_sync_hover.png');
    }
  }

  await browser.close();
}

run().catch(console.error);
