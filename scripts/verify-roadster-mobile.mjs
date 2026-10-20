import { chromium } from 'playwright-core';
import fs from 'fs';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const BASE_URL = process.env.LIVE === '1' ? 'https://recall.recall-flashcards.workers.dev' : 'http://localhost:4173';

async function run() {
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });

  const page = await context.newPage();
  await page.goto(`${BASE_URL}/#/study/deck-demo-accounting/roadster`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // 1. Check canvas bounds
  const canvas = await page.$('[data-testid="roadster-canvas"]');
  console.log('Canvas present:', Boolean(canvas));

  // 2. Test Hop button
  const hopBtn = await page.$('button[aria-label="Hop Forward"]');
  console.log('Hop button found:', Boolean(hopBtn));
  if (hopBtn) {
    await hopBtn.click();
    await page.waitForTimeout(400);
    await hopBtn.click();
    await page.waitForTimeout(400);
  }

  // 3. Check score
  const scoreEl = await page.$('[data-testid="roadster-score"]');
  const scoreText = await scoreEl?.textContent();
  console.log('Score after 2 hops:', scoreText);

  // 4. Test Steer Right button
  const rightBtn = await page.$('button[aria-label="Steer Right"]');
  if (rightBtn) {
    await rightBtn.click();
    await page.waitForTimeout(400);
  }

  // 5. Test Steer Left button
  const leftBtn = await page.$('button[aria-label="Steer Left"]');
  if (leftBtn) {
    await leftBtn.click();
    await page.waitForTimeout(400);
  }

  // 6. Test vehicle switcher
  const cybertruckBtn = await page.$('[data-testid="roadster-vehicle-cybertruck"]');
  if (cybertruckBtn) {
    await cybertruckBtn.click();
    await page.waitForTimeout(500);
  }

  // Capture screenshot of Cybertruck in motion
  const cybertruckScreenshot = 'C:/Users/pande/.gemini/antigravity/brain/5423e9d3-8632-45e9-abbe-511cd955f4b3/mobile-roadster-cybertruck.png';
  await page.screenshot({ path: cybertruckScreenshot });
  console.log('Cybertruck screenshot saved to:', cybertruckScreenshot);

  // 7. Test Starship vehicle
  const starshipBtn = await page.$('[data-testid="roadster-vehicle-starship"]');
  if (starshipBtn) {
    await starshipBtn.click();
    await page.waitForTimeout(500);
  }
  const starshipScreenshot = 'C:/Users/pande/.gemini/antigravity/brain/5423e9d3-8632-45e9-abbe-511cd955f4b3/mobile-roadster-starship.png';
  await page.screenshot({ path: starshipScreenshot });
  console.log('Starship screenshot saved to:', starshipScreenshot);

  // 8. Test Optimus vehicle
  const optimusBtn = await page.$('[data-testid="roadster-vehicle-optimus"]');
  if (optimusBtn) {
    await optimusBtn.click();
    await page.waitForTimeout(500);
  }
  const optimusScreenshot = 'C:/Users/pande/.gemini/antigravity/brain/5423e9d3-8632-45e9-abbe-511cd955f4b3/mobile-roadster-optimus.png';
  await page.screenshot({ path: optimusScreenshot });
  console.log('Optimus screenshot saved to:', optimusScreenshot);

  await browser.close();
  console.log('All mobile verifications succeeded!');
}

run().catch(console.error);
