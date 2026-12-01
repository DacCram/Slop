import type { NotePage, OutlineEntry, PagePrintoutTransform } from '../data/types';
import type { SourceImageSpec } from '../docs/pdfDocument';
import type { ParsedOneNoteExport } from '../import/onenoteImporter';

let taskWorker: Worker | null = null;
let taskWorkerFailed = false;
let nextTaskId = 1;

const pendingTasks = new Map<
  number,
  { resolve: (val: unknown) => void; reject: (err: unknown) => void }
>();

function canUseTaskWorker(): boolean {
  return (
    !taskWorkerFailed &&
    typeof window !== 'undefined' &&
    typeof Worker !== 'undefined'
  );
}

function getTaskWorker(): Worker | null {
  if (!canUseTaskWorker()) return null;
  if (taskWorker) return taskWorker;
  try {
    const w = new Worker(new URL('../workers/pdfTaskWorker.ts', import.meta.url), {
      type: 'module',
    });
    w.onmessage = (event: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
      const req = pendingTasks.get(event.data.id);
      if (!req) return;
      pendingTasks.delete(event.data.id);
      if (event.data.ok) {
        req.resolve(event.data.result);
      } else {
        req.reject(new Error(event.data.error || 'pdfTaskWorker error'));
      }
    };
    w.onerror = () => {
      taskWorkerFailed = true;
      for (const req of pendingTasks.values()) {
        req.reject(new Error('pdfTaskWorker crashed'));
      }
      pendingTasks.clear();
      taskWorker?.terminate();
      taskWorker = null;
    };
    taskWorker = w;
    return w;
  } catch {
    taskWorkerFailed = true;
    return null;
  }
}

function runInTaskWorker<T>(message: Record<string, unknown>, transfer?: Transferable[]): Promise<T> {
  const w = getTaskWorker();
  if (!w) return Promise.reject(new Error('task_worker_unavailable'));
  const id = nextTaskId++;
  return new Promise<T>((resolve, reject) => {
    pendingTasks.set(id, {
      resolve: resolve as (val: unknown) => void,
      reject,
    });
    if (transfer && transfer.length > 0) {
      w.postMessage({ ...message, id }, transfer);
    } else {
      w.postMessage({ ...message, id });
    }
  });
}

export interface PdfImportAnalysisResult {
  docPageCount: number;
  extractedText: string;
  imageOnlyPages: number;
  sourceImageInfo?: SourceImageSpec[];
  pageTransforms?: PagePrintoutTransform[];
  extractedOutline: OutlineEntry[];
}

export async function analyzePdfImportInWorker(opts: {
  bytes: ArrayBuffer;
  fileName: string;
  printoutId: string;
  nextY: number;
  printoutWidth: number;
  sectionName?: string;
  geminiApiKey?: string;
}): Promise<PdfImportAnalysisResult | null> {
  if (!canUseTaskWorker()) return null;
  try {
    const copy = opts.bytes.slice(0);
    return await runInTaskWorker<PdfImportAnalysisResult>(
      {
        type: 'analyzePdfImport',
        bytes: copy,
        fileName: opts.fileName,
        printoutId: opts.printoutId,
        nextY: opts.nextY,
        printoutWidth: opts.printoutWidth,
        sectionName: opts.sectionName,
        geminiApiKey: opts.geminiApiKey,
      },
      [copy],
    );
  } catch {
    return null;
  }
}

export async function analyzeOneNotePdfInWorker(
  bytes: ArrayBuffer,
  fileName: string,
): Promise<ParsedOneNoteExport> {
  if (canUseTaskWorker()) {
    try {
      const copy = bytes.slice(0);
      return await runInTaskWorker<ParsedOneNoteExport>(
        { type: 'analyzeOneNotePdf', bytes: copy, fileName },
        [copy],
      );
    } catch {
      // fall back to main thread
    }
  }
  const { analyzeOneNotePdf } = await import('../import/onenoteImporter');
  return analyzeOneNotePdf(bytes, fileName);
}

/**
 * The export never reads version history, and each page can carry up to 15 full snapshots of
 * its strokes. Dropping them keeps the structured clone to the worker small and fast.
 */
export function stripPagesForExport(pages: readonly NotePage[]): NotePage[] {
  return pages.map((p) => (p.versions && p.versions.length > 0 ? { ...p, versions: [] } : p));
}

export async function exportPdfInWorker(pages: NotePage[]): Promise<Uint8Array> {
  const lean = stripPagesForExport(pages);
  if (canUseTaskWorker()) {
    try {
      const buf = await runInTaskWorker<ArrayBuffer>({ type: 'exportPdf', pages: lean });
      return new Uint8Array(buf);
    } catch {
      // fall back to main thread
    }
  }
  const { exportPagesToPdfBytes } = await import('../features/exportPage');
  return exportPagesToPdfBytes(lean);
}
