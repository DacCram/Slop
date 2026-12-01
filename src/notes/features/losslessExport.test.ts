// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import {
  PDFDocument,
  PDFName,
  StandardFonts,
  concatTransformationMatrix,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
} from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { createSplShape, createTAccountShape } from '../accounting/accountingShapes';
import { clearMemoryFallbackForTests, saveBlobRecord } from '../data/idbStore';
import type { NotePage } from '../data/types';
import { convertOfficeToCanonicalPdf } from '../docs/officeToPdf';
import { inspectPdfPageImages, loadPdfFromBuffer } from '../docs/pdfDocument';
import {
  attachNormalizedCoordinates,
  convertLegacyPixelStrokesToNormalized,
  resolveStrokeToPageRect,
  type PlacedPageRect,
} from '../ink/coordinates';
import type { InkStroke } from '../ink/types';
import {
  exportPagesToPdfBytes,
  exportPageToSvgString,
  patchPngDpiMetadata,
} from './exportPage';

// Minimal valid 1x1 white PNG (67 bytes)
const MINIMAL_1X1_PNG = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0,
  0, 0, 144, 119, 83, 222, 0, 0, 0, 12, 73, 68, 65, 84, 8, 215, 99, 248, 255, 255, 63, 0, 5, 254,
  2, 254, 220, 204, 89, 231, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
]);

function makeStroke(id: string, pts: Array<[number, number]>, tool: 'pen' | 'highlighter' = 'pen'): InkStroke {
  const points = pts.map(([x, y], i) => ({ x, y, p: 0.65, tx: 0, ty: 0, t: i * 10 }));
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return {
    id,
    tool,
    color: tool === 'highlighter' ? '#FFF033' : '#1d4ed8',
    size: tool === 'highlighter' ? 18 : 3,
    opacity: 1,
    points,
    createdAt: 1,
    bbox: {
      minX: Math.min(...xs) - 4,
      minY: Math.min(...ys) - 4,
      maxX: Math.max(...xs) + 4,
      maxY: Math.max(...ys) + 4,
    },
  };
}

function makeBasePage(overrides?: Partial<NotePage>): NotePage {
  return {
    id: 'pg_test_1',
    notebookId: 'nb_1',
    sectionId: 'sec_1',
    title: 'Seminar Notes',
    order: 0,
    paperTemplate: 'lined',
    paperSize: 'continuous',
    paperOrientation: 'portrait',
    strokes: [],
    textBoxes: [],
    tables: [],
    shapes: [],
    accountingShapes: [],
    images: [],
    printouts: [],
    outline: [],
    tags: [],
    audioClips: [],
    ocrText: '',
    versions: [],
    createdAt: 1,
    updatedAt: '1',
    updatedWallMs: 1,
    ...overrides,
  };
}

/** Deterministic incompressible bytes (LCG), so sizes are stable across runs. */
function noiseBytes(n: number, seed: number): Uint8Array {
  const out = new Uint8Array(n);
  let s = seed >>> 0;
  for (let i = 0; i < n; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    out[i] = s >>> 24;
  }
  return out;
}

/**
 * A handout-like PDF: every page shares ONE embedded font program and ONE image, the way
 * lecture slides reuse a logo and a font. Per-page copying writes them once per page.
 */
