import JSZip from 'jszip';
// Same pdfjs build as the rest of the app (pdfDocument, outline, pdfTaskWorker).
// Importing the modern 'pdfjs-dist' entry here used to ship a second copy of
// pdfjs plus a second pdf.worker. The legacy build's workerSrc is configured by
// ../docs/pdfDocument on the main thread and by workers/pdfTaskWorker in the worker.
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import type {
  NoteNotebook,
  NotePage,
  NoteSection,
  PagePrintoutTransform,
} from '../data/types';
import { detectPdfPagePrintoutRects } from '../docs/pdfDocument';

export interface ParsedOneNotePage {
  title: string;
  sectionName: string;
  createdLabel?: string;
  startPage: number; // 1-based inclusive
  endPage: number; // 1-based inclusive
  extractedText: string;
}

export interface ParsedOneNoteSection {
  name: string;
  pages: ParsedOneNotePage[];
}

export interface ParsedOneNoteExport {
  notebookTitle: string;
  totalPdfPages: number;
  sections: ParsedOneNoteSection[];
  limitationsNote: string;
  pageTransforms?: PagePrintoutTransform[];
}

const ONENOTE_LIMITATIONS_NOTE =
  'Handwriting and printouts arrive flattened into each page (visible and annotatable over, not editable vector strokes). OneNote tags and audio recordings do not carry over in a PDF export.';

const DATE_RE =
  /\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),\s+\d{1,2}\s+[A-Za-z]+\s+\d{4}\b/;
const SECTION_FOOTER_RE = /^(.+?)\s+Page\s+(\d+)$/;

/**
 * Pure parser for per-page text items extracted from a OneNote Windows Desktop PDF export.
 * Reconstructs Notebook -> Sections -> Pages with exact contiguous PDF page ranges.
 */
export function reconstructOneNoteStructureFromPages(
  fileName: string,
  pageTexts: Array<{ pageNum: number; strings: string[] }>,
): ParsedOneNoteExport {
  const notebookTitle = fileName.replace(/\.pdf$/i, '').trim() || 'Imported OneNote Notebook';
  const sectionsMap = new Map<string, ParsedOneNotePage[]>();
  let currentPage: ParsedOneNotePage | null = null;
  let lastSectionName = 'Imported Section';

  for (const { pageNum, strings } of pageTexts) {
    const clean = strings.map((s) => s.trim()).filter(Boolean);
    let sectionName = lastSectionName;
    for (let i = clean.length - 1; i >= Math.max(0, clean.length - 4); i--) {
      const m = clean[i].match(SECTION_FOOTER_RE);
      if (m) {
        sectionName = m[1].trim() || lastSectionName;
        break;
      }
    }
    lastSectionName = sectionName;

    const headJoined = clean.slice(0, 8).join(' | ');
    const dateMatch = headJoined.match(DATE_RE);

    if (dateMatch || !currentPage || sectionName !== currentPage.sectionName) {
      // Start of a new OneNote page
      let title = `Page ${pageNum}`;
      if (dateMatch) {
        const dateIdx = clean.findIndex((s) => DATE_RE.test(s));
        const candidates = clean.slice(0, Math.max(0, dateIdx));
        // OneNote repeats the longest clean title token right before the date
        const best = candidates
          .filter((c) => c !== '|' && !c.endsWith('...') && c.length > 2)
          .sort((a, b) => b.length - a.length)[0];
        if (best) title = best;
      } else if (clean[0] && !SECTION_FOOTER_RE.test(clean[0])) {
        title = clean[0].slice(0, 80);
      }

      const nextPage: ParsedOneNotePage = {
        title,
        sectionName,
        createdLabel: dateMatch?.[0],
        startPage: pageNum,
        endPage: pageNum,
        extractedText: clean.join(' '),
      };
      const list = sectionsMap.get(sectionName) ?? [];
      list.push(nextPage);
      sectionsMap.set(sectionName, list);
      currentPage = nextPage;
    } else {
      // Continuation page of the current OneNote page
      currentPage.endPage = pageNum;
      currentPage.extractedText += '\n' + clean.join(' ');
    }
  }

  const sections: ParsedOneNoteSection[] = Array.from(sectionsMap.entries()).map(([name, pages]) => ({
    name,
    pages,
  }));

  return {
    notebookTitle,
    totalPdfPages: pageTexts.length,
    sections,
    limitationsNote: ONENOTE_LIMITATIONS_NOTE,
  };
}

