import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const LIVE_URL = process.env.NOTES_URL || 'https://slopnotes.recall-flashcards.workers.dev';
const OUT_DIR =
  process.env.OUT_DIR ||
  'C:/Users/pande/.gemini/antigravity/brain/64d49f91-437c-42ac-ae73-65a2b61f5249/spike-live';

fs.mkdirSync(OUT_DIR, { recursive: true });

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function getCanvasNonWhiteCount(page, testId) {
  return page.evaluate((id) => {
    const canvas = document.querySelector(`[data-testid="${id}"]`);
    if (!canvas) return { ok: false, reason: 'missing canvas', count: 0 };
    const ctx = canvas.getContext('2d');
    if (!ctx) return { ok: false, reason: 'no 2d ctx', count: 0 };
    const w = canvas.width;
    const h = canvas.height;
    if (w === 0 || h === 0) return { ok: false, reason: 'zero dimensions', count: 0 };
    const data = ctx.getImageData(0, 0, w, h).data;
    let nonWhite = 0;
    let nonTransparent = 0;
    const step = 16; // sample stride for speed
    for (let i = 0; i < data.length; i += 4 * step) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      if (a > 8) nonTransparent++;
      if (a > 8 && (r < 245 || g < 245 || b < 245)) nonWhite++;
    }
    return { ok: true, w, h, nonWhite, nonTransparent };
  }, testId);
}

async function dispatchPenStroke(page, points) {
  await page.evaluate(async (pts) => {
    const stage = document.querySelector('[data-testid="spike-canvas-stage"]');
    if (!stage) throw new Error('Missing stage');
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
        pointerId: 101,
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
          pointerId: 101,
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
        pointerId: 101,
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

async function dispatchTouchDrag(page) {
  await page.evaluate(async () => {
    const stage = document.querySelector('[data-testid="spike-canvas-stage"]');
    if (!stage) throw new Error('Missing stage');
    const rect = stage.getBoundingClientRect();
    const x0 = rect.left + rect.width * 0.5;
    const y0 = rect.top + rect.height * 0.5;
    stage.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        pointerId: 202,
        pointerType: 'touch',
        isPrimary: true,
        clientX: x0,
        clientY: y0,
      }),
    );
    stage.dispatchEvent(
      new PointerEvent('pointermove', {
        bubbles: true,
        pointerId: 202,
        pointerType: 'touch',
        isPrimary: true,
        clientX: x0 + 24,
        clientY: y0 + 18,
      }),
    );
    await new Promise((r) => setTimeout(r, 10));
    stage.dispatchEvent(
      new PointerEvent('pointerup', {
        bubbles: true,
        pointerId: 202,
        pointerType: 'touch',
        isPrimary: true,
        clientX: x0 + 24,
        clientY: y0 + 18,
      }),
    );
  });
}

