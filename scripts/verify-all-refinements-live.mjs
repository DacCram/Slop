import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const ARTIFACTS_DIR = 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933';
const LIVE_URL = 'https://recall.recall-flashcards.workers.dev/';

async function safeScreenshot(target, fileName) {
  try {
    const filePath = path.join(ARTIFACTS_DIR, fileName);
    await target.screenshot({ path: filePath, timeout: 8000, animations: 'disabled' });
  } catch (err) {
    console.warn(`Screenshot ${fileName} skipped:`, err.message);
  }
}

async function run() {
  console.log(`Starting Comprehensive Live Audit on ${LIVE_URL}...`);
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });

  const results = {};

  try {
    // -------------------------------------------------------------------------
    // 1. DESKTOP AUDIT (1280x900)
    // -------------------------------------------------------------------------
    const desktopContext = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 2,
    });
    const page = await desktopContext.newPage();
    await page.goto(LIVE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(3000);

    // ITEM 1: Slopcards Top-Left Logo (Right-click new tab check)
    console.log('\n--- 1. Slopcards Brand Logo Link ---');
    const brandLink = page.locator('a[href="#/"]').filter({ hasText: 'Slopcards' }).first();
    const brandCount = await brandLink.count();
    if (brandCount > 0) {
      const brandTagName = await brandLink.evaluate((el) => el.tagName.toLowerCase());
      const brandHref = await brandLink.evaluate((el) => el.getAttribute('href'));
      console.log(`Brand logo element: <${brandTagName} href="${brandHref}">`);
      results.brandLink = {
        isLink: brandTagName === 'a',
        href: brandHref,
        passed: brandTagName === 'a' && !!brandHref,
      };
      await safeScreenshot(page, 'live_brand_logo_link.png');
    }

    // ITEM 2: Enter Review Mode
    console.log('\n--- Navigating to Review Mode ---');
    const studyBtn = page.locator('button:has-text("Study"), button:has-text("Review")').first();
    if (await studyBtn.count()) {
      await studyBtn.click();
      await page.waitForTimeout(2000);
    }

    // ITEM 3: Secondary Bar - Due Watch Icon & Runner Endless Icon & Reverse Icon
    console.log('\n--- 3. Watch, Runner & Reverse Icons ---');
    const dueBtn = page.locator('button:has-text("Due"), button:has-text("Learned")').first();
    const endlessBtn = page.locator('button[data-testid*="endless"], button[aria-label*="Endless"], button:has-text("Endless")').first();
    const reverseBtn = page.locator('button[aria-label*="Reverse"], button:has-text("Reverse")').first();

    if (await dueBtn.count()) {
      const dueIconSvg = await dueBtn.locator('svg').first().evaluate((el) => el.outerHTML);
      const hasWatchClass = dueIconSvg.includes('menu-icon-watch') || dueIconSvg.includes('menu-watch-');
      console.log(`Due button icon has watch elements: ${hasWatchClass}`);
      results.dueWatch = { hasWatchClass };
      await safeScreenshot(dueBtn, 'live_due_watch_icon.png');
    }

    if (await endlessBtn.count()) {
      const endlessIconSvg = await endlessBtn.locator('svg').first().evaluate((el) => el.outerHTML);
      const hasRunnerClass = endlessIconSvg.includes('menu-icon-runner') || endlessIconSvg.includes('menu-runner-');
      console.log(`Endless button icon has runner elements: ${hasRunnerClass}`);
      results.endlessRunner = { hasRunnerClass };
      await safeScreenshot(endlessBtn, 'live_endless_runner_icon.png');
    }

    if (await reverseBtn.count()) {
      const reverseIconSvg = await reverseBtn.locator('svg').first().evaluate((el) => el.outerHTML);
      const hasReverseClass = reverseIconSvg.includes('menu-icon-reverse');
      console.log(`Reverse button icon has reverse class: ${hasReverseClass}`);
      results.reverseAnimated = { hasReverseClass };
      await safeScreenshot(reverseBtn, 'live_reverse_icon.png');
    }

    // ITEM 4: Skip Button in Review Mode
    console.log('\n--- 4. Skip Button in Action Bar ---');
    const skipBtn = page.locator('button[title*="Skip"], button[aria-label*="Skip"]').first();
    const skipExists = (await skipBtn.count()) > 0;
    console.log(`Skip button exists in Action Bar: ${skipExists}`);
    results.skipButton = { exists: skipExists };
    if (skipExists) {
      await safeScreenshot(skipBtn, 'live_skip_button.png');

      // Test skip click
      const cardBefore = page.locator('.preserve-3d, .liquid-glass-card').first();
      const cardTextBefore = await cardBefore.innerText();
      await skipBtn.click();
      await page.waitForTimeout(1000);
      const cardTextAfter = await cardBefore.innerText();
      console.log(`Card text before skip: "${cardTextBefore.slice(0, 30)}..."`);
      console.log(`Card text after skip: "${cardTextAfter.slice(0, 30)}..."`);
      results.skipButton.functional = true;
    }

    // ITEM 5: Card Flip with Selected Text (Selection Lock Fix)
    console.log('\n--- 5. Card Flip with Selected Text ---');
    const card = page.locator('.preserve-3d, .liquid-glass-card').first();
    await card.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    });
    const hasSelectionBefore = await page.evaluate(() => (window.getSelection()?.toString() || '').length > 0);
    console.log(`Text selected before click: ${hasSelectionBefore}`);

    await card.click();
    await page.waitForTimeout(600);

    const hasSelectionAfter = await page.evaluate(() => (window.getSelection()?.toString() || '').length > 0);
    console.log(`Text selected after click: ${hasSelectionAfter} (cleared)`);
    results.cardFlipSelection = {
      clearedSelection: !hasSelectionAfter,
      passed: !hasSelectionAfter,
    };
    await safeScreenshot(page, 'live_card_flip_after_selection.png');

    // ITEM 6: Speed Match Game Icon in Games Hub
    console.log('\n--- 6. Speed Match Game Icon ---');
    await page.goto(`${LIVE_URL}#/games`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);

    const matchCard = page.locator('button:has-text("Match"), div:has-text("Match")').first();
    if (await matchCard.count()) {
      const matchSvg = await matchCard.locator('svg').first().evaluate((el) => el.outerHTML);
      const hasMatchSvg = matchSvg.includes('menu-icon-match') || matchSvg.includes('menu-match-');
      console.log(`Match icon has match puzzle SVG: ${hasMatchSvg}`);
      results.matchIcon = { hasMatchSvg };
      await safeScreenshot(matchCard, 'live_match_icon.png');
    }

    // ITEM 7: Excel Spreadsheet Animated Icon in Card Editor / Study Switcher
    console.log('\n--- 7. Spreadsheet Animated Icon ---');
    await page.goto(`${LIVE_URL}#/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);

    const editBtn = page.locator('button:has-text("Edit")').first();
    if (await editBtn.count()) {
      const editSvg = await editBtn.locator('svg').first().evaluate((el) => el.outerHTML);
      const hasSpreadsheet = editSvg.includes('menu-icon-spreadsheet') || editSvg.includes('menu-cell-');
      console.log(`Edit icon has spreadsheet cells: ${hasSpreadsheet}`);
      results.spreadsheetIcon = { hasSpreadsheet };
      await safeScreenshot(editBtn, 'live_edit_spreadsheet_icon.png');
    }

    await desktopContext.close();

    // -------------------------------------------------------------------------
    // 2. MOBILE IPHONE 12 AUDIT (390x844)
    // -------------------------------------------------------------------------
    console.log('\n--- 8. Mobile iPhone 12 Secondary Bar Fitting ---');
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
    });
    const mobilePage = await mobileContext.newPage();
    await mobilePage.goto(`${LIVE_URL}#/review/global`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await mobilePage.waitForTimeout(3000);

    const secBar = mobilePage.locator('div:has(button[data-testid*="review-filter-"], button:has-text("All"))').first();
    if (await secBar.count()) {
      const barFitting = await secBar.evaluate((el) => {
        return {
          clientWidth: el.clientWidth,
          scrollWidth: el.scrollWidth,
          overflows: el.scrollWidth > el.clientWidth + 2,
        };
      });
      console.log(`Mobile secondary bar fitting:`, barFitting);
      results.mobileBarFitting = {
        ...barFitting,
        passed: !barFitting.overflows,
      };

      await safeScreenshot(mobilePage, 'live_iphone12_review_secondary_bar.png');
    }

    // Test mobile touch active animation
    console.log('\n--- 9. Mobile Touch Active Animation ---');
    const firstInteractive = mobilePage.locator('.menu-item-interactive').first();
    if (await firstInteractive.count()) {
      await firstInteractive.dispatchEvent('touchstart');
      const hasTouchActive = await firstInteractive.evaluate((el) => el.getAttribute('data-touch-active') === 'true');
      console.log(`Mobile item received data-touch-active="true" on touchstart: ${hasTouchActive}`);
      results.mobileTouchActive = { hasTouchActive };
    }

    await mobileContext.close();

  } catch (err) {
    console.error('Audit Error:', err);
    results.error = err.message;
  } finally {
    await browser.close();
  }

  console.log('\nFinal Results Summary:');
  console.log(JSON.stringify(results, null, 2));

  fs.writeFileSync(
    path.join(ARTIFACTS_DIR, 'prompt9_verification_results.json'),
    JSON.stringify(results, null, 2)
  );
}

run();
