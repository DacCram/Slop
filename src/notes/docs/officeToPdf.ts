import JSZip from 'jszip';
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import { getNotesApiEndpoint } from '../sync/endpoint';
import {
  parsePptxPackage,
  type PptxBorderSide,
  type PptxTableCell,
  type PptxTableCellParagraph,
  type PptxTableElement,
} from './pptxDocument';

function sanitizeWinAnsi(text: string): string {
  return text
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]/g, '');
}

async function embedAnyImage(
  pdfDoc: PDFDocument,
  bytes: Uint8Array,
  mime: string,
): Promise<PDFImage | null> {
  try {
    if (mime === 'image/png') return await pdfDoc.embedPng(bytes);
    if (mime === 'image/jpeg' || mime === 'image/jpg') return await pdfDoc.embedJpg(bytes);
  } catch {
    // Fall through to canvas rasterization
  }
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return null;
  }
  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: mime || 'image/png' });
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
      });
      const w = Math.max(1, img.naturalWidth || img.width);
      const h = Math.max(1, img.naturalHeight || img.height);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, w, h);
      const pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!pngBlob) return null;
      return await pdfDoc.embedPng(new Uint8Array(await pngBlob.arrayBuffer()));
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

interface StyledRunInput {
  text: string;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  color: string;
  highlight?: string;
  underline?: boolean;
}

interface WrappedSegment {
  text: string;
  font: PDFFont;
  fontSize: number;
  italic: boolean;
  color: ReturnType<typeof rgb>;
  colorKey: string;
  highlightRgb?: ReturnType<typeof rgb>;
  highlightHex?: string;
  underline?: boolean;
  width: number;
}

interface WrappedRunLine {
  segments: WrappedSegment[];
  totalWidth: number;
  maxFontSize: number;
}

function measureSafe(font: PDFFont, text: string, size: number): number {
  try {
    return font.widthOfTextAtSize(text, size);
  } catch {
    return text.length * size * 0.52;
  }
}

function nextSegmentXAdvance(seg: WrappedSegment, next?: WrappedSegment): number {
  if (!next) return seg.width;
  const endsWithSpace = /\s$/.test(seg.text);
  const trimmed = seg.text.trimEnd();
  const trimmedW = trimmed ? measureSafe(seg.font, trimmed, seg.fontSize) : 0;
  const trailSpaceW = endsWithSpace ? measureSafe(seg.font, ' ', seg.fontSize) : 0;
  // PDF viewers substitute Arial/Liberation Sans for StandardFonts.Helvetica (~2.5% wider).
  // Ensuring a 2.5% metric cushion + italic slant clearance prevents adjacent run collisions.
  const viewerWidth = trimmedW * 1.025 + trailSpaceW;
  const nextStartsPunct = /^[,.;:!?)'"”’\]]/.test(next.text);
  const italicPad = !endsWithSpace && nextStartsPunct && seg.italic ? seg.fontSize * 0.09 : 0;
  return Math.max(seg.width, viewerWidth) + italicPad;
}

function wrapStyledRunsForPdf(
  runs: StyledRunInput[],
  pickFont: (bold: boolean, italic: boolean) => PDFFont,
  maxWidth: number,
): WrappedRunLine[] {
  interface RunToken {
    text: string;
    isSpace: boolean;
    font: PDFFont;
    fontSize: number;
    italic: boolean;
    color: ReturnType<typeof rgb>;
    colorKey: string;
    highlightRgb?: ReturnType<typeof rgb>;
    highlightHex?: string;
    underline: boolean;
    width: number;
  }
  const tokens: RunToken[] = [];

  for (const run of runs) {
    const clean = sanitizeWinAnsi(run.text);
    if (!clean) continue;
    const font = pickFont(run.bold, run.italic);
    const color = parseHexToRgb(run.color);
    const parts = clean.split(/(\s+)/);
    for (const part of parts) {
      if (!part) continue;
      tokens.push({
        text: part,
        isSpace: /^\s+$/.test(part),
        font,
        fontSize: run.fontSize,
        italic: run.italic,
        color,
        colorKey: run.color,
        highlightRgb: run.highlight ? parseHexToRgb(run.highlight) : undefined,
        highlightHex: run.highlight,
        underline: Boolean(run.underline),
        width: measureSafe(font, part, run.fontSize),
      });
    }
  }

  // Group adjacent non-whitespace tokens into indivisible word clusters so punctuation
  // or closing quotes across styled runs (e.g. “PEEL” or Dickman.) never orphan on a new line.
  const units: Array<{ isSpace: boolean; tokens: RunToken[]; width: number }> = [];
  for (const tok of tokens) {
    if (tok.isSpace) {
      units.push({ isSpace: true, tokens: [tok], width: tok.width });
    } else {
      const prevUnit = units[units.length - 1];
      if (prevUnit && !prevUnit.isSpace) {
        prevUnit.tokens.push(tok);
        prevUnit.width += tok.width;
      } else {
        units.push({ isSpace: false, tokens: [tok], width: tok.width });
      }
    }
  }

  const lines: WrappedRunLine[] = [];
  let curSegs: WrappedSegment[] = [];
  let curW = 0;
  let curMaxSize = runs[0]?.fontSize ?? 10.5;

  const pushTok = (tok: RunToken) => {
    const prev = curSegs[curSegs.length - 1];
    if (
      prev &&
      prev.font === tok.font &&
      prev.fontSize === tok.fontSize &&
      prev.colorKey === tok.colorKey &&
      prev.highlightHex === tok.highlightHex &&
      Boolean(prev.underline) === tok.underline
    ) {
      prev.text += tok.text;
      prev.width = measureSafe(prev.font, prev.text, prev.fontSize);
    } else {
      curSegs.push({
        text: tok.text,
        font: tok.font,
        fontSize: tok.fontSize,
        italic: tok.italic,
        color: tok.color,
        colorKey: tok.colorKey,
        highlightRgb: tok.highlightRgb,
        highlightHex: tok.highlightHex,
        underline: tok.underline,
        width: tok.width,
      });
    }
    if (tok.fontSize > curMaxSize) curMaxSize = tok.fontSize;
  };

  const recomputeCurW = () => {
    curW = curSegs.reduce((sum, s) => sum + s.width, 0);
  };

  const flushLine = () => {
    while (curSegs.length > 0 && curSegs[curSegs.length - 1].text.trim() === '') {
      curSegs.pop();
    }
    // Trim trailing spaces inside the last segment if any
    if (curSegs.length > 0) {
      const last = curSegs[curSegs.length - 1];
      const trimmed = last.text.replace(/\s+$/, '');
      if (trimmed !== last.text) {
        last.text = trimmed;
        last.width = measureSafe(last.font, last.text, last.fontSize);
      }
      recomputeCurW();
      if (curSegs.some((s) => s.text.length > 0)) {
        lines.push({ segments: curSegs, totalWidth: curW, maxFontSize: curMaxSize });
      }
    }
    curSegs = [];
    curW = 0;
    curMaxSize = runs[0]?.fontSize ?? 10.5;
  };

  for (const unit of units) {
    if (curSegs.length === 0 && unit.isSpace) continue;
    if (!unit.isSpace && curSegs.length > 0 && curW + unit.width > maxWidth) {
      flushLine();
    }
    for (const tok of unit.tokens) {
      pushTok(tok);
    }
    recomputeCurW();
  }
  flushLine();

  return lines;
}

function parseHexToRgb(hex: string | undefined, fallback = { r: 0.11, g: 0.12, b: 0.14 }) {
  if (!hex) return rgb(fallback.r, fallback.g, fallback.b);
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return rgb(fallback.r, fallback.g, fallback.b);
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return rgb(r, g, b);
}

