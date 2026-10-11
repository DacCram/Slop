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

async function runAudit() {
  console.log('🚀 Starting Robust Audit Screen Capture with Playwright...');
  console.log('Browser path:', CHROME_PATH);

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const measurements = {};

  for (const { width, height, device } of [
    { width: 1440, height: 900, device: 'desktop-1440' },
    { width: 390, height: 844, device: 'mobile-390' },
  ]) {
    for (const mode of ['dark', 'light']) {
      console.log(`\n========================================`);
      console.log(`  Device: ${device} | Theme: ${mode}`);
      console.log(`========================================`);
      const context = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: 2,
        isMobile: device.includes('mobile'),
        hasTouch: device.includes('mobile'),
      });

      const page = await context.newPage();
      await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });

      // Get first deck ID from localStorage
      const deckId = await page.evaluate(() => {
        const data = JSON.parse(localStorage.getItem('recall.data.v1') || '{}');
        return data.decks?.[0]?.id || '';
      });

      const prefix = `${device}-${mode}`;

      // Helper to set app state and reload
      const setAppState = async ({ view = 'home', deck = null, studyMode = 'review', themeMode = mode }) => {
        await page.evaluate(
          ({ v, d, sm, tm }) => {
            document.documentElement.setAttribute('data-mode', tm);
            document.documentElement.classList.toggle('dark', tm === 'dark');
            localStorage.setItem('recall.theme.mode', tm);
            localStorage.setItem('recall.theme', tm);
            localStorage.setItem('recall.view', v);
            if (d) localStorage.setItem('recall.activeDeck', d);
            else localStorage.removeItem('recall.activeDeck');
            localStorage.setItem('recall.mode', sm);
          },
          { v: view, d: deck, sm: studyMode, tm: themeMode },
        );
        await page.reload({ waitUntil: 'networkidle' });
        await page.waitForTimeout(400);
      };

      // 1. Home / Dashboard
      console.log(`📸 1. Home / Dashboard`);
      await setAppState({ view: 'home' });
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-01-home.png`), fullPage: false });

      // 1b. Mobile Drawer (if mobile)
      if (device.includes('mobile')) {
        console.log(`📸 1b. Mobile Navigation Drawer`);
        const menuBtn = page.locator('button[aria-label="Toggle navigation drawer"]');
        if (await menuBtn.isVisible()) {
          await menuBtn.click();
          await page.waitForTimeout(300);
          await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-01b-drawer.png`), fullPage: false });
          // Close drawer
          await page.locator('button[aria-label="Close sidebar"]').click();
          await page.waitForTimeout(200);
        }
      }

      // 2. Library View
      console.log(`📸 2. Library View`);
      await setAppState({ view: 'library' });
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-02-library.png`), fullPage: false });

      // 3. Global SRS Review Mode
      console.log(`📸 3. Global SRS Review`);
      await setAppState({ view: 'global-srs' });
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-03-global-srs.png`), fullPage: false });

      // 4. Casual Flashcard Mode (Front)
      console.log(`📸 4. Casual Flashcard Mode (Front)`);
      await setAppState({ view: 'home', deck: deckId, studyMode: 'flashcards' });
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-04-flashcard-front.png`), fullPage: false });

      // Measure flip performance (Space)
      console.log(`⚡ Measuring Space flip response latency...`);
      const flipPerf = await page.evaluate(async () => {
        const start = performance.now();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
        return new Promise((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              const elapsed = performance.now() - start;
              resolve(elapsed);
            });
          });
        });
      });
      console.log(`✓ Space flip response latency: ${flipPerf.toFixed(2)}ms`);
      measurements[`${prefix}-flip-ms`] = flipPerf;

      await page.waitForTimeout(300);

      // 5. Casual Flashcard Mode (Back / Flipped)
      console.log(`📸 5. Casual Flashcard Mode (Back / Flipped)`);
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-05-flashcard-back.png`), fullPage: false });

      // Measure ArrowRight navigation performance
      console.log(`⚡ Measuring ArrowRight navigation response latency...`);
      const navPerf = await page.evaluate(async () => {
        const start = performance.now();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        return new Promise((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              const elapsed = performance.now() - start;
              resolve(elapsed);
            });
          });
        });
      });
      console.log(`✓ ArrowRight nav response latency: ${navPerf.toFixed(2)}ms`);
      measurements[`${prefix}-nav-ms`] = navPerf;

      await page.waitForTimeout(300);

      // 6. Deck SRS Review Mode
      console.log(`📸 6. Deck SRS Review Mode`);
      await setAppState({ view: 'home', deck: deckId, studyMode: 'review' });
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-06-deck-review.png`), fullPage: false });

      // 7. Match Mode
      console.log(`📸 7. Match Mode`);
      await setAppState({ view: 'home', deck: deckId, studyMode: 'match' });
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-07-match.png`), fullPage: false });

      // 8. Card Browser / Deck Editor Mode
      console.log(`📸 8. Card Browser / Deck Editor Mode`);
      await setAppState({ view: 'home', deck: deckId, studyMode: 'browse' });
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-08-deck-editor.png`), fullPage: false });

      // Return to home for modal captures
      await setAppState({ view: 'home' });

      // 9. Modals: Import Modal
      console.log(`📸 9. Import Modal`);
      await setAppState({ view: 'home' });
      await page.keyboard.press('i');
      await page.waitForTimeout(400);
      const importModal = page.locator('text=Import Flashcards').or(page.locator('text=Drop files here'));
      if (await importModal.first().isVisible()) {
        await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-09-modal-import.png`), fullPage: false });
      }

      // 10. Modals: Course Folder Modal
      console.log(`📸 10. Course / Folder Modal`);
      await setAppState({ view: 'home' });
      const addCourseBtn = page.locator('button:has-text("Add Course")').first();
      if (await addCourseBtn.isVisible()) {
        await addCourseBtn.click();
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-10-modal-folder.png`), fullPage: false });
      }

      // 11. Modals: Keyboard Shortcuts Modal
      console.log(`📸 11. Keyboard Shortcuts Modal`);
      await setAppState({ view: 'home' });
      await page.keyboard.press('?');
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-11-modal-shortcuts.png`), fullPage: false });

      // 12. Theme Picker Popover
      console.log(`📸 12. Theme Picker Popover`);
      await setAppState({ view: 'home' });
      const themeBtn = page.locator('button[aria-label="Theme & palette settings"]').first();
      if (await themeBtn.isVisible()) {
        await themeBtn.click();
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-12-theme-picker.png`), fullPage: false });
      }

      await context.close();
    }
  }

  await browser.close();
  console.log('\n🎉 ALL SCREENS CAPTURED ACROSS 1440px AND 390px IN DARK AND LIGHT MODES!');
  console.log('Performance measurements:', JSON.stringify(measurements, null, 2));
  fs.writeFileSync(path.join(OUT_DIR, 'measurements.json'), JSON.stringify(measurements, null, 2));
}

runAudit().catch((err) => {
  console.error('Audit capture failed:', err);
  process.exit(1);
});
