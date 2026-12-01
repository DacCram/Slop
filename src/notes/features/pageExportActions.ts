// Export helpers that produce Files (PDF / PNG / SVG / SlopCards CSV) and a download helper.
// They used to live inside ExportAndSlopcardsModal's Export tab; the editor's share orb and its
// "More" menu call them directly now.
//
// exportPage.ts (pdf-lib, pdf.js) and slopcardsBridge.ts are imported lazily so that importing
// this module from the editor does not pull the exporter into the main bundle. PDF bytes are
// built in the PDF task worker (exportPdfInWorker), with a main-thread fallback.
import type { NoteNotebook, NotePage, NoteSection } from '../data/types';
import { exportPdfInWorker } from '../docs/pdfTaskWorkerClient';
import { safeFileBaseName, safePdfName } from './sharePdf';

/** Wraps bytes in a File without copying when they already own an exact, plain ArrayBuffer. */
function bytesToFile(bytes: Uint8Array, name: string, type: string): File {
  let part: Uint8Array<ArrayBuffer>;
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    part = bytes as Uint8Array<ArrayBuffer>;
  } else {
    part = new Uint8Array(bytes.byteLength);
    part.set(bytes);
  }
  return new File([part], name, { type, lastModified: Date.now() });
}

/** Lossless vector PDF (ink, text, shapes, bookmarks) of the given pages, as one File. */
export async function buildPdfFile(pages: NotePage[], name: string): Promise<File> {
  const bytes = await exportPdfInWorker(pages);
  return bytesToFile(bytes, name, 'application/pdf');
}

/** The live (not deleted) pages of one notebook, in the order the app keeps them. */
export function selectNotebookPages(allPages: readonly NotePage[], notebookId: string): NotePage[] {
  return allPages.filter((p) => !p.deleted && p.notebookId === notebookId);
}

/**
 * Whole-notebook PDF. Pass the notebook's pages (see selectNotebookPages); deleted pages are
 * skipped. Named after the notebook ("Notebook.pdf" when it has no title).
 */
export async function exportNotebookPdfFile(pages: NotePage[], notebookTitle: string): Promise<File> {
  const live = pages.filter((p) => !p.deleted);
  return buildPdfFile(live, safePdfName(notebookTitle?.trim() ? notebookTitle : 'Notebook'));
}

/** 300 DPI PNG of the page (pHYs patched so print apps read 300 DPI). */
export async function exportPngFile(page: NotePage): Promise<File> {
  const { exportPageTo300DpiPngBlob } = await import('./exportPage');
  const blob = await exportPageTo300DpiPngBlob(page);
  return new File([blob], `${safeFileBaseName(page.title)} 300dpi.png`, {
    type: 'image/png',
    lastModified: Date.now(),
  });
}

/** Vector SVG of the page's ink, shapes, accounting tables and text boxes. */
export async function exportSvgFile(page: NotePage): Promise<File> {
  const { exportPageToSvgString } = await import('./exportPage');
  const svg = exportPageToSvgString(page);
  return new File([svg], `${safeFileBaseName(page.title)}.svg`, {
    type: 'image/svg+xml',
    lastModified: Date.now(),
  });
}

/**
 * Deterministic SlopCards CSV for the page (no Gemini call, no SRS writes), named after the
 * target deck. notebook/section decide the deck name, exactly as the modal does.
 */
export async function slopcardsCsvFile(
  page: NotePage,
  notebook?: NoteNotebook | null,
  section?: NoteSection | null,
): Promise<File> {
  const { generateDeterministicSlopcardsCsv, resolveSlopcardsDeckTarget } = await import(
    './slopcardsBridge'
  );
  const target = resolveSlopcardsDeckTarget(notebook, section, page);
  const csv = generateDeterministicSlopcardsCsv(target, page);
  return new File([csv], `${safeFileBaseName(target.deckName, 'SlopCards')}.csv`, {
    type: 'text/csv;charset=utf-8',
    lastModified: Date.now(),
  });
}

/** How long a download's object URL stays alive. iOS reads it only after its download sheet. */
export const DOWNLOAD_URL_TTL_MS = 60_000;

/**
 * Saves a File through an <a download> click. Synchronous, so it can run inside a click
 * handler. The object URL is revoked after 60 s, not 2 s: the iOS PWA download sheet (and
 * slow "Save to Files" pickers) read the blob only after the user answers.
 */
export function downloadFile(file: File): void {
  if (typeof document === 'undefined') return;
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_TTL_MS);
}
