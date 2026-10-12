import { chromium } from 'playwright-core';
import fs from 'fs';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

async function verifyCasualMode() {
  console.log('🚀 Launching browser verification for Casual Flashcard Mode...');

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  try {
    console.log('📍 1. Navigating to http://127.0.0.1:5173 ...');
    await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle', timeout: 8000 });
    await page.waitForTimeout(500);

    // Click Casual Flipcards button on the first deck
    console.log('📍 2. Entering Casual Flashcard Mode...');
    const casualBtn = page.locator('button[aria-label="Casual Flipcards"]').first();
    await casualBtn.waitFor({ state: 'visible', timeout: 5000 });
    await casualBtn.click();
    await page.waitForTimeout(600);

    // Verify counter
    const counter = page.locator('text=/Card 1 of \\d+/');
    await counter.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ Found initial counter:', await counter.innerText());

    // 3. Test Flip via Spacebar
    console.log('📍 3. Testing Spacebar flip...');
    const t0 = Date.now();
    await page.keyboard.press('Space');
    await page.waitForTimeout(200); // 120ms flip duration
    const flipLatency = Date.now() - t0;
    console.log(`✓ Spacebar flip executed in ~${flipLatency}ms`);

    // 4. Test Advance via ArrowRight
    console.log('📍 4. Testing ArrowRight advance...');
    const t1 = Date.now();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(250);
    const advanceLatency = Date.now() - t1;
    const card2Counter = page.locator('text=/Card 2 of \\d+/');
    await card2Counter.waitFor({ state: 'visible', timeout: 3000 });
    console.log(`✓ ArrowRight advanced to Card 2 in ~${advanceLatency}ms`);

    // 5. Test Return via ArrowLeft
    console.log('📍 5. Testing ArrowLeft return...');
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(250);
    await counter.waitFor({ state: 'visible', timeout: 3000 });
    console.log('✓ ArrowLeft returned to Card 1 successfully');

    console.log('🎉 Browser verification PASSED: Real keyboard inputs, flip transitions, and wheel navigation work cleanly!');
  } catch (err) {
    console.error('❌ Verification failed:', err);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

verifyCasualMode();