async function main() {
  // 1. Check API endpoints
  const healthRes = await fetch(`${LIVE_URL}/api/health`);
  assert(healthRes.ok, `/api/health failed: ${healthRes.status}`);
  const health = await healthRes.json();
  assert(health.ok === true && health.app === 'slopnotes', `Unexpected health: ${JSON.stringify(health)}`);

  const verRes = await fetch(`${LIVE_URL}/api/version`);
  assert(verRes.ok, `/api/version failed: ${verRes.status}`);
  const ver = await verRes.json();
  console.log('LIVE VERSION:', JSON.stringify(ver));

  // 2. Launch browser on iPad landscape viewport
  const browser = await chromium.launch({
    channel: 'msedge',
    headless: true,
  }).catch(() => chromium.launch({ channel: 'chrome', headless: true }));

  const context = await browser.newContext({
    viewport: { width: 1180, height: 820 },
    deviceScaleFactor: 2,
    hasTouch: true,
  });

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()}`);
    }
  });

  await page.goto(LIVE_URL, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="doc-canvas"]');

  // Wait for PDF Page 3 to finish rendering
  await page.waitForFunction(() => {
    const ind = document.querySelector('[data-testid="page-indicator"]')?.textContent || '';
    return ind.startsWith('3 /');
  }, { timeout: 15000 });
  await page.waitForTimeout(800);

  const pdfStats = await getCanvasNonWhiteCount(page, 'doc-canvas');
  console.log('PDF Page 3 stats:', pdfStats);
  assert(pdfStats.ok && pdfStats.nonWhite > 500, `PDF page 3 appears blank: ${JSON.stringify(pdfStats)}`);

  // 3. Draw with Fountain Pen, Pencil, and Highlighter (simulated Apple Pencil with pressure & tilt)
  await page.click('[data-testid="tool-fountain"]');
  await dispatchPenStroke(page, [
    { x: 0.28, y: 0.35, p: 0.25, tx: 10, ty: -8 },
    { x: 0.36, y: 0.37, p: 0.72, tx: 12, ty: -10 },
    { x: 0.45, y: 0.34, p: 0.92, tx: 14, ty: -12 },
    { x: 0.54, y: 0.38, p: 0.35, tx: 12, ty: -8 },
  ]);

  await page.click('[data-testid="tool-pencil"]');
  await dispatchPenStroke(page, [
    { x: 0.28, y: 0.48, p: 0.55, tx: 42, ty: 24 },
    { x: 0.39, y: 0.50, p: 0.68, tx: 46, ty: 26 },
    { x: 0.50, y: 0.47, p: 0.60, tx: 44, ty: 22 },
  ]);

  await page.click('[data-testid="tool-highlighter"]');
  await dispatchPenStroke(page, [
    { x: 0.27, y: 0.35, p: 0.5 },
    { x: 0.55, y: 0.36, p: 0.5 },
  ]);
  await page.waitForTimeout(200);

  const inkStats = await getCanvasNonWhiteCount(page, 'committed-ink-canvas');
  const hlStats = await getCanvasNonWhiteCount(page, 'committed-highlighter-canvas');
  console.log('Ink stats:', inkStats, 'Highlighter stats:', hlStats);
  assert(inkStats.nonTransparent > 30, 'Committed ink canvas has no pixels');
  assert(hlStats.nonTransparent > 30, 'Committed highlighter canvas has no pixels');

  // Verify highlighter z-index < ink z-index
  const zOrder = await page.evaluate(() => {
    const hlZ = Number(getComputedStyle(document.querySelector('[data-testid="committed-highlighter-canvas"]')).zIndex);
    const inkZ = Number(getComputedStyle(document.querySelector('[data-testid="committed-ink-canvas"]')).zIndex);
    return { hlZ, inkZ };
  });
  assert(zOrder.hlZ < zOrder.inkZ, `Expected hlZ (${zOrder.hlZ}) < inkZ (${zOrder.inkZ})`);

  // 4. Touch drag with Palm Reject ON must NOT add any strokes
  const hudTextBeforeTouch = await page.textContent('[data-testid="telemetry-hud"]');
  await dispatchTouchDrag(page);
  await page.waitForTimeout(100);
  const hudTextAfterTouch = await page.textContent('[data-testid="telemetry-hud"]');
  assert(hudTextBeforeTouch?.includes('Strokes3'), `Expected 3 strokes before touch, got: ${hudTextBeforeTouch}`);
  assert(hudTextAfterTouch?.includes('Strokes3'), `Touch added a stray stroke: ${hudTextAfterTouch}`);

  await page.screenshot({ path: path.join(OUT_DIR, 'spike-1-pdf-ink.png') });

  // 5. Undo & Redo
  await page.click('[data-testid="btn-undo"]');
  await page.waitForTimeout(100);
  const afterUndo = await page.textContent('[data-testid="telemetry-hud"]');
  assert(afterUndo?.includes('Strokes2'), `Expected 2 strokes after undo, got: ${afterUndo}`);
  await page.click('[data-testid="btn-redo"]');
  await page.waitForTimeout(100);
  const afterRedo = await page.textContent('[data-testid="telemetry-hud"]');
  assert(afterRedo?.includes('Strokes3'), `Expected 3 strokes after redo, got: ${afterRedo}`);

  // 6. Switch to Law PPTX and verify Slide 1 & Slide 3
  await page.click('[data-testid="source-law-pptx"]');
  await page.waitForFunction(() => {
    const ind = document.querySelector('[data-testid="page-indicator"]')?.textContent || '';
    return ind.includes('/ 36');
  }, { timeout: 15000 });
  await page.waitForTimeout(500);
  const pptxSlide1 = await getCanvasNonWhiteCount(page, 'doc-canvas');
  console.log('PPTX Slide 1 stats:', pptxSlide1);
  assert(pptxSlide1.ok && pptxSlide1.nonWhite > 300, `PPTX slide 1 blank: ${JSON.stringify(pptxSlide1)}`);
  await page.screenshot({ path: path.join(OUT_DIR, 'spike-2-pptx-slide1.png') });

  await page.click('[data-testid="page-next"]');
  await page.click('[data-testid="page-next"]');
  await page.waitForTimeout(400);
  const pptxSlide3 = await getCanvasNonWhiteCount(page, 'doc-canvas');
  console.log('PPTX Slide 3 stats:', pptxSlide3);
  assert(pptxSlide3.ok && pptxSlide3.nonWhite > 300, `PPTX slide 3 blank: ${JSON.stringify(pptxSlide3)}`);
  await page.screenshot({ path: path.join(OUT_DIR, 'spike-3-pptx-slide3.png') });

  // 7. Toggle Dark Paper & Paper Lined template
  await page.click('[data-testid="source-paper"]');
  await page.click('[data-testid="toggle-dark-paper"]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT_DIR, 'spike-4-dark-paper.png') });

  await browser.close();

  assert(errors.length === 0, `Console/Page errors encountered:\n${errors.join('\n')}`);
  console.log('ALL LIVE SPIKE VERIFICATION CHECKS PASSED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