function wrapTextForPdf(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const safe = sanitizeWinAnsi(text);
  if (!safe) return [''];
  const words = safe.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    let w = 0;
    try {
      w = font.widthOfTextAtSize(candidate, fontSize);
    } catch {
      w = candidate.length * fontSize * 0.52;
    }
    if (w > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

function pdfTextFits(font: PDFFont, value: string, fontSize: number, maxWidth: number): boolean {
  try {
    return font.widthOfTextAtSize(value, fontSize) <= maxWidth;
  } catch {
    return value.length * fontSize * 0.52 <= maxWidth;
  }
}

function wrapCellTextForPdf(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const safe = sanitizeWinAnsi(text);
  if (!safe) return [];
  const fits = (value: string) => pdfTextFits(font, value, fontSize, maxWidth);
  const lines: string[] = [];
  let current = '';
  const flush = () => {
    if (current) lines.push(current);
    current = '';
  };
  for (const word of safe.split(/\s+/)) {
    if (!word) continue;
    const candidate = current ? `${current} ${word}` : word;
    if (fits(candidate)) {
      current = candidate;
      continue;
    }
    flush();
    if (fits(word)) {
      current = word;
      continue;
    }
    let chunk = '';
    for (const char of word) {
      if (fits(chunk + char)) {
        chunk += char;
      } else {
        if (chunk) lines.push(chunk);
        chunk = char;
      }
    }
    current = chunk;
  }
  flush();
  return lines;
}

async function tryServerConvert(
  file: { name: string; bytes: ArrayBuffer },
  authToken?: string | null,
): Promise<Uint8Array | null> {
  if (
    !authToken ||
    typeof window === 'undefined' ||
    typeof fetch !== 'function' ||
    !window.location?.protocol?.startsWith('http')
  ) {
    return null;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  try {
    const form = new FormData();
    // The converter proxy forwards this field to LibreOffice, which expects `files`.
    form.append('files', new Blob([file.bytes]), file.name);
    const res = await fetch(getNotesApiEndpoint('/api/convert'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: form,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') ?? '';
    const buf = new Uint8Array(await res.arrayBuffer());
    if (
      buf.length >= 5 &&
      buf[0] === 0x25 &&
      buf[1] === 0x50 &&
      buf[2] === 0x44 &&
      buf[3] === 0x46 &&
      (ct.includes('pdf') || ct === '' || ct.includes('octet-stream'))
    ) {
      return buf;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * PowerPoint bullets set in Symbol/Wingdings are stored as private-use code
 * points (U+F0xx) that the standard PDF fonts cannot encode, so sanitising
 * them used to leave an empty bullet. Render those as a plain bullet instead.
 */
export function normalizePptxBulletGlyph(prefix: string | undefined): string {
  const raw = (prefix ?? '•').trim();
  const mapped = raw.replace(/[-]/g, '•');
  return sanitizeWinAnsi(mapped).trim() || '•';
}

interface PdfTableCellLine {
  text: string;
  bullet?: string;
  indentPt: number;
}

interface PdfTableCellLayout {
  colX: number;
  colW: number;
  rowSpan: number;
  font: PDFFont;
  cSize: number;
  lines: PdfTableCellLine[];
  cell: PptxTableCell;
}

/**
 * Lays out one PPTX table cell paragraph by paragraph. Each source paragraph
 * starts on its own line and bulleted paragraphs keep their bullet with a
 * hanging indent, so cell lists are not flattened into one run of text.
 */
function layoutPptxCellLines(
  cell: PptxTableCell,
  font: PDFFont,
  cSize: number,
  maxWidth: number,
): PdfTableCellLine[] {
  const paragraphs: PptxTableCellParagraph[] =
    cell.paragraphs && cell.paragraphs.length > 0
      ? cell.paragraphs
      : cell.text
          .split(/\r?\n/)
          .filter((t) => t.trim())
          .map((t) => ({ text: t, bullet: false, level: 0 }));
  const lines: PdfTableCellLine[] = [];
  for (const para of paragraphs) {
    const text = sanitizeWinAnsi(para.text).trim();
    if (!text) continue;
    const levelIndent = Math.max(0, para.level) * cSize * 0.9;
    const bullet = para.bullet ? normalizePptxBulletGlyph(para.bulletPrefix) : undefined;
    const bulletW = bullet ? measureTextSafe(font, `${bullet} `, cSize) : 0;
    const indentPt = levelIndent + bulletW;
    const wrapped = wrapTextForPdf(text, font, cSize, Math.max(8, maxWidth - indentPt));
    wrapped.forEach((line, li) => {
      if (!line) return;
      lines.push({ text: line, bullet: li === 0 ? bullet : undefined, indentPt });
    });
  }
  return lines;
}

function measureTextSafe(font: PDFFont, text: string, size: number): number {
  try {
    return font.widthOfTextAtSize(text, size);
  } catch {
    return text.length * size * 0.52;
  }
}

/**
 * Draws a PPTX table into a canonical PDF page. Rows auto-size to their text
 * (PowerPoint stores h="0" for auto rows), merged cells span their rows and
 * columns, and the font shrinks until the table fits its graphic frame so it
 * does not run over the slide content beneath it.
 */
function drawPptxTableOnPdf(
  page: PDFPage,
  el: PptxTableElement,
  opts: { pdfW: number; pdfH: number; ptScale: number; fontRegular: PDFFont; fontBold: PDFFont },
): void {
  const { pdfW, pdfH, ptScale, fontRegular, fontBold } = opts;
  const totalGridW = el.colWidths.reduce((a, b) => a + b, 0) || el.w;
  const scaleX = (el.w / Math.max(1, totalGridW)) * ptScale;
  const gridColW = (c: number, rowLen: number) =>
    (el.colWidths[c] ?? el.w / Math.max(1, rowLen)) * scaleX;
  const frameH = el.h * ptScale;
  const padX = 3;
  const padY = 2;
  const lineFactor = 1.2;

  const layoutAt = (scale: number) => {
    const cells: PdfTableCellLayout[][] = el.rows.map((row) => {
      const out: PdfTableCellLayout[] = [];
      let colX = el.x * ptScale;
      for (let c = 0; c < row.length; c++) {
        const cell = row[c];
        const span = Math.max(1, cell.gridSpan ?? 1);
        let colW = 0;
        for (let s = 0; s < span; s++) colW += gridColW(c + s, row.length);
        const font = cell.bold ? fontBold : fontRegular;
        const cSize = Math.max(5, Math.min(10, (cell.fontSizePt || 10) * ptScale) * scale);
        const lines = cell.merged ? [] : layoutPptxCellLines(cell, font, cSize, colW - padX * 2);
        out.push({ colX, colW, rowSpan: Math.max(1, cell.rowSpan ?? 1), font, cSize, lines, cell });
        colX += gridColW(c, row.length);
      }
      return out;
    });
    const rowHeights = el.rows.map((_, r) => {
      const declared = (el.rowHeights[r] ?? 0) * ptScale;
      const needed = Math.max(
        0,
        ...cells[r]
          .filter((wc) => wc.rowSpan === 1 && wc.lines.length > 0)
          .map((wc) => wc.lines.length * wc.cSize * lineFactor + padY * 2),
      );
      return Math.max(declared, needed, 6);
    });
    for (let r = 0; r < cells.length; r++) {
      for (const wc of cells[r]) {
        if (wc.rowSpan <= 1 || wc.lines.length === 0) continue;
        const last = Math.min(rowHeights.length - 1, r + wc.rowSpan - 1);
        let spanH = 0;
        for (let k = r; k <= last; k++) spanH += rowHeights[k];
        const needed = wc.lines.length * wc.cSize * lineFactor + padY * 2;
        if (needed > spanH) rowHeights[last] += needed - spanH;
      }
    }
    return { cells, rowHeights, totalH: rowHeights.reduce((a, b) => a + b, 0) };
  };

  let scale = 1;
  let layout = layoutAt(scale);
  for (let attempt = 0; attempt < 10 && frameH > 0 && layout.totalH > frameH * 1.02; attempt++) {
    if (scale <= 0.62) break;
    scale = Math.max(0.6, scale * Math.max(0.85, Math.min(0.97, Math.sqrt(frameH / layout.totalH))));
    layout = layoutAt(scale);
  }

  const rowTops: number[] = [];
  let acc = el.y * ptScale;
  for (const h of layout.rowHeights) {
    rowTops.push(acc);
    acc += h;
  }

  for (let r = 0; r < layout.cells.length; r++) {
    for (const wc of layout.cells[r]) {
      if (wc.cell.merged) continue;
      const lastRow = Math.min(layout.rowHeights.length - 1, r + wc.rowSpan - 1);
      const rowTop = rowTops[r];
      const cellH = rowTops[lastRow] + layout.rowHeights[lastRow] - rowTop;
      const x1 = Math.max(0, wc.colX);
      const x2 = Math.min(pdfW, wc.colX + wc.colW);
      const yTop = Math.max(0, rowTop);
      const yBot = Math.min(pdfH, rowTop + cellH);
      const drawW = x2 - x1;
      const drawH = yBot - yTop;
      if (drawW <= 0.2 || drawH <= 0.2) continue;
      const cellBottom = pdfH - yBot;
      if (wc.cell.fillColor) {
        page.drawRectangle({
          x: x1,
          y: cellBottom,
          width: drawW,
          height: drawH,
          color: parseHexToRgb(wc.cell.fillColor),
        });
      }
      const hasCustomBorders =
        wc.cell.borderTop || wc.cell.borderBottom || wc.cell.borderLeft || wc.cell.borderRight;
      if (hasCustomBorders) {
        const drawSide = (
          side: PptxBorderSide | undefined,
          sx1: number,
          sy1: number,
          sx2: number,
          sy2: number,
        ) => {
          if (!side || side.none || !side.color) return;
          page.drawLine({
            start: { x: sx1, y: sy1 },
            end: { x: sx2, y: sy2 },
            thickness: Math.max(0.5, (side.width ?? 1) * ptScale),
            color: parseHexToRgb(side.color),
          });
        };
        drawSide(wc.cell.borderTop, x1, pdfH - yTop, x2, pdfH - yTop);
        drawSide(wc.cell.borderBottom, x1, cellBottom, x2, cellBottom);
        drawSide(wc.cell.borderLeft, x1, cellBottom, x1, pdfH - yTop);
        drawSide(wc.cell.borderRight, x2, cellBottom, x2, pdfH - yTop);
      } else {
        page.drawRectangle({
          x: x1,
          y: cellBottom,
          width: drawW,
          height: drawH,
          borderColor: rgb(0.75, 0.76, 0.78),
          borderWidth: 0.6,
        });
      }

      const color = parseHexToRgb(wc.cell.color);
      const lineH = wc.cSize * lineFactor;
      let baseline = rowTop + padY + wc.cSize;
      for (const line of wc.lines) {
        const textX = wc.colX + padX + line.indentPt;
        if (line.bullet) {
          const bulletW = measureTextSafe(wc.font, `${line.bullet} `, wc.cSize);
          page.drawText(line.bullet, {
            x: textX - bulletW,
            y: pdfH - baseline,
            size: wc.cSize,
            font: wc.font,
            color,
          });
        }
        page.drawText(line.text, {
          x: textX,
          y: pdfH - baseline,
          size: wc.cSize,
          font: wc.font,
          color,
        });
        baseline += lineH;
      }
    }
  }
}

async function convertPptxToPdf(bytes: ArrayBuffer, title: string): Promise<Uint8Array> {
  const pkg = await parsePptxPackage(bytes);
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(sanitizeWinAnsi(title));
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
  const fontBoldItalic = await pdfDoc.embedFont(StandardFonts.HelveticaBoldOblique);

  const pickFont = (bold: boolean, italic: boolean): PDFFont =>
    bold && italic ? fontBoldItalic : bold ? fontBold : italic ? fontItalic : fontRegular;

  const embeddedImages = new Map<string, PDFImage | null>();
  const getEmbeddedImage = async (mediaPath: string): Promise<PDFImage | null> => {
    if (embeddedImages.has(mediaPath)) return embeddedImages.get(mediaPath) ?? null;
    const entry = pkg.media.get(mediaPath);
    if (!entry) {
      embeddedImages.set(mediaPath, null);
      return null;
    }
    const img = await embedAnyImage(pdfDoc, entry.bytes, entry.mime);
    embeddedImages.set(mediaPath, img);
    return img;
  };

  const PT_SCALE = 0.75; // 96dpi logical px -> 72dpi PDF pt

  for (const slide of pkg.slides) {
    const pdfW = Math.round(slide.width * PT_SCALE);
    const pdfH = Math.round(slide.height * PT_SCALE);
    const page: PDFPage = pdfDoc.addPage([pdfW, pdfH]);

    page.drawRectangle({
      x: 0,
      y: 0,
      width: pdfW,
      height: pdfH,
      color: parseHexToRgb(slide.backgroundColor, { r: 1, g: 1, b: 1 }),
    });

    if (slide.backgroundImage) {
      const bgImg = await getEmbeddedImage(slide.backgroundImage);
      if (bgImg) {
        page.drawImage(bgImg, { x: 0, y: 0, width: pdfW, height: pdfH });
      }
    }

    for (const el of slide.elements) {
      if (el.kind === 'image') {
        const img = await getEmbeddedImage(el.mediaPath);
        if (img) {
          const x = el.x * PT_SCALE;
          const w = el.w * PT_SCALE;
          const h = el.h * PT_SCALE;
          const y = pdfH - el.y * PT_SCALE - h;
          page.drawImage(img, { x, y, width: w, height: h });
        }
      } else if (el.kind === 'shape') {
        const sx = el.x * PT_SCALE;
        const sw = el.w * PT_SCALE;
        const sh = el.h * PT_SCALE;
        const sy = pdfH - el.y * PT_SCALE - sh;
        const lw = Math.max(0.75, (el.strokeWidth ?? 1.2) * PT_SCALE);

        if (el.fillImagePath) {
          const fillImg = await getEmbeddedImage(el.fillImagePath);
          if (fillImg) {
            page.drawImage(fillImg, { x: sx, y: sy, width: Math.max(1, sw), height: Math.max(1, sh) });
          }
        }

        if (el.customPaths && el.customPaths.length > 0) {
          const pathColor = parseHexToRgb(el.strokeColor, { r: 0.2, g: 0.25, b: 0.33 });
          for (const pathPts of el.customPaths) {
            for (let pi = 1; pi < pathPts.length; pi++) {
              page.drawLine({
                start: { x: pathPts[pi - 1].x * PT_SCALE, y: pdfH - pathPts[pi - 1].y * PT_SCALE },
                end: { x: pathPts[pi].x * PT_SCALE, y: pdfH - pathPts[pi].y * PT_SCALE },
                thickness: lw,
                color: pathColor,
              });
            }
          }
        } else if (el.geom === 'line') {
          page.drawLine({
            start: { x: el.x * PT_SCALE, y: pdfH - el.y * PT_SCALE },
            end: { x: (el.x + el.w) * PT_SCALE, y: pdfH - (el.y + el.h) * PT_SCALE },
            thickness: lw,
            color: parseHexToRgb(el.strokeColor),
          });
        } else if (el.geom === 'ellipse') {
          page.drawEllipse({
            x: sx + sw * 0.5,
            y: sy + sh * 0.5,
            xScale: Math.max(1, sw * 0.5),
            yScale: Math.max(1, sh * 0.5),
            color: el.fillColor ? parseHexToRgb(el.fillColor) : undefined,
            borderColor: el.strokeColor ? parseHexToRgb(el.strokeColor) : undefined,
            borderWidth: el.strokeColor ? lw : 0,
          });
        } else if (el.fillColor || el.strokeColor) {
          page.drawRectangle({
            x: sx,
            y: sy,
            width: Math.max(1, sw),
            height: Math.max(1, sh),
            color: el.fillColor ? parseHexToRgb(el.fillColor) : undefined,
            borderColor: el.strokeColor ? parseHexToRgb(el.strokeColor) : undefined,
            borderWidth: el.strokeColor ? lw : 0,
          });
        }

        // Pre-layout lines using exact <a:bodyPr> insets, txBox, lnSpc, spcFirstLastPara,
        // dynamic bullet/number widths, and overflow shrink-to-fit so text never clips or overflows.
        const tb = el.txBox ?? { x: el.x, y: el.y, w: el.w, h: el.h };
        const tx = tb.x * PT_SCALE;
        const ty = tb.y * PT_SCALE;
        const tw = tb.w * PT_SCALE;
        const th = tb.h * PT_SCALE;
        const padL = (el.lInsPx ?? 9.6) * PT_SCALE;
        const padR = (el.rInsPx ?? 9.6) * PT_SCALE;
        const padT = (el.tInsPx ?? 4.8) * PT_SCALE;
        const padB = (el.bInsPx ?? 4.8) * PT_SCALE;
        const baseScale = el.fontScale ?? 1;

        type LaidOutLine = {
          line?: WrappedRunLine;
          align: 'left' | 'center' | 'right';
          textStartX: number;
          lineH: number;
          bulletText?: string;
          bulletFont?: PDFFont;
          bulletSize?: number;
          bulletColor?: ReturnType<typeof rgb>;
          bulletX?: number;
        };

        const layoutShapeParagraphs = (fitScale: number) => {
          const effScale = baseScale * fitScale;
          const laidOut: LaidOutLine[] = [];
          let totalTextH = 0;
          const lastParaIdx = el.paragraphs.length - 1;

          el.paragraphs.forEach((para, pIdx) => {
            const isFirst = pIdx === 0;
            const isLast = pIdx === lastParaIdx;
            const suppressBef = el.spcFirstLastPara === false && isFirst;
            const suppressAft = el.spcFirstLastPara === false && isLast;

            if (para.spaceBeforePt && !suppressBef) {
              const bef = para.spaceBeforePt * PT_SCALE * effScale;
              laidOut.push({ align: para.align, textStartX: tx + padL, lineH: bef });
              totalTextH += bef;
            }

            if (para.runs.length === 0) {
              const spH = Math.max(4, (para.emptyFontSizePt ?? 12) * PT_SCALE * effScale * 0.9);
              laidOut.push({ align: para.align, textStartX: tx + padL, lineH: spH });
              totalTextH += spH;
              return;
            }

            const firstRun = para.runs[0];
            const baseSizePt = Math.max(5.5, (firstRun?.fontSizePt ?? 14) * PT_SCALE * effScale);
            const bulletStr = para.bullet ? normalizePptxBulletGlyph(para.bulletPrefix) : undefined;
            const bulletFont = pickFont(Boolean(firstRun?.bold), Boolean(firstRun?.italic));
            const bulletColor = parseHexToRgb(firstRun?.color);
            const bulletTextW = bulletStr ? measureSafe(bulletFont, bulletStr + ' ', baseSizePt) : 0;

            const marLPt =
              (para.marLPx !== undefined ? para.marLPx : para.level * 18) * PT_SCALE * fitScale;
            const rawIndentPt =
              (para.indentPx !== undefined ? para.indentPx : para.bullet ? -14 : 0) *
              PT_SCALE *
              fitScale;
            const bulletRelX = Math.max(0, marLPt + rawIndentPt);
            const textRelX = para.bullet
              ? Math.max(marLPt, bulletRelX + Math.max(10 * fitScale, bulletTextW + 2))
              : marLPt;
            const maxW = Math.max(16, tw - padL - textRelX - padR);

            const styledRuns: StyledRunInput[] = para.runs.map((r) => ({
              text: r.text,
              fontSize: Math.max(5.5, r.fontSizePt * PT_SCALE * effScale),
              bold: r.bold,
              italic: r.italic,
              color: r.color,
            }));
            const wrapped = wrapStyledRunsForPdf(styledRuns, pickFont, maxW);
            const mul = para.lineSpacingMul
              ? Math.max(1.04, para.lineSpacingMul * (1 - (el.lnSpcReduction ?? 0)) * 1.12)
              : 1.22;

            wrapped.forEach((wl, li) => {
              const lineH = wl.maxFontSize * mul;
              laidOut.push({
                line: wl,
                align: para.align,
                textStartX: tx + padL + textRelX,
                lineH,
                bulletText: li === 0 && !para.continuation ? bulletStr : undefined,
                bulletFont: li === 0 ? bulletFont : undefined,
                bulletSize: li === 0 ? baseSizePt : undefined,
                bulletColor: li === 0 ? bulletColor : undefined,
                bulletX: tx + padL + bulletRelX,
              });
              totalTextH += lineH;
            });

            if (
              !suppressAft &&
              !((el.anchor === 'middle' || el.anchor === 'bottom') && isLast)
            ) {
              const aft =
                para.spaceAfterPt !== undefined
                  ? para.spaceAfterPt * PT_SCALE * effScale
                  : baseSizePt * 0.22;
              if (aft > 0) {
                laidOut.push({ align: para.align, textStartX: tx + padL, lineH: aft });
                totalTextH += aft;
              }
            }
          });

          return { laidOut, totalTextH };
        };

        const availH = Math.max(8, th - padT - padB);
        const contentW = Math.max(10, tw - padL - padR);
        const targetMaxW = Math.max(12, contentW - 4);
        let fitResult = layoutShapeParagraphs(1.0);
        const shouldFitToBox =
          el.isBoundedBox || el.fillColor || el.strokeColor || ty + fitResult.totalTextH > pdfH - 4;
        const fitsShapeBox = (r: typeof fitResult) =>
          r.totalTextH <= availH + 0.5 &&
          Math.max(0, ...r.laidOut.map((l) => l.line?.totalWidth ?? 0)) <= targetMaxW;
        if (fitResult.laidOut.length > 0 && shouldFitToBox && !fitsShapeBox(fitResult)) {
          for (const s of [0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55]) {
            fitResult = layoutShapeParagraphs(s);
            if (fitsShapeBox(fitResult)) break;
          }
        }

        let cursorTop = ty + padT;
        if (el.anchor === 'middle') {
          cursorTop = ty + padT + Math.max(0, (availH - fitResult.totalTextH) * 0.5);
        } else if (el.anchor === 'bottom') {
          cursorTop = ty + Math.max(padT, th - padB - fitResult.totalTextH);
        }

        for (const item of fitResult.laidOut) {
          if (item.line) {
            if (cursorTop > ty + th + 4 && shouldFitToBox) break;
            const capH = item.line.maxFontSize * 0.72;
            const baselineOffset = (item.lineH + capH) * 0.5;
            const drawY = pdfH - (cursorTop + baselineOffset);

            let drawX = item.textStartX;
            if (item.align === 'center') {
              drawX = tx + padL + (contentW - item.line.totalWidth) * 0.5;
            } else if (item.align === 'right') {
              drawX = tx + Math.max(padL, tw - padR - item.line.totalWidth);
            } else if (
              item.bulletText &&
              item.bulletFont &&
              item.bulletSize &&
              item.bulletColor &&
              item.bulletX !== undefined
            ) {
              const bCapH = item.bulletSize * 0.72;
              const by = pdfH - (cursorTop + (item.lineH + bCapH) * 0.5);
              page.drawText(item.bulletText, {
                x: item.bulletX,
                y: by,
                size: item.bulletSize,
                font: item.bulletFont,
                color: item.bulletColor,
              });
            }

            let segX = drawX;
            for (let si = 0; si < item.line.segments.length; si++) {
              const seg = item.line.segments[si];
              if (seg.text.trim()) {
                page.drawText(seg.text, {
                  x: segX,
                  y: drawY,
                  size: seg.fontSize,
                  font: seg.font,
                  color: seg.color,
                });
              }
              segX += nextSegmentXAdvance(seg, item.line.segments[si + 1]);
            }
          }
          cursorTop += item.lineH;
        }
      } else if (el.kind === 'table') {
        drawPptxTableOnPdf(page, el, { pdfW, pdfH, ptScale: PT_SCALE, fontRegular, fontBold });
      }
    }
  }

  return pdfDoc.save();
}

const DOCX_HIGHLIGHT_HEX: Record<string, string> = {
  yellow: '#fff176',
  green: '#86efac',
  cyan: '#67e8f9',
  magenta: '#f0abfc',
  blue: '#93c5fd',
  red: '#fca5a5',
  darkBlue: '#1e40af',
  darkCyan: '#0e7490',
  darkGreen: '#166534',
  darkMagenta: '#86198f',
  darkRed: '#991b1b',
  darkYellow: '#fde047',
  darkGray: '#9ca3af',
  lightGray: '#e5e7eb',
  black: '#1c1f24',
  white: '#ffffff',
};

function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum < 0.42;
}

function drawStyledLineSegments(
  page: PDFPage,
  segments: WrappedSegment[],
  startX: number,
  drawY: number,
) {
  let segX = startX;
  for (let si = 0; si < segments.length; si++) {
    const seg = segments[si];
    if (seg.highlightRgb && seg.width > 0.2) {
      page.drawRectangle({
        x: segX - 0.5,
        y: drawY - seg.fontSize * 0.22,
        width: seg.width + 1,
        height: seg.fontSize * 1.18,
        color: seg.highlightRgb,
      });
    }
    if (seg.text.trim()) {
      page.drawText(seg.text, {
        x: segX,
        y: drawY,
        size: seg.fontSize,
        font: seg.font,
        color: seg.color,
      });
      if (seg.underline && seg.width > 0.2) {
        page.drawLine({
          start: { x: segX, y: drawY - 1.5 },
          end: { x: segX + seg.width, y: drawY - 1.5 },
          thickness: Math.max(0.55, seg.fontSize * 0.06),
          color: seg.color,
        });
      }
    }
    segX += nextSegmentXAdvance(seg, segments[si + 1]);
  }
}

async function convertDocxToPdf(bytes: ArrayBuffer, title: string): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes);
  const docXml = await zip.file('word/document.xml')?.async('string');
  if (!docXml) {
    throw new Error('Invalid DOCX file: missing word/document.xml');
  }

  const getByLocal = (root: Document | Element, name: string): Element[] => {
    const out: Element[] = [];
    const all = root.getElementsByTagName('*');
    for (let i = 0; i < all.length; i++) {
      if (all[i].localName === name) out.push(all[i]);
    }
    return out;
  };
  const getDirect = (parent: Element, name: string): Element[] => {
    const out: Element[] = [];
    for (let i = 0; i < parent.children.length; i++) {
      if (parent.children[i].localName === name) out.push(parent.children[i]);
    }
    return out;
  };
  const attr = (el: Element | null | undefined, name: string): string | null =>
    el ? el.getAttribute(`w:${name}`) ?? el.getAttribute(name) : null;

  // Parse relationships for embedded images
  const relsMap = new Map<string, string>();
  const relsXml = await zip.file('word/_rels/document.xml.rels')?.async('string');
  if (relsXml) {
    const relsDoc = new DOMParser().parseFromString(relsXml, 'application/xml');
    for (const rel of getByLocal(relsDoc, 'Relationship')) {
      const id = rel.getAttribute('Id');
      const target = rel.getAttribute('Target');
      if (id && target) {
        const clean = target.startsWith('/') ? target.slice(1) : `word/${target.replace(/^\.\//, '')}`;
        relsMap.set(id, clean);
      }
    }
  }

  // Parse styles.xml: docDefaults + basedOn inheritance
  interface DocxStyleDef {
    basedOn?: string;
    fontSizePt?: number;
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    color?: string;
    align?: 'left' | 'center' | 'right';
    spaceBeforePt?: number;
    spaceAfterPt?: number;
    lineSpacingMul?: number;
    numId?: string;
    ilvl?: number;
  }
  let docDefaultSizePt = 11;
  let docDefaultAfterPt = 6;
  let docDefaultLineMul = 1.18;

  const rawStyleMap = new Map<string, DocxStyleDef>();
  const stylesXml = await zip.file('word/styles.xml')?.async('string');
  if (stylesXml) {
    const sDoc = new DOMParser().parseFromString(stylesXml, 'application/xml');
    const docDefaults = getByLocal(sDoc, 'docDefaults')[0];
    if (docDefaults) {
      const dRPr = getByLocal(docDefaults, 'rPr')[0];
      const dSz = dRPr ? getDirect(dRPr, 'sz')[0] : null;
      const dSzPt = dSz ? Number(attr(dSz, 'val') ?? 0) / 2 : 0;
      if (dSzPt >= 8 && dSzPt <= 36) docDefaultSizePt = dSzPt;
      const dPPr = getByLocal(docDefaults, 'pPr')[0];
      const dSpc = dPPr ? getDirect(dPPr, 'spacing')[0] : null;
      if (dSpc) {
        const aftTw = Number(attr(dSpc, 'after') ?? NaN);
        if (Number.isFinite(aftTw)) docDefaultAfterPt = Math.max(0, Math.min(24, aftTw / 20));
        const lnVal = Number(attr(dSpc, 'line') ?? NaN);
        const lnRule = attr(dSpc, 'lineRule') ?? 'auto';
        if (Number.isFinite(lnVal) && lnRule === 'auto') {
          docDefaultLineMul = Math.max(1.05, Math.min(2.0, lnVal / 240));
        }
      }
    }

    for (const st of getByLocal(sDoc, 'style')) {
      const id = attr(st, 'styleId');
      if (!id) continue;
      const basedOn = attr(getDirect(st, 'basedOn')[0], 'val') ?? undefined;
      const rPr = getDirect(st, 'rPr')[0] ?? null;
      const pPr = getDirect(st, 'pPr')[0] ?? null;
      const szEl = rPr ? getDirect(rPr, 'sz')[0] : null;
      const colEl = rPr ? getDirect(rPr, 'color')[0] : null;
      const jcEl = pPr ? getDirect(pPr, 'jc')[0] : null;
      const bEl = rPr ? getDirect(rPr, 'b')[0] : null;
      const iEl = rPr ? getDirect(rPr, 'i')[0] : null;
      const uEl = rPr ? getDirect(rPr, 'u')[0] : null;
      const spcEl = pPr ? getDirect(pPr, 'spacing')[0] : null;
      const numPrEl = pPr ? getDirect(pPr, 'numPr')[0] : null;
      const jc = attr(jcEl, 'val');
      const colVal = attr(colEl, 'val');
      const uVal = uEl ? (attr(uEl, 'val') ?? 'single') : null;
      const befTw = spcEl ? Number(attr(spcEl, 'before') ?? NaN) : NaN;
      const aftTw = spcEl ? Number(attr(spcEl, 'after') ?? NaN) : NaN;
      const lnVal = spcEl ? Number(attr(spcEl, 'line') ?? NaN) : NaN;
      const lnRule = spcEl ? (attr(spcEl, 'lineRule') ?? 'auto') : 'auto';
      rawStyleMap.set(id, {
        basedOn,
        fontSizePt: szEl ? Number(attr(szEl, 'val') ?? 0) / 2 || undefined : undefined,
        bold: bEl ? attr(bEl, 'val') !== '0' && attr(bEl, 'val') !== 'false' : undefined,
        italic: iEl ? attr(iEl, 'val') !== '0' && attr(iEl, 'val') !== 'false' : undefined,
        underline: uVal !== null && uVal !== 'none',
        color: colVal && /^[0-9a-fA-F]{6}$/.test(colVal) ? `#${colVal}` : undefined,
        align: jc === 'center' ? 'center' : jc === 'right' ? 'right' : jc === 'left' ? 'left' : undefined,
        spaceBeforePt: Number.isFinite(befTw) ? befTw / 20 : undefined,
        spaceAfterPt: Number.isFinite(aftTw) ? aftTw / 20 : undefined,
        lineSpacingMul:
          Number.isFinite(lnVal) && lnRule === 'auto'
            ? Math.max(1.05, Math.min(2.0, lnVal / 240))
            : undefined,
        numId: numPrEl ? attr(getDirect(numPrEl, 'numId')[0], 'val') ?? undefined : undefined,
        ilvl: numPrEl ? Number(attr(getDirect(numPrEl, 'ilvl')[0], 'val') ?? 0) : undefined,
      });
    }
  }

  const resolveStyle = (styleId: string, seen = new Set<string>()): DocxStyleDef | undefined => {
    if (!styleId || seen.has(styleId)) return undefined;
    seen.add(styleId);
    const cur = rawStyleMap.get(styleId);
    if (!cur) return undefined;
    const base = cur.basedOn ? resolveStyle(cur.basedOn, seen) : undefined;
    if (!base) return cur;
    return {
      fontSizePt: cur.fontSizePt ?? base.fontSizePt,
      bold: cur.bold ?? base.bold,
      italic: cur.italic ?? base.italic,
      underline: cur.underline ?? base.underline,
      color: cur.color ?? base.color,
      align: cur.align ?? base.align,
      spaceBeforePt: cur.spaceBeforePt ?? base.spaceBeforePt,
      spaceAfterPt: cur.spaceAfterPt ?? base.spaceAfterPt,
      lineSpacingMul: cur.lineSpacingMul ?? base.lineSpacingMul,
      numId: cur.numId ?? base.numId,
      ilvl: cur.ilvl ?? base.ilvl,
    };
  };

  // Parse numbering.xml (numFmt + lvlText + start)
  interface DocxNumLvlDef {
    fmt: string;
    lvlText: string;
    start: number;
  }
  const numDefByNumId = new Map<string, Map<number, DocxNumLvlDef>>();
  const numberingXml = await zip.file('word/numbering.xml')?.async('string');
  if (numberingXml) {
    const nDoc = new DOMParser().parseFromString(numberingXml, 'application/xml');
    const abstractFmts = new Map<string, Map<number, DocxNumLvlDef>>();
    for (const abs of getByLocal(nDoc, 'abstractNum')) {
      const absId = attr(abs, 'abstractNumId');
      if (!absId) continue;
      const lvlMap = new Map<number, DocxNumLvlDef>();
      for (const lvl of getDirect(abs, 'lvl')) {
        const ilvl = Number(attr(lvl, 'ilvl') ?? 0);
        const fmt = attr(getDirect(lvl, 'numFmt')[0], 'val') ?? 'bullet';
        const lvlText = attr(getDirect(lvl, 'lvlText')[0], 'val') ?? '';
        const start = Math.max(1, Number(attr(getDirect(lvl, 'start')[0], 'val') ?? 1));
        lvlMap.set(ilvl, { fmt, lvlText, start });
      }
      abstractFmts.set(absId, lvlMap);
    }
    for (const num of getByLocal(nDoc, 'num')) {
      const numId = attr(num, 'numId');
      const absId = attr(getDirect(num, 'abstractNumId')[0], 'val');
      if (numId && absId && abstractFmts.has(absId)) {
        numDefByNumId.set(numId, abstractFmts.get(absId)!);
      }
    }
  }

  const parsed = new DOMParser().parseFromString(docXml, 'application/xml');
  const body = getByLocal(parsed, 'body')[0];
  const bodyChildren = body ? Array.from(body.children) : getByLocal(parsed, 'p');

  // Read sectPr dimensions & margins
  const sectPr = getByLocal(parsed, 'sectPr').pop();
  const pgSz = sectPr ? getDirect(sectPr, 'pgSz')[0] : null;
  const pgMar = sectPr ? getDirect(sectPr, 'pgMar')[0] : null;
  const PAGE_W = pgSz && Number(attr(pgSz, 'w')) > 0 ? Number(attr(pgSz, 'w')) / 20 : 595.28;
  const PAGE_H = pgSz && Number(attr(pgSz, 'h')) > 0 ? Number(attr(pgSz, 'h')) / 20 : 841.89;
  const clampMargin = (twipsVal: string | null, fallback: number) => {
    const pt = Number(twipsVal ?? NaN) / 20;
    return Number.isFinite(pt) && pt > 0 ? Math.max(24, Math.min(108, pt)) : fallback;
  };
  const marginLeft = clampMargin(attr(pgMar, 'left'), 48);
  const marginRight = clampMargin(attr(pgMar, 'right'), 48);
  const marginTop = clampMargin(attr(pgMar, 'top'), 48);
  const marginBottom = clampMargin(attr(pgMar, 'bottom'), 48);
  const marginX = marginLeft;
  const maxW = PAGE_W - marginLeft - marginRight;

  // Detect footer page numbers if footer1.xml / footer2.xml exists
  const footer1Xml = await zip.file('word/footer1.xml')?.async('string');
  const footer2Xml = await zip.file('word/footer2.xml')?.async('string');
  const hasFooterPageNum =
    Boolean(footer1Xml?.includes('PAGE')) || Boolean(footer2Xml?.includes('PAGE'));

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(sanitizeWinAnsi(title));
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
  const fontBoldItalic = await pdfDoc.embedFont(StandardFonts.HelveticaBoldOblique);
  const pickFont = (bold: boolean, italic: boolean): PDFFont =>
    bold && italic ? fontBoldItalic : bold ? fontBold : italic ? fontItalic : fontRegular;

  const embeddedDocxImages = new Map<string, PDFImage | null>();
  const getDocxImage = async (mediaPath: string): Promise<PDFImage | null> => {
    if (embeddedDocxImages.has(mediaPath)) return embeddedDocxImages.get(mediaPath) ?? null;
    const f = zip.file(mediaPath);
    if (!f) {
      embeddedDocxImages.set(mediaPath, null);
      return null;
    }
    try {
      const imgBytes = await f.async('uint8array');
      const lower = mediaPath.toLowerCase();
      const mime = lower.endsWith('.png')
        ? 'image/png'
        : lower.endsWith('.jpg') || lower.endsWith('.jpeg')
          ? 'image/jpeg'
          : lower.endsWith('.gif')
            ? 'image/gif'
            : lower.endsWith('.webp')
              ? 'image/webp'
              : lower.endsWith('.svg')
                ? 'image/svg+xml'
                : 'image/png';
      const img = await embedAnyImage(pdfDoc, imgBytes, mime);
      embeddedDocxImages.set(mediaPath, img);
      return img;
    } catch {
      embeddedDocxImages.set(mediaPath, null);
      return null;
    }
  };

  let page = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let cursorTop = marginTop;
  const listCounters = new Map<string, number>();

  const newPage = () => {
    page = pdfDoc.addPage([PAGE_W, PAGE_H]);
    cursorTop = marginTop;
  };
  const ensureSpace = (neededH: number) => {
    if (cursorTop + neededH > PAGE_H - marginBottom && cursorTop > marginTop + 2) {
      newPage();
    }
  };

  interface DocxParaShapeBox {
    offsetXPt: number;
    offsetYPt: number;
    wPt: number;
    hPt: number;
    fillHex?: string;
    strokeHex?: string;
    strokePt?: number;
  }

  const extractParagraphDetails = (
    pEl: Element,
    inheritedStyle?: DocxStyleDef,
    cellTextDefaultColor?: string,
  ) => {
    const pPr = getDirect(pEl, 'pPr')[0] ?? null;
    const pStyleVal = attr(pPr ? getDirect(pPr, 'pStyle')[0] : null, 'val') ?? '';
    const styleDef = resolveStyle(pStyleVal) ?? inheritedStyle;

    const isTitle = /^Title$/i.test(pStyleVal);
    const isHeading1 = /^Heading1$/i.test(pStyleVal) || /^Heading 1$/i.test(pStyleVal);
    const isHeading2 = /^Heading2$/i.test(pStyleVal) || /^Heading 2$/i.test(pStyleVal);
    const isHeading = isTitle || /Heading/i.test(pStyleVal);

    const pRPr = pPr ? getDirect(pPr, 'rPr')[0] ?? null : null;
    const pSz = pRPr ? getDirect(pRPr, 'sz')[0] : null;
    const pSzPt = pSz ? Number(attr(pSz, 'val') ?? 0) / 2 : 0;
    const pB = pRPr ? getDirect(pRPr, 'b')[0] : null;
    const pI = pRPr ? getDirect(pRPr, 'i')[0] : null;
    const pU = pRPr ? getDirect(pRPr, 'u')[0] : null;
    const pCol = attr(pRPr ? getDirect(pRPr, 'color')[0] : null, 'val');
    const pHi = attr(pRPr ? getDirect(pRPr, 'highlight')[0] : null, 'val');

    const defaultSize =
      pSzPt >= 7 && pSzPt <= 48
        ? pSzPt
        : isTitle
          ? 20
          : isHeading1
            ? 16
            : isHeading2
              ? 13.5
              : isHeading
                ? 12
                : (styleDef?.fontSizePt ?? docDefaultSizePt);
    const defaultBold = pB
      ? attr(pB, 'val') !== '0' && attr(pB, 'val') !== 'false'
      : isHeading
        ? true
        : (styleDef?.bold ?? false);
    const defaultItalic = pI
      ? attr(pI, 'val') !== '0' && attr(pI, 'val') !== 'false'
      : (styleDef?.italic ?? false);
    const defaultUnderline = pU
      ? (attr(pU, 'val') ?? 'single') !== 'none'
      : Boolean(styleDef?.underline);
    const defaultColor =
      pCol && /^[0-9a-fA-F]{6}$/.test(pCol)
        ? `#${pCol}`
        : (cellTextDefaultColor ?? styleDef?.color ?? '#1c1f24');
    const defaultHighlight = pHi ? DOCX_HIGHLIGHT_HEX[pHi] : undefined;

    const jcVal = attr(pPr ? getDirect(pPr, 'jc')[0] : null, 'val');
    const align: 'left' | 'center' | 'right' =
      jcVal === 'center'
        ? 'center'
        : jcVal === 'right'
          ? 'right'
          : jcVal === 'left'
            ? 'left'
            : (styleDef?.align ?? 'left');

    const spcEl = pPr ? getDirect(pPr, 'spacing')[0] : null;
    const befTw = spcEl ? Number(attr(spcEl, 'before') ?? NaN) : NaN;
    const aftTw = spcEl ? Number(attr(spcEl, 'after') ?? NaN) : NaN;
    const lnVal = spcEl ? Number(attr(spcEl, 'line') ?? NaN) : NaN;
    const lnRule = spcEl ? (attr(spcEl, 'lineRule') ?? 'auto') : 'auto';
    const spaceBeforePt = Number.isFinite(befTw)
      ? Math.max(0, befTw / 20)
      : (styleDef?.spaceBeforePt ?? (isHeading ? 5 : 0));
    const spaceAfterPt = Number.isFinite(aftTw)
      ? Math.max(0, aftTw / 20)
      : (styleDef?.spaceAfterPt ?? (isHeading ? 6 : docDefaultAfterPt));
    const lineMul =
      Number.isFinite(lnVal) && lnRule === 'auto'
        ? Math.max(1.08, Math.min(2.0, (lnVal / 240) * 1.15))
        : (styleDef?.lineSpacingMul ?? docDefaultLineMul) * 1.15;

    const pShd = pPr ? getDirect(pPr, 'shd')[0] : null;
    const pShdFill = attr(pShd, 'fill');
    const paraBgHex =
      pShdFill && /^[0-9a-fA-F]{6}$/.test(pShdFill) && pShdFill.toLowerCase() !== 'auto'
        ? `#${pShdFill}`
        : undefined;

    const numPr = pPr ? getDirect(pPr, 'numPr')[0] : null;
    const effNumId = numPr ? attr(getDirect(numPr, 'numId')[0], 'val') : styleDef?.numId;
    const effIlvl = numPr
      ? Number(attr(getDirect(numPr, 'ilvl')[0], 'val') ?? 0)
      : (styleDef?.ilvl ?? 0);

    let listPrefix = '';
    let indentPt = 0;
    if (effNumId && effNumId !== '0') {
      indentPt = 16 + effIlvl * 14;
      const lvlDef = numDefByNumId.get(effNumId)?.get(effIlvl);
      const fmt = lvlDef?.fmt ?? 'bullet';
      const cKey = `${effNumId}:${effIlvl}`;
      if (
        fmt === 'decimal' ||
        fmt === 'lowerLetter' ||
        fmt === 'upperLetter' ||
        fmt === 'lowerRoman' ||
        fmt === 'upperRoman'
      ) {
        const next = listCounters.has(cKey)
          ? listCounters.get(cKey)! + 1
          : (lvlDef?.start ?? 1);
        listCounters.set(cKey, next);
        let token = `${next}`;
        if (fmt === 'lowerLetter') token = String.fromCharCode(96 + ((next - 1) % 26) + 1);
        else if (fmt === 'upperLetter') token = String.fromCharCode(64 + ((next - 1) % 26) + 1);
        const tpl = lvlDef?.lvlText || '%1.';
        listPrefix = tpl.replace(/%\d+/, token) + ' ';
      } else {
        listPrefix = '\u2022 ';
      }
    } else {
      const indEl = pPr ? getDirect(pPr, 'ind')[0] : null;
      const leftTwips = Number(attr(indEl, 'left') ?? 0);
      if (leftTwips > 0) indentPt = Math.min(140, leftTwips / 20);
    }

    const images: Array<{ mediaPath: string; cxPt?: number; cyPt?: number }> = [];
    const seenImageRIds = new Set<string>();
    const bgBoxes: DocxParaShapeBox[] = [];
    const runLineGroups: StyledRunInput[][] = [[]];
    let hasPageBreak = Boolean(pPr && getDirect(pPr, 'pageBreakBefore').length > 0);

    const parseDrawingNode = (drawingEl: Element): boolean => {
      let produced = false;
      const anchorEl = getDirect(drawingEl, 'anchor')[0] ?? null;
      const inlineEl = getDirect(drawingEl, 'inline')[0] ?? null;
      const containerEl = anchorEl ?? inlineEl;
      const extentEl = containerEl ? getDirect(containerEl, 'extent')[0] : getByLocal(drawingEl, 'extent')[0];
      const cxPt = extentEl ? (Number(extentEl.getAttribute('cx') ?? 0) / 914400) * 72 : undefined;
      const cyPt = extentEl ? (Number(extentEl.getAttribute('cy') ?? 0) / 914400) * 72 : undefined;

      for (const blip of getByLocal(drawingEl, 'blip')) {
        const rId =
          blip.getAttribute('r:embed') ||
          blip.getAttributeNS(
            'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
            'embed',
          );
        const mediaPath = rId ? relsMap.get(rId) : undefined;
        if (rId && mediaPath && !seenImageRIds.has(rId)) {
          seenImageRIds.add(rId);
          images.push({ mediaPath, cxPt, cyPt });
          produced = true;
        }
      }

      // WordprocessingShape (<wps:wsp>) background callout boxes
      const wsp = getByLocal(drawingEl, 'wsp')[0];
      if (wsp && cxPt && cyPt) {
        const spPr = getDirect(wsp, 'spPr')[0] ?? null;
        const solidFill = spPr ? getDirect(spPr, 'solidFill')[0] : null;
        const srgb = solidFill ? getByLocal(solidFill, 'srgbClr')[0] : null;
        const fillVal = srgb?.getAttribute('val');
        const fillHex = fillVal && /^[0-9a-fA-F]{6}$/.test(fillVal) ? `#${fillVal}` : undefined;
        const ln = spPr ? getDirect(spPr, 'ln')[0] : null;
        const lnSrgb = ln ? getByLocal(ln, 'srgbClr')[0] : null;
        const lnVal = lnSrgb?.getAttribute('val');
        const strokeHex = lnVal && /^[0-9a-fA-F]{6}$/.test(lnVal) ? `#${lnVal}` : undefined;
        const posH = anchorEl ? getDirect(anchorEl, 'positionH')[0] : null;
        const posV = anchorEl ? getDirect(anchorEl, 'positionV')[0] : null;
        const offX = posH ? Number(getByLocal(posH, 'posOffset')[0]?.textContent ?? 0) : 0;
        const offY = posV ? Number(getByLocal(posV, 'posOffset')[0]?.textContent ?? 0) : 0;
        if (fillHex || strokeHex) {
          bgBoxes.push({
            offsetXPt: (offX / 914400) * 72,
            offsetYPt: (offY / 914400) * 72,
            wPt: cxPt,
            hPt: cyPt,
            fillHex,
            strokeHex: strokeHex ?? '#94a3b8',
            strokePt: ln?.getAttribute('w') ? (Number(ln.getAttribute('w')) / 914400) * 72 : 0.75,
          });
          produced = true;
        }
      }
      return produced;
    };

    const parsePictNode = (pictEl: Element) => {
      for (const vImg of getByLocal(pictEl, 'imagedata')) {
        const rId =
          vImg.getAttribute('r:id') ||
          vImg.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
        const mediaPath = rId ? relsMap.get(rId) : undefined;
        if (rId && mediaPath && !seenImageRIds.has(rId)) {
          seenImageRIds.add(rId);
          images.push({ mediaPath });
        }
      }
    };

    const walkParagraphNode = (container: Element) => {
      for (let ci = 0; ci < container.children.length; ci++) {
        const child = container.children[ci];
        const ln = child.localName;
        if (ln === 'AlternateContent') {
          const choice = getDirect(child, 'Choice')[0];
          const fallback = getDirect(child, 'Fallback')[0];
          const beforeImgs = images.length;
          const beforeBoxes = bgBoxes.length;
          if (choice) walkParagraphNode(choice);
          if (images.length === beforeImgs && bgBoxes.length === beforeBoxes && fallback) {
            walkParagraphNode(fallback);
          }
        } else if (ln === 'drawing') {
          parseDrawingNode(child);
        } else if (ln === 'pict') {
          parsePictNode(child);
        } else if (ln === 'r') {
          const rPr = getDirect(child, 'rPr')[0] ?? null;
          let rBold = defaultBold;
          let rItalic = defaultItalic;
          let rUnderline = defaultUnderline;
          let rSize = defaultSize;
          let rColor = defaultColor;
          let rHighlight = defaultHighlight;
          if (rPr) {
            const bEl = getDirect(rPr, 'b')[0];
            const iEl = getDirect(rPr, 'i')[0];
            const uEl = getDirect(rPr, 'u')[0];
            const szEl = getDirect(rPr, 'sz')[0];
            const colEl = getDirect(rPr, 'color')[0];
            const hiEl = getDirect(rPr, 'highlight')[0];
            const rShdEl = getDirect(rPr, 'shd')[0];
            if (bEl) rBold = attr(bEl, 'val') !== '0' && attr(bEl, 'val') !== 'false';
            if (iEl) rItalic = attr(iEl, 'val') !== '0' && attr(iEl, 'val') !== 'false';
            if (uEl) rUnderline = (attr(uEl, 'val') ?? 'single') !== 'none';
            if (szEl) {
              const szPt = Number(attr(szEl, 'val') ?? 0) / 2;
              if (szPt >= 7 && szPt <= 48) rSize = szPt;
            }
            const colVal = attr(colEl, 'val');
            if (colVal && /^[0-9a-fA-F]{6}$/.test(colVal)) rColor = `#${colVal}`;
            const hiVal = attr(hiEl, 'val');
            if (hiVal && DOCX_HIGHLIGHT_HEX[hiVal]) rHighlight = DOCX_HIGHLIGHT_HEX[hiVal];
            const rShdFill = attr(rShdEl, 'fill');
            if (!rHighlight && rShdFill && /^[0-9a-fA-F]{6}$/.test(rShdFill) && rShdFill.toLowerCase() !== 'auto') {
              rHighlight = `#${rShdFill}`;
            }
          }

          let rText = '';
          const flushTextChunk = () => {
            if (rText) {
              runLineGroups[runLineGroups.length - 1].push({
                text: rText,
                fontSize: rSize,
                bold: rBold,
                italic: rItalic,
                color: rColor,
                highlight: rHighlight,
                underline: rUnderline,
              });
              rText = '';
            }
          };

          for (let ri = 0; ri < child.children.length; ri++) {
            const rc = child.children[ri];
            if (rc.localName === 'AlternateContent') {
              flushTextChunk();
              const choice = getDirect(rc, 'Choice')[0];
              const fallback = getDirect(rc, 'Fallback')[0];
              const beforeImgs = images.length;
              const beforeBoxes = bgBoxes.length;
              if (choice) walkParagraphNode(choice);
              if (images.length === beforeImgs && bgBoxes.length === beforeBoxes && fallback) {
                walkParagraphNode(fallback);
              }
            } else if (rc.localName === 'drawing') {
              flushTextChunk();
              parseDrawingNode(rc);
            } else if (rc.localName === 'pict') {
              flushTextChunk();
              parsePictNode(rc);
            } else if (rc.localName === 'br') {
              flushTextChunk();
              if (attr(rc, 'type') === 'page') {
                hasPageBreak = true;
              } else {
                runLineGroups.push([]);
              }
            } else if (rc.localName === 't' && rc.textContent) {
              rText += rc.textContent;
            } else if (rc.localName === 'tab') {
              rText += '    ';
            }
          }
          flushTextChunk();
        } else if (ln === 'hyperlink' || ln === 'sdt' || ln === 'sdtContent') {
          walkParagraphNode(child);
        }
      }
    };

    walkParagraphNode(pEl);

    return {
      isHeading,
      defaultSize,
      defaultColor,
      align,
      spaceBeforePt,
      spaceAfterPt,
      lineMul,
      paraBgHex,
      listPrefix,
      indentPt,
      images,
      bgBoxes,
      runLineGroups,
      hasPageBreak,
    };
  };

  for (const node of bodyChildren) {
    if (node.localName === 'p') {
      const info = extractParagraphDetails(node);
      if (info.hasPageBreak && cursorTop > marginTop + 10) {
        newPage();
      }

      // Draw anchored callout background rectangles (<wps:wsp>) before text
      for (const box of info.bgBoxes) {
        const bx = Math.max(8, marginX + box.offsetXPt);
        const bw = Math.min(PAGE_W - bx - 8, box.wPt);
        const topY = Math.max(8, cursorTop + box.offsetYPt);
        const boxH = Math.min(PAGE_H - marginBottom - topY, box.hPt);
        if (bw > 4 && boxH > 4) {
          page.drawRectangle({
            x: bx,
            y: PAGE_H - topY - boxH,
            width: bw,
            height: boxH,
            color: box.fillHex ? parseHexToRgb(box.fillHex) : undefined,
            borderColor: box.strokeHex ? parseHexToRgb(box.strokeHex) : undefined,
            borderWidth: box.strokePt ?? 0.75,
          });
        }
      }

      for (const imgInfo of info.images) {
        const img = await getDocxImage(imgInfo.mediaPath);
        if (!img) continue;
        const cxPt = imgInfo.cxPt ?? img.width * 0.75;
        const cyPt = imgInfo.cyPt ?? img.height * 0.75;
        const availImgW = maxW - info.indentPt;
        const scale = Math.min(
          1,
          availImgW / Math.max(1, cxPt),
          (PAGE_H - marginTop - marginBottom - 20) / Math.max(1, cyPt),
        );
        const drawW = Math.max(24, cxPt * scale);
        const drawH = Math.max(24, cyPt * scale);
        ensureSpace(drawH + 6);
        const drawX =
          info.align === 'center'
            ? marginX + (maxW - drawW) * 0.5
            : info.align === 'right'
              ? PAGE_W - marginRight - drawW
              : marginX + info.indentPt;
        page.drawImage(img, {
          x: drawX,
          y: PAGE_H - cursorTop - drawH,
          width: drawW,
          height: drawH,
        });
        cursorTop += drawH + 8;
      }

      const hasAnyText = info.runLineGroups.some((g) => g.some((r) => r.text.trim().length > 0));
      if (!hasAnyText) {
        if (!info.hasPageBreak && info.images.length === 0) {
          cursorTop += Math.max(6, info.defaultSize * 0.75);
        }
        continue;
      }

      if (info.spaceBeforePt > 0 && cursorTop > marginTop + 2) {
        cursorTop += info.spaceBeforePt;
      }

      const bulletOffset = info.listPrefix
        ? Math.max(
            14,
            measureSafe(fontRegular, sanitizeWinAnsi(info.listPrefix), info.defaultSize) + 2,
          )
        : 0;
      const textStartX = marginX + info.indentPt + bulletOffset;
      const availW = Math.max(40, PAGE_W - marginRight - textStartX);
      let printedBullet = false;

      for (const group of info.runLineGroups) {
        if (group.length === 0) continue;
        const wrapped = wrapStyledRunsForPdf(group, pickFont, availW);
        for (const wl of wrapped) {
          const lineH = wl.maxFontSize * info.lineMul;
          ensureSpace(lineH);
          if (info.paraBgHex) {
            page.drawRectangle({
              x: marginX - 2,
              y: PAGE_H - cursorTop - lineH + 2,
              width: maxW + 4,
              height: lineH,
              color: parseHexToRgb(info.paraBgHex),
            });
          }

          let drawX = textStartX;
          if (info.align === 'center') {
            drawX = marginX + Math.max(0, (maxW - wl.totalWidth) * 0.5);
          } else if (info.align === 'right') {
            drawX = PAGE_W - marginRight - wl.totalWidth;
          } else if (!printedBullet && info.listPrefix) {
            const firstSeg = wl.segments[0];
            page.drawText(sanitizeWinAnsi(info.listPrefix.trim()), {
              x: marginX + Math.max(0, info.indentPt - 2),
              y: PAGE_H - cursorTop - (firstSeg?.fontSize ?? info.defaultSize),
              size: firstSeg?.fontSize ?? info.defaultSize,
              font: firstSeg?.font ?? fontRegular,
              color: firstSeg?.color ?? parseHexToRgb(info.defaultColor),
            });
            printedBullet = true;
          }

          const drawY = PAGE_H - cursorTop - wl.maxFontSize;
          drawStyledLineSegments(page, wl.segments, drawX, drawY);
          cursorTop += lineH;
        }
      }
      cursorTop += info.spaceAfterPt;
    } else if (node.localName === 'tbl') {
      const trs = getDirect(node, 'tr');
      const gridCols = getByLocal(node, 'gridCol');
      const rawColW = gridCols.map((gc) => Number(attr(gc, 'w') ?? 0));
      const totalGridAll = rawColW.reduce((a, b) => a + b, 0);

      interface PreparedTableRow {
        isHeader: boolean;
        cells: Array<{
          xOffset: number;
          cw: number;
          cellBg?: ReturnType<typeof rgb>;
          lines: Array<{
            wl: WrappedRunLine;
            align: 'left' | 'center' | 'right';
            lineH: number;
            bulletText?: string;
            bulletX: number;
            indentPt: number;
          }>;
        }>;
        totalH: number;
      }

      const prepareRow = (tr: Element, rowIdx: number): PreparedTableRow | null => {
        const tcs = getDirect(tr, 'tc');
        if (tcs.length === 0) return null;
        const trPr = getDirect(tr, 'trPr')[0] ?? null;
        const isHeader = Boolean(trPr && getDirect(trPr, 'tblHeader').length > 0);
        let gridCursor = 0;
        let xOffset = 0;
        const preparedCells: PreparedTableRow['cells'] = [];

        for (const tc of tcs) {
          const tcPr = getDirect(tc, 'tcPr')[0] ?? null;
          const spanVal = Math.max(1, Number(attr(tcPr ? getDirect(tcPr, 'gridSpan')[0] : null, 'val') ?? 1));
          let cw = 0;
          if (totalGridAll > 0 && gridCursor + spanVal <= rawColW.length) {
            const sliceW = rawColW.slice(gridCursor, gridCursor + spanVal).reduce((a, b) => a + b, 0);
            cw = (sliceW / totalGridAll) * maxW;
          } else {
            cw = (maxW / Math.max(1, rawColW.length || tcs.length)) * spanVal;
          }
          gridCursor += spanVal;

          const shd = tcPr ? getDirect(tcPr, 'shd')[0] : null;
          const fillHexRaw = attr(shd, 'fill');
          const hasExplicitFill =
            Boolean(fillHexRaw && /^[0-9a-fA-F]{6}$/.test(fillHexRaw) && fillHexRaw.toLowerCase() !== 'auto');
          const resolvedFillHex = hasExplicitFill
            ? `#${fillHexRaw}`
            : (rowIdx === 0 && isHeader ? '#f2f0eb' : undefined);
          const cellBg = resolvedFillHex ? parseHexToRgb(resolvedFillHex) : undefined;
          const cellDefaultColor =
            resolvedFillHex && isDarkHex(resolvedFillHex) ? '#ffffff' : '#1c1f24';

          const cellLines: PreparedTableRow['cells'][number]['lines'] = [];
          const cellStyleDefault: DocxStyleDef = {
            fontSizePt: 9.5,
            bold: isHeader && rowIdx === 0 ? true : undefined,
            color: cellDefaultColor,
            lineSpacingMul: 1.15,
            spaceAfterPt: 2,
          };

          const cellAvailW = Math.max(16, cw - 12);
          for (const cp of getDirect(tc, 'p')) {
            const cInfo = extractParagraphDetails(cp, cellStyleDefault, cellDefaultColor);
            const cBulletW = cInfo.listPrefix
              ? Math.max(11, measureSafe(fontRegular, sanitizeWinAnsi(cInfo.listPrefix), 9.5) + 2)
              : 0;
            const paraWrapW = Math.max(14, cellAvailW - cInfo.indentPt - cBulletW);
            let printed = false;
            for (const grp of cInfo.runLineGroups) {
              if (grp.length === 0) continue;
              const wrapped = wrapStyledRunsForPdf(
                grp.map((r) => ({ ...r, fontSize: Math.min(r.fontSize, 10.5) })),
                pickFont,
                paraWrapW,
              );
              for (const wl of wrapped) {
                cellLines.push({
                  wl,
                  align: cInfo.align,
                  lineH: wl.maxFontSize * 1.32,
                  bulletText: !printed && cInfo.listPrefix ? sanitizeWinAnsi(cInfo.listPrefix.trim()) : undefined,
                  bulletX: cInfo.indentPt,
                  indentPt: cInfo.indentPt + cBulletW,
                });
                printed = true;
              }
            }
          }

          preparedCells.push({ xOffset, cw, cellBg, lines: cellLines });
          xOffset += cw;
        }

        const contentHeights = preparedCells.map((c) => c.lines.reduce((s, l) => s + l.lineH, 0));
        const totalH = Math.max(20, ...contentHeights.map((h) => h + 10));
        return { isHeader, cells: preparedCells, totalH };
      };

      const renderPreparedRow = (row: PreparedTableRow, headerToRepeat?: PreparedTableRow) => {
        const usableH = PAGE_H - marginTop - marginBottom;
        // Normal row fits on one page
        if (row.totalH <= usableH) {
          if (cursorTop + row.totalH > PAGE_H - marginBottom && cursorTop > marginTop + 2) {
            newPage();
            if (headerToRepeat) {
              renderPreparedRow(headerToRepeat);
            }
          }
          for (const ce of row.cells) {
            const cx = marginX + ce.xOffset;
            page.drawRectangle({
              x: cx,
              y: PAGE_H - cursorTop - row.totalH,
              width: ce.cw,
              height: row.totalH,
              color: ce.cellBg,
              borderColor: rgb(0.74, 0.74, 0.72),
              borderWidth: 0.65,
            });
            let ty = cursorTop + 5;
            for (const cl of ce.lines) {
              let dx = cx + 6 + cl.indentPt;
              if (cl.align === 'center') {
                dx = cx + Math.max(4, (ce.cw - cl.wl.totalWidth) * 0.5);
              } else if (cl.align === 'right') {
                dx = cx + Math.max(4, ce.cw - 6 - cl.wl.totalWidth);
              } else if (cl.bulletText) {
                const fs = cl.wl.segments[0]?.fontSize ?? 9.5;
                page.drawText(cl.bulletText, {
                  x: cx + 6 + cl.bulletX,
                  y: PAGE_H - ty - fs,
                  size: fs,
                  font: cl.wl.segments[0]?.font ?? fontRegular,
                  color: cl.wl.segments[0]?.color ?? rgb(0.11, 0.12, 0.14),
                });
              }
              drawStyledLineSegments(page, cl.wl.segments, dx, PAGE_H - ty - cl.wl.maxFontSize);
              ty += cl.lineH;
            }
          }
          cursorTop += row.totalH;
          return;
        }

        // Tall row: slice cleanly across page breaks
        const lineCursorByCell = row.cells.map(() => 0);
        while (lineCursorByCell.some((idx, ci) => idx < row.cells[ci].lines.length)) {
          let availSliceH = PAGE_H - marginBottom - cursorTop;
          if (availSliceH < 36) {
            newPage();
            if (headerToRepeat) {
              renderPreparedRow(headerToRepeat);
            }
            availSliceH = PAGE_H - marginBottom - cursorTop;
          }
          const sliceCounts = row.cells.map((ce, ci) => {
            let hUsed = 10;
            let count = 0;
            for (let li = lineCursorByCell[ci]; li < ce.lines.length; li++) {
              const lh = ce.lines[li].lineH;
              if (count > 0 && hUsed + lh > availSliceH) break;
              hUsed += lh;
              count++;
            }
            return count;
          });
          const sliceHeights = row.cells.map((ce, ci) => {
            const start = lineCursorByCell[ci];
            const end = start + sliceCounts[ci];
            let h = 10;
            for (let li = start; li < end; li++) h += ce.lines[li].lineH;
            return h;
          });
          const sliceH = Math.max(20, Math.min(availSliceH, Math.max(...sliceHeights)));

          for (let ci = 0; ci < row.cells.length; ci++) {
            const ce = row.cells[ci];
            const cx = marginX + ce.xOffset;
            page.drawRectangle({
              x: cx,
              y: PAGE_H - cursorTop - sliceH,
              width: ce.cw,
              height: sliceH,
              color: ce.cellBg,
              borderColor: rgb(0.74, 0.74, 0.72),
              borderWidth: 0.65,
            });
            let ty = cursorTop + 5;
            const start = lineCursorByCell[ci];
            const end = start + sliceCounts[ci];
            for (let li = start; li < end; li++) {
              const cl = ce.lines[li];
              let dx = cx + 6 + cl.indentPt;
              if (cl.align === 'center') dx = cx + Math.max(4, (ce.cw - cl.wl.totalWidth) * 0.5);
              else if (cl.align === 'right') dx = cx + Math.max(4, ce.cw - 6 - cl.wl.totalWidth);
              else if (cl.bulletText) {
                const fs = cl.wl.segments[0]?.fontSize ?? 9.5;
                page.drawText(cl.bulletText, {
                  x: cx + 6 + cl.bulletX,
                  y: PAGE_H - ty - fs,
                  size: fs,
                  font: cl.wl.segments[0]?.font ?? fontRegular,
                  color: cl.wl.segments[0]?.color ?? rgb(0.11, 0.12, 0.14),
                });
              }
              drawStyledLineSegments(page, cl.wl.segments, dx, PAGE_H - ty - cl.wl.maxFontSize);
              ty += cl.lineH;
            }
            lineCursorByCell[ci] = end;
          }
          cursorTop += sliceH;
        }
      };

      let headerRow: PreparedTableRow | undefined;
      for (let rIdx = 0; rIdx < trs.length; rIdx++) {
        const prepared = prepareRow(trs[rIdx], rIdx);
        if (!prepared) continue;
        if (rIdx === 0 && prepared.isHeader) headerRow = prepared;
        renderPreparedRow(prepared, rIdx > 0 ? headerRow : undefined);
      }
      cursorTop += 10;
    }
  }

  if (hasFooterPageNum) {
    const pages = pdfDoc.getPages();
    pages.forEach((p, idx) => {
      const label = `${idx + 1}`;
      const w = measureSafe(fontRegular, label, 9.5);
      p.drawText(label, {
        x: PAGE_W - marginRight - w,
        y: Math.max(16, marginBottom * 0.45),
        size: 9.5,
        font: fontRegular,
        color: rgb(0.45, 0.48, 0.52),
      });
    });
  }

  return pdfDoc.save();
}

function colRefToIndex(ref: string | null, fallbackIdx: number): number {
  if (!ref) return fallbackIdx;
  const letters = ref.replace(/[^A-Za-z]/g, '').toUpperCase();
  if (!letters) return fallbackIdx;
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

async function convertXlsxToPdf(bytes: ArrayBuffer, title: string): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes);
  const sharedStrXml = await zip.file('xl/sharedStrings.xml')?.async('string');
  const sharedStrings: string[] = [];
  if (sharedStrXml) {
    const sDoc = new DOMParser().parseFromString(sharedStrXml, 'application/xml');
    for (const si of Array.from(sDoc.getElementsByTagName('*')).filter((el) => el.localName === 'si')) {
      const ts = Array.from(si.getElementsByTagName('*')).filter((el) => el.localName === 't');
      sharedStrings.push(ts.map((t) => t.textContent ?? '').join(''));
    }
  }

  const sheetNames: string[] = [];
  const wbXml = await zip.file('xl/workbook.xml')?.async('string');
  if (wbXml) {
    const wbDoc = new DOMParser().parseFromString(wbXml, 'application/xml');
    for (const sEl of Array.from(wbDoc.getElementsByTagName('*')).filter((el) => el.localName === 'sheet')) {
      const sName = sEl.getAttribute('name');
      if (sName) sheetNames.push(sName);
    }
  }

  const sheetFiles = Object.keys(zip.files)
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
    .sort((a, b) => {
      const na = Number(a.match(/sheet(\d+)\.xml/i)?.[1] ?? 0);
      const nb = Number(b.match(/sheet(\d+)\.xml/i)?.[1] ?? 0);
      return na - nb;
    });

  const PAGE_W = 841.89;
  const PAGE_H = 595.28;
  const rowH = 22;
  const rowsPerPage = Math.floor((PAGE_H - 76) / rowH);

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(sanitizeWinAnsi(title));
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Courier);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  for (let idx = 0; idx < sheetFiles.length; idx++) {
    const xml = await zip.file(sheetFiles[idx])?.async('string');
    if (!xml) continue;
    const sDoc = new DOMParser().parseFromString(xml, 'application/xml');
    const rows: string[][] = [];
    let maxColIdx = 0;

    for (const rowEl of Array.from(sDoc.getElementsByTagName('*')).filter((el) => el.localName === 'row')) {
      const rowCells: string[] = [];
      let nextSeqIdx = 0;
      for (const cEl of Array.from(rowEl.children).filter((el) => el.localName === 'c')) {
        const colIdx = colRefToIndex(cEl.getAttribute('r'), nextSeqIdx);
        nextSeqIdx = colIdx + 1;
        const type = cEl.getAttribute('t');
        const vEl = Array.from(cEl.children).find((el) => el.localName === 'v');
        const isEl = Array.from(cEl.children).find((el) => el.localName === 'is');
        let val = '';
        if (type === 's') val = sharedStrings[Number(vEl?.textContent ?? -1)] ?? '';
        else if (type === 'inlineStr' && isEl) {
          val = Array.from(isEl.getElementsByTagName('*'))
            .filter((el) => el.localName === 't')
            .map((t) => t.textContent ?? '')
            .join('');
        } else if (type === 'b') val = vEl?.textContent === '1' ? 'TRUE' : 'FALSE';
        else val = vEl?.textContent ?? '';

        while (rowCells.length <= colIdx) rowCells.push('');
        rowCells[colIdx] = val;
        if (val.length > 0 && colIdx > maxColIdx) maxColIdx = colIdx;
      }
      if (rowCells.some((v) => v.length > 0)) rows.push(rowCells);
    }

    const colCount = Math.max(1, Math.min(12, maxColIdx + 1));
    const maxLens = Array.from({ length: colCount }, (_, c) =>
      Math.min(40, Math.max(8, ...rows.map((r) => (r[c] ?? '').length))),
    );
    const totalLen = maxLens.reduce((a, b) => a + b, 0) || colCount;
    const availW = PAGE_W - 56;
    const colWidths = maxLens.map((l) => (l / totalLen) * availW);
    const sheetTitle = sheetNames[idx] || `Sheet ${idx + 1}`;

    const chunks: string[][][] = rows.length === 0 ? [[]] : [];
    for (let s = 0; s < rows.length; s += rowsPerPage) {
      chunks.push(rows.slice(s, s + rowsPerPage));
    }

    for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
      const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      const headerLabel = chunks.length > 1 ? `${title} - ${sheetTitle} (${cIdx + 1})` : `${title} - ${sheetTitle}`;
      page.drawText(sanitizeWinAnsi(headerLabel), {
        x: 28,
        y: PAGE_H - 34,
        size: 12,
        font: fontBold,
        color: rgb(0.11, 0.12, 0.14),
      });

      let yTop = 48;
      const slice = chunks[cIdx];
      for (let r = 0; r < slice.length; r++) {
        const row = slice[r];
        let x = 28;
        for (let c = 0; c < colCount; c++) {
          const cw = colWidths[c];
          page.drawRectangle({
            x,
            y: PAGE_H - yTop - rowH,
            width: cw,
            height: rowH,
            color: r === 0 && cIdx === 0 ? rgb(0.95, 0.94, 0.92) : undefined,
            borderColor: rgb(0.8, 0.81, 0.82),
            borderWidth: 0.6,
          });
          const rawVal = sanitizeWinAnsi(row[c] ?? '');
          const cellFont = r === 0 && cIdx === 0 ? fontBold : fontRegular;
          const maxTextW = Math.max(12, cw - 8);
          let cellSize = 8.5;
          while (cellSize > 6 && !pdfTextFits(cellFont, rawVal, cellSize, maxTextW)) {
            cellSize = Math.max(6, cellSize - 0.5);
          }
          let lines = wrapCellTextForPdf(rawVal, cellFont, cellSize, maxTextW);
          while (lines.length > 2 && cellSize > 6) {
            cellSize = Math.max(6, cellSize - 0.5);
            lines = wrapCellTextForPdf(rawVal, cellFont, cellSize, maxTextW);
          }
          if (lines.length > 0) {
            const lineH = cellSize + 0.8;
            const totalTextH = (lines.length - 1) * lineH + cellSize;
            const topPad = Math.max(0, (rowH - totalTextH) / 2);
            const firstBaselineY = PAGE_H - yTop - topPad - cellSize;
            lines.forEach((line, li) => {
              page.drawText(line, {
                x: x + 4,
                y: firstBaselineY - li * lineH,
                size: cellSize,
                font: cellFont,
                color: rgb(0.11, 0.12, 0.14),
              });
            });
          }
          x += cw;
        }
        yTop += rowH;
      }
    }
  }

  if (pdfDoc.getPageCount() === 0) {
    pdfDoc.addPage([PAGE_W, PAGE_H]);
  }
  return pdfDoc.save();
}

/**
 * Converts PPTX/DOCX/XLSX into a canonical PDF. The server converter is used
 * when configured and authenticated; otherwise the existing on-device renderer
 * runs and is explicitly reported as a fallback.
 */
export type OfficeConversionMode = 'server' | 'client-fallback';

export interface OfficeConversionResult {
  bytes: Uint8Array;
  mode: OfficeConversionMode;
  /**
   * Whether /api/convert was actually called. Signed-out imports never reach
   * the server, so their fallback must not be described as a server failure.
   */
  serverAttempted: boolean;
}

/** Import-banner suffix that states exactly which converter produced the PDF. */
export function describeOfficeConversion(
  result: Pick<OfficeConversionResult, 'mode' | 'serverAttempted'> | null | undefined,
): string {
  if (!result) return '';
  if (result.mode === 'server') return ' — converted on server';
  return result.serverAttempted
    ? ' — on-device fallback (server converter unavailable)'
    : ' — on-device fallback (sign in to try server conversion)';
}

function canAttemptServerConvert(authToken?: string | null): boolean {
  return Boolean(
    authToken &&
      typeof window !== 'undefined' &&
      typeof fetch === 'function' &&
      window.location?.protocol?.startsWith('http'),
  );
}

export async function convertOfficeToCanonicalPdf(
  file: { name: string; bytes: ArrayBuffer },
  opts?: { authToken?: string | null },
): Promise<OfficeConversionResult | null> {
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.pptx') && !lower.endsWith('.docx') && !lower.endsWith('.xlsx')) {
    return null;
  }

  const serverAttempted = canAttemptServerConvert(opts?.authToken);
  const serverBytes = serverAttempted ? await tryServerConvert(file, opts?.authToken) : null;
  if (serverBytes) {
    return { bytes: serverBytes, mode: 'server', serverAttempted: true };
  }

  try {
    let bytes: Uint8Array | null = null;
    if (lower.endsWith('.pptx')) bytes = await convertPptxToPdf(file.bytes, file.name);
    else if (lower.endsWith('.docx')) bytes = await convertDocxToPdf(file.bytes, file.name);
    else if (lower.endsWith('.xlsx')) bytes = await convertXlsxToPdf(file.bytes, file.name);
    return bytes ? { bytes, mode: 'client-fallback', serverAttempted } : null;
  } catch {
    return null;
  }
}
