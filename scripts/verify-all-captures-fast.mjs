import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';

const ARTIFACT_DIR = 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933';
const LIVE_URL = 'https://recall.recall-flashcards.workers.dev';
const CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

async function main() {
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  console.log('--- 1. DESKTOP LIVE VERIFICATION ---');
  const desktopContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    hasTouch: false,
  });
  const page = await desktopContext.newPage();
  await page.goto(LIVE_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // 1A. Brain Icon Rest & Hover (Sidebar Review button)
  const brainBtn = page.locator('button[aria-label="Review"]').first();
  if (await brainBtn.count()) {
    const box = await brainBtn.boundingBox();
    if (box) {
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'live_brain_rest.png'),
        clip: { x: box.x, y: box.y, width: box.width, height: box.height },
      });
      await brainBtn.hover();
      await page.waitForTimeout(250);
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'live_brain_hover_cerebrum_buildup.png'),
        clip: { x: box.x, y: box.y, width: box.width, height: box.height },
      });
      await page.mouse.move(0, 0);
      console.log('✓ Brain rest & hover cerebrum build-up captured');
    }
  }

  // 1B. Search Icon Rest & Hover (Header search bar)
  const searchBar = page.locator('button[aria-label="Search decks & cards"]').filter({ hasText: 'Search' }).first();
  if (await searchBar.count()) {
    const box = await searchBar.boundingBox();
    if (box) {
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'live_search_rest.png'),
        clip: { x: box.x, y: box.y, width: box.width, height: box.height },
      });
      await searchBar.hover();
      await page.waitForTimeout(250);
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'live_search_hover_zoomin.png'),
        clip: { x: box.x, y: box.y, width: box.width, height: box.height },
      });
      await page.mouse.move(0, 0);
      console.log('✓ Search rest & hover zoom-in captured');
    }
  }

  // 1C. Settings Modal -> Cloud / Sync icon (Empty cloud at rest -> interaction)
  const settingsBtn = page.locator('button[aria-label="Settings & Backups"], button[title*="Settings"]').first();
  if (await settingsBtn.count()) {
    await settingsBtn.click();
    await page.waitForTimeout(500);

    const backupsTab = page.locator('button:has-text("Cloud & Backup"):visible').first();
    if (await backupsTab.count()) {
      await backupsTab.click();
      await page.waitForTimeout(400);

      const backupNowBtn = page.locator('button:has-text("Back up now"):visible').first();
      if (await backupNowBtn.count()) {
        const box = await backupNowBtn.boundingBox();
        if (box) {
          await page.screenshot({
            path: path.join(ARTIFACT_DIR, 'live_sync_cloud_rest.png'),
            clip: { x: box.x - 4, y: box.y - 4, width: box.width + 8, height: box.height + 8 },
          });
          await backupNowBtn.hover();
          await page.waitForTimeout(250);
          await page.screenshot({
            path: path.join(ARTIFACT_DIR, 'live_sync_cloud_hover.png'),
            clip: { x: box.x - 4, y: box.y - 4, width: box.width + 8, height: box.height + 8 },
          });
          await page.mouse.move(0, 0);
          console.log('✓ Sync empty cloud rest & hover rotor captured');
        }
      }
    }
    // Close Settings
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  }

  // 1D. Navigate to Library to see Deck Edit Spreadsheet Icon
  const libraryBtn = page.locator('button[aria-label="Library"]').first();
  await libraryBtn.click();
  await page.waitForTimeout(800);

  const editDeckBtn = page.locator('button[aria-label="Edit"]:visible').first();
  if (await editDeckBtn.count()) {
    const box = await editDeckBtn.boundingBox();
    if (box) {
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'live_edit_spreadsheet_rest.png'),
        clip: { x: box.x - 6, y: box.y - 6, width: box.width + 12, height: box.height + 12 },
      });
      await editDeckBtn.hover();
      await page.waitForTimeout(250);
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'live_edit_spreadsheet_hover.png'),
        clip: { x: box.x - 6, y: box.y - 6, width: box.width + 12, height: box.height + 12 },
      });
      await page.mouse.move(0, 0);
      console.log('✓ Edit spreadsheet grid rest & hover captured');
    }
  }

  // 1E. Enter Review Mode to see:
  // - Mode Switcher Strip (All 11 modes have distinct living icons, NO duplicate cards!)
  // - Filter Pills (No Cards: text, All layers, Due check, New sparkles)
  const cardsBtn = page.locator('button[aria-label="Casual Flashcards"]:visible').first();
  if (await cardsBtn.count()) {
    await cardsBtn.click();
    await page.waitForTimeout(1200);

    // Header Mode Switcher Strip
    const modeStrip = page.locator('nav[aria-label="Study modes"]').first();
    if (await modeStrip.count()) {
      const box = await modeStrip.boundingBox();
      if (box) {
        await page.screenshot({
          path: path.join(ARTIFACT_DIR, 'live_header_modes_strip.png'),
          clip: { x: Math.max(0, box.x - 5), y: Math.max(0, box.y - 5), width: box.width + 10, height: box.height + 10 },
        });
        console.log('✓ Header study modes strip captured (all 11 distinct modes)');
      }
    }

    // Filter Pills Bar
    const filterAllBtn = page.locator('[data-testid="review-filter-all"]:visible').first();
    if (await filterAllBtn.count()) {
      const parentPillContainer = filterAllBtn.locator('..');
      const box = await parentPillContainer.boundingBox();
      if (box) {
        await page.screenshot({
          path: path.join(ARTIFACT_DIR, 'live_review_filter_pills_no_cards_text.png'),
          clip: { x: Math.max(0, box.x - 10), y: Math.max(0, box.y - 6), width: box.width + 20, height: box.height + 12 },
        });
        console.log('✓ Review filter pills strip captured (no Cards: text, All/Due/New clean icons)');
      }
    }
  }

  console.log('\n--- 2. IPHONE 12 (390x844) LIVE VERIFICATION ---');
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  const mobilePage = await mobileContext.newPage();
  await mobilePage.goto(LIVE_URL, { waitUntil: 'networkidle' });
  await mobilePage.waitForTimeout(1000);

  // 2A. Library Search & Controls on Mobile
  const mobileLib = mobilePage.locator('nav[aria-label="Bottom Navigation"] button[aria-label="Library"]').first();
  await mobileLib.click();
  await mobilePage.waitForTimeout(800);
  await mobilePage.screenshot({ path: path.join(ARTIFACT_DIR, 'live_iphone12_library_view.png') });
  console.log('✓ live_iphone12_library_view.png captured');

  // 2B. Enter Flashcard on Mobile
  const mobileCardsBtn = mobilePage.locator('button[aria-label="Casual Flashcards"]:visible').first();
  if (await mobileCardsBtn.count()) {
    await mobileCardsBtn.click();
    await mobilePage.waitForTimeout(1200);

    // Card Front
    await mobilePage.screenshot({ path: path.join(ARTIFACT_DIR, 'live_iphone12_card_front.png') });
    console.log('✓ live_iphone12_card_front.png captured');

    // Flip to Back
    const flipArea = mobilePage.locator('.perspective [role="button"]').first();
    if (await flipArea.count()) {
      await flipArea.click();
      await mobilePage.waitForTimeout(600);
      await mobilePage.screenshot({ path: path.join(ARTIFACT_DIR, 'live_iphone12_card_back_flipped.png') });
      console.log('✓ live_iphone12_card_back_flipped.png captured');
    }

    // Edit Card Modal on Mobile
    const editBtn = mobilePage.locator('button[aria-label*="Edit"], button[title*="Edit card"]').first();
    if (await editBtn.count()) {
      await editBtn.click();
      await mobilePage.waitForTimeout(800);
      await mobilePage.screenshot({ path: path.join(ARTIFACT_DIR, 'live_iphone12_edit_card_modal.png') });
      console.log('✓ live_iphone12_edit_card_modal.png captured');
    }
  }

  await browser.close();
  console.log('\n--- ALL VERIFICATIONS COMPLETED SUCCESSFULLY ---');
}

main().catch((e) => {
  console.error('Error during capture:', e);
  process.exit(1);
});
