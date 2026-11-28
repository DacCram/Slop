import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFStream,
  decodePDFRawStream,
} from 'pdf-lib';
import type { PagePrintoutTransform, PdfRectPt } from '../data/types';
import type { PdfPageAnnotationHint } from './pdfDocument';
import type { PrintoutDocument } from './types';

export interface LockedAnnotationLayerResult {
  pngBytes: Uint8Array;
  boundsUV: { uMin: number; vMin: number; uMax: number; vMax: number };
  pixelCount: number;
}

export interface VectorAnnotationPdfResult {
  pdfBytes: Uint8Array;
  pageMap: Map<
    number,
    {
      pdfPageIndex: number;
      boundsUV: { uMin: number; vMin: number; uMax: number; vMax: number };
    }
  >;
}

function bytesToLatin1(bytes: Uint8Array): string {
  const chunks: string[] = [];
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + step)));
  }
  return chunks.join('');
}

function latin1ToBytes(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 0xff;
  }
  return out;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function readNumericDictEntry(dict: PDFDict, key: string): number {
  const raw = dict.get(PDFName.of(key));
  if (raw instanceof PDFNumber) return raw.asNumber();
  return 0;
}

function rectMatchesEdgeBorder(
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  rectBottomLeft: { x0: number; y0: number; x1: number; y1: number },
): boolean {
  const normX0 = rw >= 0 ? rx : rx + rw;
  const normY0 = rh >= 0 ? ry : ry + rh;
  const w = Math.abs(rw);
  const h = Math.abs(rh);
  if (Math.min(w, h) > 2.5) return false;
  const tol = 3.5;
  const rectW = rectBottomLeft.x1 - rectBottomLeft.x0;
  const rectH = rectBottomLeft.y1 - rectBottomLeft.y0;
  const nearLeft =
    Math.abs(normX0 - rectBottomLeft.x0) <= tol && w <= 2.5 && h >= rectH * 0.55;
  const nearRight =
    Math.abs(normX0 - rectBottomLeft.x1) <= tol && w <= 2.5 && h >= rectH * 0.55;
  const nearBottom =
    Math.abs(normY0 - rectBottomLeft.y0) <= tol && h <= 2.5 && w >= rectW * 0.55;
  const nearTop =
    Math.abs(normY0 - rectBottomLeft.y1) <= tol && h <= 2.5 && w >= rectW * 0.55;
  return nearLeft || nearRight || nearBottom || nearTop;
}

function extractDecodedPageContentStream(pageNode: ReturnType<PDFDocument['getPage']>['node'], context: PDFDocument['context']): string {
  const rawContents = pageNode.get(PDFName.of('Contents'));
  if (!rawContents) return '';

  const chunks: string[] = [];
  const appendStreamObj = (obj: unknown) => {
    if (obj instanceof PDFRawStream) {
      chunks.push(bytesToLatin1(decodePDFRawStream(obj).decode()));
    } else if (obj instanceof PDFStream) {
      chunks.push(bytesToLatin1(obj.getContents()));
    }
  };

  const resolved = context.lookup(rawContents);
  if (resolved instanceof PDFArray) {
    for (let i = 0; i < resolved.size(); i++) {
      appendStreamObj(context.lookup(resolved.get(i)));
    }
  } else {
    appendStreamObj(resolved);
  }
  return chunks.join('\n');
}

/**
 * Separates OneNote's vector handwriting, highlights, and typed margin notes into a pure vector
 * overlay PDF by stripping only the low-res printout image XObject(s), printout border rules, and
 * bottom page footer — without rasterising strokes or text.
 */