export interface OutlineEntryInput {
  title: string;
  pageNum: number; // 1-based
  children?: OutlineEntryInput[];
}

export function reconstructOneNoteStructureFromOutline(
  fileName: string,
  outline: OutlineEntryInput[],
  pageTexts: Array<{ pageNum: number; strings: string[] }>,
): ParsedOneNoteExport | null {
  if (!outline || outline.length === 0) return null;
  const notebookTitle = fileName.replace(/\.pdf$/i, '').trim() || 'Imported OneNote Notebook';
  const totalPages = pageTexts.length;
  if (totalPages === 0) return null;

  const textForRange = (start: number, end: number) =>
    pageTexts
      .filter((p) => p.pageNum >= start && p.pageNum <= end)
      .map((p) => p.strings.join(' '))
      .join('\n');

  // Unwrap single root notebook node if children exist (e.g. Notebook -> Section -> Page)
  let topNodes = outline;
  if (
    topNodes.length === 1 &&
    topNodes[0].children &&
    topNodes[0].children.length > 0 &&
    topNodes[0].children.some((c) => c.children && c.children.length > 0)
  ) {
    topNodes = topNodes[0].children;
  }

  const hasNestedPages = topNodes.some((n) => n.children && n.children.length > 0);
  const sections: ParsedOneNoteSection[] = [];

  if (hasNestedPages) {
    for (let sIdx = 0; sIdx < topNodes.length; sIdx++) {
      const secNode = topNodes[sIdx];
      const nextSecPage = topNodes[sIdx + 1]?.pageNum ?? totalPages + 1;
      const children = secNode.children && secNode.children.length > 0 ? secNode.children : [secNode];
      const pages: ParsedOneNotePage[] = children.map((pgNode, pIdx) => {
        const start = Math.max(1, Math.min(totalPages, pgNode.pageNum));
        const nextStart = children[pIdx + 1]?.pageNum ?? nextSecPage;
        const end = Math.max(start, Math.min(totalPages, nextStart - 1));
        return {
          title: pgNode.title.trim() || `Page ${start}`,
          sectionName: secNode.title.trim() || `Section ${sIdx + 1}`,
          startPage: start,
          endPage: end,
          extractedText: textForRange(start, end),
        };
      });
      sections.push({
        name: secNode.title.trim() || `Section ${sIdx + 1}`,
        pages,
      });
    }
  } else {
    const pages: ParsedOneNotePage[] = topNodes.map((pgNode, pIdx) => {
      const start = Math.max(1, Math.min(totalPages, pgNode.pageNum));
      const nextStart = topNodes[pIdx + 1]?.pageNum ?? totalPages + 1;
      const end = Math.max(start, Math.min(totalPages, nextStart - 1));
      return {
        title: pgNode.title.trim() || `Page ${start}`,
        sectionName: notebookTitle,
        startPage: start,
        endPage: end,
        extractedText: textForRange(start, end),
      };
    });
    sections.push({ name: notebookTitle, pages });
  }

  if (sections.length === 0) return null;
  return {
    notebookTitle,
    totalPdfPages: totalPages,
    sections,
    limitationsNote: ONENOTE_LIMITATIONS_NOTE,
  };
}

