import { chromium } from 'playwright-core';

async function run() {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto('https://recall.recall-flashcards.workers.dev/', { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.setItem('recall.onboarding.completed', 'true');
    localStorage.setItem('recall.dailyGoal.dismissed', 'true');
  });
  await page.reload({ waitUntil: 'networkidle' });

  const btn = page.locator('[data-testid="home-primary-study-btn"]:visible, button:has-text("Study"):visible').first();
  await btn.scrollIntoViewIfNeeded();

  const initialRect = await btn.boundingBox();
  console.log('Initial rect:', initialRect);

  const initialTransform = await btn.evaluate(el => window.getComputedStyle(el).transform);
  console.log('Initial transform:', initialTransform);

  // Move mouse to button center
  await page.mouse.move(initialRect.x + initialRect.width / 2, initialRect.y + initialRect.height / 2);
  await page.waitForTimeout(100);

  // Mouse down
  await page.mouse.down();

  for (const ms of [20, 60, 120, 200, 300]) {
    await page.waitForTimeout(ms);
    const trans = await btn.evaluate(el => window.getComputedStyle(el).transform);
    const rect = await btn.boundingBox();
    const ratio = rect.width / initialRect.width;
    console.log(`Held at +${ms}ms: transform = ${trans}, width ratio = ${ratio.toFixed(4)}`);
  }

  await page.mouse.up();
  await browser.close();
}
run();
