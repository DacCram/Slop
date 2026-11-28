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
  await page.waitForTimeout(2500);

  // 1. Open Games Hub via header or sidebar button
  console.log('Opening Games Hub...');
  const gamesNavBtn = page.locator('button[aria-label="Games"], button:has-text("Games")').first();
  if (await gamesNavBtn.count()) {
    await gamesNavBtn.click();
    await page.waitForTimeout(1500);
  }

  // Find Match card in Games Hub
  const matchCard = page.locator('button:has-text("Match"), div:has-text("Match")').first();
  if (await matchCard.count()) {
    const matchSvg = await matchCard.locator('svg').first().evaluate((el) => el.outerHTML);
    const hasMatchSvg = matchSvg.includes('menu-icon-match') || matchSvg.includes('menu-match-');
    console.log('Match Card found! Has match puzzle SVG:', hasMatchSvg);
    await safeScreenshot(matchCard, 'live_games_hub_match_icon.png');
  }

  // Close Games Hub if open
  const closeBtn = page.locator('button[aria-label="Close"], button:has-text("✕")').first();
  if (await closeBtn.count()) {
    await closeBtn.click();
    await page.waitForTimeout(500);
  }

  // 2. Open Deck / Course Page to check StudyModeSwitcher (Match tab & Edit tab)
  console.log('Navigating to course / deck page to inspect StudyModeSwitcher...');
  const courseCard = page.locator('div[data-testid*="deck-card"], div:has-text("AC116")').first();
  if (await courseCard.count()) {
    await courseCard.click();
    await page.waitForTimeout(1500);
  }

  const switcher = page.locator('[role="tablist"], div:has(button:has-text("Casual"))').first();
  if (await switcher.count()) {
    await safeScreenshot(switcher, 'live_study_mode_switcher.png');
  }

  await browser.close();
  console.log('Match and spreadsheet check complete!');
}

run();
