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

  // 1. DESKTOP
  const desktopContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    hasTouch: false,
  });
  const page = await desktopContext.newPage();
  await page.goto(LIVE_URL, { waitUntil: 'networkidle' });

  // Go to Library
  await page.locator('button[aria-label="Library"]').first().click();
  await page.waitForTimeout(800);

  // Deck Edit Spreadsheet Icon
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
      console.log('✓ Captured live_edit_spreadsheet_rest.png & live_edit_spreadsheet_hover.png');
    }
  }

  // Click Casual Cards button
  const cardsBtn = page.locator('button[aria-label="Casual Flashcards"]:visible').first();
  if (await cardsBtn.count()) {
    await cardsBtn.click();
    await page.waitForTimeout(1200);

    // Mode Switcher Strip
    const modeStrip = page.locator('nav[aria-label="Study modes"]').first();
    if (await modeStrip.count()) {
      const box = await modeStrip.boundingBox();
      if (box) {
        await page.screenshot({
          path: path.join(ARTIFACT_DIR, 'live_header_modes_strip.png'),
          clip: { x: Math.max(0, box.x - 5), y: Math.max(0, box.y - 5), width: box.width + 10, height: box.height + 10 },
        });
        console.log('✓ Captured live_header_modes_strip.png');
      }
    }

    // Filter Pills
    const filterAllBtn = page.locator('[data-testid="review-filter-all"]:visible').first();
    if (await filterAllBtn.count()) {
      const parentPillContainer = filterAllBtn.locator('..');
      const box = await parentPillContainer.boundingBox();
      if (box) {
        await page.screenshot({
          path: path.join(ARTIFACT_DIR, 'live_review_filter_pills_no_cards_text.png'),
          clip: { x: Math.max(0, box.x - 10), y: Math.max(0, box.y - 6), width: box.width + 20, height: box.height + 12 },
        });
        console.log('✓ Captured live_review_filter_pills_no_cards_text.png');
      }
    }
  }

  // 2. IPHONE 12
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  const mobilePage = await mobileContext.newPage();
  await mobilePage.goto(LIVE_URL, { waitUntil: 'networkidle' });
  await mobilePage.waitForTimeout(1000);

  // Mobile Library
  const mobileLib = mobilePage.locator('nav[aria-label="Bottom Navigation"] button[aria-label="Library"]').first();
  if (await mobileLib.count()) {
    await mobileLib.click();
    await mobilePage.waitForTimeout(800);
  }

  // Deck click into Review
  const mobileCardsBtn = mobilePage.locator('button[aria-label="Casual Flashcards"]:visible').first();
  if (await mobileCardsBtn.count()) {
    await mobileCardsBtn.click();
    await mobilePage.waitForTimeout(1200);

    // Front face
    await mobilePage.screenshot({ path: path.join(ARTIFACT_DIR, 'live_iphone12_card_front.png') });
    console.log('✓ Captured live_iphone12_card_front.png');

    // Flip to Back
    const flipArea = mobilePage.locator('.perspective [role="button"]').first();
    if (await flipArea.count()) {
      await flipArea.click();
      await mobilePage.waitForTimeout(600);
      await mobilePage.screenshot({ path: path.join(ARTIFACT_DIR, 'live_iphone12_card_back_flipped.png') });
      console.log('✓ Captured live_iphone12_card_back_flipped.png');
    }

    // Edit Modal
    const editBtn = mobilePage.locator('button[aria-label*="Edit"], button[title*="Edit card"]').first();
    if (await editBtn.count()) {
      await editBtn.click();
      await mobilePage.waitForTimeout(800);
      await mobilePage.screenshot({ path: path.join(ARTIFACT_DIR, 'live_iphone12_edit_card_modal.png') });
      console.log('✓ Captured live_iphone12_edit_card_modal.png');
    }
  }

  await browser.close();
  console.log('--- DONE ---');
}

main().catch(console.error);
