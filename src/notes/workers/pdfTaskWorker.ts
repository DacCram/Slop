import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import type { NotePage, OutlineEntry, PagePrintoutTransform } from '../data/types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
import { extractPdfOutline, OUTLINE_ALGO_VERSION } from '../docs/outline';
import {
  detectPdfPagePrintoutRects,
  inspectPdfPageImages,
  normalizePdfPageSize,
  type SourceImageSpec,
} from '../docs/pdfDocument';
import { exportPagesToPdfBytes } from '../features/exportPage';
import { analyzeOneNotePdf } from '../import/onenoteImporter';

type TaskRequest =
  | {
      id: number;
      type: 'analyzePdfImport';
      bytes: ArrayBuffer;
      fileName: string;
      printoutId: string;
      nextY: number;
      printoutWidth: number;
      sectionName?: string;
      geminiApiKey?: string;
    }
  | {
      id: number;
      type: 'analyzeOneNotePdf';
      bytes: ArrayBuffer;
      fileName: string;
    }
  | {
      id: number;
      type: 'exportPdf';
      pages: NotePage[];
    };

self.onmessage = async (event: MessageEvent<TaskRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'analyzePdfImport') {
      const rawBytes = new Uint8Array(msg.bytes);
      const pdf = await pdfjsLib.getDocument({
        data: rawBytes.slice(),
        useSystemFonts: true,
      }).promise;

      const pageOffsets: number[] = [];
      let curOffset = msg.nextY;
      let imageOnlyPages = 0;
      const textChunks: string[] = [];
      const docPageCount = pdf.numPages;

      const BATCH = 8;
      for (let start = 1; start <= docPageCount; start += BATCH) {
        const end = Math.min(docPageCount, start + BATCH - 1);
        await Promise.all(
          Array.from({ length: end - start + 1 }, async (_, idx) => {
            const pNum = start + idx;
            const page = await pdf.getPage(pNum);
            try {
              const vp = page.getViewport({ scale: 1 });
              const norm = normalizePdfPageSize(vp.width, vp.height);
              const drawH = Math.round(norm.height * (msg.printoutWidth / Math.max(1, norm.width)));
              pageOffsets[pNum - 1] = drawH;
              const tc = await page.getTextContent();
              const pageText = tc.items
                .map((it) => ('str' in it ? it.str : ''))
                .join(' ')
                .trim();
              textChunks[pNum - 1] = pageText;
            } finally {
              try {
                page.cleanup();
              } catch {
                // ignore
              }
            }
          }),
        );
      }
      await pdf.cleanup();

      const resolvedOffsets: number[] = [];
      const resolvedHeights: number[] = [];
      for (let i = 0; i < docPageCount; i++) {
        resolvedOffsets.push(curOffset);
        resolvedHeights.push(pageOffsets[i] ?? 900);
        curOffset += (pageOffsets[i] ?? 900) + 36;
      }

      const [sourceImageInfo, pageTransforms] = await Promise.all([
        inspectPdfPageImages(rawBytes.buffer).catch((): SourceImageSpec[] | undefined => undefined),
        detectPdfPagePrintoutRects(rawBytes.buffer, {
          printoutId: msg.printoutId,
          sectionName: msg.sectionName,
          isOneNoteHint: /OneNote/i.test(msg.fileName),
        }).catch((): PagePrintoutTransform[] | undefined => undefined),
      ]);

      if (sourceImageInfo) {
        for (let i = 0; i < sourceImageInfo.length; i++) {
          const spec = sourceImageInfo[i];
          const textLen = (textChunks[i] ?? '').trim().length;
          if (spec.widthPx >= 300 && spec.heightPx >= 300 && textLen < 40) {
            imageOnlyPages++;
          }
        }
      }

      const extractedOutline: OutlineEntry[] = await extractPdfOutline(rawBytes.buffer, {
        printoutId: msg.printoutId,
        pageOffsets: resolvedOffsets,
        pageHeights: resolvedHeights,
        baseYOffset: msg.nextY,
        geminiApiKey: msg.geminiApiKey,
        cropRectsPt: pageTransforms?.map((t) => t.rectPt),
      }).catch(() => []);

      self.postMessage({
        id: msg.id,
        ok: true,
        result: {
          docPageCount,
          extractedText: textChunks.join('\n'),
          imageOnlyPages,
          sourceImageInfo,
          pageTransforms,
          extractedOutline,
          // Stamp on the new PrintoutPlacement (outlineVersion) so idle re-extraction skips it.
          outlineVersion: OUTLINE_ALGO_VERSION,
        },
      });
      return;
    }

    if (msg.type === 'analyzeOneNotePdf') {
      const parsed = await analyzeOneNotePdf(msg.bytes, msg.fileName);
      self.postMessage({ id: msg.id, ok: true, result: parsed });
      return;
    }

    if (msg.type === 'exportPdf') {
      const bytes = await exportPagesToPdfBytes(msg.pages);
      const outBuf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      (self as unknown as { postMessage: (m: unknown, t: Transferable[]) => void }).postMessage(
        { id: msg.id, ok: true, result: outBuf },
        [outBuf],
      );
      return;
    }
  } catch (err) {
    self.postMessage({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