async function resolveOutlineNode(
  pdf: Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']>,
  item: { title: string; dest: string | unknown[] | null; items?: unknown[] },
): Promise<OutlineEntryInput | null> {
  let pageNum = 1;
  try {
    let dest = item.dest;
    if (typeof dest === 'string') {
      dest = await pdf.getDestination(dest);
    }
    if (Array.isArray(dest) && dest[0]) {
      const idx = await pdf.getPageIndex(dest[0] as Parameters<typeof pdf.getPageIndex>[0]);
      pageNum = idx + 1;
    }
  } catch {
    // keep default 1
  }
  const children: OutlineEntryInput[] = [];
  if (Array.isArray(item.items)) {
    for (const sub of item.items) {
      const resolved = await resolveOutlineNode(
        pdf,
        sub as { title: string; dest: string | unknown[] | null; items?: unknown[] },
      );
      if (resolved) children.push(resolved);
    }
  }
  return {
    title: item.title || `Page ${pageNum}`,
    pageNum,
    children: children.length > 0 ? children : undefined,
  };
}

export async function analyzeOneNotePdf(
  buffer: ArrayBuffer | Uint8Array,
  fileName: string,
): Promise<ParsedOneNoteExport> {
  // Keep an un-transferred copy because pdfjs-dist in browser Web Workers detaches `data.buffer`.
  const sourceBytes = buffer instanceof Uint8Array ? buffer.slice() : new Uint8Array(buffer).slice();
  const pdf = await pdfjsLib.getDocument({ data: sourceBytes.slice() }).promise;
  const pageTexts: Array<{ pageNum: number; strings: string[] }> = [];

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    const strings = tc.items.map((it) => ('str' in it ? it.str : '')).filter(Boolean);
    pageTexts.push({ pageNum: i, strings });
  }

  let outlineResult: ParsedOneNoteExport | null = null;
  try {
    const rawOutline = await pdf.getOutline();
    if (Array.isArray(rawOutline) && rawOutline.length > 0) {
      const resolvedOutline: OutlineEntryInput[] = [];
      for (const item of rawOutline) {
        const node = await resolveOutlineNode(pdf, item);
        if (node) resolvedOutline.push(node);
      }
      outlineResult = reconstructOneNoteStructureFromOutline(fileName, resolvedOutline, pageTexts);
    }
  } catch {
    // fall back to page header/footer parser
  }

  let pageTransforms: PagePrintoutTransform[] | undefined;
  try {
    pageTransforms = await detectPdfPagePrintoutRects(sourceBytes.slice(), { isOneNoteHint: true });
  } catch {
    pageTransforms = undefined;
  }

  void pdf.cleanup();
  const base = outlineResult ?? reconstructOneNoteStructureFromPages(fileName, pageTexts);
  return pageTransforms ? { ...base, pageTransforms } : base;
}

export interface ParsedOnepkgArchive {
  fileName: string;
  totalFiles: number;
  oneSectionFiles: string[];
}

export async function parseOnepkgBackup(
  buffer: ArrayBuffer | Uint8Array,
  fileName: string,
): Promise<ParsedOnepkgArchive> {
  const zip = await JSZip.loadAsync(buffer);
  const names = Object.keys(zip.files).filter((k) => !zip.files[k].dir);
  const oneSectionFiles = names.filter((n) => n.toLowerCase().endsWith('.one'));
  return {
    fileName,
    totalFiles: names.length,
    oneSectionFiles,
  };
}

const SECTION_COLORS = ['#3b82f6', '#10b981', '#d97757', '#8b5cf6', '#eab308'];