async function buildSharedResourcePdf(pageCount: number): Promise<Uint8Array> {
  const src = await PDFDocument.create();
  const helvetica = await src.embedFont(StandardFonts.Helvetica);
  const ctx = src.context;
  const fontFileRef = ctx.register(ctx.stream(noiseBytes(60_000, 7), { Length1: 60_000 }));
  const descriptorRef = ctx.register(
    ctx.obj({
      Type: 'FontDescriptor',
      FontName: 'SharedHandoutFont',
      Flags: 32,
      FontBBox: [0, -200, 1000, 800],
      ItalicAngle: 0,
      Ascent: 800,
      Descent: -200,
      CapHeight: 700,
      StemV: 80,
      FontFile2: fontFileRef,
    }),
  );
  const sharedFontRef = ctx.register(
    ctx.obj({
      Type: 'Font',
      Subtype: 'TrueType',
      BaseFont: 'SharedHandoutFont',
      FirstChar: 32,
      LastChar: 32,
      Widths: [250],
      FontDescriptor: descriptorRef,
    }),
  );
  const imageRef = ctx.register(
    ctx.stream(noiseBytes(200 * 200, 11), {
      Type: 'XObject',
      Subtype: 'Image',
      Width: 200,
      Height: 200,
      ColorSpace: 'DeviceGray',
      BitsPerComponent: 8,
    }),
  );
  for (let i = 0; i < pageCount; i++) {
    const p = src.addPage([612, 792]);
    p.drawText(`Shared resources page ${i + 1}`, { x: 48, y: 720, size: 14, font: helvetica });
    p.node.setFontDictionary(PDFName.of('FShared'), sharedFontRef);
    p.node.setXObject(PDFName.of('ImShared'), imageRef);
    p.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(200, 0, 0, 200, 48, 400),
      drawObject('ImShared'),
      popGraphicsState(),
    );
  }
  return src.save();
}

async function pageTexts(bytes: Uint8Array): Promise<string[]> {
  const doc = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
  const out: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const items = (await (await doc.getPage(i)).getTextContent()).items;
    out.push(items.map((it) => ('str' in it ? it.str : '')).join(' '));
  }
  return out;
}

