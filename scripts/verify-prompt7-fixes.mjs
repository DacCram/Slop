import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const ARTIFACT_DIR = 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933';
const LIVE_URL = 'https://recall.recall-flashcards.workers.dev';
const CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

async function main() {
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  // 1. DESKTOP VERIFICATION
  console.log('--- 1. DESKTOP VERIFICATION ---');
  const desktopContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    hasTouch: false,
  });
  const page = await desktopContext.newPage();
  await page.goto(LIVE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(2000);

  // Search Icon Rest & Hover (Header search button)
  const searchBtn = page.locator('button:has(svg.menu-icon-search)').first();
  if (await searchBtn.isVisible()) {
    const box = await searchBtn.boundingBox();
    if (box) {
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'live_search_rest.png'),
        clip: { x: Math.max(0, box.x - 5), y: Math.max(0, box.y - 5), width: box.width + 10, height: box.height + 10 },
      });
      await searchBtn.hover();
      await page.waitForTimeout(250);
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'live_search_hover_zoomin.png'),
        clip: { x: Math.max(0, box.x - 5), y: Math.max(0, box.y - 5), width: box.width + 10, height: box.height + 10 },
      });
      console.log('✓ Captured live_search_rest.png & live_search_hover_zoomin.png');
    }
  }

  // Sync Cloud Icon Rest & Hover (Header cloud)
  const syncBtn = page.locator('button:has(svg.menu-icon-cloud)').first();
  if (await syncBtn.isVisible()) {
    const box = await syncBtn.boundingBox();
    if (box) {
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'live_sync_cloud_rest.png'),
        clip: { x: Math.max(0, box.x - 5), y: Math.max(0, box.y - 5), width: box.width + 10, height: box.height + 10 },
      });
      await syncBtn.hover();
      await page.waitForTimeout(250);
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'live_sync_cloud_hover.png'),
        clip: { x: Math.max(0, box.x - 5), y: Math.max(0, box.y - 5), width: box.width + 10, height: box.height + 10 },
      });
      console.log('✓ Captured live_sync_cloud_rest.png & live_sync_cloud_hover.png');
    }
  }

  // Edit Spreadsheet Icon on Deck Card (Home page card)
  const deckEditBtn = page.locator('button[title="Edit"]:visible').first();
  if (await deckEditBtn.isVisible()) {
    const box = await deckEditBtn.boundingBox();
    if (box) {
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'live_edit_spreadsheet_rest.png'),
        clip: { x: Math.max(0, box.x - 5), y: Math.max(0, box.y - 5), width: box.width + 10, height: box.height + 10 },
      });
      await deckEditBtn.hover();
      await page.waitForTimeout(250);
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'live_edit_spreadsheet_hover.png'),
        clip: { x: Math.max(0, box.x - 5), y: Math.max(0, box.y - 5), width: box.width + 10, height: box.height + 10 },
      });
      console.log('✓ Captured live_edit_spreadsheet_rest.png & live_edit_spreadsheet_hover.png');
    }
  }

  // Enter Deck to see Header Mode Switcher Strip & Review Filter Pills
  const firstDeck = page.locator('.course-deck-card, [data-testid^="deck-card-"]').first();
  if (await firstDeck.isVisible()) {
    await firstDeck.click();
    await page.waitForTimeout(1500);

    // Mode Switcher Strip
    const modeNav = page.locator('nav[aria-label="Study modes"]:visible').first();
    if (await modeNav.isVisible()) {
      const box = await modeNav.boundingBox();
      if (box) {
        await page.screenshot({
          path: path.join(ARTIFACT_DIR, 'live_header_modes_strip.png'),
          clip: { x: Math.max(0, box.x - 5), y: Math.max(0, box.y - 5), width: box.width + 10, height: box.height + 10 },
        });
        console.log('✓ Captured live_header_modes_strip.png');
      }
    }

    // Filter Pills (No "Cards:" text, clean All / Learned / New pills)
    const filterPills = page.locator('[data-testid="review-filter-all"]').locator('..');
    if (await filterPills.isVisible()) {
      const box = await filterPills.boundingBox();
      if (box) {
        await page.screenshot({
          path: path.join(ARTIFACT_DIR, 'live_review_filter_pills_no_cards_text.png'),
          clip: { x: Math.max(0, box.x - 10), y: Math.max(0, box.y - 5), width: box.width + 20, height: box.height + 10 },
        });
        console.log('✓ Captured live_review_filter_pills_no_cards_text.png');
      }
    }
  }

  // 2. IPHONE 12 VERIFICATION
  console.log('\n--- 2. IPHONE 12 VERIFICATION (390x844) ---');
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  const mobilePage = await mobileContext.newPage();
  await mobilePage.goto(LIVE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await mobilePage.waitForTimeout(2000);

  // 2A. Library Search & Controls Bar on iPhone 12
  const libraryBottomBtn = mobilePage.locator('nav[aria-label="Bottom Navigation"] button[aria-label="Library"]');
  if (await libraryBottomBtn.isVisible()) {
    await libraryBottomBtn.click();
    await mobilePage.waitForTimeout(1000);
    await mobilePage.screenshot({ path: path.join(ARTIFACT_DIR, 'live_iphone12_library_view.png') });
    console.log('✓ Captured live_iphone12_library_view.png');
  }

  // 2B. Flashcard Review Screen on iPhone 12
  const homeBottomBtn = mobilePage.locator('nav[aria-label="Bottom Navigation"] button[aria-label="Home"]');
  if (await homeBottomBtn.isVisible()) {
    await homeBottomBtn.click();
    await mobilePage.waitForTimeout(1000);
  }

  const mobileDeck = mobilePage.locator('.course-deck-card, [data-testid^="deck-card-"]').first();
  if (await mobileDeck.isVisible()) {
    await mobileDeck.click();
    await mobilePage.waitForTimeout(1500);

    // Front Face (Unrevealed)
    await mobilePage.screenshot({ path: path.join(ARTIFACT_DIR, 'live_iphone12_card_front.png') });
    console.log('✓ Captured live_iphone12_card_front.png');

    // Flip to Answer Face
    const cardElement = mobilePage.locator('.perspective [role="button"]').first();
    if (await cardElement.isVisible()) {
      await cardElement.click();
      await mobilePage.waitForTimeout(800);
      await mobilePage.screenshot({ path: path.join(ARTIFACT_DIR, 'live_iphone12_card_back_flipped.png') });
      console.log('✓ Captured live_iphone12_card_back_flipped.png');
    }

    // 2C. Edit Card Modal on Mobile (Full-bleed sheet, zero cut corners)
    const editCardBtn = mobilePage.locator('button[title*="Edit card"], button[aria-label*="Edit"]').first();
    if (await editCardBtn.isVisible()) {
      await editCardBtn.click();
      await mobilePage.waitForTimeout(1000);
      await mobilePage.screenshot({ path: path.join(ARTIFACT_DIR, 'live_iphone12_edit_card_modal.png') });
      console.log('✓ Captured live_iphone12_edit_card_modal.png');
    }
  }

  await browser.close();
  console.log('\n--- ALL VERIFICATION ARTIFACTS CAPTURED ---');
}

main().catch((err) => {
  console.error('Error:', err);
  process.exit(1);
});
