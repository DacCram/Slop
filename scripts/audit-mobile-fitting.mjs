import { chromium } from 'playwright-core';

(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true
  });

  const viewports = [
    { width: 360, height: 740, name: '360px (Android small)' },
    { width: 375, height: 667, name: '375px (iPhone SE)' },
    { width: 390, height: 844, name: '390px (iPhone 14/15)' }
  ];

  for (const vp of viewports) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.5 Mobile/15E148 Safari/604.1'
    });
    const page = await context.newPage();
    await page.goto('https://recall.recall-flashcards.workers.dev/', { waitUntil: 'networkidle' });

    // Check Home
    const homeOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      bodyScrollWidth: document.body.scrollWidth,
      overflowing: document.documentElement.scrollWidth > window.innerWidth
    }));
    console.log(`[${vp.name}] Home surface:`, homeOverflow);

    // Check Library
    await page.click('button[aria-label="Library"]');
    await page.waitForTimeout(400);
    const libOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      overflowing: document.documentElement.scrollWidth > window.innerWidth
    }));
    console.log(`[${vp.name}] Library surface:`, libOverflow);

    // Check Games Hub if button exists
    const gamesBtn = page.locator('button[aria-label="Games Hub"]');
    if (await gamesBtn.count() > 0) {
      await gamesBtn.click();
      await page.waitForTimeout(400);
      const gamesOverflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        overflowing: document.documentElement.scrollWidth > window.innerWidth
      }));
      console.log(`[${vp.name}] Games Hub surface:`, gamesOverflow);
      // Close modal
      const closeBtn = page.locator('button[aria-label="Close modal"]:visible, button:has-text("Close"):visible');
      if (await closeBtn.count() > 0) await closeBtn.first().click();
      await page.waitForTimeout(300);
    }

    // Check Settings modal
    const menuBtn = page.locator('button[aria-label="Open sidebar menu"]');
    if (await menuBtn.count() > 0) {
      await menuBtn.click();
      await page.waitForTimeout(400);
      const settingsBtn = page.locator('button:has-text("Settings"):visible');
      if (await settingsBtn.count() > 0) {
        await settingsBtn.first().click();
        await page.waitForTimeout(400);
        const settingsOverflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          overflowing: document.documentElement.scrollWidth > window.innerWidth
        }));
        console.log(`[${vp.name}] Settings surface:`, settingsOverflow);
      }
    }

    await context.close();
  }

  await browser.close();
})();
