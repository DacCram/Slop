import JSZip from 'jszip';
import { drawPaperTemplate } from '../ink/renderer';
import type { PaperTemplate } from '../ink/types';
import { loadPdfFromBuffer } from './pdfDocument';
import { loadPptxFromBuffer } from './pptxDocument';
import type { PrintoutDocument, PrintoutPageInfo } from './types';

const A4_WIDTH = 794;
const A4_HEIGHT = 1123;

export function createPaperDocument(
  template: PaperTemplate,
  dimensions?: { width: number; height: number; paperColor?: string; lineColor?: string },
): PrintoutDocument {
  const w = dimensions?.width ?? A4_WIDTH;
  const h = dimensions?.height ?? A4_HEIGHT;
  return {
    id: `paper:${template}:${w}x${h}`,
    name: `Paper (${template})`,
    kind: 'paper',
    pageCount: 1,
    getPageInfo(): PrintoutPageInfo {
      return {
        index: 0,
        width: w,
        height: h,
        label: template.charAt(0).toUpperCase() + template.slice(1),
      };
    },
    async renderPage(_index, canvas, backingScale, options): Promise<void> {
      const pixelW = Math.max(1, Math.round(w * backingScale));
      const pixelH = Math.max(1, Math.round(h * backingScale));
      if (canvas.width !== pixelW) canvas.width = pixelW;
      if (canvas.height !== pixelH) canvas.height = pixelH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      drawPaperTemplate(ctx, w, h, template, options?.darkPaper ?? false, backingScale, {
        paperColor: dimensions?.paperColor,
        lineColor: dimensions?.lineColor,
      });
    },
  };
}

export async function loadImageDocument(file: File): Promise<PrintoutDocument> {
  const url = URL.createObjectURL(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Unable to decode image'));
    el.src = url;
  });

  const targetW = img.naturalWidth >= img.naturalHeight ? 960 : 794;
  const scale = targetW / Math.max(1, img.naturalWidth);
  const logicalW = Math.round(img.naturalWidth * scale);
  const logicalH = Math.round(img.naturalHeight * scale);

  return {
    id: `image:${file.name}:${file.size}`,
    name: file.name,
    kind: 'image',
    pageCount: 1,
    getPageInfo(): PrintoutPageInfo {
      return { index: 0, width: logicalW, height: logicalH, label: 'Image' };
    },
    async renderPage(_index, canvas, backingScale): Promise<void> {
      const pixelW = Math.max(1, Math.round(logicalW * backingScale));
      const pixelH = Math.max(1, Math.round(logicalH * backingScale));
      if (canvas.width !== pixelW) canvas.width = pixelW;
      if (canvas.height !== pixelH) canvas.height = pixelH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.setTransform(backingScale, 0, 0, backingScale, 0, 0);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, logicalW, logicalH);
      ctx.drawImage(img, 0, 0, logicalW, logicalH);
      ctx.restore();
    },
    dispose(): void {
      URL.revokeObjectURL(url);
    },
  };
}

type DocxDrawOp =
  | { kind: 'text'; text: string; x: number; y: number; fontSize: number; bold: boolean }
  | {
      kind: 'rect';
      x: number;
      y: number;
      w: number;
      h: number;
      fill?: string;
      stroke?: string;
    };

