import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const PAGES_URL = process.env.SLOPNOTES_URL || 'https://slopnotes.pages.dev';
const WORKER_URL = process.env.SLOPNOTES_WORKER_URL || 'https://slopnotes.recall-flashcards.workers.dev';
const OUT_DIR =
  process.env.OUT_DIR ||
  'C:/Users/pande/.gemini/antigravity/brain/64d49f91-437c-42ac-ae73-65a2b61f5249/slopnotes-live';

fs.mkdirSync(OUT_DIR, { recursive: true });

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function dispatchPenStroke(page, points) {
  await page.evaluate(async (pts) => {
    const stage = document.querySelector('[data-testid="continuous-page-stage"]');
    if (!stage) throw new Error('Missing continuous-page-stage');
    const rect = stage.getBoundingClientRect();
    const toClient = (p) => ({
      clientX: rect.left + p.x * rect.width,
      clientY: rect.top + p.y * rect.height,
    });

    const first = toClient(pts[0]);
    stage.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        pointerId: 301,
        pointerType: 'pen',
        isPrimary: true,
        button: 0,
        buttons: 1,
        clientX: first.clientX,
        clientY: first.clientY,
        pressure: pts[0].p,
        tiltX: pts[0].tx ?? 15,
        tiltY: pts[0].ty ?? -10,
      }),
    );

    for (let i = 1; i < pts.length; i++) {
      const c = toClient(pts[i]);
      stage.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          cancelable: true,
          pointerId: 301,
          pointerType: 'pen',
          isPrimary: true,
          button: 0,
          buttons: 1,
          clientX: c.clientX,
          clientY: c.clientY,
          pressure: pts[i].p,
          tiltX: pts[i].tx ?? 18,
          tiltY: pts[i].ty ?? -12,
        }),
      );
      await new Promise((r) => setTimeout(r, 8));
    }

    const last = toClient(pts[pts.length - 1]);
    stage.dispatchEvent(
      new PointerEvent('pointerup', {
        bubbles: true,
        cancelable: true,
        pointerId: 301,
        pointerType: 'pen',
        isPrimary: true,
        button: 0,
        buttons: 0,
        clientX: last.clientX,
        clientY: last.clientY,
        pressure: 0,
      }),
    );
  }, points);
}

