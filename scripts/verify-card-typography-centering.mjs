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

  // Look for any deck card to click "Study" or click a deck row
  // In DashboardHome, there are deck cards or "Study 27 cards" buttons
  const studyButtons = page.locator('button:has-text("Study"), a:has-text("Study")');
  if (await studyButtons.count() > 0) {
    await studyButtons.first().click();
  } else {
    // Click on the first deck title or library item
    const deckItem = page.locator('[data-deck-id], button:has-text("Demo Deck"), h3, h4').first();
    await deckItem.click();
  }

  await page.waitForTimeout(600);

  // Capture front of the card
  await page.screenshot({ path: 'verification-record/card-front-centered.png' });
  console.log('Saved verification-record/card-front-centered.png');

  // Press Space or click card to flip
  await page.keyboard.press('Space');
  await page.waitForTimeout(400);

  // Capture back of the card
  await page.screenshot({ path: 'verification-record/card-back-centered.png' });
  console.log('Saved verification-record/card-back-centered.png');

  // Let's also check with next cards (arrow right) to see different lengths
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'verification-record/card-2-front.png' });
  console.log('Saved verification-record/card-2-front.png');

  await page.keyboard.press('Space');
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'verification-record/card-2-back.png' });
  console.log('Saved verification-record/card-2-back.png');

  // Next card (card 3)
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'verification-record/card-3-front.png' });
  console.log('Saved verification-record/card-3-front.png');

  await page.keyboard.press('Space');
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'verification-record/card-3-back.png' });
  console.log('Saved verification-record/card-3-back.png');

  await browser.close();
  console.log('Verification completed successfully!');
}

run().catch((err) => {
  console.error('Error during verification:', err);
  process.exit(1);
});
