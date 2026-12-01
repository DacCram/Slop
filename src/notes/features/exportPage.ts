import {
  LineCapStyle,
  LineJoinStyle,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFObjectCopier,
  PDFPage,
  PDFString,
  StandardFonts,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setGraphicsState,
  setLineCap,
  setLineJoin,
  setLineWidth,
  setStrokingColor,
  stroke,
  type PDFEmbeddedPage,
  type PDFFont,
  type PDFRef,
} from 'pdf-lib';
import {
  computeStatementRows,
  computeTAccountTotals,
  formatAccountingAmount,
} from '../accounting/accountingShapes';
import { loadBlobRecord } from '../data/idbStore';
import type {
  AccountingShapeItem,
  NotePage,
  OutlineEntry,
  PageShapeItem,
  PrintoutPlacement,
} from '../data/types';
import { loadDocxDocument, loadXlsxDocument } from '../docs/officeAndImageDocuments';
import { loadPdfFromBuffer } from '../docs/pdfDocument';
import { loadPptxFromBuffer } from '../docs/pptxDocument';
import {
  attachNormalizedCoordinates,
  computeExpandedCanvasMetrics,
  getContentRect,
  resolveStrokeToPageRect,
  type PlacedPageRect,
} from '../ink/coordinates';
import { drawPaperTemplate, drawStroke } from '../ink/renderer';
import type { InkStroke } from '../ink/types';

function sanitizePdfText(text: string): string {
  return text
    .replace(/\u2022/g, '*')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u2013|\u2014/g, '-')
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201C|\u201D/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