async function main() {
  // 1. Worker health & version
  const healthRes = await fetch(`${WORKER_URL}/api/health`);
  assert(healthRes.ok, `Worker /api/health failed: ${healthRes.status}`);
  const verRes = await fetch(`${WORKER_URL}/api/version`);
  assert(verRes.ok, `Worker /api/version failed: ${verRes.status}`);
  const verJson = await verRes.json();
  console.log('WORKER VERSION:', JSON.stringify(verJson));

  // 2. Launch browser on iPad Landscape (1180x820, DPR 2)
  const browser = await chromium
    .launch({ channel: 'msedge', headless: true })
    .catch(() => chromium.launch({ channel: 'chrome', headless: true }));

  const context = await browser.newContext({
    viewport: { width: 1180, height: 820 },
    deviceScaleFactor: 2,
    hasTouch: true,
  });

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  await page.goto(PAGES_URL, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="dashboard-view"]');

  // Verify iOS standalone meta fix (black-translucent MUST be absent)
  const hasBlackTranslucent = await page.evaluate(() =>
    Boolean(document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')),
  );
  assert(!hasBlackTranslucent, 'apple-mobile-web-app-status-bar-style meta must be omitted');

  await page.screenshot({ path: path.join(OUT_DIR, '1-dashboard-ipad-landscape.png') });

  // 3. Test Split View sizing (540x820)
  await page.setViewportSize({ width: 540, height: 820 });
  await page.waitForTimeout(200);
  const overflowSplit = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 2,
  );
  assert(!overflowSplit, 'Horizontal overflow detected in iPad Split View (540px)');
  await page.screenshot({ path: path.join(OUT_DIR, '2-dashboard-split-view.png') });

  // Restore Landscape
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.waitForTimeout(200);

  // 4. Test Command Palette (Ctrl+K) and Library View
  await page.keyboard.press('Control+k');
  await page.waitForSelector('[data-testid="notes-command-palette"]');
  await page.keyboard.press('Escape');
  await page.click('[data-testid="btn-open-library"]');
  await page.waitForSelector('[data-testid="library-view"]');
  await page.click('text=Dashboard');
  await page.waitForSelector('[data-testid="dashboard-view"]');

  // 5. Open Quick Note -> EditorView -> Test OneNote Pill Tabs & Drawing
  await page.click('[data-testid="btn-quick-note"]');
  await page.waitForSelector('[data-testid="editor-view"]');

  for (const tab of ['home', 'insert', 'view', 'draw']) {
    await page.click(`[data-testid="ribbon-tab-${tab}"]`);
    await page.waitForTimeout(80);
  }

  // Upload real PDF onto continuous page first
  await page.click('[data-testid="ribbon-tab-insert"]');
  const fileChooserPromise = page.waitForEvent('filechooser');
  await page.click('[data-testid="btn-insert-pdf"]');
  const fc1 = await fileChooserPromise;
  await fc1.setFiles('public-notes/samples/ac116-seminar1.pdf');
  await page.waitForTimeout(1200);

  // Draw visibly over PDF + margin with Black Pen, Pencil, Highlighter
  await page.click('[data-testid="ribbon-tab-draw"]');
  await page.click('[data-testid="tool-slot-1"]'); // Black Pen
  await dispatchPenStroke(page, [
    { x: 0.25, y: 0.24, p: 0.2 },
    { x: 0.45, y: 0.28, p: 0.85 },
    { x: 0.68, y: 0.23, p: 0.4 },
  ]);

  await page.click('[data-testid="tool-slot-4"]'); // Pencil
  await dispatchPenStroke(page, [
    { x: 0.25, y: 0.36, p: 0.6, tx: 42, ty: 24 },
    { x: 0.55, y: 0.39, p: 0.7, tx: 45, ty: 28 },
  ]);

  await page.click('[data-testid="tool-hl-yellow"]');
  await dispatchPenStroke(page, [
    { x: 0.24, y: 0.25, p: 0.5 },
    { x: 0.68, y: 0.25, p: 0.5 },
  ]);

  await page.waitForTimeout(300);
  const strokeCount = Number(
    await page.getAttribute('[data-testid="continuous-page-stage"]', 'data-stroke-count'),
  );
  assert(strokeCount >= 3, `Expected >= 3 ink strokes on stage, got ${strokeCount}`);

  await page.screenshot({ path: path.join(OUT_DIR, '3-editor-continuous-pdf-ink.png') });

  // Toggle Dark Paper & Zoom Window
  await page.click('[data-testid="ribbon-tab-view"]');
  await page.click('[data-testid="toggle-dark-paper"]');
  await page.click('[data-testid="ribbon-tab-draw"]');
  await page.click('[data-testid="btn-zoom-window"]');
  await page.waitForSelector('[data-testid="zoom-window"]');
  await page.screenshot({ path: path.join(OUT_DIR, '4-editor-dark-paper-zoom-window.png') });

  // 6. Test OneNote Trial Import of real Law and Businesss.pdf (if present)
  await page.click('[data-testid="btn-editor-back"]');
  await page.waitForSelector('[data-testid="dashboard-view"]');
  const lawPdf = 'C:/Users/pande/Documents/Law and Businesss.pdf';
  if (fs.existsSync(lawPdf)) {
    await page.click('[data-testid="btn-dashboard-import"]');
    await page.waitForSelector('[data-testid="onenote-import-modal"]');
    const fc2Promise = page.waitForEvent('filechooser');
    await page.click('text=Choose OneNote .pdf export');
    const fc2 = await fc2Promise;
    await fc2.setFiles(lawPdf);
    await page.waitForSelector('[data-testid="btn-trial-import"]', { timeout: 20000 });
    await page.click('[data-testid="btn-trial-import"]');
    await page.waitForSelector('[data-testid="btn-import-remaining"]', { timeout: 15000 });
    await page.screenshot({ path: path.join(OUT_DIR, '5-onenote-trial-import.png') });
    await page.click('[data-testid="btn-import-remaining"]');
    await page.waitForTimeout(1000);
    await page.click('[data-testid="btn-view-trial-page"]');
    await page.waitForSelector('[data-testid="editor-view"]');
    await page.waitForTimeout(1000);
    await page.screenshot({ path: path.join(OUT_DIR, '6-onenote-imported-page.png') });
  }

  await browser.close();
  assert(errors.length === 0, `Console/Page errors:\n${errors.join('\n')}`);
  console.log('ALL LIVE SLOPNOTES CHECKS PASSED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