describe('Lossless PDF, Normalised Coordinates, Office->PDF, & 300-DPI Export', () => {
  beforeEach(() => {
    clearMemoryFallbackForTests();
  });

  it('attaches and resolves normalized page coordinates cleanly across page resizes/relinks', () => {
    const oldRect: PlacedPageRect = {
      printoutId: 'pr_1',
      pageIndex: 0,
      x: 40,
      y: 100,
      width: 760,
      height: 980,
      rawWidthPt: 612,
      rawHeightPt: 792,
    };

    const onPageStroke = makeStroke('s1', [
      [230, 345],
      [420, 590],
    ]);
    const outsideStroke = makeStroke('s2', [
      [900, 300],
      [1000, 350],
    ]);

    const attached = attachNormalizedCoordinates(onPageStroke, [oldRect]);
    expect(attached.coordSpace).toBe('normalized-page');
    expect(attached.printoutId).toBe('pr_1');
    expect(attached.printoutPageIndex).toBe(0);
    expect(attached.normalizedPoints?.[0].nx).toBeCloseTo((230 - 40) / 760, 4);
    expect(attached.normalizedPoints?.[0].ny).toBeCloseTo((345 - 100) / 980, 4);

    const untouched = attachNormalizedCoordinates(outsideStroke, [oldRect]);
    expect(untouched.coordSpace).toBeUndefined();

    // Relinked rect moved & scaled 2x
    const newRect: PlacedPageRect = {
      printoutId: 'pr_1',
      pageIndex: 0,
      x: 80,
      y: 200,
      width: 1520,
      height: 1960,
      rawWidthPt: 612,
      rawHeightPt: 792,
    };
    const resolved = resolveStrokeToPageRect(attached, [newRect]);
    expect(resolved.points[0].x).toBeCloseTo(80 + 0.25 * 1520, 2);
    expect(resolved.points[0].y).toBeCloseTo(200 + 0.25 * 1960, 2);

    const legacy = convertLegacyPixelStrokesToNormalized([outsideStroke], 1000, 500, 'pr_legacy', 2);
    expect(legacy[0].coordSpace).toBe('normalized-page');
    expect(legacy[0].printoutId).toBe('pr_legacy');
    expect(legacy[0].printoutPageIndex).toBe(2);
    expect(legacy[0].normalizedPoints?.[0].nx).toBeCloseTo(0.9, 4);
    expect(legacy[0].normalizedPoints?.[0].ny).toBeCloseTo(0.6, 4);
  });

  it('inspects embedded PDF images & PPI and exposes raw dimensions on PrintoutPageInfo', async () => {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([612, 792]);
    const embeddedPng = await pdfDoc.embedPng(MINIMAL_1X1_PNG);
    page.drawImage(embeddedPng, { x: 0, y: 0, width: 612, height: 792 });
    const bytes = await pdfDoc.save();

    const specs = await inspectPdfPageImages(bytes);
    expect(specs).toHaveLength(1);
    expect(specs[0].widthPx).toBe(1);
    expect(specs[0].heightPx).toBe(1);

    const doc = await loadPdfFromBuffer(bytes, 'img.pdf');
    const info = doc.getPageInfo(0);
    expect(info.rawWidthPt).toBeCloseTo(612, 1);
    expect(info.rawHeightPt).toBeCloseTo(792, 1);
    expect(info.nativeImageWidth).toBe(1);
    expect(info.nativeImageHeight).toBe(1);
    doc.dispose?.();
  });

  it('inspects real AC116 seminar PDF image metadata', async () => {
    const pdfPath = path.resolve(process.cwd(), 'public-notes/samples/ac116-seminar1.pdf');
    const buf = fs.readFileSync(pdfPath);
    const specs = await inspectPdfPageImages(buf);
    expect(specs.length).toBe(43);
    expect(specs.some((s) => s.widthPx > 100)).toBe(true);
  }, 15000);

  it('converts PPTX, DOCX, and XLSX into canonical vector PDFs', async () => {
    // PPTX
    const pptxZip = new JSZip();
    pptxZip.file(
      'ppt/presentation.xml',
      `<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`,
    );
    pptxZip.file(
      'ppt/_rels/presentation.xml.rels',
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/></Relationships>`,
    );
    pptxZip.file(
      'ppt/slides/slide1.xml',
      `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:p><a:r><a:t>Canonical Slide Vector</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
    );
    const pptxBuf = await pptxZip.generateAsync({ type: 'arraybuffer' });
    const pptxConversion = await convertOfficeToCanonicalPdf({ name: 'deck.pptx', bytes: pptxBuf });
    const pptxPdf = pptxConversion?.bytes ?? null;
    expect(pptxPdf).not.toBeNull();
    const parsedPptxPdf = await pdfjsLib.getDocument({ data: pptxPdf!.slice() }).promise;
    expect(parsedPptxPdf.numPages).toBe(1);
    const pptxTxt = (await (await parsedPptxPdf.getPage(1)).getTextContent()).items
      .map((i) => ('str' in i ? i.str : ''))
      .join(' ');
    expect(pptxTxt).toContain('Canonical Slide Vector');

    // DOCX
    const docxZip = new JSZip();
    docxZip.file(
      'word/document.xml',
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Vector Word Paragraph</a:t></w:r></w:p></w:body></w:document>`.replace('</a:t>', '</w:t>'),
    );
    const docxBuf = await docxZip.generateAsync({ type: 'arraybuffer' });
    const docxConversion = await convertOfficeToCanonicalPdf({ name: 'notes.docx', bytes: docxBuf });
    const docxPdf = docxConversion?.bytes ?? null;
    expect(docxPdf).not.toBeNull();
    expect(docxPdf![0]).toBe(0x25); // '%'

    // XLSX
    const xlsxZip = new JSZip();
    xlsxZip.file(
      'xl/workbook.xml',
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="Trial" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    );
    xlsxZip.file(
      'xl/worksheets/sheet1.xml',
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Account</t></is></c><c r="B1"><v>500</v></c></row></sheetData></worksheet>`,
    );
    const xlsxBuf = await xlsxZip.generateAsync({ type: 'arraybuffer' });
    const xlsxConversion = await convertOfficeToCanonicalPdf({ name: 'sheet.xlsx', bytes: xlsxBuf });
    const xlsxPdf = xlsxConversion?.bytes ?? null;
    expect(xlsxPdf).not.toBeNull();
    expect((await PDFDocument.load(xlsxPdf!)).getPageCount()).toBe(1);
  });

  it('exports lossless PDF copying original pages without rasterizing, preserving vector ink, accounting shapes, and PDF /Outlines', async () => {
    // Build a 2-page original PDF with mixed page sizes and selectable text
    const srcDoc = await PDFDocument.create();
    const font = await srcDoc.embedFont(StandardFonts.Helvetica);
    const sp1 = srcDoc.addPage([612, 792]);
    sp1.drawText('Original Textbook Vector Text Page 1', { x: 48, y: 720, size: 14, font });
    const sp2 = srcDoc.addPage([842, 595]);
    sp2.drawText('Original Textbook Vector Text Page 2', { x: 48, y: 540, size: 14, font });
    const srcBytes = await srcDoc.save();
    const copyBuf = new Uint8Array(srcBytes.byteLength);
    copyBuf.set(srcBytes);

    await saveBlobRecord({
      id: 'blob_orig_pdf',
      name: 'textbook.pdf',
      mimeType: 'application/pdf',
      bytes: copyBuf.buffer,
      createdAt: Date.now(),
    });

    const tAcc = createTAccountShape(60, 220, { title: 'Cash Account' });
    tAcc.debitRows![0] = { id: 'dr1', date: '01 Jan', details: 'Capital', amount: '1250' };

    const normStroke = makeStroke('s_norm', [
      [100, 120],
      [300, 220],
    ]);
    normStroke.coordSpace = 'normalized-page';
    normStroke.printoutId = 'pr_1';
    normStroke.printoutPageIndex = 0;
    normStroke.normalizedPoints = [
      { nx: 0.15, ny: 0.2, p: 0.6, tx: 0, ty: 0, t: 0 },
      { nx: 0.45, ny: 0.35, p: 0.7, tx: 0, ty: 0, t: 20 },
    ];
    normStroke.widthPt = 2.5;

    const hlStroke = makeStroke(
      's_hl',
      [
        [80, 180],
        [400, 180],
      ],
      'highlighter',
    );

    const notePage = makeBasePage({
      printouts: [
        {
          id: 'pr_1',
          blobId: 'blob_orig_pdf',
          fileName: 'textbook.pdf',
          kind: 'pdf',
          x: 32,
          y: 48,
          width: 760,
        },
      ],
      strokes: [normStroke, hlStroke],
      textBoxes: [
        {
          id: 'tb_1',
          x: 90,
          y: 120,
          width: 240,
          height: 50,
          text: 'Annotation Note Here',
          fontFamily: 'sans',
          fontSize: 14,
          bold: false,
          italic: false,
          underline: false,
          color: '#141413',
        },
      ],
      shapes: [
        {
          id: 'sh_1',
          kind: 'rect',
          x: 100,
          y: 500,
          width: 140,
          height: 80,
          strokeColor: '#dc2626',
          strokeWidth: 2,
        },
      ],
      accountingShapes: [tAcc],
      outline: [
        { id: 'ol_1', title: 'Unit 1: Textbook', level: 1, pageNumber: 1, yOffset: 48, printoutId: 'pr_1', source: 'bookmark' },
        { id: 'ol_2', title: '1.1 Landscape Spread', level: 2, pageNumber: 2, yOffset: 1080, printoutId: 'pr_1', source: 'bookmark' },
      ],
    });

    const exportedBytes = await exportPagesToPdfBytes([notePage]);
    const checkDoc = await PDFDocument.load(exportedBytes);
    expect(checkDoc.getPageCount()).toBe(2);

    // Original page sizes preserved!
    expect(checkDoc.getPage(0).getSize().width).toBeCloseTo(612, 1);
    expect(checkDoc.getPage(0).getSize().height).toBeCloseTo(792, 1);
    expect(checkDoc.getPage(1).getSize().width).toBeCloseTo(842, 1);
    expect(checkDoc.getPage(1).getSize().height).toBeCloseTo(595, 1);

    // Verify original vector text + annotations + PDF /Outlines via pdfjs-dist
    const pdfJsDoc = await pdfjsLib.getDocument({ data: exportedBytes.slice() }).promise;
    const p1Text = (await (await pdfJsDoc.getPage(1)).getTextContent()).items
      .map((i) => ('str' in i ? i.str : ''))
      .join(' ');
    expect(p1Text).toContain('Original Textbook Vector Text Page 1');
    expect(p1Text).toContain('Annotation Note Here');
    expect(p1Text).toContain('Cash Account');
    expect(p1Text).toContain('1,250');

    const outlines = await pdfJsDoc.getOutline();
    expect(outlines).not.toBeNull();
    expect(outlines![0].title).toBe('Unit 1: Textbook');
    expect(outlines![0].items[0].title).toBe('1.1 Landscape Spread');
  });

  it('keeps the original page and normalized ink anchored when vector export expands annotation space', async () => {
    const fontSrc = await PDFDocument.create();
    const font = await fontSrc.embedFont(StandardFonts.Helvetica);
    const src = await PDFDocument.create();
    const srcPage = src.addPage([612, 792]);
    srcPage.drawText('Expanded Anchor Text', { x: 48, y: 720, size: 14, font });
    const srcBytes = await src.save();
    await saveBlobRecord({
      id: 'blob_extension_pdf',
      name: 'extension.pdf',
      mimeType: 'application/pdf',
      bytes: new Uint8Array(srcBytes).buffer,
      createdAt: Date.now(),
    });

    const stroke = makeStroke('s_extension', [
      [100, 120],
      [200, 220],
    ]);
    stroke.color = '#ff3366';
    stroke.coordSpace = 'normalized-page';
    stroke.printoutId = 'pr_ext';
    stroke.printoutPageIndex = 0;
    stroke.normalizedPoints = [
      { nx: 0.15, ny: 0.2, p: 0.7, tx: 0, ty: 0, t: 0 },
      { nx: 0.45, ny: 0.35, p: 0.7, tx: 0, ty: 0, t: 12 },
    ];
    stroke.widthPt = 2.5;

    const notePage = makeBasePage({
      printouts: [
        {
          id: 'pr_ext',
          blobId: 'blob_extension_pdf',
          fileName: 'extension.pdf',
          kind: 'pdf',
          x: 32,
          y: 48,
          width: 760,
          annotationExtensionPt: 120,
        },
      ],
      strokes: [stroke],
    });

    const bytes = await exportPagesToPdfBytes([notePage]);
    const checkDoc = await PDFDocument.load(bytes);
    expect(checkDoc.getPage(0).getSize().width).toBeGreaterThan(840);
    expect(checkDoc.getPage(0).getSize().height).toBeGreaterThan(1020);

    const pdfJsDoc = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
    const page = await pdfJsDoc.getPage(1);
    const ops = await Object.getPrototypeOf(page).getOperatorList.call(page);
    const names = new Map(Object.entries(pdfjsLib.OPS).map(([key, value]) => [value, key]));
    let foundEmbeddedPageOffset = false;
    for (let i = 1; i < ops.fnArray.length; i++) {
      if (names.get(ops.fnArray[i]) !== 'paintFormXObjectBegin') continue;
      // pdf-lib emits the embedded page translation as a CTM shortly before
      // the form XObject, not as the form XObject's own matrix.
      for (let j = Math.max(0, i - 10); j < i; j++) {
        if (names.get(ops.fnArray[j]) !== 'transform') continue;
        const matrix = ops.argsArray[j];
        if (
          Array.isArray(matrix) &&
          matrix.length >= 6 &&
          Number(matrix[4]) > 100 &&
          Number(matrix[5]) > 100
        ) {
          foundEmbeddedPageOffset = true;
          break;
        }
      }
      break;
    }
    expect(foundEmbeddedPageOffset).toBe(true);

    let foundInkOrigin = false;
    for (let i = 0; i < ops.fnArray.length; i++) {
      if (names.get(ops.fnArray[i]) !== 'setStrokeRGBColor') continue;
      if (String(ops.argsArray[i]?.[0]).toLowerCase() !== '#ff3366') continue;
      for (let j = i + 1; j < Math.min(i + 4, ops.fnArray.length); j++) {
        if (names.get(ops.fnArray[j]) !== 'constructPath') continue;
        const pathPoints = ops.argsArray[j]?.[1]?.[0];
        // pdfjs stores path commands as [op, x, y, op, x, y, ...].
        expect(Number(pathPoints?.[1])).toBeGreaterThan(180);
        foundInkOrigin = true;
        break;
      }
    }
    expect(foundInkOrigin).toBe(true);
  });

  it('exports pure whiteboard pages as clean vector PDFs and renders vector shapes in SVG', async () => {
    const spl = createSplShape(60, 320);
    spl.statementRows![0].amount = '10000';
    spl.statementRows![1].amount = '(4000)';

    const page = makeBasePage({
      title: 'Whiteboard Accounting',
      strokes: [makeStroke('sw1', [[40, 60], [180, 90]])],
      textBoxes: [
        {
          id: 'tb_w',
          x: 60,
          y: 120,
          width: 220,
          height: 40,
          text: 'Profit Calculation',
          fontFamily: 'sans',
          fontSize: 15,
          bold: true,
          italic: false,
          underline: false,
          color: '#141413',
        },
      ],
      shapes: [
        {
          id: 'sh_w',
          kind: 'ellipse',
          x: 420,
          y: 80,
          width: 120,
          height: 70,
          strokeColor: '#1d4ed8',
          strokeWidth: 2,
        },
      ],
      accountingShapes: [spl],
    });

    const bytes = await exportPagesToPdfBytes([page]);
    const pdfJsDoc = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
    expect(pdfJsDoc.numPages).toBe(1);
    const txt = (await (await pdfJsDoc.getPage(1)).getTextContent()).items
      .map((i) => ('str' in i ? i.str : ''))
      .join(' ');
    expect(txt).toContain('Profit Calculation');
    expect(txt).toContain('Gross profit');
    expect(txt).toContain('6,000');

    const svg = exportPageToSvgString(page);
    expect(svg).toContain('<ellipse');
    expect(svg).toContain('Gross profit');
    expect(svg).toContain('6,000');
  });

  it('patches PNG pHYs chunk to 300 DPI (11811 px/m) with valid CRC32', () => {
    const patched = patchPngDpiMetadata(MINIMAL_1X1_PNG, 300);

    // IHDR is 8..33, so pHYs starts at offset 33
    const len =
      ((patched[33] << 24) | (patched[34] << 16) | (patched[35] << 8) | patched[36]) >>> 0;
    expect(len).toBe(9);
    const type = String.fromCharCode(patched[37], patched[38], patched[39], patched[40]);
    expect(type).toBe('pHYs');

    const ppmX =
      ((patched[41] << 24) | (patched[42] << 16) | (patched[43] << 8) | patched[44]) >>> 0;
    const ppmY =
      ((patched[45] << 24) | (patched[46] << 16) | (patched[47] << 8) | patched[48]) >>> 0;
    const unit = patched[49];
    expect(ppmX).toBe(11811);
    expect(ppmY).toBe(11811);
    expect(unit).toBe(1);

    // Re-patching should replace pHYs cleanly without duplicating
    const repatched = patchPngDpiMetadata(patched, 300);
    expect(repatched.length).toBe(patched.length);
  });

  it('writes fonts and images shared between pages once (batched copyPages / embedPages)', async () => {
    const srcBytes = await buildSharedResourcePdf(3);
    await saveBlobRecord({
      id: 'blob_shared_res',
      name: 'handout.pdf',
      mimeType: 'application/pdf',
      bytes: new Uint8Array(srcBytes).buffer,
      createdAt: Date.now(),
    });

    // Control: copying page by page (the old exporter) really does triple the shared bytes, so
    // this fixture can tell the two behaviours apart.
    const naive = await PDFDocument.create();
    const naiveSrc = await PDFDocument.load(srcBytes);
    for (let i = 0; i < 3; i++) naive.addPage((await naive.copyPages(naiveSrc, [i]))[0]);
    expect((await naive.save()).byteLength).toBeGreaterThan(srcBytes.byteLength * 2);

    const variants: Array<{ label: string; extra: Record<string, unknown>; width: number }> = [
      { label: 'copied pages', extra: {}, width: 612 },
      { label: 'embedded pages with annotation space', extra: { annotationExtensionPt: 120 }, width: 852 },
      { label: 'original-base pages', extra: { isOriginalBase: true }, width: 612 },
    ];
    for (const v of variants) {
      const notePage = makeBasePage({
        id: `pg_shared_${v.label}`,
        printouts: [
          {
            id: 'pr_shared',
            blobId: 'blob_shared_res',
            fileName: 'handout.pdf',
            kind: 'pdf',
            x: 32,
            y: 48,
            width: 760,
            ...v.extra,
          },
        ],
      });
      const bytes = await exportPagesToPdfBytes([notePage]);
      const out = await PDFDocument.load(bytes);
      expect(out.getPageCount(), v.label).toBe(3);
      expect(out.getPage(0).getSize().width, v.label).toBeCloseTo(v.width, 1);
      expect(bytes.byteLength, `${v.label}: ${bytes.byteLength} vs source ${srcBytes.byteLength}`).toBeLessThan(
        srcBytes.byteLength * 1.5,
      );
      // Page order is unchanged.
      const texts = await pageTexts(bytes);
      texts.forEach((t, i) => expect(t, v.label).toContain(`Shared resources page ${i + 1}`));
    }
  });

  it('keeps page order and per-page copy/embed decisions when only some original-base pages expand', async () => {
    const srcBytes = await buildSharedResourcePdf(3);
    await saveBlobRecord({
      id: 'blob_mixed_expand',
      name: 'mixed.pdf',
      mimeType: 'application/pdf',
      bytes: new Uint8Array(srcBytes).buffer,
      createdAt: Date.now(),
    });
    // Ink that runs past the right edge of page 2 only: page 2 must be expanded (embedded on a
    // larger page), pages 1 and 3 copied as they are.
    const spill = makeStroke('s_spill', [
      [700, 900],
      [900, 950],
    ]);
    spill.coordSpace = 'normalized-page';
    spill.printoutId = 'pr_mixed';
    spill.printoutPageIndex = 1;
    spill.normalizedPoints = [
      { nx: 0.8, ny: 0.5, p: 0.6, tx: 0, ty: 0, t: 0 },
      { nx: 1.3, ny: 0.55, p: 0.6, tx: 0, ty: 0, t: 16 },
    ];
    spill.widthPt = 2;

    const notePage = makeBasePage({
      printouts: [
        {
          id: 'pr_mixed',
          blobId: 'blob_mixed_expand',
          fileName: 'mixed.pdf',
          kind: 'pdf',
          x: 32,
          y: 48,
          width: 760,
          isOriginalBase: true,
        },
      ],
      strokes: [spill],
    });
    const bytes = await exportPagesToPdfBytes([notePage]);
    const out = await PDFDocument.load(bytes);
    expect(out.getPageCount()).toBe(3);
    expect(out.getPage(0).getSize().width).toBeCloseTo(612, 1);
    expect(out.getPage(1).getSize().width).toBeGreaterThan(612);
    expect(out.getPage(2).getSize().width).toBeCloseTo(612, 1);
    expect(bytes.byteLength).toBeLessThan(srcBytes.byteLength * 1.5);
    const texts = await pageTexts(bytes);
    texts.forEach((t, i) => expect(t).toContain(`Shared resources page ${i + 1}`));
  });

  it('places PDF bookmarks from an outline entry yRatio when present, else from yOffset', async () => {
    const srcBytes = await buildSharedResourcePdf(2);
    await saveBlobRecord({
      id: 'blob_outline_ratio',
      name: 'ratio.pdf',
      mimeType: 'application/pdf',
      bytes: new Uint8Array(srcBytes).buffer,
      createdAt: Date.now(),
    });
    const outline = [
      // yOffset deliberately wrong: yRatio must win.
      { id: 'o1', title: 'Quarter down page 1', level: 1, pageNumber: 1, yOffset: 99_999, yRatio: 0.25, printoutId: 'pr_ratio', source: 'bookmark' as const },
      { id: 'o2', title: 'Top of page 2', level: 1, pageNumber: 2, yOffset: 0, yRatio: 0, printoutId: 'pr_ratio', source: 'bookmark' as const },
      // Names a page the printout does not have, so the bookmark falls back to the last page.
      // Its yRatio belongs to another page and must be ignored (yOffset 0 clamps to the top).
      { id: 'o3', title: 'Missing page 9', level: 1, pageNumber: 9, yOffset: 0, yRatio: 0.25, printoutId: 'pr_ratio', source: 'bookmark' as const },
    ];
    const destYs = async (extra: Record<string, unknown>) => {
      const notePage = makeBasePage({
        printouts: [
          { id: 'pr_ratio', blobId: 'blob_outline_ratio', fileName: 'ratio.pdf', kind: 'pdf', x: 32, y: 48, width: 760, ...extra },
        ],
        outline: outline as NotePage['outline'],
      });
      const bytes = await exportPagesToPdfBytes([notePage]);
      const doc = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
      const items = (await doc.getOutline()) ?? [];
      return items.map((it) => Number((it.dest as unknown[])[3]));
    };

    // Copied 612x792 pages: y counts up from the bottom, so a quarter down is 792 - 198.
    expect(await destYs({})).toEqual([594, 792, 792]);
    // Annotation space of 120pt on every side: the original page sits inside a 1032pt page.
    expect(await destYs({ annotationExtensionPt: 120 })).toEqual([714, 912, 1032]);
  });

  // The user's real handout (never copied into the repo). Before batching, this 5.3 MB,
  // 144-page PDF exported as ~91 MB because every page re-wrote the shared fonts and images.
  const AC113_PDF = 'C:/Users/pande/Downloads/AC113 ARF Course notes to be used in class.pdf';
  it.skipIf(!fs.existsSync(AC113_PDF))(
    'exports the real AC113 handout at about its source size (copied and embedded pages)',
    async () => {
      const srcBytes = new Uint8Array(fs.readFileSync(AC113_PDF));
      await saveBlobRecord({
        id: 'blob_ac113_real',
        name: path.basename(AC113_PDF),
        mimeType: 'application/pdf',
        bytes: srcBytes.slice().buffer,
        createdAt: Date.now(),
      });
      for (const extra of [{}, { annotationExtensionPt: 120 }]) {
        const notePage = makeBasePage({
          printouts: [
            { id: 'pr_ac113', blobId: 'blob_ac113_real', fileName: 'ac113.pdf', kind: 'pdf', x: 32, y: 48, width: 760, ...extra },
          ],
        });
        const bytes = await exportPagesToPdfBytes([notePage]);
        const out = await PDFDocument.load(bytes);
        expect(out.getPageCount()).toBe(144);
        expect(bytes.byteLength, JSON.stringify(extra)).toBeLessThan(srcBytes.byteLength * 1.5);
      }
    },
    60_000,
  );
});
