import { chromium } from 'playwright-core';

async function run() {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  // Try 5174 first, fallback to 5173
  try {
    await page.goto('http://127.0.0.1:5174', { waitUntil: 'networkidle', timeout: 5000 });
  } catch {
    await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle', timeout: 5000 });
  }

  // Set theme to Brutalist Dark
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'monochrome');
    document.documentElement.setAttribute('data-mode', 'dark');
    document.documentElement.classList.add('dark');
    localStorage.setItem('recall.theme.preset', 'monochrome');
    localStorage.setItem('recall.theme.mode', 'dark');
  });

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  // Click on "Casual Flipcards" icon button
  const flipcardBtn = page.locator('button[aria-label="Casual Flipcards"]').first();
  await flipcardBtn.click();
  await page.waitForTimeout(600);

  // 1. First card Front
  await page.screenshot({ path: 'verification-record/flashcard-mode-card1-front.png' });
  console.log('Saved flashcard-mode-card1-front.png');

  // Flip with Space
  await page.keyboard.press('Space');
  await page.waitForTimeout(400);

  // 2. First card Back (Definition)
  await page.screenshot({ path: 'verification-record/flashcard-mode-card1-back.png' });
  console.log('Saved flashcard-mode-card1-back.png');

  // Go to Card 4 (Asset - longer definition: 140 chars)
  // Press ArrowRight 3 times
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(200);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(200);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);

  await page.screenshot({ path: 'verification-record/flashcard-mode-card4-front.png' });
  console.log('Saved flashcard-mode-card4-front.png');

  await page.keyboard.press('Space');
  await page.waitForTimeout(400);

  await page.screenshot({ path: 'verification-record/flashcard-mode-card4-back.png' });
  console.log('Saved flashcard-mode-card4-back.png');

  // Search test: Test the search navigation into flashcard
  const searchInput = page.locator('input[placeholder*="Find decks"]');
  await page.keyboard.press('Control+K');
  await page.waitForTimeout(200);
  await searchInput.fill('accrual');
  await page.waitForTimeout(400);

  await page.screenshot({ path: 'verification-record/flashcard-search-results.png' });
  console.log('Saved flashcard-search-results.png');

  // Click the search result for accrual
  const resultItem = page.locator('div[role="option"], button:has-text("accrual"), div:has-text("accrual")').last();
  await resultItem.click();
  await page.waitForTimeout(500);

  await page.screenshot({ path: 'verification-record/flashcard-accrual-navigated.png' });
  console.log('Saved flashcard-accrual-navigated.png');

  await page.keyboard.press('Space');
  await page.waitForTimeout(400);

  await page.screenshot({ path: 'verification-record/flashcard-accrual-back.png' });
  console.log('Saved flashcard-accrual-back.png');

  await browser.close();
  console.log('Flashcard mode test finished successfully!');
}

run().catch((err) => {
  console.error('Error during test:', err);
  process.exit(1);
});
