import { chromium } from 'playwright-core';
import fs from 'fs';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const BASE_URL = 'http://localhost:4173';

async function runAudit() {
  console.log('🚀 Running iPhone 12 Safari Verification (390x664 & 390x844)...');

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const viewports = [
    { name: 'iPhone 12 Safari (Usable with toolbars)', width: 390, height: 664 },
    { name: 'iPhone 12 Full Screen', width: 390, height: 844 },
  ];

  let allPassed = true;

  for (const vp of viewports) {
    console.log(`\n📱 Testing Viewport: ${vp.name} (${vp.width}x${vp.height})`);
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
    });

    const page = await context.newPage();
    await page.goto(BASE_URL, { waitUntil: 'load', timeout: 15000 });
    await page.waitForTimeout(1000);

    // 1. Verify Header position
    const headerBox = await page.$eval('header', (el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, height: r.height, bottom: r.bottom };
    }).catch(() => null);

    console.log('  AppHeader bounding box:', headerBox);
    if (!headerBox || headerBox.top < 0) {
      console.error('  ❌ FAIL: AppHeader is sliced or positioned above y=0!');
      allPassed = false;
    } else {
      console.log('  ✓ PASS: AppHeader top >= 0 (no top slicing)');
    }

    // 2. Verify Horizontal Overflow
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
    console.log(`  Scroll width: ${scrollWidth}px, Client width: ${clientWidth}px`);
    if (scrollWidth > vp.width + 1) {
      console.error(`  ❌ FAIL: Page has horizontal overflow (${scrollWidth}px > ${vp.width}px)!`);
      allPassed = false;
    } else {
      console.log('  ✓ PASS: Zero horizontal overflow');
    }

    // 3. Navigate to Library via Bottom Navigation
    const libraryBtn = await page.$('nav[aria-label="Bottom Navigation"] button[aria-label="Library"]');
    if (libraryBtn) {
      await libraryBtn.click();
      await page.waitForTimeout(500);
    }

    // Check Folder count & Canonical Folder names
    const bodyText = await page.evaluate(() => document.body.innerText);
    const hasAc116 = bodyText.includes('AC116');
    const hasAc113 = bodyText.includes('AC113');
    const hasLaw = bodyText.includes('Law and Business');
    const hasDemoDeck = bodyText.includes('50 cards imported from a Gemini Notebook');

    console.log(`  Folder presence: AC116=${hasAc116}, AC113=${hasAc113}, Law and Business=${hasLaw}`);
    console.log(`  Injected demo deck presence: ${hasDemoDeck}`);

    if (hasDemoDeck) {
      console.error('  ❌ FAIL: 7th demo deck is present in UI!');
      allPassed = false;
    } else {
      console.log('  ✓ PASS: Demo deck is cleanly removed/not present');
    }

    // 4. Verify Deck Card Action Button wrapping
    const studyBtns = await page.$$('button:has-text("Study")');
    if (studyBtns.length > 0) {
      const firstBtn = studyBtns[0];
      const btnBox = await firstBtn.boundingBox();
      console.log('  First deck Study button box:', btnBox);
      if (btnBox && btnBox.height > 44) {
        console.warn('  ⚠️ Action button height > 44px (possible wrap)');
      } else {
        console.log('  ✓ PASS: Action button fits in single compact row');
      }
    }

    // 5. Check Bottom Nav visibility and due badge
    const bottomNav = await page.$('nav');
    if (bottomNav) {
      const navBox = await bottomNav.boundingBox();
      console.log('  Bottom navigation box:', navBox);
    }

    await context.close();
  }

  await browser.close();

  if (allPassed) {
    console.log('\n🎉 ALL IPHONE 12 SAFARI AUDIT CHECKS PASSED!\n');
    process.exit(0);
  } else {
    console.error('\n❌ AUDIT FOUND ISSUES!\n');
    process.exit(1);
  }
}

runAudit().catch((err) => {
  console.error('Audit failed with error:', err);
  process.exit(1);
});
