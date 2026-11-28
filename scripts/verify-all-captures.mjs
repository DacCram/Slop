import { chromium } from 'playwright-core';
import path from 'node:path';

const ARTIFACT_DIR = 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933';
const LIVE_URL = 'https://recall.recall-flashcards.workers.dev';
const CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

async function main() {
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  console.log('--- 1. DESKTOP CAPTURES ---');
  const desktopContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    hasTouch: false,
  });
  const page = await desktopContext.newPage();
  await page.goto(LIVE_URL, { waitUntil: 'networkidle' });

  // A. Search Icon in header
  const searchBtn = page.locator('button[aria-label="Search decks & cards"]').filter({ hasText: 'Search' }).first();
  if (await searchBtn.isVisible()) {
    const box = await searchBtn.boundingBox();
    if (box) {
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'live_search_rest.png'),
        clip: { x: Math.max(0, box.x - 5), y: Math.max(0, box.y - 5), width: box.width + 10, height: box.height + 10 },
      });
      await searchBtn.hover();
      await page.waitForTimeout(300);
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'live_search_hover_zoomin.png'),
        clip: { x: Math.max(0, box.x - 5), y: Math.max(0, box.y - 5), width: box.width + 10, height: box.height + 10 },
      });
      console.log('✓ live_search_rest.png & live_search_hover_zoomin.png');
    }
  }

  // B. Sync / Cloud Icon in sidebar (Connect cloud account)
  const cloudBtn = page.locator('button[aria-label="Connect cloud account"]').first();
  if (await cloudBtn.isVisible()) {
    const box = await cloudBtn.boundingBox();
    if (box) {
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'live_sync_cloud_rest.png'),
        clip: { x: Math.max(0, box.x - 8), y: Math.max(0, box.y - 8), width: box.width + 16, height: box.height + 16 },
      });
      await cloudBtn.hover();
      await page.waitForTimeout(300);
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'live_sync_cloud_hover.png'),
        clip: { x: Math.max(0, box.x - 8), y: Math.max(0, box.y - 8), width: box.width + 16, height: box.height + 16 },
      });
      console.log('✓ live_sync_cloud_rest.png & live_sync_cloud_hover.png');
    }
  }

  // C. Navigate to Library
  const libraryBtn = page.locator('button[aria-label="Library"]').first();
  await libraryBtn.click();
  await page.waitForTimeout(1000);

  // Deck Edit Spreadsheet Icon
  const editDeckBtn = page.locator('button[aria-label="Edit"]:visible').first();
  if (await editDeckBtn.isVisible()) {
    const box = await editDeckBtn.boundingBox();
    if (box) {
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'live_edit_spreadsheet_rest.png'),
        clip: { x: Math.max(0, box.x - 6), y: Math.max(0, box.y - 6), width: box.width + 12, height: box.height + 12 },
      });
      await editDeckBtn.hover();
      await page.waitForTimeout(300);
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'live_edit_spreadsheet_hover.png'),
        clip: { x: Math.max(0, box.x - 6), y: Math.max(0, box.y - 6), width: box.width + 12, height: box.height + 12 },
      });
      console.log('✓ live_edit_spreadsheet_rest.png & live_edit_spreadsheet_hover.png');
    }
  }

  // D. Click into the deck to study (Cards button)
  const cardsBtn = page.locator('button[aria-label="Casual Flashcards"]:visible').first();
  if (await cardsBtn.isVisible()) {
    await cardsBtn.click();
    await page.waitForTimeout(1500);

    // Header Study Mode Switcher Strip
    const modeStrip = page.locator('nav[aria-label="Study modes"]').first();
    if (await modeStrip.isVisible()) {
      const box = await modeStrip.boundingBox();
      if (box) {
        await page.screenshot({
          path: path.join(ARTIFACT_DIR, 'live_header_modes_strip.png'),
          clip: { x: Math.max(0, box.x - 10), y: Math.max(0, box.y - 5), width: box.width + 20, height: box.height + 10 },
        });
        console.log('✓ live_header_modes_strip.png');
      }
    }

    // Filter Pills strip (No CARDS: text, All / Learned / New)
    const filterPillAll = page.locator('button:has-text("All")').first();
    if (await filterPillAll.isVisible()) {
      const parentStrip = filterPillAll.locator('..');
      const box = await parentStrip.boundingBox();
      if (box) {
        await page.screenshot({
          path: path.join(ARTIFACT_DIR, 'live_review_filter_pills_no_cards_text.png'),
          clip: { x: Math.max(0, box.x - 10), y: Math.max(0, box.y - 5), width: box.width + 20, height: box.height + 10 },
        });
        console.log('✓ live_review_filter_pills_no_cards_text.png');
      }
    }
  }

  // 2. IPHONE 12 CAPTURES
  console.log('\n--- 2. IPHONE 12 CAPTURES (390x844) ---');
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  const mobilePage = await mobileContext.newPage();
  await mobilePage.goto(LIVE_URL, { waitUntil: 'networkidle' });

  // A. Mobile Library
  const mobileLib = mobilePage.locator('nav[aria-label="Bottom Navigation"] button[aria-label="Library"]').first();
  await mobileLib.click();
  await mobilePage.waitForTimeout(1000);
  await mobilePage.screenshot({ path: path.join(ARTIFACT_DIR, 'live_iphone12_library_view.png') });
  console.log('✓ live_iphone12_library_view.png');

  // B. Click into deck to review
  const mobileCardsBtn = mobilePage.locator('button[aria-label="Casual Flashcards"]:visible').first();
  if (await mobileCardsBtn.isVisible()) {
    await mobileCardsBtn.click();
    await mobilePage.waitForTimeout(1500);

    // Front face
    await mobilePage.screenshot({ path: path.join(ARTIFACT_DIR, 'live_iphone12_card_front.png') });
    console.log('✓ live_iphone12_card_front.png');

    // Flip to back
    const flipArea = mobilePage.locator('.perspective [role="button"]').first();
    if (await flipArea.isVisible()) {
      await flipArea.click();
      await mobilePage.waitForTimeout(600);
      await mobilePage.screenshot({ path: path.join(ARTIFACT_DIR, 'live_iphone12_card_back_flipped.png') });
      console.log('✓ live_iphone12_card_back_flipped.png');
    }

    // Edit modal on mobile
    const editBtn = mobilePage.locator('button[aria-label*="Edit"], button[title*="Edit card"]').first();
    if (await editBtn.isVisible()) {
      await editBtn.click();
      await mobilePage.waitForTimeout(800);
      await mobilePage.screenshot({ path: path.join(ARTIFACT_DIR, 'live_iphone12_edit_card_modal.png') });
      console.log('✓ live_iphone12_edit_card_modal.png');
    }
  }

  await browser.close();
  console.log('\n--- CAPTURE COMPLETE ---');
}

main().catch(console.error);