function wrapWords(
  mCtx: CanvasRenderingContext2D | null,
  text: string,
  maxW: number,
  fontSize: number,
  bold: boolean,
): string[] {
  if (!text) return [''];
  if (mCtx) {
    mCtx.font = `${bold ? '700 ' : '400 '}${fontSize}px "Plus Jakarta Sans", sans-serif`;
  }
  const words = text.split(/\s+/);
  let line = '';
  const lines: string[] = [];
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    const width = mCtx ? mCtx.measureText(test).width : test.length * fontSize * 0.52;
    if (width > maxW && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines.length > 0 ? lines : [''];
}

export async function loadDocxDocument(
  buffer: ArrayBuffer | Uint8Array,
  name: string,
): Promise<PrintoutDocument> {
  const zip = await JSZip.loadAsync(buffer);
  const docXml = await zip.file('word/document.xml')?.async('string');
  if (!docXml) {
    throw new Error('Invalid DOCX file: missing word/document.xml');
  }

  const parsed = new DOMParser().parseFromString(docXml, 'application/xml');
  const body = Array.from(parsed.getElementsByTagName('*')).find((el) => el.localName === 'body');
  const bodyChildren = body
    ? Array.from(body.children)
    : Array.from(parsed.getElementsByTagName('*')).filter((el) => el.localName === 'p');

  const marginX = 56;
  const marginY = 56;
  const maxW = A4_WIDTH - marginX * 2;
  const pages: DocxDrawOp[][] = [[]];
  const allTextChunks: string[] = [];
  let cursorY = marginY;

  const measureCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  const mCtx = measureCanvas?.getContext('2d') ?? null;

  const ensureSpace = (neededH: number) => {
    if (cursorY + neededH > A4_HEIGHT - marginY) {
      pages.push([]);
      cursorY = marginY;
    }
  };

  for (const node of bodyChildren) {
    if (node.localName === 'p') {
      const pStyle = Array.from(node.getElementsByTagName('*')).find((el) => el.localName === 'pStyle');
      const styleVal = pStyle?.getAttribute('w:val') ?? pStyle?.getAttribute('val') ?? '';
      const isHeading = /Heading|Title/i.test(styleVal);
      const isBullet = Array.from(node.getElementsByTagName('*')).some((el) => el.localName === 'numPr');
      const textNodes = Array.from(node.getElementsByTagName('*')).filter((el) => el.localName === 't');
      const rawText = textNodes.map((t) => t.textContent ?? '').join('').trim();
      if (!rawText) continue;

      const fontSize = isHeading ? 19 : 13.5;
      const text = isBullet ? `• ${rawText}` : rawText;
      allTextChunks.push(text);
      const lines = wrapWords(mCtx, text, maxW, fontSize, isHeading);
      const lineH = fontSize * 1.45;

      for (const l of lines) {
        ensureSpace(lineH);
        pages[pages.length - 1].push({
          kind: 'text',
          text: l,
          x: marginX,
          y: cursorY,
          fontSize,
          bold: isHeading,
        });
        cursorY += lineH;
      }
      cursorY += isHeading ? 12 : 8;
    } else if (node.localName === 'tbl') {
      const trs = Array.from(node.children).filter((el) => el.localName === 'tr');
      const gridCols = Array.from(node.getElementsByTagName('*')).filter((el) => el.localName === 'gridCol');
      const rawColW = gridCols.map((gc) => Number(gc.getAttribute('w:w') ?? gc.getAttribute('w') ?? 0));

      for (let rIdx = 0; rIdx < trs.length; rIdx++) {
        const tcs = Array.from(trs[rIdx].children).filter((el) => el.localName === 'tc');
        if (tcs.length === 0) continue;
        const totalGrid = rawColW.slice(0, tcs.length).reduce((a, b) => a + b, 0);
        const colWidths =
          totalGrid > 0 && rawColW.length >= tcs.length
            ? tcs.map((_, ci) => (rawColW[ci] / totalGrid) * maxW)
            : tcs.map(() => maxW / tcs.length);

        const fontSize = 11.5;
        const lineH = fontSize * 1.38;
        const cellEntries = tcs.map((tc, ci) => {
          const cellText = Array.from(tc.getElementsByTagName('*'))
            .filter((el) => el.localName === 'p')
            .map((p) =>
              Array.from(p.getElementsByTagName('*'))
                .filter((el) => el.localName === 't')
                .map((t) => t.textContent ?? '')
                .join('')
                .trim(),
            )
            .filter(Boolean)
            .join('\n');
          allTextChunks.push(cellText);
          const cw = colWidths[ci];
          const wrapped = cellText
            .split('\n')
            .flatMap((para) => wrapWords(mCtx, para, Math.max(24, cw - 12), fontSize, rIdx === 0));
          return { cw, wrapped };
        });

        const maxLines = Math.max(1, ...cellEntries.map((c) => c.wrapped.length));
        const rowH = Math.max(28, maxLines * lineH + 12);
        ensureSpace(rowH);

        let cx = marginX;
        for (const ce of cellEntries) {
          pages[pages.length - 1].push({
            kind: 'rect',
            x: cx,
            y: cursorY,
            w: ce.cw,
            h: rowH,
            fill: rIdx === 0 ? '#f3f1ec' : undefined,
            stroke: 'rgba(28, 31, 36, 0.24)',
          });
          let ty = cursorY + 6;
          for (const line of ce.wrapped) {
            if (line) {
              pages[pages.length - 1].push({
                kind: 'text',
                text: line,
                x: cx + 6,
                y: ty,
                fontSize,
                bold: rIdx === 0,
              });
            }
            ty += lineH;
          }
          cx += ce.cw;
        }
        cursorY += rowH;
      }
      cursorY += 12;
    }
  }

  return {
    id: `docx:${name}:${pages.length}`,
    name,
    kind: 'docx',
    pageCount: Math.max(1, pages.length),
    getPageInfo(index): PrintoutPageInfo {
      const clamped = Math.max(0, Math.min(pages.length - 1, index));
      return { index: clamped, width: A4_WIDTH, height: A4_HEIGHT, label: `Page ${clamped + 1}` };
    },
    async renderPage(index, canvas, backingScale): Promise<void> {
      const clamped = Math.max(0, Math.min(pages.length - 1, index));
      const pixelW = Math.round(A4_WIDTH * backingScale);
      const pixelH = Math.round(A4_HEIGHT * backingScale);
      if (canvas.width !== pixelW) canvas.width = pixelW;
      if (canvas.height !== pixelH) canvas.height = pixelH;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.setTransform(backingScale, 0, 0, backingScale, 0, 0);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, A4_WIDTH, A4_HEIGHT);
      ctx.textBaseline = 'top';

      for (const op of pages[clamped] ?? []) {
        if (op.kind === 'rect') {
          if (op.fill) {
            ctx.fillStyle = op.fill;
            ctx.fillRect(op.x, op.y, op.w, op.h);
          }
          if (op.stroke) {
            ctx.strokeStyle = op.stroke;
            ctx.lineWidth = 0.85;
            ctx.strokeRect(op.x, op.y, op.w, op.h);
          }
        } else {
          ctx.fillStyle = '#1c1f24';
          ctx.font = `${op.bold ? '700 ' : '400 '}${op.fontSize}px "Plus Jakarta Sans", sans-serif`;
          ctx.fillText(op.text, op.x, op.y);
        }
      }
      ctx.restore();
    },
    async extractAllText(): Promise<string> {
      return allTextChunks.filter(Boolean).join('\n');
    },
  };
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

export async function loadXlsxDocument(
  buffer: ArrayBuffer | Uint8Array,
  name: string,
): Promise<PrintoutDocument> {
  const zip = await JSZip.loadAsync(buffer);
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

  const PAGE_W = 1123;
  const PAGE_H = 794;
  const rowH = 28;
  const rowsPerPage = Math.floor((PAGE_H - 96) / rowH);

  interface XlsxPageSlice {
    title: string;
    rows: string[][];
    colCount: number;
    colWidths: number[];
  }
  const pageSlices: XlsxPageSlice[] = [];
  const allTextChunks: string[] = [];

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

        if (type === 's') {
          val = sharedStrings[Number(vEl?.textContent ?? -1)] ?? '';
        } else if (type === 'inlineStr' && isEl) {
          val = Array.from(isEl.getElementsByTagName('*'))
            .filter((el) => el.localName === 't')
            .map((t) => t.textContent ?? '')
            .join('');
        } else if (type === 'b') {
          val = vEl?.textContent === '1' ? 'TRUE' : 'FALSE';
        } else {
          val = vEl?.textContent ?? '';
        }

        while (rowCells.length <= colIdx) rowCells.push('');
        rowCells[colIdx] = val;
        if (val.length > 0 && colIdx > maxColIdx) maxColIdx = colIdx;
      }
      if (rowCells.some((v) => v.length > 0)) {
        rows.push(rowCells);
        allTextChunks.push(rowCells.filter(Boolean).join(' | '));
      }
    }

    const colCount = Math.max(1, Math.min(12, maxColIdx + 1));
    const maxLens = Array.from({ length: colCount }, (_, c) =>
      Math.max(8, Math.min(40, ...rows.map((r) => (r[c] ?? '').length))),
    );
    const totalLen = maxLens.reduce((a, b) => a + b, 0) || colCount;
    const availW = PAGE_W - 72;
    const colWidths = maxLens.map((l) => (l / totalLen) * availW);
    const sheetTitle = sheetNames[idx] || `Sheet ${idx + 1}`;

    if (rows.length === 0) {
      pageSlices.push({ title: sheetTitle, rows: [], colCount, colWidths });
    } else {
      for (let start = 0; start < rows.length; start += rowsPerPage) {
        pageSlices.push({
          title: rows.length > rowsPerPage ? `${sheetTitle} (${Math.floor(start / rowsPerPage) + 1})` : sheetTitle,
          rows: rows.slice(start, start + rowsPerPage),
          colCount,
          colWidths,
        });
      }
    }
  }

  return {
    id: `xlsx:${name}:${pageSlices.length}`,
    name,
    kind: 'xlsx',
    pageCount: Math.max(1, pageSlices.length),
    getPageInfo(index): PrintoutPageInfo {
      const clamped = Math.max(0, Math.min(pageSlices.length - 1, index));
      return {
        index: clamped,
        width: PAGE_W,
        height: PAGE_H,
        label: pageSlices[clamped]?.title ?? 'Sheet 1',
      };
    },
    async renderPage(index, canvas, backingScale): Promise<void> {
      const clamped = Math.max(0, Math.min(pageSlices.length - 1, index));
      const sheet = pageSlices[clamped];
      const pixelW = Math.round(PAGE_W * backingScale);
      const pixelH = Math.round(PAGE_H * backingScale);
      if (canvas.width !== pixelW) canvas.width = pixelW;
      if (canvas.height !== pixelH) canvas.height = pixelH;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.setTransform(backingScale, 0, 0, backingScale, 0, 0);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, PAGE_W, PAGE_H);

      if (sheet) {
        ctx.fillStyle = '#1c1f24';
        ctx.font = '700 15px "Plus Jakarta Sans", sans-serif';
        ctx.textBaseline = 'top';
        ctx.fillText(`${name} - ${sheet.title}`, 36, 28);

        let y = 60;
        for (let r = 0; r < sheet.rows.length && y + rowH <= PAGE_H - 28; r++) {
          const row = sheet.rows[r];
          let x = 36;
          for (let c = 0; c < sheet.colCount; c++) {
            const cw = sheet.colWidths[c];
            if (r === 0) {
              ctx.fillStyle = '#f3f1ec';
              ctx.fillRect(x, y, cw, rowH);
            }
            ctx.strokeStyle = 'rgba(28, 31, 36, 0.2)';
            ctx.lineWidth = 0.75;
            ctx.strokeRect(x, y, cw, rowH);

            ctx.fillStyle = '#1c1f24';
            ctx.font = `${r === 0 ? '600 ' : '400 '}11px "JetBrains Mono", monospace`;
            const rawVal = row[c] ?? '';
            const maxChars = Math.max(4, Math.floor((cw - 10) / 6.6));
            const val = rawVal.length > maxChars ? `${rawVal.slice(0, maxChars - 1)}…` : rawVal;
            ctx.fillText(val, x + 5, y + 8);
            x += cw;
          }
          y += rowH;
        }
      }
      ctx.restore();
    },
    async extractAllText(): Promise<string> {
      return allTextChunks.join('\n');
    },
  };
}

export async function loadDocumentFromFile(file: File): Promise<PrintoutDocument> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) {
    return loadPdfFromBuffer(await file.arrayBuffer(), file.name);
  }
  if (lower.endsWith('.pptx')) {
    return loadPptxFromBuffer(await file.arrayBuffer(), file.name);
  }
  if (lower.endsWith('.docx')) {
    return loadDocxDocument(await file.arrayBuffer(), file.name);
  }
  if (lower.endsWith('.xlsx')) {
    return loadXlsxDocument(await file.arrayBuffer(), file.name);
  }
  if (/\.(png|jpe?g|webp|gif|svg)$/i.test(lower)) {
    return loadImageDocument(file);
  }
  throw new Error(`Unsupported file format for "${file.name}". Try PDF, PPTX, DOCX, XLSX, or an image.`);
}
