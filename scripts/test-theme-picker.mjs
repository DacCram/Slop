import { chromium } from 'playwright-core';

(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('https://recall.recall-flashcards.workers.dev/', { waitUntil: 'networkidle' });
  
  // Set theme to sepia first
  await page.evaluate(() => {
    localStorage.setItem('recall.theme.mode', 'sepia');
    document.documentElement.setAttribute('data-mode', 'light');
    document.documentElement.setAttribute('data-tone', 'sepia');
    document.documentElement.classList.add('theme-sepia');
    document.documentElement.classList.remove('dark');
  });
  await page.reload({ waitUntil: 'networkidle' });
  
  const before = await page.evaluate(() => ({
    dataMode: document.documentElement.getAttribute('data-mode'),
    dataTone: document.documentElement.getAttribute('data-tone'),
    classes: document.documentElement.className,
    storedMode: localStorage.getItem('recall.theme.mode')
  }));
  console.log('Before clicking theme picker:', before);
  
  // Click theme picker button
  const trigger = page.locator('button[aria-label*="Theme"]:visible');
  console.log('Trigger count:', await trigger.count());
  await trigger.click();
  await page.waitForTimeout(300);
  
  // Find Dark button in popover
  const darkBtn = page.locator('button:has-text("Dark"):visible');
  console.log('Dark button count:', await darkBtn.count());
  await darkBtn.click();
  await page.waitForTimeout(500);
  
  const after = await page.evaluate(() => ({
    dataMode: document.documentElement.getAttribute('data-mode'),
    dataTone: document.documentElement.getAttribute('data-tone'),
    classes: document.documentElement.className,
    storedMode: localStorage.getItem('recall.theme.mode')
  }));
  console.log('After clicking Dark button in popover:', after);
  
  await browser.close();
})();