export async function extractVectorAnnotationPdfFromOneNote(params: {
  oneNoteBytes: ArrayBuffer | Uint8Array;
  transforms: PagePrintoutTransform[];
  hintsByPdfPage?: Map<number, Pick<PdfPageAnnotationHint, 'hasVectorInk' | 'hasNonFooterText' | 'annotationBBoxPt'>>;
}): Promise<VectorAnnotationPdfResult | null> {
  const { oneNoteBytes, transforms, hintsByPdfPage } = params;
  const bytes = oneNoteBytes instanceof Uint8Array ? oneNoteBytes : new Uint8Array(oneNoteBytes);
  const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const outDoc = await PDFDocument.create();
  const pageMap = new Map<
    number,
    {
      pdfPageIndex: number;
      boundsUV: { uMin: number; vMin: number; uMax: number; vMax: number };
    }
  >();

  for (const tf of transforms) {
    const hint = hintsByPdfPage?.get(tf.sourcePdfPageNum);
    if (hintsByPdfPage && (!hint || (!hint.hasVectorInk && !hint.hasNonFooterText))) {
      continue;
    }
    const srcIdx = tf.sourcePdfPageNum - 1;
    if (srcIdx < 0 || srcIdx >= srcDoc.getPageCount()) continue;

    const [copiedPage] = await outDoc.copyPages(srcDoc, [srcIdx]);
    const { width: srcW, height: srcH } = copiedPage.getSize();
    const rx = tf.rectPt.x;
    const ry = tf.rectPt.y;
    const rw = Math.max(1, tf.rectPt.width);
    const rh = Math.max(1, tf.rectPt.height);

    let streamText = extractDecodedPageContentStream(copiedPage.node, outDoc.context);
    if (!streamText) continue;

    // Identify printout image XObjects (>= 300x300 px OR placed with >= 100x100pt cm overlapping rectPt)
    const resources = copiedPage.node.Resources();
    const rawXObj = resources?.get(PDFName.of('XObject'));
    const xobjResolved = rawXObj ? outDoc.context.lookup(rawXObj) : undefined;
    const xobjDict = xobjResolved instanceof PDFDict ? xobjResolved : undefined;

    const imageNamesToStrip = new Set<string>();
    const imageResourceNames = new Set<string>();
    if (xobjDict) {
      for (const [k, ref] of xobjDict.entries()) {
        const keyName = k.asString().replace(/^\//, '');
        const xobj = outDoc.context.lookup(ref);
        if (xobj instanceof PDFStream) {
          const subtype = xobj.dict.get(PDFName.of('Subtype'));
          if (subtype === PDFName.of('Image')) {
            imageResourceNames.add(keyName);
            const imgW = readNumericDictEntry(xobj.dict, 'Width');
            const imgH = readNumericDictEntry(xobj.dict, 'Height');
            if (imgW >= 300 && imgH >= 300) {
              imageNamesToStrip.add(keyName);
            }
          }
        }
      }
    }

    // Match `<a b c d e f> cm /Name Do` overlapping printout rectPt
    const cmDoRegex =
      /([+-]?(?:\d+\.?\d*|\.\d+))\s+([+-]?(?:\d+\.?\d*|\.\d+))\s+([+-]?(?:\d+\.?\d*|\.\d+))\s+([+-]?(?:\d+\.?\d*|\.\d+))\s+([+-]?(?:\d+\.?\d*|\.\d+))\s+([+-]?(?:\d+\.?\d*|\.\d+))\s+cm\s+\/([^\s/]+)\s+Do\b/g;
    for (const m of streamText.matchAll(cmDoRegex)) {
      const a = Math.abs(Number(m[1]));
      const d = Math.abs(Number(m[4]));
      const e = Number(m[5]);
      const f = Number(m[6]);
      const name = m[7];
      if (!imageResourceNames.has(name)) continue;
      const topDownY = srcH - (f + d);
      const overlapsRect =
        a >= 100 &&
        d >= 100 &&
        Math.abs(e - rx) <= 20 &&
        Math.abs(topDownY - ry) <= 20;
      if (overlapsRect) {
        imageNamesToStrip.add(name);
      }
    }

    // Remove printout image XObject invocations and delete from /Resources/XObject
    for (const imgName of imageNamesToStrip) {
      const esc = escapeRegex(imgName);
      // Match balanced `q ... cm /Name Do Q` first, then standalone `cm /Name Do` or `/Name Do`
      streamText = streamText.replace(
        new RegExp(
          `q\\s+[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:\\s+[+-]?(?:\\d+\\.?\\d*|\\.\\d+)){5}\\s+cm\\s+\\/${esc}\\s+Do\\s+Q`,
          'g',
        ),
        '',
      );
      streamText = streamText.replace(
        new RegExp(
          `[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:\\s+[+-]?(?:\\d+\\.?\\d*|\\.\\d+)){5}\\s+cm\\s+\\/${esc}\\s+Do\\b`,
          'g',
        ),
        '',
      );
      streamText = streamText.replace(new RegExp(`\\/${esc}\\s+Do\\b`, 'g'), '');
      xobjDict?.delete(PDFName.of(imgName));
    }

    // Strip the 4 thin grey OneNote border rules around `tf.rectPt`
    const rectBottomLeft = {
      x0: rx,
      y0: srcH - (ry + rh),
      x1: rx + rw,
      y1: srcH - ry,
    };
    const borderRectRe =
      /([+-]?(?:\d+\.?\d*|\.\d+))\s+([+-]?(?:\d+\.?\d*|\.\d+))\s+([+-]?(?:\d+\.?\d*|\.\d+))\s+([+-]?(?:\d+\.?\d*|\.\d+))\s+re\s+(?:f\*|f|S|B\*|B)(?=\s|$)/g;
    streamText = streamText.replace(borderRectRe, (full, sX, sY, sW, sH) => {
      return rectMatchesEdgeBorder(Number(sX), Number(sY), Number(sW), Number(sH), rectBottomLeft)
        ? ''
        : full;
    });

    // Compute tight top-down crop box covering all vector annotations and margin notes
    const pad = 6;
    const maxBottomY = Math.max(12, srcH - 22);
    const bbox = hint?.annotationBBoxPt;
    let cropX0 = 0;
    let cropY0 = 0;
    let cropX1 = srcW;
    let cropY1 = maxBottomY;
    if (bbox && bbox.width > 0 && bbox.height > 0) {
      cropX0 = Math.max(0, Math.min(srcW - 8, bbox.x - pad));
      cropY0 = Math.max(0, Math.min(maxBottomY - 8, bbox.y - pad));
      cropX1 = Math.max(cropX0 + 8, Math.min(srcW, bbox.x + bbox.width + pad));
      cropY1 = Math.max(cropY0 + 8, Math.min(maxBottomY, bbox.y + bbox.height + pad));
    }

    const cropW = cropX1 - cropX0;
    const cropH = cropY1 - cropY0;
    const pdfBottom = srcH - cropY1;

    // Translate stream into [0, 0, cropW, cropH] origin so pdf-lib embedPdf preserves coordinates cleanly,
    // and clip off the bottom OneNote footer (`Lesson Page N`, bottom 24pt).
    const clipH = Math.max(1, srcH - 24);
    const wrappedStream = `q\n1 0 0 1 ${(-cropX0).toFixed(4)} ${(-pdfBottom).toFixed(4)} cm\n0 24 ${srcW.toFixed(2)} ${clipH.toFixed(2)} re W n\n${streamText}\nQ\n`;
    const newStreamRef = outDoc.context.register(outDoc.context.flateStream(latin1ToBytes(wrappedStream)));
    copiedPage.node.set(PDFName.of('Contents'), newStreamRef);

    copiedPage.setMediaBox(0, 0, cropW, cropH);
    copiedPage.setCropBox(0, 0, cropW, cropH);

    outDoc.addPage(copiedPage);
    const pdfPageIndex = outDoc.getPageCount() - 1;
    pageMap.set(tf.sourcePdfPageNum, {
      pdfPageIndex,
      boundsUV: {
        uMin: Number(((cropX0 - rx) / rw).toFixed(5)),
        vMin: Number(((cropY0 - ry) / rh).toFixed(5)),
        uMax: Number(((cropX1 - rx) / rw).toFixed(5)),
        vMax: Number(((cropY1 - ry) / rh).toFixed(5)),
      },
    });
  }

  if (outDoc.getPageCount() === 0) {
    return null;
  }
  const pdfBytes = await outDoc.save();
  return { pdfBytes, pageMap };
}

/**
 * Fallback pixel-diff extractor for truly raster-only scans that lack vector ink/text operators:
 * renders at high DPI, compares each pixel inside `rectPt` against a 5x5 neighborhood of the
 * original render to avoid halos, and preserves outside-rect margin notes above the footer.
 */
export async function extractLockedAnnotationLayerFromCanvases(params: {
  oneNoteCanvas: HTMLCanvasElement;
  origCanvas: HTMLCanvasElement;
  rectPt: PdfRectPt;
  sourcePageSizePt: { width: number; height: number };
  renderScale: number;
  excludeFooterPt?: number;
}): Promise<LockedAnnotationLayerResult | null> {
  const { oneNoteCanvas, origCanvas, rectPt, sourcePageSizePt } = params;
  const srcW = oneNoteCanvas.width;
  const srcH = oneNoteCanvas.height;
  const origW = origCanvas.width;
  const origH = origCanvas.height;
  if (srcW < 4 || srcH < 4 || origW < 4 || origH < 4) return null;

  const oneCtx = oneNoteCanvas.getContext('2d', { willReadFrequently: true });
  const origCtx = origCanvas.getContext('2d', { willReadFrequently: true });
  if (!oneCtx || !origCtx) return null;

  const oneData = oneCtx.getImageData(0, 0, srcW, srcH).data;
  const origData = origCtx.getImageData(0, 0, origW, origH).data;

  const outBuf = new Uint8ClampedArray(srcW * srcH * 4);
  const scaleX = srcW / Math.max(1, sourcePageSizePt.width);
  const scaleY = srcH / Math.max(1, sourcePageSizePt.height);

  const rx0 = Math.round(rectPt.x * scaleX);
  const ry0 = Math.round(rectPt.y * scaleY);
  const rx1 = Math.round((rectPt.x + rectPt.width) * scaleX);
  const ry1 = Math.round((rectPt.y + rectPt.height) * scaleY);
  const rwPx = Math.max(1, rx1 - rx0);
  const rhPx = Math.max(1, ry1 - ry0);

  const footerCutoffY = Math.round(
    (sourcePageSizePt.height - (params.excludeFooterPt ?? 22)) * scaleY,
  );
  const maxScanY = Math.min(srcH, footerCutoffY);

  let minX = srcW;
  let minY = srcH;
  let maxX = -1;
  let maxY = -1;
  let pixelCount = 0;

  for (let y = 0; y < maxScanY; y++) {
    for (let x = 0; x < srcW; x++) {
      const idx = (y * srcW + x) * 4;
      const r = oneData[idx];
      const g = oneData[idx + 1];
      const b = oneData[idx + 2];
      const a = oneData[idx + 3];
      if (a < 20) continue;

      const inkStrength = Math.max(255 - r, 255 - g, 255 - b);
      if (inkStrength <= 22) continue;

      const insideRect = x >= rx0 && x < rx1 && y >= ry0 && y < ry1;

      if (!insideRect) {
        const alpha = Math.min(255, Math.round(inkStrength * 1.45));
        if (alpha > 16) {
          outBuf[idx] = r;
          outBuf[idx + 1] = g;
          outBuf[idx + 2] = b;
          outBuf[idx + 3] = alpha;
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
          pixelCount++;
        }
      } else if (inkStrength > 26) {
        const ox = Math.min(origW - 1, Math.max(0, Math.round(((x - rx0) / rwPx) * (origW - 1))));
        const oy = Math.min(origH - 1, Math.max(0, Math.round(((y - ry0) / rhPx) * (origH - 1))));
        let minDiff = 9999;
        let origNearDark = false;
        for (let dy = -2; dy <= 2; dy++) {
          const sy = Math.min(origH - 1, Math.max(0, oy + dy));
          for (let dx = -2; dx <= 2; dx++) {
            const sx = Math.min(origW - 1, Math.max(0, ox + dx));
            const oIdx = (sy * origW + sx) * 4;
            const or = origData[oIdx];
            const og = origData[oIdx + 1];
            const ob = origData[oIdx + 2];
            if (Math.max(255 - or, 255 - og, 255 - ob) > 40) {
              origNearDark = true;
            }
            const d = Math.abs(r - or) + Math.abs(g - og) + Math.abs(b - ob);
            if (d < minDiff) minDiff = d;
            if (minDiff <= 25) break;
          }
          if (minDiff <= 25) break;
        }

        const threshold = origNearDark ? 85 : 58;
        if (minDiff > threshold) {
          const alpha = Math.min(255, Math.round(minDiff * 1.5));
          outBuf[idx] = r;
          outBuf[idx + 1] = g;
          outBuf[idx + 2] = b;
          outBuf[idx + 3] = alpha;
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
          pixelCount++;
        }
      }
    }
  }

  if (pixelCount < 32 || maxX < minX || maxY < minY) {
    return null;
  }

  const pad = 4;
  const cx0 = Math.max(0, minX - pad);
  const cy0 = Math.max(0, minY - pad);
  const cx1 = Math.min(srcW, maxX + pad + 1);
  const cy1 = Math.min(srcH, maxY + pad + 1);
  const cw = Math.max(1, cx1 - cx0);
  const ch = Math.max(1, cy1 - cy0);

  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = srcW;
  fullCanvas.height = srcH;
  const fullCtx = fullCanvas.getContext('2d');
  if (!fullCtx) return null;
  fullCtx.putImageData(new ImageData(outBuf, srcW, srcH), 0, 0);

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = cw;
  cropCanvas.height = ch;
  const cropCtx = cropCanvas.getContext('2d');
  if (!cropCtx) return null;
  cropCtx.drawImage(fullCanvas, cx0, cy0, cw, ch, 0, 0, cw, ch);

  const blob = await new Promise<Blob | null>((resolve) => {
    cropCanvas.toBlob((b) => resolve(b), 'image/png');
  });
  if (!blob) return null;
  const pngBytes = new Uint8Array(await blob.arrayBuffer());

  const cropXPt = cx0 / scaleX;
  const cropYPt = cy0 / scaleY;
  const cropWPt = cw / scaleX;
  const cropHPt = ch / scaleY;

  return {
    pngBytes,
    boundsUV: {
      uMin: Number(((cropXPt - rectPt.x) / Math.max(1, rectPt.width)).toFixed(5)),
      vMin: Number(((cropYPt - rectPt.y) / Math.max(1, rectPt.height)).toFixed(5)),
      uMax: Number(((cropXPt + cropWPt - rectPt.x) / Math.max(1, rectPt.width)).toFixed(5)),
      vMax: Number(((cropYPt + cropHPt - rectPt.y) / Math.max(1, rectPt.height)).toFixed(5)),
    },
    pixelCount,
  };
}

export async function extractLockedAnnotationLayerForPage(
  oneNoteDoc: PrintoutDocument,
  origDoc: PrintoutDocument,
  oneNoteLocalIdx: number,
  origLocalIdx: number,
  transform: PagePrintoutTransform,
  renderScale = 2.5,
): Promise<LockedAnnotationLayerResult | null> {
  const oneInfo = oneNoteDoc.getPageInfo(oneNoteLocalIdx);
  const origInfo = origDoc.getPageInfo(origLocalIdx);

  const oneCanvas = document.createElement('canvas');
  const origCanvas = document.createElement('canvas');

  const oneBackingScale =
    (transform.sourcePageSizePt.width * renderScale) / Math.max(1, oneInfo.width);
  const origBackingScale =
    (transform.rectPt.width * renderScale) / Math.max(1, origInfo.width);

  await oneNoteDoc.renderPage(oneNoteLocalIdx, oneCanvas, Math.max(2, oneBackingScale));
  await origDoc.renderPage(origLocalIdx, origCanvas, Math.max(2, origBackingScale));

  return extractLockedAnnotationLayerFromCanvases({
    oneNoteCanvas: oneCanvas,
    origCanvas,
    rectPt: transform.rectPt,
    sourcePageSizePt: transform.sourcePageSizePt,
    renderScale,
  });
}