function parseHexColor(hex: string | undefined, fallback = { r: 0.08, g: 0.08, b: 0.08 }) {
  if (!hex) return rgb(fallback.r, fallback.g, fallback.b);
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return rgb(fallback.r, fallback.g, fallback.b);
  return rgb(
    parseInt(full.slice(0, 2), 16) / 255,
    parseInt(full.slice(2, 4), 16) / 255,
    parseInt(full.slice(4, 6), 16) / 255,
  );
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function computePageBounds(page: NotePage): { width: number; height: number } {
  let maxX = 1000;
  let maxY = 1200;
  for (const s of page.strokes) {
    if (s.bbox.maxX + 60 > maxX) maxX = s.bbox.maxX + 60;
    if (s.bbox.maxY + 60 > maxY) maxY = s.bbox.maxY + 60;
  }
  for (const tb of page.textBoxes) {
    if (tb.x + tb.width + 60 > maxX) maxX = tb.x + tb.width + 60;
    if (tb.y + tb.height + 60 > maxY) maxY = tb.y + tb.height + 60;
  }
  for (const sh of page.shapes ?? []) {
    if (sh.x + sh.width + 60 > maxX) maxX = sh.x + sh.width + 60;
    if (sh.y + sh.height + 60 > maxY) maxY = sh.y + sh.height + 60;
  }
  for (const acc of page.accountingShapes ?? []) {
    if (acc.x + acc.width + 60 > maxX) maxX = acc.x + acc.width + 60;
    if (acc.y + (acc.height ?? 340) + 60 > maxY) maxY = acc.y + (acc.height ?? 340) + 60;
  }
  for (const pr of page.printouts) {
    maxX = Math.max(maxX, pr.x + (pr.isOriginalBase ? pr.width * 2.4 : pr.width) + 60);
    if (pr.y + 900 > maxY) maxY = pr.y + 900;
  }
  return { width: Math.min(3400, Math.ceil(maxX)), height: Math.min(8000, Math.ceil(maxY)) };
}

function drawVectorShapeToCanvas(ctx: CanvasRenderingContext2D, sh: PageShapeItem): void {
  ctx.save();
  const cx = sh.x + sh.width / 2;
  const cy = sh.y + sh.height / 2;
  if (sh.rotationDeg) {
    ctx.translate(cx, cy);
    ctx.rotate((sh.rotationDeg * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }
  ctx.strokeStyle = sh.strokeColor || '#141413';
  ctx.lineWidth = Math.max(1, sh.strokeWidth || 2);
  if (sh.fillColor) ctx.fillStyle = sh.fillColor;

  ctx.beginPath();
  if (sh.kind === 'ellipse') {
    ctx.ellipse(cx, cy, Math.max(1, sh.width / 2), Math.max(1, sh.height / 2), 0, 0, Math.PI * 2);
  } else if (sh.kind === 'triangle') {
    ctx.moveTo(sh.x + sh.width / 2, sh.y);
    ctx.lineTo(sh.x + sh.width, sh.y + sh.height);
    ctx.lineTo(sh.x, sh.y + sh.height);
    ctx.closePath();
  } else if (sh.kind === 'diamond') {
    ctx.moveTo(cx, sh.y);
    ctx.lineTo(sh.x + sh.width, cy);
    ctx.lineTo(cx, sh.y + sh.height);
    ctx.lineTo(sh.x, cy);
    ctx.closePath();
  } else if (sh.kind === 'line' || sh.kind === 'arrow') {
    const x1 = sh.x;
    const y1 = sh.y + sh.height;
    const x2 = sh.x + sh.width;
    const y2 = sh.y;
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    if (sh.kind === 'arrow') {
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const head = Math.max(8, (sh.strokeWidth || 2) * 3.5);
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
    }
  } else if (sh.kind === 'rounded-rect') {
    const r = Math.min(12, sh.width * 0.15, sh.height * 0.15);
    ctx.roundRect(sh.x, sh.y, sh.width, sh.height, r);
  } else {
    ctx.rect(sh.x, sh.y, sh.width, sh.height);
  }

  if (sh.fillColor && sh.kind !== 'line' && sh.kind !== 'arrow') {
    ctx.fill();
  }
  ctx.stroke();
  ctx.restore();
}

function drawAccountingShapeToCanvas(ctx: CanvasRenderingContext2D, item: AccountingShapeItem): void {
  const currency = item.currencySymbol ?? '£';
  const ink = '#141413';
  const muted = 'rgba(20, 20, 19, 0.58)';
  const ruleStrong = 'rgba(20, 20, 19, 0.88)';
  const ruleHairline = 'rgba(20, 20, 19, 0.16)';

  ctx.save();
  ctx.textBaseline = 'middle';
  let curY = item.y;

  if (item.showTitle) {
    if (item.kind === 't-account' && item.titleInputMode === 'stylus-blank') {
      curY += 34;
    } else {
      ctx.fillStyle = ink;
      ctx.font = '700 14px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = item.kind === 't-account' ? 'center' : 'left';
      ctx.fillText(item.title, item.kind === 't-account' ? item.x + item.width / 2 : item.x + 8, curY + 14);
      curY += 28;
    }
  }

  if (item.kind === 't-account') {
    const halfW = item.width / 2;
    const midX = item.x + halfW;
    const rowH = 26;
    const drRows = item.debitRows ?? [];
    const crRows = item.creditRows ?? [];
    const bodyCount = Math.max(drRows.length, crRows.length, 1);
    const totals = computeTAccountTotals(item);
    const hasBalance = (item.showBalanceLines ?? true) && totals.balanceAmount > 0;
    const totalRows = bodyCount + (hasBalance ? 1 : 0);
    const headerH = 24;

    // Top T-bar + Dr / Cr
    ctx.strokeStyle = ruleStrong;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(item.x, curY + headerH);
    ctx.lineTo(item.x + item.width, curY + headerH);
    ctx.stroke();

    ctx.fillStyle = muted;
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('Dr', item.x + 6, curY + 12);
    ctx.textAlign = 'right';
    ctx.fillText('Cr', item.x + item.width - 6, curY + 12);

    const bodyTop = curY + headerH;
    const bodyHeight = totalRows * rowH;

    // Vertical T stem
    ctx.beginPath();
    ctx.moveTo(midX, curY);
    ctx.lineTo(midX, bodyTop + bodyHeight + (item.showTotals ? 28 : 0));
    ctx.stroke();

    const drawSide = (sideX: number, rows: typeof drRows, isDebit: boolean) => {
      const showDate = item.showDateCol ?? true;
      const showDetails = item.showDetailsCol ?? true;
      const showAmount = item.showAmountCol ?? true;
      const dateW = showDate ? Math.round(halfW * 0.22) : 0;
      const amtW = showAmount ? Math.round(halfW * 0.28) : 0;
      const detailsW = halfW - dateW - amtW;

      for (let i = 0; i < totalRows; i++) {
        const ry = bodyTop + i * rowH;
        ctx.strokeStyle = ruleHairline;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(sideX, ry + rowH);
        ctx.lineTo(sideX + halfW, ry + rowH);
        ctx.stroke();

        const isBalRow = hasBalance && i === totalRows - 1;
        const row = rows[i];
        const dateTxt = isBalRow ? '' : row?.date ?? '';
        const detTxt =
          isBalRow && ((isDebit && totals.balanceSide === 'credit') || (!isDebit && totals.balanceSide === 'debit'))
            ? item.balanceLabel || 'Balance c/d'
            : row?.details ?? '';
        const amtTxt =
          isBalRow && ((isDebit && totals.balanceSide === 'credit') || (!isDebit && totals.balanceSide === 'debit'))
            ? `${currency}${formatAccountingAmount(totals.balanceAmount)}`
            : row?.amount ?? '';

        ctx.fillStyle = ink;
        ctx.font = '400 11.5px "Plus Jakarta Sans", sans-serif';
        if (showDate && dateTxt) {
          ctx.textAlign = 'left';
          ctx.fillText(dateTxt, sideX + 6, ry + rowH / 2);
        }
        if (showDetails && detTxt) {
          ctx.textAlign = 'left';
          ctx.fillText(detTxt, sideX + dateW + 6, ry + rowH / 2, Math.max(20, detailsW - 10));
        }
        if (showAmount && amtTxt) {
          ctx.textAlign = 'right';
          ctx.font = '500 11.5px "JetBrains Mono", monospace';
          ctx.fillText(amtTxt, sideX + halfW - 8, ry + rowH / 2);
        }
      }
    };

    drawSide(item.x, drRows, true);
    drawSide(midX, crRows, false);

    if (item.showTotals ?? true) {
      const totY = bodyTop + bodyHeight;
      ctx.strokeStyle = ruleStrong;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(item.x, totY);
      ctx.lineTo(item.x + item.width, totY);
      ctx.stroke();

      ctx.fillStyle = ink;
      ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      const totalStr = `${currency}${formatAccountingAmount(totals.balancedTotal)}`;
      ctx.fillText(totalStr, midX - 8, totY + 13);
      ctx.fillText(totalStr, item.x + item.width - 8, totY + 13);

      // Double underline
      ctx.beginPath();
      ctx.moveTo(item.x, totY + 24);
      ctx.lineTo(item.x + item.width, totY + 24);
      ctx.moveTo(item.x, totY + 27);
      ctx.lineTo(item.x + item.width, totY + 27);
      ctx.stroke();
    }
  } else {
    const rows = computeStatementRows(item);
    const rowH = 26;
    ctx.strokeStyle = ruleStrong;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(item.x, curY);
    ctx.lineTo(item.x + item.width, curY);
    ctx.stroke();

    ctx.fillStyle = muted;
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(currency, item.x + item.width - 10, curY + 12);
    curY += 22;

    for (const row of rows) {
      const isStrong = Boolean(row.isSubtotal || row.isTotal);
      if (isStrong) {
        ctx.strokeStyle = ruleStrong;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(item.x + item.width * 0.65, curY);
        ctx.lineTo(item.x + item.width, curY);
        ctx.stroke();
      } else {
        ctx.strokeStyle = ruleHairline;
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(item.x, curY + rowH);
        ctx.lineTo(item.x + item.width, curY + rowH);
        ctx.stroke();
      }

      ctx.fillStyle = ink;
      ctx.font = `${row.isHeader || isStrong ? '700 ' : '400 '}12px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText(row.label, item.x + (row.indent ? 20 : 8), curY + rowH / 2);

      if (row.amount) {
        ctx.textAlign = 'right';
        ctx.font = `${isStrong ? '700 ' : '400 '}12px "JetBrains Mono", monospace`;
        ctx.fillText(row.amount, item.x + item.width - 10, curY + rowH / 2);
      }

      if (row.isTotal) {
        ctx.strokeStyle = ruleStrong;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(item.x + item.width * 0.65, curY + rowH - 3);
        ctx.lineTo(item.x + item.width, curY + rowH - 3);
        ctx.moveTo(item.x + item.width * 0.65, curY + rowH);
        ctx.lineTo(item.x + item.width, curY + rowH);
        ctx.stroke();
      }
      curY += rowH;
    }
  }
  ctx.restore();
}

export async function renderNotePageToCompositeCanvas(
  page: NotePage,
  scale = 1.5,
): Promise<HTMLCanvasElement> {
  const bounds = computePageBounds(page);
  const canvas = document.createElement('canvas');
  const maxDimScale = Math.min(4096 / bounds.width, 4096 / bounds.height);
  const maxAreaScale = Math.sqrt(16_000_000 / (bounds.width * bounds.height));
  const safeScale = Math.min(scale, maxDimScale, maxAreaScale);

  canvas.width = Math.max(1, Math.round(bounds.width * safeScale));
  canvas.height = Math.max(1, Math.round(bounds.height * safeScale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // 1. Paper background
  drawPaperTemplate(ctx, bounds.width, bounds.height, page.paperTemplate, false, safeScale, {
    paperColor: page.paperColor,
    lineColor: page.lineColor,
  });

  // 2. Printouts + collect PlacedPageRects for normalized strokes
  const placedRects: PlacedPageRect[] = [];
  let runningY = 0;
  for (const pr of page.printouts) {
    const blobId = pr.canonicalPdfBlobId ?? pr.blobId;
    const blob = await loadBlobRecord(blobId);
    if (!blob) {
      runningY = Math.max(runningY, pr.y + 800);
      continue;
    }
    let doc = null;
    if (pr.kind === 'pdf' || pr.canonicalPdfBlobId) {
      doc = await loadPdfFromBuffer(blob.bytes, pr.fileName, pr.pageRange);
    } else if (pr.kind === 'pptx') {
      doc = await loadPptxFromBuffer(blob.bytes, pr.fileName);
    } else if (pr.kind === 'docx') {
      doc = await loadDocxDocument(blob.bytes, pr.fileName);
    } else if (pr.kind === 'xlsx') {
      doc = await loadXlsxDocument(blob.bytes, pr.fileName);
    }

    if (doc) {
      let annDoc: Awaited<ReturnType<typeof loadPdfFromBuffer>> | null = null;
      if (pr.lockedAnnotationPdfBlobId) {
        const annBlob = await loadBlobRecord(pr.lockedAnnotationPdfBlobId);
        if (annBlob) {
          annDoc = await loadPdfFromBuffer(annBlob.bytes, `${pr.fileName}:annotations`).catch(
            () => null,
          );
        }
      }
      let curY = Math.max(pr.y, runningY) + (pr.offsetY ?? 0);
      const drawX = pr.x + (pr.offsetX ?? 0);
      for (let i = 0; i < doc.pageCount && curY < bounds.height; i++) {
        const info = doc.getPageInfo(i);
        const tf = pr.pageTransforms?.[i];
        if (pr.isOriginalBase) {
          const origW = info.rawWidthPt ?? tf?.originalPageSizePt.width ?? info.width;
          const origH = info.rawHeightPt ?? tf?.originalPageSizePt.height ?? info.height;
          const worldPerPt = pr.width / Math.max(1, origW);
          const strokesForPage = page.strokes.filter(
            (s) =>
              s.coordSpace === 'normalized-page' &&
              (!s.printoutId || s.printoutId === pr.id) &&
              (s.printoutPageIndex ?? 0) === i,
          );
          const lockedBoundsUV = tf?.lockedAnnotationBoundsUV;
          const metrics = computeExpandedCanvasMetrics({
            originalWidthPt: origW,
            originalHeightPt: origH,
            rectPt: tf?.rectPt,
            strokesForPage,
            lockedAnnotationBoundsUV: lockedBoundsUV,
            extensionPt: pr.annotationExtensionPt,
          });
          const tileW = Math.round(metrics.expandedWidthPt * worldPerPt);
          const tileH = Math.round(metrics.expandedHeightPt * worldPerPt);
          const contentX = drawX;
          const contentY = curY;
          const tileX = contentX - metrics.origOffsetXPt * worldPerPt;
          const tileY = contentY - metrics.origOffsetYPt * worldPerPt;
          const contentW = Math.round(origW * worldPerPt);
          const contentH = Math.round(origH * worldPerPt);
          placedRects.push({
            printoutId: pr.id,
            pageIndex: i,
            x: tileX,
            y: tileY,
            width: tileW,
            height: tileH,
            contentX,
            contentY,
            contentWidth: contentW,
            contentHeight: contentH,
            rawWidthPt: origW,
            rawHeightPt: origH,
            rectPt: tf?.rectPt,
            isOriginalBase: true,
          });
          const off = document.createElement('canvas');
          await doc.renderPage(i, off, safeScale);
          ctx.save();
          ctx.setTransform(safeScale, 0, 0, safeScale, 0, 0);
          // Only the original PDF page is opaque white; expanded space keeps the
          // selected notebook paper colour and ruling underneath.
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(contentX, contentY, contentW, contentH);
          ctx.drawImage(off, contentX, contentY, contentW, contentH);
          if (annDoc && tf?.lockedAnnotationPdfPageIndex !== undefined && lockedBoundsUV) {
            const annIdx = tf.lockedAnnotationPdfPageIndex;
            const annInfo = annDoc.getPageInfo(annIdx);
            const b = lockedBoundsUV;
            const annW = Math.max(2, (b.uMax - b.uMin) * contentW);
            const annH = Math.max(2, (b.vMax - b.vMin) * contentH);
            const annOff = document.createElement('canvas');
            const annScale = Math.max(2, safeScale * (annW / Math.max(1, annInfo.width)));
            await annDoc.renderPage(annIdx, annOff, annScale, { transparentBackground: true });
            ctx.drawImage(annOff, contentX + b.uMin * contentW, contentY + b.vMin * contentH, annW, annH);
          } else if (tf?.lockedAnnotationBlobId && lockedBoundsUV) {
            const diffBlob = await loadBlobRecord(tf.lockedAnnotationBlobId);
            if (diffBlob) {
              const url = URL.createObjectURL(new Blob([diffBlob.bytes], { type: 'image/png' }));
              try {
                const img = await new Promise<HTMLImageElement>((res, rej) => {
                  const el = new Image();
                  el.onload = () => res(el);
                  el.onerror = rej;
                  el.src = url;
                });
                const b = lockedBoundsUV;
                ctx.drawImage(
                  img,
                  contentX + b.uMin * contentW,
                  contentY + b.vMin * contentH,
                  (b.uMax - b.uMin) * contentW,
                  (b.vMax - b.vMin) * contentH,
                );
              } finally {
                URL.revokeObjectURL(url);
              }
            }
          }
          ctx.restore();
          curY = tileY + tileH + 36;
        } else {
          const ratio = pr.width / Math.max(1, info.width);
          const drawH = Math.round(info.height * ratio);
          const rawW = info.rawWidthPt ?? tf?.sourcePageSizePt.width ?? info.width;
          const rawH = info.rawHeightPt ?? tf?.sourcePageSizePt.height ?? info.height;
          const rectPt = tf?.rectPt ??
            info.detectedPrintoutRectPt ?? { x: 0, y: 0, width: rawW, height: rawH };
          const wPerPtX = pr.width / Math.max(1, rawW);
          const wPerPtY = drawH / Math.max(1, rawH);
          const extensionPt = Math.max(0, pr.annotationExtensionPt ?? 0);
          const extX = extensionPt * wPerPtX;
          const extY = extensionPt * wPerPtY;
          const tileX = drawX - extX;
          const tileY = curY - extY;
          const tileW = pr.width + extX * 2;
          const tileH = drawH + extY * 2;
          placedRects.push({
            printoutId: pr.id,
            pageIndex: i,
            x: tileX,
            y: tileY,
            width: tileW,
            height: tileH,
            contentX: drawX + rectPt.x * wPerPtX,
            contentY: curY + rectPt.y * wPerPtY,
            contentWidth: rectPt.width * wPerPtX,
            contentHeight: rectPt.height * wPerPtY,
            rawWidthPt: tf?.originalPageSizePt.width ?? rectPt.width,
            rawHeightPt: tf?.originalPageSizePt.height ?? rectPt.height,
          });
          const off = document.createElement('canvas');
          await doc.renderPage(i, off, safeScale);
          ctx.save();
          ctx.setTransform(safeScale, 0, 0, safeScale, 0, 0);
          // Expanded space stays on the notebook paper drawn behind the page.
          ctx.drawImage(off, drawX, curY, pr.width, drawH);
          ctx.restore();
          curY = tileY + tileH + 36;
        }
      }
      runningY = curY + 24;
      annDoc?.dispose?.();
      doc.dispose?.();
    }
  }

  const resolvedStrokes = page.strokes.map((s) => resolveStrokeToPageRect(s, placedRects));

  // 3. Highlighters (multiply below ink, 0.52 vibrant opacity)
  ctx.save();
  ctx.setTransform(safeScale, 0, 0, safeScale, 0, 0);
  ctx.globalAlpha = 0.52;
  ctx.globalCompositeOperation = 'multiply';
  for (const s of resolvedStrokes) {
    if (s.tool === 'highlighter') drawStroke(ctx, s, { darkPaper: false });
  }
  ctx.restore();

  // 4. Pen Ink, Shapes, Accounting Shapes, Text boxes
  ctx.save();
  ctx.setTransform(safeScale, 0, 0, safeScale, 0, 0);
  for (const s of resolvedStrokes) {
    if (s.tool !== 'highlighter') drawStroke(ctx, s, { darkPaper: false });
  }
  for (const sh of page.shapes ?? []) {
    drawVectorShapeToCanvas(ctx, sh);
  }
  for (const acc of page.accountingShapes ?? []) {
    drawAccountingShapeToCanvas(ctx, acc);
  }
  for (const tb of page.textBoxes) {
    ctx.fillStyle = tb.color || '#11151e';
    ctx.font = `${tb.italic ? 'italic ' : ''}${tb.bold ? '700 ' : '400 '}${tb.fontSize}px "Plus Jakarta Sans", sans-serif`;
    ctx.textBaseline = 'top';
    const lines = tb.text.split('\n');
    let ty = tb.y + 4;
    for (const line of lines) {
      ctx.fillText(line, tb.x + 6, ty);
      ty += tb.fontSize * 1.35;
    }
  }
  ctx.restore();

  return canvas;
}

// ---------- Lossless Vector PDF Export ----------

interface PdfExportedPageRef {
  pdfPage: PDFPage;
  pdfW: number;
  pdfH: number;
  targetRectPt: { x: number; y: number; width: number; height: number };
  sourceRectPt?: { x: number; y: number; width: number; height: number };
  originalWidthPt: number;
  notePageId: string;
  printoutId?: string;
  localPageIndex: number; // 0-based within printout
}

function drawPdfStrokeVector(
  pdfPage: PDFPage,
  points: Array<{ x: number; y: number }>,
  colorHex: string,
  widthPt: number,
  opacity: number,
): void {
  if (points.length === 0) return;
  const color = parseHexColor(colorHex);
  const clampedOpacity = Math.max(0.05, Math.min(1, opacity));

  if (points.length === 1) {
    pdfPage.drawCircle({
      x: points[0].x,
      y: points[0].y,
      size: Math.max(0.5, widthPt * 0.5),
      color,
      opacity: clampedOpacity,
    });
    return;
  }

  const gsKey = (
    pdfPage as unknown as {
      maybeEmbedGraphicsState?: (opts: { opacity?: number }) => PDFName | undefined;
    }
  ).maybeEmbedGraphicsState?.({ opacity: clampedOpacity });
  const ops = [
    pushGraphicsState(),
    ...(gsKey ? [setGraphicsState(gsKey)] : []),
    setLineCap(LineCapStyle.Round),
    setLineJoin(LineJoinStyle.Round),
    setLineWidth(Math.max(0.4, widthPt)),
    setStrokingColor(color),
    moveTo(points[0].x, points[0].y),
  ];

  for (let i = 1; i < points.length; i++) {
    ops.push(lineTo(points[i].x, points[i].y));
  }
  ops.push(stroke(), popGraphicsState());
  pdfPage.pushOperators(...ops);
}

function drawPdfVectorShape(
  pdfPage: PDFPage,
  sh: PageShapeItem,
  mapX: (wx: number) => number,
  mapY: (wy: number) => number,
  scaleX: number,
  scaleY: number,
): void {
  const x = mapX(sh.x);
  const w = sh.width * scaleX;
  const h = sh.height * scaleY;
  const yBottom = mapY(sh.y + sh.height);
  const strokeColor = parseHexColor(sh.strokeColor || '#141413');
  const fillColor = sh.fillColor ? parseHexColor(sh.fillColor) : undefined;
  const borderWidth = Math.max(0.6, (sh.strokeWidth || 2) * scaleX);

  if (sh.kind === 'ellipse') {
    pdfPage.drawEllipse({
      x: x + w / 2,
      y: yBottom + h / 2,
      xScale: Math.max(0.5, w / 2),
      yScale: Math.max(0.5, h / 2),
      color: fillColor,
      borderColor: strokeColor,
      borderWidth,
    });
  } else if (sh.kind === 'line' || sh.kind === 'arrow') {
    const x1 = mapX(sh.x);
    const y1 = mapY(sh.y + sh.height);
    const x2 = mapX(sh.x + sh.width);
    const y2 = mapY(sh.y);
    pdfPage.drawLine({
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
      thickness: borderWidth,
      color: strokeColor,
    });
    if (sh.kind === 'arrow') {
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const head = Math.max(6, borderWidth * 3.5);
      pdfPage.drawLine({
        start: { x: x2, y: y2 },
        end: { x: x2 - head * Math.cos(angle - Math.PI / 6), y: y2 - head * Math.sin(angle - Math.PI / 6) },
        thickness: borderWidth,
        color: strokeColor,
      });
      pdfPage.drawLine({
        start: { x: x2, y: y2 },
        end: { x: x2 - head * Math.cos(angle + Math.PI / 6), y: y2 - head * Math.sin(angle + Math.PI / 6) },
        thickness: borderWidth,
        color: strokeColor,
      });
    }
  } else if (sh.kind === 'triangle' || sh.kind === 'diamond') {
    const pts =
      sh.kind === 'triangle'
        ? [
            { x: x + w / 2, y: yBottom + h },
            { x: x + w, y: yBottom },
            { x, y: yBottom },
            { x: x + w / 2, y: yBottom + h },
          ]
        : [
            { x: x + w / 2, y: yBottom + h },
            { x: x + w, y: yBottom + h / 2 },
            { x: x + w / 2, y: yBottom },
            { x, y: yBottom + h / 2 },
            { x: x + w / 2, y: yBottom + h },
          ];
    drawPdfStrokeVector(pdfPage, pts, sh.strokeColor || '#141413', borderWidth, 1);
  } else {
    pdfPage.drawRectangle({
      x,
      y: yBottom,
      width: Math.max(1, w),
      height: Math.max(1, h),
      color: fillColor,
      borderColor: strokeColor,
      borderWidth,
    });
  }
}

function drawPdfAccountingShape(
  pdfPage: PDFPage,
  item: AccountingShapeItem,
  fontRegular: PDFFont,
  fontBold: PDFFont,
  fontMono: PDFFont,
  mapX: (wx: number) => number,
  mapY: (wy: number) => number,
  scaleX: number,
  scaleY: number,
): void {
  const currency = sanitizePdfText(item.currencySymbol ?? '£');
  const ink = rgb(0.08, 0.08, 0.08);
  const muted = rgb(0.4, 0.39, 0.37);
  const ruleColor = rgb(0.12, 0.12, 0.12);
  const hairColor = rgb(0.82, 0.81, 0.79);

  const drawTextRight = (text: string, rightX: number, y: number, size: number, font: PDFFont) => {
    const safe = sanitizePdfText(text);
    if (!safe) return;
    let w = 0;
    try {
      w = font.widthOfTextAtSize(safe, size);
    } catch {
      w = safe.length * size * 0.5;
    }
    pdfPage.drawText(safe, { x: rightX - w, y, size, font, color: ink });
  };

  let curWorldY = item.y;
  const xLeft = mapX(item.x);
  const wPt = item.width * scaleX;

  if (item.showTitle) {
    if (item.kind === 't-account' && item.titleInputMode === 'stylus-blank') {
      curWorldY += 34;
    } else {
      const titleSize = Math.max(8, 13 * scaleY);
      const safeTitle = sanitizePdfText(item.title);
      if (safeTitle) {
        let tx = xLeft + 6 * scaleX;
        if (item.kind === 't-account') {
          try {
            const tw = fontBold.widthOfTextAtSize(safeTitle, titleSize);
            tx = xLeft + (wPt - tw) * 0.5;
          } catch {
            // keep left fallback
          }
        }
        pdfPage.drawText(safeTitle, {
          x: tx,
          y: mapY(curWorldY + 18),
          size: titleSize,
          font: fontBold,
          color: ink,
        });
      }
      curWorldY += 28;
    }
  }

  if (item.kind === 't-account') {
    const halfW = item.width / 2;
    const midXPt = mapX(item.x + halfW);
    const xRightPt = xLeft + wPt;
    const rowH = 26;
    const drRows = item.debitRows ?? [];
    const crRows = item.creditRows ?? [];
    const bodyCount = Math.max(drRows.length, crRows.length, 1);
    const totals = computeTAccountTotals(item);
    const hasBalance = (item.showBalanceLines ?? true) && totals.balanceAmount > 0;
    const totalRows = bodyCount + (hasBalance ? 1 : 0);
    const headerH = 24;

    const barYPt = mapY(curWorldY + headerH);
    pdfPage.drawLine({
      start: { x: xLeft, y: barYPt },
      end: { x: xRightPt, y: barYPt },
      thickness: 1.3,
      color: ruleColor,
    });
    pdfPage.drawText('Dr', {
      x: xLeft + 5 * scaleX,
      y: mapY(curWorldY + 14),
      size: Math.max(6.5, 9 * scaleY),
      font: fontMono,
      color: muted,
    });
    drawTextRight('Cr', xRightPt - 5 * scaleX, mapY(curWorldY + 14), Math.max(6.5, 9 * scaleY), fontMono);

    const bodyTopWorld = curWorldY + headerH;
    const bodyHeightWorld = totalRows * rowH;
    const stemBottomWorld = bodyTopWorld + bodyHeightWorld + ((item.showTotals ?? true) ? 28 : 0);

    pdfPage.drawLine({
      start: { x: midXPt, y: mapY(curWorldY) },
      end: { x: midXPt, y: mapY(stemBottomWorld) },
      thickness: 1.3,
      color: ruleColor,
    });

    const drawSide = (sideWorldX: number, rows: typeof drRows, isDebit: boolean) => {
      const showDate = item.showDateCol ?? true;
      const showDetails = item.showDetailsCol ?? true;
      const showAmount = item.showAmountCol ?? true;
      const dateW = showDate ? halfW * 0.22 : 0;
      const amtW = showAmount ? halfW * 0.28 : 0;
      const sideRightPt = mapX(sideWorldX + halfW);
      const fontSize = Math.max(6.5, 10.5 * scaleY);

      for (let i = 0; i < totalRows; i++) {
        const ryWorld = bodyTopWorld + i * rowH;
        const lineYPt = mapY(ryWorld + rowH);
        pdfPage.drawLine({
          start: { x: mapX(sideWorldX), y: lineYPt },
          end: { x: sideRightPt, y: lineYPt },
          thickness: 0.5,
          color: hairColor,
        });

        const isBalRow = hasBalance && i === totalRows - 1;
        const row = rows[i];
        const dateTxt = isBalRow ? '' : row?.date ?? '';
        const detTxt =
          isBalRow && ((isDebit && totals.balanceSide === 'credit') || (!isDebit && totals.balanceSide === 'debit'))
            ? item.balanceLabel || 'Balance c/d'
            : row?.details ?? '';
        const amtTxt =
          isBalRow && ((isDebit && totals.balanceSide === 'credit') || (!isDebit && totals.balanceSide === 'debit'))
            ? `${currency}${formatAccountingAmount(totals.balanceAmount)}`
            : row?.amount ?? '';

        const textY = mapY(ryWorld + rowH * 0.68);
        if (showDate && dateTxt) {
          pdfPage.drawText(sanitizePdfText(dateTxt), {
            x: mapX(sideWorldX + 5),
            y: textY,
            size: fontSize,
            font: fontRegular,
            color: ink,
          });
        }
        if (showDetails && detTxt) {
          pdfPage.drawText(sanitizePdfText(detTxt), {
            x: mapX(sideWorldX + dateW + 5),
            y: textY,
            size: fontSize,
            font: fontRegular,
            color: ink,
          });
        }
        if (showAmount && amtTxt && amtW > 0) {
          drawTextRight(amtTxt, sideRightPt - 6 * scaleX, textY, fontSize, fontMono);
        }
      }
    };

    drawSide(item.x, drRows, true);
    drawSide(item.x + halfW, crRows, false);

    if (item.showTotals ?? true) {
      const totWorldY = bodyTopWorld + bodyHeightWorld;
      const totTopPt = mapY(totWorldY);
      pdfPage.drawLine({
        start: { x: xLeft, y: totTopPt },
        end: { x: xRightPt, y: totTopPt },
        thickness: 1,
        color: ruleColor,
      });

      const totalStr = `${currency}${formatAccountingAmount(totals.balancedTotal)}`;
      const totSize = Math.max(7, 11 * scaleY);
      const totTextY = mapY(totWorldY + 17);
      drawTextRight(totalStr, midXPt - 6 * scaleX, totTextY, totSize, fontMono);
      drawTextRight(totalStr, xRightPt - 6 * scaleX, totTextY, totSize, fontMono);

      const u1 = mapY(totWorldY + 24);
      const u2 = mapY(totWorldY + 27);
      pdfPage.drawLine({ start: { x: xLeft, y: u1 }, end: { x: xRightPt, y: u1 }, thickness: 1, color: ruleColor });
      pdfPage.drawLine({ start: { x: xLeft, y: u2 }, end: { x: xRightPt, y: u2 }, thickness: 1, color: ruleColor });
    }
  } else {
    const rows = computeStatementRows(item);
    const rowH = 26;
    const xRightPt = xLeft + wPt;

    pdfPage.drawLine({
      start: { x: xLeft, y: mapY(curWorldY) },
      end: { x: xRightPt, y: mapY(curWorldY) },
      thickness: 1,
      color: ruleColor,
    });
    drawTextRight(currency, xRightPt - 8 * scaleX, mapY(curWorldY + 14), Math.max(6.5, 9 * scaleY), fontMono);
    curWorldY += 22;

    for (const row of rows) {
      const isStrong = Boolean(row.isSubtotal || row.isTotal);
      if (isStrong) {
        pdfPage.drawLine({
          start: { x: xLeft + wPt * 0.65, y: mapY(curWorldY) },
          end: { x: xRightPt, y: mapY(curWorldY) },
          thickness: 0.9,
          color: ruleColor,
        });
      } else {
        pdfPage.drawLine({
          start: { x: xLeft, y: mapY(curWorldY + rowH) },
          end: { x: xRightPt, y: mapY(curWorldY + rowH) },
          thickness: 0.5,
          color: hairColor,
        });
      }

      const fontSize = Math.max(7, 11 * scaleY);
      const textY = mapY(curWorldY + rowH * 0.68);
      pdfPage.drawText(sanitizePdfText(row.label), {
        x: xLeft + (row.indent ? 18 : 6) * scaleX,
        y: textY,
        size: fontSize,
        font: row.isHeader || isStrong ? fontBold : fontRegular,
        color: ink,
      });

      if (row.amount) {
        drawTextRight(row.amount, xRightPt - 8 * scaleX, textY, fontSize, fontMono);
      }

      if (row.isTotal) {
        const u1 = mapY(curWorldY + rowH - 3);
        const u2 = mapY(curWorldY + rowH);
        pdfPage.drawLine({ start: { x: xLeft + wPt * 0.65, y: u1 }, end: { x: xRightPt, y: u1 }, thickness: 1, color: ruleColor });
        pdfPage.drawLine({ start: { x: xLeft + wPt * 0.65, y: u2 }, end: { x: xRightPt, y: u2 }, thickness: 1, color: ruleColor });
      }
      curWorldY += rowH;
    }
  }
}

function drawWhiteboardPaperVector(pdfPage: PDFPage, page: NotePage, widthPt: number, heightPt: number, scale: number): void {
  const bg = page.paperColor ? parseHexColor(page.paperColor) : rgb(0.992, 0.988, 0.976);
  pdfPage.drawRectangle({ x: 0, y: 0, width: widthPt, height: heightPt, color: bg });

  const lineCol = page.lineColor ? parseHexColor(page.lineColor) : rgb(0.89, 0.88, 0.85);
  const marginCol = rgb(0.85, 0.47, 0.34);

  if (page.paperTemplate === 'lined') {
    for (let wy = 76; wy * scale < heightPt - 18; wy += 28) {
      const py = heightPt - wy * scale;
      pdfPage.drawLine({ start: { x: 0, y: py }, end: { x: widthPt, y: py }, thickness: 0.6, color: lineCol });
    }
    const mx = 72.5 * scale;
    pdfPage.drawLine({ start: { x: mx, y: 0 }, end: { x: mx, y: heightPt }, thickness: 0.7, color: marginCol, opacity: 0.45 });
  } else if (page.paperTemplate === 'grid') {
    for (let wx = 24; wx * scale < widthPt; wx += 24) {
      const px = wx * scale;
      pdfPage.drawLine({ start: { x: px, y: 0 }, end: { x: px, y: heightPt }, thickness: 0.5, color: lineCol });
    }
    for (let wy = 24; wy * scale < heightPt; wy += 24) {
      const py = heightPt - wy * scale;
      pdfPage.drawLine({ start: { x: 0, y: py }, end: { x: widthPt, y: py }, thickness: 0.5, color: lineCol });
    }
  } else if (page.paperTemplate === 'dotted') {
    for (let wy = 24; wy * scale < heightPt - 12; wy += 24) {
      for (let wx = 24; wx * scale < widthPt - 12; wx += 24) {
        pdfPage.drawCircle({
          x: wx * scale,
          y: heightPt - wy * scale,
          size: 0.9,
          color: lineCol,
        });
      }
    }
  }
}

interface OutlineTreeNode {
  title: string;
  pageRef: PDFRef;
  destY: number;
  children: OutlineTreeNode[];
}

function buildPdfOutlineHierarchy(
  entries: Array<{ title: string; level: number; pageRef: PDFRef; destY: number }>,
): OutlineTreeNode[] {
  const roots: OutlineTreeNode[] = [];
  const stack: Array<{ level: number; node: OutlineTreeNode }> = [];

  for (const e of entries) {
    const node: OutlineTreeNode = {
      title: sanitizePdfText(e.title) || 'Section',
      pageRef: e.pageRef,
      destY: e.destY,
      children: [],
    };
    while (stack.length > 0 && stack[stack.length - 1].level >= e.level) {
      stack.pop();
    }
    if (stack.length === 0) {
      roots.push(node);
    } else {
      stack[stack.length - 1].node.children.push(node);
    }
    stack.push({ level: e.level, node });
  }

  return roots;
}

function countDescendantItems(node: OutlineTreeNode): number {
  let count = node.children.length;
  for (const ch of node.children) {
    count += countDescendantItems(ch);
  }
  return count;
}

function writePdfOutlinesCatalog(
  pdfDoc: PDFDocument,
  entries: Array<{ title: string; level: number; pageRef: PDFRef; destY: number }>,
): void {
  if (entries.length === 0) return;
  const ctx = pdfDoc.context;
  const roots = buildPdfOutlineHierarchy(entries);
  if (roots.length === 0) return;

  const outlinesDict = ctx.obj({
    Type: PDFName.of('Outlines'),
  });
  const outlinesRef = ctx.register(outlinesDict);

  const attachChildren = (nodes: OutlineTreeNode[], parentDict: PDFDict, parentRef: PDFRef): number => {
    if (nodes.length === 0) return 0;
    const refs: PDFRef[] = [];
    const dicts: PDFDict[] = [];

    for (const node of nodes) {
      const destArr = PDFArray.withContext(ctx);
      destArr.push(node.pageRef);
      destArr.push(PDFName.of('XYZ'));
      destArr.push(PDFNumber.of(0));
      destArr.push(PDFNumber.of(Math.round(node.destY)));
      destArr.push(PDFNumber.of(0));

      const itemDict = ctx.obj({
        Title: PDFString.of(node.title),
        Parent: parentRef,
        Dest: destArr,
      });
      const itemRef = ctx.register(itemDict);
      refs.push(itemRef);
      dicts.push(itemDict);
    }

    for (let i = 0; i < nodes.length; i++) {
      if (i > 0) dicts[i].set(PDFName.of('Prev'), refs[i - 1]);
      if (i < nodes.length - 1) dicts[i].set(PDFName.of('Next'), refs[i + 1]);
      if (nodes[i].children.length > 0) {
        const descCount = attachChildren(nodes[i].children, dicts[i], refs[i]);
        dicts[i].set(PDFName.of('Count'), PDFNumber.of(descCount));
      }
    }

    parentDict.set(PDFName.of('First'), refs[0]);
    parentDict.set(PDFName.of('Last'), refs[refs.length - 1]);

    let total = nodes.length;
    for (const n of nodes) total += countDescendantItems(n);
    return total;
  };

  const totalCount = attachChildren(roots, outlinesDict, outlinesRef);
  outlinesDict.set(PDFName.of('Count'), PDFNumber.of(totalCount));
  pdfDoc.catalog.set(PDFName.of('Outlines'), outlinesRef);
}

function strokeOverlapsRect(stroke: InkStroke, rect: PlacedPageRect): boolean {
  return !(
    stroke.bbox.maxX < rect.x - 2 ||
    stroke.bbox.minX > rect.x + rect.width + 2 ||
    stroke.bbox.maxY < rect.y - 2 ||
    stroke.bbox.minY > rect.y + rect.height + 2
  );
}

function pointInRect(x: number, y: number, rect: PlacedPageRect): boolean {
  return x >= rect.x - 4 && x <= rect.x + rect.width + 4 && y >= rect.y - 4 && y <= rect.y + rect.height + 4;
}

/**
 * How one source PDF page of a printout lands in the export.
 * - `embed: false`: the page is copied as-is (`copyPages`), keeping links/annotations.
 * - `embed: true`: the page is drawn as a form XObject on a larger page (annotation margin
 *   or an original-base page whose ink spills past the page edge).
 * The pre-pass that batches copyPages/embedPages and the per-page loop both read this plan,
 * so the two can never disagree about which pages were copied or embedded.
 */
interface PrintoutPagePlan {
  embed: boolean;
  /** Original-base printouts only: the expanded-canvas layout for this page. */
  metrics?: ReturnType<typeof computeExpandedCanvasMetrics>;
}

function planPrintoutPage(
  page: NotePage,
  pr: PrintoutPlacement,
  localIdx: number,
  origW: number,
  origH: number,
): PrintoutPagePlan {
  if (!pr.isOriginalBase) {
    return { embed: Math.max(0, pr.annotationExtensionPt ?? 0) > 0 };
  }
  const tf = pr.pageTransforms?.[localIdx];
  const strokesForPage = page.strokes.filter(
    (s) =>
      s.coordSpace === 'normalized-page' &&
      (!s.printoutId || s.printoutId === pr.id) &&
      (s.printoutPageIndex ?? 0) === localIdx,
  );
  const metrics = computeExpandedCanvasMetrics({
    originalWidthPt: origW,
    originalHeightPt: origH,
    rectPt: tf?.rectPt,
    strokesForPage,
    lockedAnnotationBoundsUV: tf?.lockedAnnotationBoundsUV,
    extensionPt: pr.annotationExtensionPt,
  });
  const needsExpanded =
    metrics.minXPt < -0.5 ||
    metrics.minYPt < -0.5 ||
    metrics.maxXPt > origW + 0.5 ||
    metrics.maxYPt > origH + 0.5;
  return { embed: needsExpanded, metrics };
}

/**
 * Copies and embeds every source page a printout needs through ONE object copier.
 * pdf-lib builds a fresh PDFObjectCopier per copyPages/embedPages call, so per-page calls
 * re-serialise shared fonts and images once per page (a 5 MB, 144-page handout became 91 MB).
 *
 * This does what copyPages does internally (copier.copy(page.node) + register), but shares the
 * copier between the copied pages and the pages that get embedded, so a printout whose pages
 * are partly copied and partly embedded (original-base pages where only some ink spills past
 * the edge) still writes each shared resource once. A node to embed is copied but not
 * registered as a page: it already lives in outDoc's context, so embedPages turns it into a
 * form XObject without copying it again.
 */
async function batchCopyAndEmbedPrintoutPages(
  outDoc: PDFDocument,
  srcDoc: PDFDocument,
  indices: readonly number[],
  plans: readonly PrintoutPagePlan[],
): Promise<{ copied: Map<number, PDFPage>; embedded: Map<number, PDFEmbeddedPage> }> {
  const copied = new Map<number, PDFPage>();
  const embedded = new Map<number, PDFEmbeddedPage>();
  await srcDoc.flush();
  const copier = PDFObjectCopier.for(srcDoc.context, outDoc.context);
  const toEmbed: Array<{ srcIdx: number; page: PDFPage }> = [];
  indices.forEach((srcIdx, localIdx) => {
    const node = copier.copy(srcDoc.getPage(srcIdx).node);
    if (plans[localIdx].embed) {
      toEmbed.push({ srcIdx, page: PDFPage.of(node, outDoc.context.nextRef(), outDoc) });
    } else {
      copied.set(srcIdx, PDFPage.of(node, outDoc.context.register(node), outDoc));
    }
  });
  if (toEmbed.length > 0) {
    const embeddedOut = await outDoc.embedPages(toEmbed.map((e) => e.page));
    toEmbed.forEach((e, i) => embedded.set(e.srcIdx, embeddedOut[i]));
  }
  return { copied, embedded };
}

/**
 * Embeds the locked vector-annotation pages an original-base printout draws, in one call.
 * If the batch fails (a malformed page), the map comes back empty and the caller embeds
 * page by page, skipping only the bad one, exactly as before.
 */
async function batchEmbedLockedAnnotationPages(
  outDoc: PDFDocument,
  annPdfDoc: PDFDocument | null,
  pr: PrintoutPlacement,
  pageCount: number,
): Promise<Map<number, PDFEmbeddedPage>> {
  const out = new Map<number, PDFEmbeddedPage>();
  if (!annPdfDoc || !pr.isOriginalBase) return out;
  const annPageCount = annPdfDoc.getPageCount();
  const wanted: number[] = [];
  for (let localIdx = 0; localIdx < pageCount; localIdx++) {
    const tf = pr.pageTransforms?.[localIdx];
    const annIdx = tf?.lockedAnnotationPdfPageIndex;
    if (annIdx === undefined || !tf?.lockedAnnotationBoundsUV) continue;
    if (!Number.isInteger(annIdx) || annIdx < 0 || annIdx >= annPageCount) continue;
    if (!wanted.includes(annIdx)) wanted.push(annIdx);
  }
  if (wanted.length === 0) return out;
  try {
    const embeddedOut = await outDoc.embedPdf(annPdfDoc, wanted);
    wanted.forEach((annIdx, i) => out.set(annIdx, embeddedOut[i]));
  } catch {
    out.clear();
  }
  return out;
}

/** World-space y of an outline entry mapped to a PDF destination y (bottom-up points). */
function outlineDestY(
  entry: OutlineEntry,
  targetRef: PdfExportedPageRef,
  matchingRect: PlacedPageRect | undefined,
): number {
  const { pdfH, targetRectPt } = targetRef;
  // yRatio (0..1 within the page's content rect, which targetRectPt is in the PDF) survives
  // relinks and re-layouts, so prefer it, but only when the bookmark landed on the very page
  // the entry names; after a fallback to another page the ratio would point at the wrong text.
  const yRatio = entry.yRatio;
  const onEntryPage =
    !!entry.printoutId &&
    targetRef.printoutId === entry.printoutId &&
    targetRef.localPageIndex === Math.max(0, entry.pageNumber - 1);
  if (onEntryPage && typeof yRatio === 'number' && Number.isFinite(yRatio)) {
    const r = Math.max(0, Math.min(1, yRatio));
    return Math.max(0, Math.min(pdfH, pdfH - (targetRectPt.y + r * targetRectPt.height)));
  }
  if (!matchingRect) return pdfH;
  const relY = (entry.yOffset - matchingRect.y) / Math.max(1, matchingRect.height);
  return Math.max(0, Math.min(pdfH, pdfH - relY * pdfH));
}

/**
 * Lossless vector PDF export:
 * - Copies original PDF pages with outDoc.copyPages() without rasterizing backgrounds
 * - Renders ink strokes, text boxes, vector shapes, and accounting tables as pure PDF vectors
 * - Writes real PDF /Outlines bookmark tree from page.outline
 */
export async function exportPagesToPdfBytes(pages: readonly NotePage[]): Promise<Uint8Array> {
  const outDoc = await PDFDocument.create();
  const fontRegular = await outDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await outDoc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await outDoc.embedFont(StandardFonts.HelveticaOblique);
  const fontMono = await outDoc.embedFont(StandardFonts.Courier);

  const outlineBookmarkEntries: Array<{
    title: string;
    level: number;
    pageRef: PDFRef;
    destY: number;
  }> = [];

  for (const page of pages) {
    const exportedRefsForPage: PdfExportedPageRef[] = [];
    const placedRectsForPage: Array<{ rect: PlacedPageRect; refInfo: PdfExportedPageRef }> = [];

    let runningY = 0;

    // 1. Copy original PDF printout pages losslessly
    for (const pr of page.printouts) {
      const pdfBlobId = pr.canonicalPdfBlobId ?? (pr.kind === 'pdf' ? pr.blobId : undefined);
      if (!pdfBlobId) {
        runningY = Math.max(runningY, pr.y + 800);
        continue;
      }

      const blob = await loadBlobRecord(pdfBlobId);
      if (!blob) {
        runningY = Math.max(runningY, pr.y + 800);
        continue;
      }

      try {
        const srcDoc = await PDFDocument.load(new Uint8Array(blob.bytes));
        const totalSrcPages = srcDoc.getPageCount();
        if (totalSrcPages === 0) continue;

        let annPdfDoc: PDFDocument | null = null;
        if (pr.lockedAnnotationPdfBlobId) {
          const annBlob = await loadBlobRecord(pr.lockedAnnotationPdfBlobId);
          if (annBlob) {
            annPdfDoc = await PDFDocument.load(new Uint8Array(annBlob.bytes), {
              ignoreEncryption: true,
            }).catch(() => null);
          }
        }

        const startIdx = pr.pageRange ? Math.max(0, pr.pageRange[0] - 1) : 0;
        const endIdx = pr.pageRange ? Math.min(totalSrcPages - 1, pr.pageRange[1] - 1) : totalSrcPages - 1;
        const indices: number[] = [];
        for (let idx = startIdx; idx <= endIdx; idx++) indices.push(idx);
        if (indices.length === 0) continue;

        let curY = Math.max(pr.y, runningY) + (pr.offsetY ?? 0);
        const drawX = pr.x + (pr.offsetX ?? 0);

        // Decide copy-vs-embed for every page first, then copy/embed them in one batch so
        // shared fonts and images are written once per printout instead of once per page.
        const plans = indices.map((srcIdx, localIdx) => {
          const { width, height } = srcDoc.getPage(srcIdx).getSize();
          return planPrintoutPage(page, pr, localIdx, width, height);
        });
        const batch = await batchCopyAndEmbedPrintoutPages(outDoc, srcDoc, indices, plans);
        const embeddedAnnByIdx = await batchEmbedLockedAnnotationPages(
          outDoc,
          annPdfDoc,
          pr,
          indices.length,
        );

        for (let localIdx = 0; localIdx < indices.length; localIdx++) {
          const srcIdx = indices[localIdx];
          const srcPage = srcDoc.getPage(srcIdx);
          const { width: origW, height: origH } = srcPage.getSize();
          const tf = pr.pageTransforms?.[localIdx];
          const plan = plans[localIdx];

          let pdfPage: PDFPage;
          let pdfW = origW;
          let pdfH = origH;
          let targetRectPt = { x: 0, y: 0, width: origW, height: origH };
          let sourceRectForInk:
            | { x: number; y: number; width: number; height: number }
            | undefined;
          let rect: PlacedPageRect;

          if (pr.isOriginalBase) {
            const lockedBoundsUV = tf?.lockedAnnotationBoundsUV;
            const metrics = plan.metrics!;
            sourceRectForInk = tf?.rectPt ?? { x: 0, y: 0, width: origW, height: origH };

            if (plan.embed) {
              pdfW = metrics.expandedWidthPt;
              pdfH = metrics.expandedHeightPt;
              pdfPage = outDoc.addPage([pdfW, pdfH]);
              const worldPerPt = pr.width / Math.max(1, origW);
              drawWhiteboardPaperVector(pdfPage, page, pdfW, pdfH, 1 / worldPerPt);
              const embedded = batch.embedded.get(srcIdx)!;
              // The original page stays anchored at its pre-expansion world
              // position; expansion lives in the surrounding margin so ink and
              // page never shift when the extension changes.
              pdfPage.drawPage(embedded, {
                x: metrics.origOffsetXPt,
                y: pdfH - metrics.origOffsetYPt - origH,
                width: origW,
                height: origH,
              });
              targetRectPt = {
                x: metrics.origOffsetXPt,
                y: metrics.origOffsetYPt,
                width: origW,
                height: origH,
              };
            } else {
              const copiedPage = batch.copied.get(srcIdx)!;
              outDoc.addPage(copiedPage);
              pdfPage = copiedPage;
            }

            if (
              annPdfDoc &&
              tf?.lockedAnnotationPdfPageIndex !== undefined &&
              lockedBoundsUV
            ) {
              try {
                const embeddedAnn =
                  embeddedAnnByIdx.get(tf.lockedAnnotationPdfPageIndex) ??
                  (await outDoc.embedPdf(annPdfDoc, [tf.lockedAnnotationPdfPageIndex]))[0];
                const b = lockedBoundsUV;
                pdfPage.drawPage(embeddedAnn, {
                  x: targetRectPt.x + b.uMin * targetRectPt.width,
                  y: pdfH - (targetRectPt.y + b.vMax * targetRectPt.height),
                  width: Math.max(1, (b.uMax - b.uMin) * targetRectPt.width),
                  height: Math.max(1, (b.vMax - b.vMin) * targetRectPt.height),
                });
              } catch {
                // ignore malformed vector annotation page
              }
            } else if (tf?.lockedAnnotationBlobId && lockedBoundsUV) {
              const diffBlob = await loadBlobRecord(tf.lockedAnnotationBlobId);
              if (diffBlob) {
                try {
                  const pngImg = await outDoc.embedPng(diffBlob.bytes);
                  const b = lockedBoundsUV;
                  pdfPage.drawImage(pngImg, {
                    x: targetRectPt.x + b.uMin * targetRectPt.width,
                    y: pdfH - (targetRectPt.y + b.vMax * targetRectPt.height),
                    width: Math.max(1, (b.uMax - b.uMin) * targetRectPt.width),
                    height: Math.max(1, (b.vMax - b.vMin) * targetRectPt.height),
                  });
                } catch {
                  // ignore corrupt diff png
                }
              }
            }

            const worldPerPt = pr.width / Math.max(1, origW);
            const tileW = Math.round(pdfW * worldPerPt);
            const tileH = Math.round(pdfH * worldPerPt);
            const tileY = curY - metrics.origOffsetYPt * worldPerPt;
            rect = {
              printoutId: pr.id,
              pageIndex: localIdx,
              x: drawX - metrics.origOffsetXPt * worldPerPt,
              y: tileY,
              width: tileW,
              height: tileH,
              contentX: drawX,
              contentY: curY,
              contentWidth: Math.round(origW * worldPerPt),
              contentHeight: Math.round(origH * worldPerPt),
              rawWidthPt: origW,
              rawHeightPt: origH,
              rectPt: tf?.rectPt,
              isOriginalBase: true,
            };
            curY = tileY + tileH + 36;
          } else {
            const sourceRect = tf?.rectPt ?? { x: 0, y: 0, width: origW, height: origH };
            const extensionPt = Math.max(0, pr.annotationExtensionPt ?? 0);
            const targetLogicalW = origW >= origH ? 960 : 794;
            const logicalH = Math.round(origH * (targetLogicalW / Math.max(1, origW)));
            const worldW = pr.width;
            const worldH = Math.round(logicalH * (pr.width / targetLogicalW));
            const wPerPtX = worldW / Math.max(1, origW);
            const wPerPtY = worldH / Math.max(1, origH);
            const extX = extensionPt * wPerPtX;
            const extY = extensionPt * wPerPtY;
            const tileX = drawX - extX;
            const tileY = curY - extY;
            const tileW = worldW + extX * 2;
            const tileH = worldH + extY * 2;

            if (plan.embed) {
              pdfW = origW + extensionPt * 2;
              pdfH = origH + extensionPt * 2;
              pdfPage = outDoc.addPage([pdfW, pdfH]);
              drawWhiteboardPaperVector(pdfPage, page, pdfW, pdfH, 1 / wPerPtX);
              const embedded = batch.embedded.get(srcIdx)!;
              pdfPage.drawPage(embedded, {
                x: extensionPt,
                y: pdfH - extensionPt - origH,
                width: origW,
                height: origH,
              });
              targetRectPt = {
                x: extensionPt,
                y: extensionPt,
                width: origW,
                height: origH,
              };
              sourceRectForInk = sourceRect;
            } else {
              const copiedPage = batch.copied.get(srcIdx)!;
              outDoc.addPage(copiedPage);
              pdfPage = copiedPage;
              targetRectPt = sourceRect;
            }

            rect = {
              printoutId: pr.id,
              pageIndex: localIdx,
              x: tileX,
              y: tileY,
              width: tileW,
              height: tileH,
              contentX: drawX + sourceRect.x * wPerPtX,
              contentY: curY + sourceRect.y * wPerPtY,
              contentWidth: sourceRect.width * wPerPtX,
              contentHeight: sourceRect.height * wPerPtY,
              rawWidthPt: tf?.originalPageSizePt.width ?? sourceRect.width,
              rawHeightPt: tf?.originalPageSizePt.height ?? sourceRect.height,
            };
            curY = tileY + tileH + 36;
          }

          const refInfo: PdfExportedPageRef = {
            pdfPage,
            pdfW,
            pdfH,
            targetRectPt,
            sourceRectPt: sourceRectForInk,
            originalWidthPt: tf?.originalPageSizePt.width ?? targetRectPt.width,
            notePageId: page.id,
            printoutId: pr.id,
            localPageIndex: localIdx,
          };

          exportedRefsForPage.push(refInfo);
          placedRectsForPage.push({ rect, refInfo });
        }
        runningY = curY + 24;
      } catch (err) {
        console.warn('[Slopnotes] PDF export printout error:', err);
      }
    }

    const allRects = placedRectsForPage.map((p) => p.rect);
    const mappedStrokeIds = new Set<string>();
    const mappedTextIds = new Set<string>();
    const mappedShapeIds = new Set<string>();
    const mappedAccIds = new Set<string>();

    // 2. Draw vector ink, text, shapes & accounting tables onto each PDF page (using targetRectPt)
    for (const { rect, refInfo } of placedRectsForPage) {
      const { pdfPage, pdfH, targetRectPt, sourceRectPt, originalWidthPt } = refInfo;
      const strokeSourceRect = sourceRectPt ?? targetRectPt;
      const content = getContentRect(rect);
      const scaleX = targetRectPt.width / Math.max(1, content.width);
      const scaleY = targetRectPt.height / Math.max(1, content.height);
      const mapX = (wx: number) => targetRectPt.x + (wx - content.x) * scaleX;
      const mapY = (wy: number) => pdfH - (targetRectPt.y + (wy - content.y) * scaleY);

      const drawStrokePass = (isHighlighter: boolean) => {
        for (const s of page.strokes) {
          if ((s.tool === 'highlighter') !== isHighlighter) continue;

          if (s.coordSpace === 'normalized-page' && s.normalizedPoints?.length) {
            const matchesPrintout = !s.printoutId || s.printoutId === rect.printoutId;
            const matchesPage = (s.printoutPageIndex ?? 0) === rect.pageIndex;
            if (!matchesPrintout || !matchesPage) continue;

            mappedStrokeIds.add(s.id);
            const pts = s.normalizedPoints.map((np) => ({
              x: targetRectPt.x + strokeSourceRect.x + np.nx * strokeSourceRect.width,
              y: pdfH - (targetRectPt.y + strokeSourceRect.y + np.ny * strokeSourceRect.height),
            }));
            const widthPt = s.widthPt
              ? s.widthPt * (targetRectPt.width / Math.max(1, originalWidthPt))
              : s.size * scaleX;
            const opacity = isHighlighter ? 0.45 : s.opacity;
            drawPdfStrokeVector(pdfPage, pts, s.color, widthPt, opacity);
          } else if (strokeOverlapsRect(s, rect)) {
            mappedStrokeIds.add(s.id);
            const pts = s.points.map((pt) => ({
              x: mapX(pt.x),
              y: mapY(pt.y),
            }));
            const widthPt = s.size * scaleX;
            const opacity = isHighlighter ? 0.45 : s.opacity;
            drawPdfStrokeVector(pdfPage, pts, s.color, widthPt, opacity);
          }
        }
      };

      drawStrokePass(true);
      drawStrokePass(false);

      for (const sh of page.shapes ?? []) {
        if (pointInRect(sh.x + sh.width / 2, sh.y + sh.height / 2, rect)) {
          mappedShapeIds.add(sh.id);
          drawPdfVectorShape(pdfPage, sh, mapX, mapY, scaleX, scaleY);
        }
      }

      for (const acc of page.accountingShapes ?? []) {
        if (pointInRect(acc.x + acc.width / 2, acc.y + 40, rect)) {
          mappedAccIds.add(acc.id);
          drawPdfAccountingShape(pdfPage, acc, fontRegular, fontBold, fontMono, mapX, mapY, scaleX, scaleY);
        }
      }

      for (const tb of page.textBoxes) {
        if (pointInRect(tb.x + 10, tb.y + 10, rect)) {
          mappedTextIds.add(tb.id);
          const font = tb.bold ? fontBold : tb.italic ? fontItalic : fontRegular;
          const fontSize = Math.max(6, tb.fontSize * scaleY);
          const textColor = parseHexColor(tb.color || '#141413');
          let ty = tb.y + 4;
          for (const line of tb.text.split('\n')) {
            const safe = sanitizePdfText(line);
            if (safe) {
              pdfPage.drawText(safe, {
                x: mapX(tb.x + 6),
                y: mapY(ty + tb.fontSize),
                size: fontSize,
                font,
                color: textColor,
              });
            }
            ty += tb.fontSize * 1.35;
          }
        }
      }
    }

    // 3. Pure whiteboard page OR overflow unmapped annotations -> clean vector PDF page (NO bitmap flattening!)
    const unmappedStrokes = page.strokes.filter((s) => !mappedStrokeIds.has(s.id));
    const unmappedTexts = page.textBoxes.filter((tb) => !mappedTextIds.has(tb.id));
    const unmappedShapes = (page.shapes ?? []).filter((sh) => !mappedShapeIds.has(sh.id));
    const unmappedAccs = (page.accountingShapes ?? []).filter((acc) => !mappedAccIds.has(acc.id));

    const needsVectorPage =
      exportedRefsForPage.length === 0 ||
      unmappedStrokes.length > 0 ||
      unmappedTexts.length > 0 ||
      unmappedShapes.length > 0 ||
      unmappedAccs.length > 0;

    if (needsVectorPage) {
      const bounds = computePageBounds(page);
      const PT_SCALE = 0.75;
      const pdfW = Math.round(bounds.width * PT_SCALE);
      const pdfH = Math.round(bounds.height * PT_SCALE);
      const vecPage = outDoc.addPage([pdfW, pdfH]);
      const mapX = (wx: number) => wx * PT_SCALE;
      const mapY = (wy: number) => pdfH - wy * PT_SCALE;

      drawWhiteboardPaperVector(vecPage, page, pdfW, pdfH, PT_SCALE);

      // Embed raster images on whiteboard if any
      for (const imgItem of page.images) {
        const blob = await loadBlobRecord(imgItem.blobId);
        if (!blob) continue;
        try {
          const embedded =
            blob.mimeType === 'image/png'
              ? await outDoc.embedPng(blob.bytes)
              : blob.mimeType === 'image/jpeg' || blob.mimeType === 'image/jpg'
                ? await outDoc.embedJpg(blob.bytes)
                : null;
          if (embedded) {
            vecPage.drawImage(embedded, {
              x: mapX(imgItem.x),
              y: mapY(imgItem.y + imgItem.height),
              width: imgItem.width * PT_SCALE,
              height: imgItem.height * PT_SCALE,
            });
          }
        } catch {
          // skip non-PNG/JPG
        }
      }

      const resolvedUnmapped = unmappedStrokes.map((s) => resolveStrokeToPageRect(s, allRects));
      for (const isHl of [true, false]) {
        for (const s of resolvedUnmapped) {
          if ((s.tool === 'highlighter') !== isHl) continue;
          const pts = s.points.map((pt) => ({ x: mapX(pt.x), y: mapY(pt.y) }));
          drawPdfStrokeVector(vecPage, pts, s.color, s.size * PT_SCALE, isHl ? 0.45 : s.opacity);
        }
      }

      for (const sh of unmappedShapes) {
        drawPdfVectorShape(vecPage, sh, mapX, mapY, PT_SCALE, PT_SCALE);
      }
      for (const acc of unmappedAccs) {
        drawPdfAccountingShape(vecPage, acc, fontRegular, fontBold, fontMono, mapX, mapY, PT_SCALE, PT_SCALE);
      }
      for (const tb of unmappedTexts) {
        const font = tb.bold ? fontBold : tb.italic ? fontItalic : fontRegular;
        const fontSize = Math.max(6, tb.fontSize * PT_SCALE);
        const textColor = parseHexColor(tb.color || '#141413');
        let ty = tb.y + 4;
        for (const line of tb.text.split('\n')) {
          const safe = sanitizePdfText(line);
          if (safe) {
            vecPage.drawText(safe, {
              x: mapX(tb.x + 6),
              y: mapY(ty + tb.fontSize),
              size: fontSize,
              font,
              color: textColor,
            });
          }
          ty += tb.fontSize * 1.35;
        }
      }

      exportedRefsForPage.push({
        pdfPage: vecPage,
        pdfW,
        pdfH,
        targetRectPt: { x: 0, y: 0, width: pdfW, height: pdfH },
        originalWidthPt: pdfW,
        notePageId: page.id,
        localPageIndex: exportedRefsForPage.length,
      });
    }

    // 4. Collect outline bookmarks for this NotePage
    const pageOutlines: OutlineEntry[] = page.outline ?? [];
    if (pageOutlines.length > 0 && exportedRefsForPage.length > 0) {
      for (const entry of pageOutlines) {
        const targetRef =
          exportedRefsForPage.find(
            (r) =>
              (!entry.printoutId || r.printoutId === entry.printoutId) &&
              r.localPageIndex === Math.max(0, entry.pageNumber - 1),
          ) ??
          exportedRefsForPage[Math.min(exportedRefsForPage.length - 1, Math.max(0, entry.pageNumber - 1))] ??
          exportedRefsForPage[0];

        const matchingPlacement = placedRectsForPage.find((p) => p.refInfo === targetRef);
        const destY = outlineDestY(entry, targetRef, matchingPlacement?.rect);

        outlineBookmarkEntries.push({
          title: entry.title,
          level: entry.level,
          pageRef: targetRef.pdfPage.ref,
          destY,
        });
      }
    } else if (exportedRefsForPage.length > 0) {
      outlineBookmarkEntries.push({
        title: page.title || 'Untitled Page',
        level: 1,
        pageRef: exportedRefsForPage[0].pdfPage.ref,
        destY: exportedRefsForPage[0].pdfH,
      });
    }
  }

  writePdfOutlinesCatalog(outDoc, outlineBookmarkEntries);
  return outDoc.save();
}

// ---------- 300-DPI PNG Export + pHYs Chunk Patching ----------

let crcTable: Uint32Array | null = null;
function getCrcTable(): Uint32Array {
  if (crcTable) return crcTable;
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  crcTable = table;
  return table;
}

function crc32(bytes: Uint8Array): number {
  const table = getCrcTable();
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = table[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function writeUint32BE(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = (val >>> 24) & 0xff;
  buf[offset + 1] = (val >>> 16) & 0xff;
  buf[offset + 2] = (val >>> 8) & 0xff;
  buf[offset + 3] = val & 0xff;
}

function readUint32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] << 24) |
      (buf[offset + 1] << 16) |
      (buf[offset + 2] << 8) |
      buf[offset + 3]) >>>
    0
  );
}

/**
 * Inserts or replaces a PNG `pHYs` chunk right after `IHDR` with pixels-per-meter
 * matching the requested DPI (300 DPI = 11811 px/m) and a valid IEEE CRC32 checksum.
 */
export function patchPngDpiMetadata(pngBytes: Uint8Array, dpi = 300): Uint8Array {
  // Verify PNG signature
  if (
    pngBytes.length < 33 ||
    pngBytes[0] !== 137 ||
    pngBytes[1] !== 80 ||
    pngBytes[2] !== 78 ||
    pngBytes[3] !== 71
  ) {
    return pngBytes;
  }

  const ppm = Math.round(dpi / 0.0254); // 300 DPI -> 11811 px/m
  const physChunk = new Uint8Array(4 + 4 + 9 + 4);
  writeUint32BE(physChunk, 0, 9);
  physChunk[4] = 0x70; // p
  physChunk[5] = 0x48; // H
  physChunk[6] = 0x59; // Y
  physChunk[7] = 0x73; // s
  writeUint32BE(physChunk, 8, ppm);
  writeUint32BE(physChunk, 12, ppm);
  physChunk[16] = 1; // unit = meter
  const crc = crc32(physChunk.subarray(4, 17));
  writeUint32BE(physChunk, 17, crc);

  // Strip any existing pHYs chunks and insert the new pHYs chunk right after IHDR
  const chunks: Uint8Array[] = [pngBytes.subarray(0, 8)];
  let pos = 8;
  let inserted = false;

  while (pos + 12 <= pngBytes.length) {
    const len = readUint32BE(pngBytes, pos);
    const totalLen = 12 + len;
    if (pos + totalLen > pngBytes.length) {
      chunks.push(pngBytes.subarray(pos));
      break;
    }
    const type = String.fromCharCode(
      pngBytes[pos + 4],
      pngBytes[pos + 5],
      pngBytes[pos + 6],
      pngBytes[pos + 7],
    );
    if (type !== 'pHYs') {
      chunks.push(pngBytes.subarray(pos, pos + totalLen));
      if (type === 'IHDR' && !inserted) {
        chunks.push(physChunk);
        inserted = true;
      }
    }
    pos += totalLen;
  }

  if (!inserted) {
    chunks.splice(1, 0, physChunk);
  }

  const totalSize = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(totalSize);
  let writeOffset = 0;
  for (const c of chunks) {
    out.set(c, writeOffset);
    writeOffset += c.length;
  }
  return out;
}

export async function exportPageTo300DpiPngBlob(page: NotePage): Promise<Blob> {
  const canvas = await renderNotePageToCompositeCanvas(page, 300 / 96);
  const rawBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Failed to encode canvas to PNG'));
    }, 'image/png');
  });
  const buf = new Uint8Array(await rawBlob.arrayBuffer());
  const patched = patchPngDpiMetadata(buf, 300);
  const copy = new Uint8Array(patched.byteLength);
  copy.set(patched);
  return new Blob([copy.buffer], { type: 'image/png' });
}

export function exportPageToSvgString(page: NotePage): string {
  const bounds = computePageBounds(page);

  const estimatedRects: PlacedPageRect[] = [];
  let runY = 0;
  for (const pr of page.printouts) {
    const estY = Math.max(pr.y, runY) + (pr.offsetY ?? 0);
    const estH = Math.round(pr.width * 1.35);
    estimatedRects.push({
      printoutId: pr.id,
      pageIndex: 0,
      x: pr.x + (pr.offsetX ?? 0),
      y: estY,
      width: pr.width,
      height: estH,
    });
    runY = estY + estH + 36;
  }

  const paths = page.strokes.map((rawStroke) => {
    const s = resolveStrokeToPageRect(rawStroke, estimatedRects);
    if (s.points.length === 0) return '';
    const d = s.points
      .map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
      .join(' ');
    const opacity = s.tool === 'highlighter' ? 0.52 : s.opacity;
    return `<path d="${d}" fill="none" stroke="${escapeXml(s.color)}" stroke-width="${s.size}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}" />`;
  });

  const shapeSvg = (page.shapes ?? []).map((sh) => {
    const stroke = escapeXml(sh.strokeColor || '#141413');
    const fill = sh.fillColor ? escapeXml(sh.fillColor) : 'none';
    const sw = Math.max(1, sh.strokeWidth || 2);
    const rot = sh.rotationDeg
      ? ` transform="rotate(${sh.rotationDeg} ${sh.x + sh.width / 2} ${sh.y + sh.height / 2})"`
      : '';
    if (sh.kind === 'ellipse') {
      return `<ellipse cx="${sh.x + sh.width / 2}" cy="${sh.y + sh.height / 2}" rx="${sh.width / 2}" ry="${sh.height / 2}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${rot} />`;
    }
    if (sh.kind === 'triangle') {
      const pts = `${sh.x + sh.width / 2},${sh.y} ${sh.x + sh.width},${sh.y + sh.height} ${sh.x},${sh.y + sh.height}`;
      return `<polygon points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${rot} />`;
    }
    if (sh.kind === 'diamond') {
      const pts = `${sh.x + sh.width / 2},${sh.y} ${sh.x + sh.width},${sh.y + sh.height / 2} ${sh.x + sh.width / 2},${sh.y + sh.height} ${sh.x},${sh.y + sh.height / 2}`;
      return `<polygon points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${rot} />`;
    }
    if (sh.kind === 'line' || sh.kind === 'arrow') {
      return `<line x1="${sh.x}" y1="${sh.y + sh.height}" x2="${sh.x + sh.width}" y2="${sh.y}" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round"${rot} />`;
    }
    const rx = sh.kind === 'rounded-rect' ? 10 : 0;
    return `<rect x="${sh.x}" y="${sh.y}" width="${sh.width}" height="${sh.height}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${rot} />`;
  });

  const accSvg = (page.accountingShapes ?? []).map((item) => {
    const parts: string[] = [];
    let cy = item.y;
    const currency = escapeXml(item.currencySymbol ?? '£');
    if (item.showTitle) {
      if (item.kind === 't-account' && item.titleInputMode === 'stylus-blank') {
        cy += 34;
      } else {
        const tx = item.kind === 't-account' ? item.x + item.width / 2 : item.x + 8;
        const anchor = item.kind === 't-account' ? 'middle' : 'start';
        parts.push(`<text x="${tx}" y="${cy + 18}" text-anchor="${anchor}" font-size="14" font-weight="700" fill="#141413">${escapeXml(item.title)}</text>`);
        cy += 28;
      }
    }
    if (item.kind === 't-account') {
      const halfW = item.width / 2;
      const midX = item.x + halfW;
      const drRows = item.debitRows ?? [];
      const crRows = item.creditRows ?? [];
      const totals = computeTAccountTotals(item);
      const hasBal = (item.showBalanceLines ?? true) && totals.balanceAmount > 0;
      const totalRows = Math.max(drRows.length, crRows.length, 1) + (hasBal ? 1 : 0);
      const rowH = 26;
      const bodyTop = cy + 24;
      const bodyH = totalRows * rowH;
      parts.push(`<line x1="${item.x}" y1="${bodyTop}" x2="${item.x + item.width}" y2="${bodyTop}" stroke="#141413" stroke-width="1.5" />`);
      parts.push(`<line x1="${midX}" y1="${cy}" x2="${midX}" y2="${bodyTop + bodyH + 28}" stroke="#141413" stroke-width="1.5" />`);
      for (let i = 0; i < totalRows; i++) {
        const ry = bodyTop + i * rowH;
        const dr = drRows[i];
        const cr = crRows[i];
        if (dr?.details) parts.push(`<text x="${item.x + 8}" y="${ry + 17}" font-size="11.5" fill="#141413">${escapeXml(dr.details)}</text>`);
        if (dr?.amount) parts.push(`<text x="${midX - 8}" y="${ry + 17}" text-anchor="end" font-size="11.5" font-family="monospace" fill="#141413">${escapeXml(dr.amount)}</text>`);
        if (cr?.details) parts.push(`<text x="${midX + 8}" y="${ry + 17}" font-size="11.5" fill="#141413">${escapeXml(cr.details)}</text>`);
        if (cr?.amount) parts.push(`<text x="${item.x + item.width - 8}" y="${ry + 17}" text-anchor="end" font-size="11.5" font-family="monospace" fill="#141413">${escapeXml(cr.amount)}</text>`);
      }
      if (item.showTotals ?? true) {
        const totY = bodyTop + bodyH;
        const totStr = `${currency}${escapeXml(formatAccountingAmount(totals.balancedTotal))}`;
        parts.push(`<line x1="${item.x}" y1="${totY}" x2="${item.x + item.width}" y2="${totY}" stroke="#141413" stroke-width="1.2" />`);
        parts.push(`<text x="${midX - 8}" y="${totY + 17}" text-anchor="end" font-size="12" font-weight="700" font-family="monospace" fill="#141413">${totStr}</text>`);
        parts.push(`<text x="${item.x + item.width - 8}" y="${totY + 17}" text-anchor="end" font-size="12" font-weight="700" font-family="monospace" fill="#141413">${totStr}</text>`);
        parts.push(`<line x1="${item.x}" y1="${totY + 24}" x2="${item.x + item.width}" y2="${totY + 24}" stroke="#141413" stroke-width="1" />`);
        parts.push(`<line x1="${item.x}" y1="${totY + 27}" x2="${item.x + item.width}" y2="${totY + 27}" stroke="#141413" stroke-width="1" />`);
      }
    } else {
      const rows = computeStatementRows(item);
      const rowH = 26;
      cy += 22;
      for (const row of rows) {
        parts.push(`<text x="${item.x + (row.indent ? 20 : 8)}" y="${cy + 17}" font-size="12" font-weight="${row.isHeader || row.isSubtotal || row.isTotal ? '700' : '400'}" fill="#141413">${escapeXml(row.label)}</text>`);
        if (row.amount) {
          parts.push(`<text x="${item.x + item.width - 10}" y="${cy + 17}" text-anchor="end" font-size="12" font-family="monospace" font-weight="${row.isSubtotal || row.isTotal ? '700' : '400'}" fill="#141413">${escapeXml(row.amount)}</text>`);
        }
        if (row.isTotal) {
          parts.push(`<line x1="${item.x + item.width * 0.65}" y1="${cy + rowH - 3}" x2="${item.x + item.width}" y2="${cy + rowH - 3}" stroke="#141413" stroke-width="1" />`);
          parts.push(`<line x1="${item.x + item.width * 0.65}" y1="${cy + rowH}" x2="${item.x + item.width}" y2="${cy + rowH}" stroke="#141413" stroke-width="1" />`);
        }
        cy += rowH;
      }
    }
    return `<g>${parts.join('\n')}</g>`;
  });

  const texts = page.textBoxes.map(
    (tb) =>
      `<text x="${tb.x}" y="${tb.y + tb.fontSize}" font-size="${tb.fontSize}" fill="${escapeXml(tb.color || '#000000')}">${escapeXml(tb.text)}</text>`,
  );

  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${bounds.width} ${bounds.height}" width="${bounds.width}" height="${bounds.height}">\n<rect width="100%" height="100%" fill="#fcfbfa"/>\n${paths.join('\n')}\n${shapeSvg.join('\n')}\n${accSvg.join('\n')}\n${texts.join('\n')}\n</svg>`;
}

export function triggerFileDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // iOS Safari/PWA shows a download confirmation (or opens a viewer) and only reads the blob
  // URL after the user answers; revoking after 2 s raced that sheet. 60 s is ample.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Re-export helper for consumers needing to normalize before export
export { attachNormalizedCoordinates };
