import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const OUT_DIR = path.resolve('./docs/ux/screenshots');
if (!fs.existsSync(OUT_DIR)) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
}

async function capture() {
  console.log('Capturing Session 7A verification screenshots...');
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  try {
    // 1. Mobile 390px Dark
    {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      });
      const page = await context.newPage();
      await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });

      // Home (390px Dark)
      await page.evaluate(() => {
        document.documentElement.setAttribute('data-mode', 'dark');
        document.documentElement.classList.add('dark');
        localStorage.setItem('recall.theme.mode', 'dark');
        localStorage.setItem('recall.theme', 'dark');
        localStorage.setItem('recall.view', 'home');
        localStorage.removeItem('recall.activeDeck');
      });
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(OUT_DIR, 'home-390px-dark.png'), fullPage: false });
      console.log('Saved home-390px-dark.png');

      // SRS Study (390px Dark)
      const deckId = await page.evaluate(() => {
        const data = JSON.parse(localStorage.getItem('recall.data.v1') || '{}');
        return data.decks?.[0]?.id || '';
      });

      await page.evaluate((d) => {
        document.documentElement.setAttribute('data-mode', 'dark');
        document.documentElement.classList.add('dark');
        localStorage.setItem('recall.theme.mode', 'dark');
        localStorage.setItem('recall.theme', 'dark');
        localStorage.setItem('recall.view', 'home');
        if (d) localStorage.setItem('recall.activeDeck', d);
        localStorage.setItem('recall.mode', 'review');
      }, deckId);
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(OUT_DIR, 'srs-study-390px-dark.png'), fullPage: false });
      console.log('Saved srs-study-390px-dark.png');

      await context.close();
    }

    // 2. Desktop 1440px Light
    {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2,
        isMobile: false,
        hasTouch: false,
      });
      const page = await context.newPage();
      await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });

      // Home (1440px Light)
      await page.evaluate(() => {
        document.documentElement.setAttribute('data-mode', 'light');
        document.documentElement.classList.remove('dark');
        localStorage.setItem('recall.theme.mode', 'light');
        localStorage.setItem('recall.theme', 'light');
        localStorage.setItem('recall.view', 'home');
        localStorage.removeItem('recall.activeDeck');
      });
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(OUT_DIR, 'home-1440px-light.png'), fullPage: false });
      console.log('Saved home-1440px-light.png');

      // SRS Study (1440px Light)
      const deckId = await page.evaluate(() => {
        const data = JSON.parse(localStorage.getItem('recall.data.v1') || '{}');
        return data.decks?.[0]?.id || '';
      });

      await page.evaluate((d) => {
        document.documentElement.setAttribute('data-mode', 'light');
        document.documentElement.classList.remove('dark');
        localStorage.setItem('recall.theme.mode', 'light');
        localStorage.setItem('recall.theme', 'light');
        localStorage.setItem('recall.view', 'home');
        if (d) localStorage.setItem('recall.activeDeck', d);
        localStorage.setItem('recall.mode', 'review');
      }, deckId);
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(OUT_DIR, 'srs-study-1440px-light.png'), fullPage: false });
      console.log('Saved srs-study-1440px-light.png');

      await context.close();
    }
  } finally {
    await browser.close();
  }
}

capture().catch((err) => {
  console.error(err);
  process.exit(1);
});