export function buildImportedEntitiesForSections(params: {
  parsed: ParsedOneNoteExport;
  sectionNamesToImport: string[];
  blobId: string;
  pdfFileName: string;
  existingNotebook?: NoteNotebook;
  existingSections?: NoteSection[];
  coverColor?: string;
  hlc: () => string;
}): {
  notebook: NoteNotebook;
  sections: NoteSection[];
  pages: NotePage[];
} {
  const now = Date.now();
  const notebook: NoteNotebook = params.existingNotebook ?? {
    id: `nb_on_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title: params.parsed.notebookTitle,
    courseCode: params.parsed.notebookTitle.match(/\b(AC\d+|LW\d+\w*)\b/i)?.[1]?.toUpperCase(),
    coverColor: params.coverColor ?? '#D97757',
    order: 0,
    createdAt: now,
    updatedAt: params.hlc(),
  };

  const existingSecNames = new Set(
    (params.existingSections ?? []).map((s) => s.title.toLowerCase()),
  );
  const sections: NoteSection[] = [];
  const pages: NotePage[] = [];

  params.parsed.sections.forEach((sec, secIdx) => {
    if (!params.sectionNamesToImport.includes(sec.name)) return;
    if (existingSecNames.has(sec.name.toLowerCase())) return;

    const sectionId = `sec_on_${now.toString(36)}_${secIdx}_${Math.random().toString(36).slice(2, 5)}`;
    sections.push({
      id: sectionId,
      notebookId: notebook.id,
      title: sec.name,
      color: SECTION_COLORS[secIdx % SECTION_COLORS.length],
      order: (params.existingSections?.length ?? 0) + sections.length,
      linkedDeckName: sec.name,
      createdAt: now,
      updatedAt: params.hlc(),
    });

    let runningSectionOrder = 0;
    sec.pages.forEach((p, pgIdx) => {
      const pageId = `pg_on_${now.toString(36)}_${secIdx}_${pgIdx}_${Math.random().toString(36).slice(2, 5)}`;
      const printoutId = `pr_${pageId}`;
      const pageCountInSlice = Math.max(1, p.endPage - p.startPage + 1);
      const transformsForSlice: PagePrintoutTransform[] = [];

      for (let offset = 0; offset < pageCountInSlice; offset++) {
        runningSectionOrder += 1;
        const pdfPageNum = p.startPage + offset;
        const detected = params.parsed.pageTransforms?.find(
          (tf) => tf.sourcePdfPageNum === pdfPageNum,
        );
        if (detected) {
          transformsForSlice.push({
            ...detected,
            pageId: `${pageId}:p${offset + 1}`,
            section: sec.name,
            pageOrder: runningSectionOrder,
          });
        } else {
          transformsForSlice.push({
            pageId: `${pageId}:p${offset + 1}`,
            section: sec.name,
            pageOrder: runningSectionOrder,
            sourcePdfPageNum: pdfPageNum,
            rectPt: { x: 0, y: 0, width: 595.44, height: 842.04 },
            sourcePageSizePt: { width: 595.44, height: 842.04 },
            originalPageSizePt: { width: 595.44, height: 842.04 },
            detectionMethod: 'full-page',
            transformVersion: 1,
          });
        }
      }

      pages.push({
        id: pageId,
        notebookId: notebook.id,
        sectionId,
        title: p.title,
        order: pgIdx,
        paperTemplate: 'blank',
        paperSize: 'continuous',
        paperOrientation: 'portrait',
        strokes: [],
        textBoxes: [],
        tables: [],
        images: [],
        printouts: [
          {
            id: printoutId,
            blobId: params.blobId,
            sourceOneNoteBlobId: params.blobId,
            sourceOneNotePageRange: [p.startPage, p.endPage],
            fileName: params.pdfFileName,
            kind: 'pdf',
            x: 48,
            y: 48,
            width: 860,
            pageRange: [p.startPage, p.endPage],
            extractedText: p.extractedText,
            sectionName: sec.name,
            hasFlattenedAnnotationsWarning: true,
            pageTransforms: transformsForSlice,
          },
        ],
        tags: [],
        audioClips: [],
        ocrText: p.extractedText,
        versions: [],
        createdAt: now,
        updatedAt: params.hlc(),
        updatedWallMs: now,
      });
    });
  });

  return { notebook, sections, pages };
}
