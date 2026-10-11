import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const OUT_DIR = path.resolve('./docs/ux/screenshots');

async function run() {
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
  for (const { width, height, device } of [
    { width: 1440, height: 900, device: 'desktop-1440' },
    { width: 390, height: 844, device: 'mobile-390' },
  ]) {
    for (const mode of ['dark', 'light']) {
      const page = await browser.newPage({ viewport: { width, height } });
      await page.goto('http://127.0.0.1:5173');
      await page.evaluate((m) => {
        document.documentElement.setAttribute('data-mode', m);
        document.documentElement.classList.toggle('dark', m === 'dark');
      }, mode);
      await page.waitForTimeout(300);
      const createBtn = page.locator('button:has-text("Create")').first();
      await createBtn.click();
      await page.waitForTimeout(300);
      await page.locator('text=Import Gemini CSV').click();
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(OUT_DIR, `${device}-${mode}-09-modal-import.png`) });
      await page.close();
    }
  }
  await browser.close();
  console.log('Import screenshots captured successfully!');
}

run().catch(console.error);
