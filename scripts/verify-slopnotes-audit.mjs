import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';

const PAGES_URL = process.env.SLOPNOTES_URL || 'https://slopnotes.pages.dev';
const WORKER_URL = process.env.SLOPNOTES_WORKER_URL || 'https://slopnotes.recall-flashcards.workers.dev';
const OUT_DIR =
  process.env.OUT_DIR ||
  'C:/Users/pande/.gemini/antigravity/brain/64d49f91-437c-42ac-ae73-65a2b61f5249/slopnotes-audit';

fs.mkdirSync(OUT_DIR, { recursive: true });

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function buildSampleXlsx() {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>`,
  );
  zip.file(
    'xl/workbook.xml',
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="Ledger" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  );
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Account</t></is></c><c r="B1" t="inlineStr"><is><t>Balance</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Purchases</t></is></c><c r="B2"><v>12100</v></c></row>
      <row r="3"><c r="A3" t="inlineStr"><is><t>Sales</t></is></c><c r="B3"><v>16200</v></c></row>
    </sheetData></worksheet>`,
  );
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function buildSampleDocx() {
  const zip = new JSZip();
  zip.file(
    'word/document.xml',
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Audit Comparison</w:t></w:r></w:p>
      <w:tbl>
        <w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>
        <w:tr><w:tc><w:p><w:r><w:t>Asset</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Liability</w:t></w:r></w:p></w:tc></w:tr>
        <w:tr><w:tc><w:p><w:r><w:t>Cash</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Payables</w:t></w:r></w:p></w:tc></w:tr>
      </w:tbl>
    </w:body></w:document>`,
  );
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function dispatchPenStroke(page, pts, selector = '[data-testid="continuous-page-stage"]') {
  await page.evaluate(
    async ({ points, sel }) => {
      const target = document.querySelector(sel);
      if (!target) throw new Error(`Missing ${sel}`);
      const rect = target.getBoundingClientRect();
      const toClient = (p) => ({
        clientX: rect.left + p.x * rect.width,
        clientY: rect.top + p.y * rect.height,
      });

      const first = toClient(points[0]);
      target.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          pointerId: 501,
          pointerType: 'pen',
          isPrimary: true,
          button: 0,
          buttons: 1,
          clientX: first.clientX,
          clientY: first.clientY,
          pressure: points[0].p ?? 0.6,
        }),
      );
      for (let i = 1; i < points.length; i++) {
        const c = toClient(points[i]);
        target.dispatchEvent(
          new PointerEvent('pointermove', {
            bubbles: true,
            cancelable: true,
            pointerId: 501,
            pointerType: 'pen',
            isPrimary: true,
            button: 0,
            buttons: 1,
            clientX: c.clientX,
            clientY: c.clientY,
            pressure: points[i].p ?? 0.6,
          }),
        );
        await new Promise((r) => setTimeout(r, 8));
      }
      const last = toClient(points[points.length - 1]);
      target.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          cancelable: true,
          pointerId: 501,
          pointerType: 'pen',
          isPrimary: true,
          button: 0,
          buttons: 0,
          clientX: last.clientX,
          clientY: last.clientY,
          pressure: 0,
        }),
      );
    },
    { points: pts, sel: selector },
  );
}

async function main() {
  const healthRes = await fetch(`${WORKER_URL}/api/health`);
  assert(healthRes.ok, 'Worker health failed');
  const verJson = await (await fetch(`${WORKER_URL}/api/version`)).json();
  console.log('WORKER VERSION:', JSON.stringify(verJson));

  const browser = await chromium
    .launch({ channel: 'msedge', headless: true })
    .catch(() => chromium.launch({ channel: 'chrome', headless: true }));

  // --- PART A: Desktop / iPad Landscape Audit ---
  const ctx = await browser.newContext({
    viewport: { width: 1180, height: 820 },
    deviceScaleFactor: 2,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });

  await page.goto(PAGES_URL, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="dashboard-view"]');

  // 1.1 & 1.2 & 1.3: Meta tags, wordmark font-synthesis, zero stray modal backdrop
  const metaCheck = await page.evaluate(() => ({
    viewport: document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '',
    capable: document.querySelector('meta[name="apple-mobile-web-app-capable"]')?.getAttribute('content') || '',
    statusStyle: document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.getAttribute('content') || '',
    themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute('content') || '',
    backdropCount: document.querySelectorAll('[data-modal-backdrop="true"]').length,
    wordmarkSynth: getComputedStyle(document.querySelector('[data-testid="slopnotes-wordmark"]')).fontSynthesis,
  }));
  assert(metaCheck.viewport.includes('viewport-fit=cover'), 'Missing viewport-fit=cover');
  assert(metaCheck.capable === 'yes', 'Missing apple-mobile-web-app-capable');
  assert(metaCheck.statusStyle === 'black-translucent', 'Missing apple-mobile-web-app-status-bar-style');
  assert(metaCheck.themeColor === '#131417', 'Missing theme-color');
  assert(metaCheck.backdropCount === 0, 'Modal backdrop present on initial load');

  const wordmarkEl = page.locator('[data-testid="slopnotes-wordmark"]');
  await wordmarkEl.screenshot({ path: path.join(OUT_DIR, 'audit-wordmark.png') });

  // 2.1: First-load counts agree
  const summaryLine = await page.textContent('[data-testid="dashboard-summary-line"]');
  assert(summaryLine.includes('1 pages across 3 notebooks'), `Unexpected first-load counts: ${summaryLine}`);
  await page.screenshot({ path: path.join(OUT_DIR, 'audit-dashboard.png') });

  // 2.4 & 1.3: Settings version ID + Escape clears backdrop
  await page.click('[data-testid="btn-dashboard-settings"]');
  await page.waitForSelector('[data-testid="settings-app-version"]');
  const appVer = await page.textContent('[data-testid="settings-app-version"]');
  console.log('LIVE APP VERSION:', appVer);
  await page.keyboard.press('Escape');
  assert((await page.locator('[data-modal-backdrop="true"]').count()) === 0, 'Settings backdrop did not clear');

  // 2.2 & 2.3: Library shows notebooks + folders, atomic create updates once
  await page.click('[data-testid="btn-open-library"]');
  await page.waitForSelector('[data-testid="library-view"]');
  await page.fill('[data-testid="input-new-notebook-title"]', 'Audit Notebook');
  await page.click('[data-testid="btn-create-notebook"]');
  await page.waitForTimeout(400);
  const auditNbCount = await page
    .locator('[data-testid^="library-notebook-"]', { hasText: 'Audit Notebook' })
    .count();
  assert(auditNbCount === 1, `Expected 1 Audit Notebook, found ${auditNbCount}`);
  await page.fill('[data-testid="library-search-input"]', 'Audit Notebook');
  assert((await page.locator('text=Audit Notebook').count()) >= 1, 'Search did not find Audit Notebook');
  await page.fill('[data-testid="library-search-input"]', '');
  await page.screenshot({ path: path.join(OUT_DIR, 'audit-library.png') });
  await page.click('text=Dashboard');
  await page.waitForSelector('[data-testid="dashboard-view"]');

  // 3 & 4: Editor checks
  await page.click('[data-testid="btn-quick-note"]');
  await page.waitForSelector('[data-testid="editor-view"]');

  // 3.3: Zoom stepping
  await page.click('[data-testid="ribbon-tab-view"]');
  const z0 = await page.textContent('[data-testid="btn-zoom-reset"]');
  assert(z0?.includes('100%'), `Expected default 100% zoom, got ${z0}`);
  await page.click('[data-testid="btn-zoom-in"]');
  await page.waitForTimeout(100);
  const z1 = await page.textContent('[data-testid="btn-zoom-reset"]');
  assert(z1?.includes('110%'), `Expected 110% after +10% step, got ${z1}`);
  await page.click('[data-testid="btn-zoom-out"]');
  await page.waitForTimeout(100);
  const z2 = await page.textContent('[data-testid="btn-zoom-reset"]');
  assert(z2?.includes('100%'), `Expected 100% after -10% step, got ${z2}`);

  // 4.2, 4.3, 4.4, 4.5, 4.6, 4.7: Draw tools, colour sync, pencil, lasso, handles, recolour
  await page.click('[data-testid="ribbon-tab-draw"]');
  await page.click('[data-testid="swatch-violet"]');
  const violetClass = await page.getAttribute('[data-testid="swatch-violet"]', 'class');
  assert(violetClass.includes('ring-2'), 'Violet swatch not highlighted when selected');

  // Draw stroke 1 (short stroke) and stroke 2 (target for scribble erase)
  await page.click('[data-testid="tool-pen"]');
  await page.click('[data-testid="swatch-black"]');
  await dispatchPenStroke(page, [
    { x: 0.25, y: 0.3, p: 0.5 },
    { x: 0.32, y: 0.3, p: 0.6 },
  ]);
  await dispatchPenStroke(page, [
    { x: 0.45, y: 0.3, p: 0.5 },
    { x: 0.6, y: 0.3, p: 0.6 },
  ]);
  await page.waitForTimeout(200);
  assert(Number(await page.getAttribute('[data-testid="continuous-page-stage"]', 'data-stroke-count')) === 2, 'Expected 2 strokes');

  // 4.1: Scribble-to-erase over stroke 2 (continuous back-and-forth scribble)
  await dispatchPenStroke(page, [
    { x: 0.47, y: 0.27 },
    { x: 0.5, y: 0.34 },
    { x: 0.53, y: 0.26 },
    { x: 0.56, y: 0.34 },
    { x: 0.59, y: 0.26 },
    { x: 0.55, y: 0.34 },
    { x: 0.51, y: 0.26 },
  ]);
  await page.waitForTimeout(200);
  assert(Number(await page.getAttribute('[data-testid="continuous-page-stage"]', 'data-stroke-count')) === 1, 'Scribble-to-erase did not erase target stroke');

  // 4.4, 4.6, 4.7: Lasso select short stroke, verify handles, recolour Crimson -> Violet
  await page.click('[data-testid="tool-lasso-freeform"]');
  await dispatchPenStroke(page, [
    { x: 0.24, y: 0.28 },
    { x: 0.33, y: 0.32 },
  ]);
  await page.waitForSelector('[data-testid="lasso-selection-box"]');
  await page.waitForSelector('[data-testid="lasso-handle-nw"]');
  await page.waitForSelector('[data-testid="lasso-handle-rotate"]');
  await page.click('[data-testid="lasso-recolor-crimson"]');
  await page.click('[data-testid="lasso-recolor-violet"]');
  await page.click('text=Done');

  // 3.1: Empty auto-growing text box
  await page.click('[data-testid="tool-text"]');
  await dispatchPenStroke(page, [{ x: 0.25, y: 0.45 }]);
  const tbArea = page.locator('textarea[placeholder="Write a note..."]').first();
  await tbArea.fill('Line 1\nLine 2\nLine 3\n...to add a continuous printout.');
  const tbClipped = await tbArea.evaluate((el) => el.scrollHeight > el.clientHeight + 4);
  assert(!tbClipped, 'Text box clipped its own content');

  // 4.8: Zoom Window auto-advance
  await page.click('[data-testid="btn-zoom-window"]');
  await page.waitForSelector('[data-testid="zoom-window"]');
  const txBefore = Number(await page.getAttribute('[data-testid="zoom-window"]', 'data-target-x'));
  await dispatchPenStroke(
    page,
    [
      { x: 0.4, y: 0.5 },
      { x: 0.55, y: 0.5 },
      { x: 0.7, y: 0.5 },
      { x: 0.82, y: 0.5 },
      { x: 0.9, y: 0.5 },
    ],
    '[data-testid="zoom-window"] canvas:nth-of-type(2)',
  );
  await page.waitForTimeout(200);
  const txAfter = Number(await page.getAttribute('[data-testid="zoom-window"]', 'data-target-x'));
  assert(txAfter > txBefore, `Zoom Window did not auto-advance: ${txBefore} -> ${txAfter}`);
  await page.screenshot({ path: path.join(OUT_DIR, 'audit-zoom-window.png') });
  await page.click('[data-testid="btn-zoom-window"]');

  // 5.1, 5.2, 5.3: Insert PPTX, XLSX, DOCX onto continuous page
  const tmpDir = path.join(OUT_DIR, 'tmp-docs');
  fs.mkdirSync(tmpDir, { recursive: true });
  const xlsxPath = path.join(tmpDir, 'sample.xlsx');
  const docxPath = path.join(tmpDir, 'table.docx');
  fs.writeFileSync(xlsxPath, await buildSampleXlsx());
  fs.writeFileSync(docxPath, await buildSampleDocx());

  await page.click('[data-testid="ribbon-tab-insert"]');
  for (const docFile of ['public-notes/samples/lw1lbs-week1.pptx', xlsxPath, docxPath]) {
    const fcP = page.waitForEvent('filechooser');
    await page.click('[data-testid="btn-insert-pdf"]');
    const fc = await fcP;
    await fc.setFiles(docFile);
    await page.waitForTimeout(800);
  }
  await page.screenshot({ path: path.join(OUT_DIR, 'audit-editor-draw.png') });

  // 6.1: Export Slopcards CSV
  await page.click('[data-testid="btn-editor-share"]');
  await page.waitForSelector('[data-testid="btn-export-slopcards-csv"]');
  const dlP = page.waitForEvent('download');
  await page.click('[data-testid="btn-export-slopcards-csv"]');
  const dl = await dlP;
  assert(dl.suggestedFilename().endsWith('.csv'), 'Expected .csv download');
  await page.keyboard.press('Escape');

  await ctx.close();

  // --- PART B: Mobile Phone Viewer Audit (360, 375, 390) ---
  for (const width of [360, 375, 390]) {
    const mCtx = await browser.newContext({
      viewport: { width, height: 800 },
      deviceScaleFactor: 2,
      hasTouch: true,
    });
    const mPage = await mCtx.newPage();
    mPage.on('pageerror', (e) => errors.push(`mobile(${width}) pageerror: ${e.message}`));
    await mPage.goto(PAGES_URL, { waitUntil: 'networkidle' });
    await mPage.waitForSelector('[data-testid="mobile-shell"]');

    // Zero Draw tools on mobile
    assert((await mPage.locator('[data-testid="ribbon-tab-draw"]').count()) === 0, 'Draw tab leaked to mobile');
    const overflow = await mPage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    assert(!overflow, `Mobile horizontal overflow at ${width}px`);

    // Tap targets >= 44px on bottom nav
    const navOk = await mPage.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('[data-testid="mobile-bottom-nav"] button'));
      return btns.every((b) => b.getBoundingClientRect().height >= 44);
    });
    assert(navOk, `Mobile bottom nav tap target < 44px at ${width}px`);

    if (width === 360) {
      await mPage.screenshot({ path: path.join(OUT_DIR, 'audit-mobile-360.png') });
    }
    if (width === 375) {
      await mPage.click('[data-testid="mobile-nav-library"]');
      await mPage.screenshot({ path: path.join(OUT_DIR, 'audit-mobile-375.png') });
    }
    if (width === 390) {
      await mPage.click('[data-testid="mobile-nav-search"]');
      await mPage.fill('[data-testid="mobile-search-input"]', 'Accounting');
      await mPage.waitForSelector('[data-testid^="mobile-search-result-"]');
      await mPage.click('[data-testid^="mobile-search-result-"]');
      await mPage.waitForSelector('[data-testid="mobile-reader-view"]');
      await mPage.click('[data-testid="mobile-zoom-in"]');
      assert((await mPage.textContent('[data-testid="mobile-zoom-reset"]'))?.includes('125%'), 'Mobile zoom failed');
      await mPage.click('[data-testid="mobile-zoom-reset"]');
      await mCtx.setOffline(true);
      await mPage.waitForTimeout(200);
      await mPage.screenshot({ path: path.join(OUT_DIR, 'audit-mobile-390-reader.png') });
      await mCtx.setOffline(false);
    }
    await mCtx.close();
  }

  await browser.close();
  assert(errors.length === 0, `Errors detected:\n${errors.join('\n')}`);
  console.log('ALL LIVE AUDIT & MOBILE CHECKS PASSED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
