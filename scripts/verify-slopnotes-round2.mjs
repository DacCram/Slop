import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';

const PAGES_URL = process.env.SLOPNOTES_URL || 'https://slopnotes.pages.dev';
const WORKER_URL = process.env.SLOPNOTES_WORKER_URL || 'https://slopnotes.recall-flashcards.workers.dev';
const OUT_DIR =
  process.env.OUT_DIR ||
  'C:/Users/pande/.gemini/antigravity/brain/64d49f91-437c-42ac-ae73-65a2b61f5249/slopnotes-round2';

fs.mkdirSync(OUT_DIR, { recursive: true });

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function buildPptxWithShapeAndBullets() {
  const zip = new JSZip();
  zip.file(
    'ppt/presentation.xml',
    `<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>
      <p:sldSz cx="12192000" cy="6858000"/>
    </p:presentation>`,
  );
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
    </Relationships>`,
  );
  zip.file(
    'ppt/slides/slide1.xml',
    `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:cSld><p:spTree>
        <p:sp>
          <p:spPr><a:xfrm><a:off x="600000" y="400000"/><a:ext cx="3600000" cy="1400000"/></a:xfrm><a:prstGeom prst="rect"/><a:solidFill><a:srgbClr val="E0F2FE"/></a:solidFill><a:ln w="25400"><a:solidFill><a:srgbClr val="0284C7"/></a:solidFill></a:ln></p:spPr>
          <p:txBody><a:p><a:r><a:t>Box Shape Title</a:t></a:r></a:p></p:txBody>
        </p:sp>
        <p:sp>
          <p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr>
          <p:spPr><a:xfrm><a:off x="600000" y="2100000"/><a:ext cx="8000000" cy="3000000"/></a:xfrm></p:spPr>
          <p:txBody>
            <a:p><a:pPr><a:buChar char="•"/></a:pPr><a:r><a:t>First bullet point</a:t></a:r></a:p>
            <a:p><a:pPr><a:buChar char="•"/></a:pPr><a:r><a:t>Second bullet point</a:t></a:r></a:p>
          </p:txBody>
        </p:sp>
      </p:spTree></p:cSld>
    </p:sld>`,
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
          pointerId: 601,
          pointerType: 'pen',
          isPrimary: true,
          button: 0,
          buttons: 1,
          clientX: first.clientX,
          clientY: first.clientY,
          pressure: 0.6,
        }),
      );
      for (let i = 1; i < points.length; i++) {
        const c = toClient(points[i]);
        target.dispatchEvent(
          new PointerEvent('pointermove', {
            bubbles: true,
            cancelable: true,
            pointerId: 601,
            pointerType: 'pen',
            isPrimary: true,
            button: 0,
            buttons: 1,
            clientX: c.clientX,
            clientY: c.clientY,
            pressure: 0.6,
          }),
        );
        await new Promise((r) => setTimeout(r, 8));
      }
      const last = toClient(points[points.length - 1]);
      target.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          cancelable: true,
          pointerId: 601,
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
  const verJson = await (await fetch(`${WORKER_URL}/api/version`)).json();
  console.log('WORKER VERSION:', JSON.stringify(verJson));

  const browser = await chromium
    .launch({ channel: 'msedge', headless: true })
    .catch(() => chromium.launch({ channel: 'chrome', headless: true }));

  // 1. iPad Standalone (1180x820) + Desktop Checks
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

  // Fix 1: Neutral #0e0f12 background (no navy/teal bleed)
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert(bg === 'rgb(14, 15, 18)', `Expected neutral #0e0f12 body bg, got ${bg}`);

  // Settings + Shortcuts list + Escape
  await page.click('[data-testid="btn-dashboard-settings"]');
  await page.waitForSelector('[data-testid="settings-shortcuts-list"]');
  const appVer = await page.textContent('[data-testid="settings-app-version"]');
  console.log('LIVE APP VERSION:', appVer);
  await page.keyboard.press('Escape');
  assert((await page.locator('[data-modal-backdrop="true"]').count()) === 0, 'Settings did not close on Escape');
  await page.screenshot({ path: path.join(OUT_DIR, 'r2-dashboard.png') });

  // Fix 7: Library named folder creation + no Pages list + instant notebook creation
  await page.click('[data-testid="btn-open-library"]');
  await page.waitForSelector('[data-testid="library-view"]');
  await page.fill('[data-testid="input-new-folder"]', 'Revision');
  await page.click('[data-testid="btn-create-folder"]');
  await page.waitForSelector('[data-testid="folder-pill-Revision"]');
  await page.fill('[data-testid="input-new-notebook-title"]', 'Audit Round 2');
  await page.click('[data-testid="btn-create-notebook"]');
  await page.waitForTimeout(350);
  const nbMatches = await page.locator('[data-testid^="library-notebook-"]', { hasText: 'Audit Round 2' }).count();
  assert(nbMatches === 1, `Expected 1 Audit Round 2 notebook immediately, got ${nbMatches}`);
  assert((await page.locator('h2:has-text("Pages (")').count()) === 0, 'Redundant Pages list still visible in Library');
  await page.screenshot({ path: path.join(OUT_DIR, 'r2-library.png') });

  // Fix 3: Ctrl+K lists notebooks
  await page.keyboard.press('Control+k');
  await page.waitForSelector('[data-testid="notes-command-palette"]');
  await page.fill('[data-testid="command-palette-input"]', 'Audit Round 2');
  await page.waitForSelector('[data-testid^="palette-notebook-"]');
  await page.click('[data-testid^="palette-notebook-"]');
  await page.waitForSelector('[data-testid="editor-view"]');

  // Fix 3: Notebook Switcher inside Editor header
  await page.click('[data-testid="editor-notebook-switcher"]');
  await page.waitForSelector('[data-testid="editor-notebook-menu"]');
  await page.click('[data-testid="switch-notebook-nb_ac116"]');
  await page.waitForTimeout(200);

  // Fix 2 & 6 & 9: Draw 3 strokes + 1 text box, single-click exits text tool, Lasso selects stroke + text, stale count fix on Ctrl+Z, Delete removes selected
  await page.click('[data-testid="ribbon-tab-draw"]');
  await page.keyboard.press('b'); // Pen shortcut
  await dispatchPenStroke(page, [{ x: 0.25, y: 0.3 }, { x: 0.35, y: 0.3 }]);
  await dispatchPenStroke(page, [{ x: 0.25, y: 0.36 }, { x: 0.35, y: 0.36 }]);
  await dispatchPenStroke(page, [{ x: 0.25, y: 0.42 }, { x: 0.35, y: 0.42 }]);

  await page.keyboard.press('t'); // Text tool shortcut
  await dispatchPenStroke(page, [{ x: 0.25, y: 0.5 }]);
  const tb = page.locator('textarea[placeholder="Write a note..."]').first();
  await tb.fill('Line 1\nLine 2\nLine 3 long text box that must never clip after blur.');
  // Click away on empty canvas — must NOT create a second text box because single-click exited text tool!
  await page.mouse.click(700, 300);
  await page.waitForTimeout(150);
  assert((await page.locator('textarea[placeholder="Write a note..."]').count()) === 1, 'Extra empty text box created on click away');

  // Ctrl+A selects all (3 strokes + 2 text boxes = 5 selected), then Ctrl+Z undoes 1 stroke -> counter must read "4 selected"!
  await page.keyboard.press('Control+a');
  await page.waitForSelector('[data-testid="lasso-selection-count"]');
  const countBefore = await page.textContent('[data-testid="lasso-selection-count"]');
  assert(countBefore?.includes('5 selected'), `Expected 5 selected on Ctrl+A, got ${countBefore}`);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(150);
  const countAfterUndo = await page.textContent('[data-testid="lasso-selection-count"]');
  assert(countAfterUndo?.includes('4 selected'), `Stale selection counter! Expected 4 selected, got ${countAfterUndo}`);
  await page.keyboard.press('Control+y'); // Redo restores 4th item
  await page.keyboard.press('Delete'); // Delete removes all selected strokes + text box!
  await page.waitForTimeout(150);
  assert(Number(await page.getAttribute('[data-testid="continuous-page-stage"]', 'data-stroke-count')) === 0, 'Delete did not clear strokes');

  // Fix 4: PPTX shapes + bullets & PDF full-width printout
  const pptxPath = path.join(OUT_DIR, 'shapes-bullets.pptx');
  fs.writeFileSync(pptxPath, await buildPptxWithShapeAndBullets());
  await page.click('[data-testid="ribbon-tab-insert"]');
  for (const f of [pptxPath, 'public-notes/samples/ac116-seminar1.pdf']) {
    const fcP = page.waitForEvent('filechooser');
    await page.click('[data-testid="btn-insert-pdf"]');
    const fc = await fcP;
    await fc.setFiles(f);
    await page.waitForTimeout(700);
  }
  await page.screenshot({ path: path.join(OUT_DIR, 'r2-editor-printouts.png') });

  // Fix 10: Non-modal Reading View (no modal backdrop)
  await page.click('[data-testid="ribbon-tab-view"]');
  await page.click('text=Reading Mode');
  await page.waitForSelector('[data-testid="immersive-reader-view"]');
  assert((await page.locator('[data-modal-backdrop="true"]').count()) === 0, 'Reading view used a modal backdrop');
  await page.screenshot({ path: path.join(OUT_DIR, 'r2-reading-view.png') });
  await page.click('[data-testid="reader-back-btn"]');

  // Fix 8: Zoom Window auto-advance
  await page.click('[data-testid="ribbon-tab-draw"]');
  await page.click('[data-testid="btn-zoom-window"]');
  await page.waitForSelector('[data-testid="zoom-window"]');
  const tx0 = Number(await page.getAttribute('[data-testid="zoom-window"]', 'data-target-x'));
  await dispatchPenStroke(
    page,
    [{ x: 0.4, y: 0.5 }, { x: 0.58, y: 0.5 }, { x: 0.75, y: 0.5 }, { x: 0.9, y: 0.5 }],
    '[data-testid="zoom-window"] canvas:nth-of-type(2)',
  );
  await page.waitForTimeout(200);
  const tx1 = Number(await page.getAttribute('[data-testid="zoom-window"]', 'data-target-x'));
  assert(tx1 > tx0, `Zoom Window did not auto-advance: ${tx0} -> ${tx1}`);

  await ctx.close();

  // 2. Mobile 360, 375, 390px verification
  for (const w of [360, 375, 390]) {
    const mCtx = await browser.newContext({ viewport: { width: w, height: 800 }, deviceScaleFactor: 2, hasTouch: true });
    const mPage = await mCtx.newPage();
    mPage.on('pageerror', (e) => errors.push(`mobile(${w}) pageerror: ${e.message}`));
    await mPage.goto(PAGES_URL, { waitUntil: 'networkidle' });
    await mPage.waitForSelector('[data-testid="mobile-shell"]');
    const overflow = await mPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    assert(!overflow, `Mobile overflow at ${w}px`);
    if (w === 375) await mPage.screenshot({ path: path.join(OUT_DIR, 'r2-mobile-375.png') });
    await mCtx.close();
  }

  await browser.close();
  assert(errors.length === 0, `Errors detected:\n${errors.join('\n')}`);
  console.log('ALL ROUND 2 LIVE CHECKS PASSED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
