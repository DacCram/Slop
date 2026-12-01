import { computeGroupBBox } from '../ink/lasso';
import { drawStroke } from '../ink/renderer';
import type { InkStroke } from '../ink/types';
import type { NoteNotebook, NotePage, NoteSection, PrintoutPlacement } from '../data/types';
import { readNotesSetting, writeNotesSetting } from '../data/idbStore';
import { buildSnippet, findRawMatches, normalizeForSearch } from '../docs/textSearch';
import { getContentRect, type PlacedPageRect } from '../ink/coordinates';
import { callNotesGeminiGenerateContent } from './geminiConfig';

export const SETTING_NOTES_GEMINI_KEY = 'slopnotes.gemini.api_key';

export function getStoredGeminiKey(): string {
  return readNotesSetting(SETTING_NOTES_GEMINI_KEY) ?? '';
}

export function setStoredGeminiKey(key: string): void {
  writeNotesSetting(SETTING_NOTES_GEMINI_KEY, key.trim() || null);
}

/**
 * Renders selected strokes to a crisp white-backed PNG data URL for Gemini Vision OCR/Math.
 */
export function renderStrokesToPngDataUrl(strokes: readonly InkStroke[]): string | null {
  const bbox = computeGroupBBox(strokes);
  if (!bbox) return null;
  const pad = 20;
  const w = Math.max(80, Math.ceil(bbox.maxX - bbox.minX + pad * 2));
  const h = Math.max(60, Math.ceil(bbox.maxY - bbox.minY + pad * 2));

  const canvas = document.createElement('canvas');
  canvas.width = w * 2;
  canvas.height = h * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  for (const s of strokes) {
    drawStroke(ctx, s, {
      darkPaper: false,
      offsetX: -bbox.minX + pad,
      offsetY: -bbox.minY + pad,
    });
  }
  return canvas.toDataURL('image/png');
}

export async function recognizeHandwritingWithGemini(params: {
  strokes: readonly InkStroke[];
  mode: 'text' | 'math';
  apiKey: string;
}): Promise<string> {
  const key = params.apiKey.trim();
  if (!key) {
    throw new Error('Add your Google Gemini API key in Settings to run Handwriting to Text / Ink to Math.');
  }
  const dataUrl = renderStrokesToPngDataUrl(params.strokes);
  if (!dataUrl) throw new Error('No strokes selected to recognize.');
  const base64 = dataUrl.split(',')[1];

  const prompt =
    params.mode === 'math'
      ? 'Transcribe the handwritten mathematical expression or equation in this image into clean LaTeX or Unicode math notation. Return ONLY the expression, no commentary.'
      : 'Transcribe the handwritten notes in this image into clean plain text, preserving line breaks. Return ONLY the transcribed text.';

  const { text: out } = await callNotesGeminiGenerateContent({
    apiKey: key,
    body: {
      contents: [
        {
          parts: [
            { text: prompt },
            { inline_data: { mime_type: 'image/png', data: base64 } },
          ],
        },
      ],
      generationConfig: { temperature: 0.1, maxOutputTokens: 600 },
    },
  });
  if (!out) throw new Error('Gemini returned empty transcription.');
  return out;
}

export interface SearchResultItem {
  pageId: string;
  notebookId: string;
  sectionId: string;
  pageTitle: string;
  notebookTitle: string;
  sectionTitle: string;
  snippet: string;
  matchSource: 'title' | 'text' | 'ocr' | 'printout' | 'tag';
}

export function searchAllNotes(
  query: string,
  notebooks: readonly NoteNotebook[],
  sections: readonly NoteSection[],
  pages: readonly NotePage[],
): SearchResultItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const nbMap = new Map(notebooks.filter((n) => !n.deleted).map((n) => [n.id, n]));
  const secMap = new Map(sections.filter((s) => !s.deleted).map((s) => [s.id, s]));
  const results: SearchResultItem[] = [];

  for (const p of pages) {
    if (p.deleted) continue;
    const nb = nbMap.get(p.notebookId);
    const sec = secMap.get(p.sectionId);
    if (!nb || !sec) continue;

    if (p.title.toLowerCase().includes(q)) {
      results.push({
        pageId: p.id,
        notebookId: nb.id,
        sectionId: sec.id,
        pageTitle: p.title,
        notebookTitle: nb.title,
        sectionTitle: sec.title,
        snippet: p.title,
        matchSource: 'title',
      });
      continue;
    }

    const typedText = [
      ...p.textBoxes.map((tb) => tb.text),
      ...p.tables.flatMap((t) => t.rows.flat()),
    ].join(' ');
    const typedIdx = typedText.toLowerCase().indexOf(q);
    if (typedIdx >= 0) {
      const start = Math.max(0, typedIdx - 24);
      results.push({
        pageId: p.id,
        notebookId: nb.id,
        sectionId: sec.id,
        pageTitle: p.title,
        notebookTitle: nb.title,
        sectionTitle: sec.title,
        snippet: typedText.slice(start, start + 90),
        matchSource: 'text',
      });
      continue;
    }

    const tagText = p.tags.map((t) => t.label).join(' ');
    if (tagText.toLowerCase().includes(q)) {
      results.push({
        pageId: p.id,
        notebookId: nb.id,
        sectionId: sec.id,
        pageTitle: p.title,
        notebookTitle: nb.title,
        sectionTitle: sec.title,
        snippet: `Tag: ${tagText}`,
        matchSource: 'tag',
      });
      continue;
    }

    const ocrIdx = (p.ocrText || '').toLowerCase().indexOf(q);
    if (ocrIdx >= 0) {
      const start = Math.max(0, ocrIdx - 24);
      results.push({
        pageId: p.id,
        notebookId: nb.id,
        sectionId: sec.id,
        pageTitle: p.title,
        notebookTitle: nb.title,
        sectionTitle: sec.title,
        snippet: p.ocrText.slice(start, start + 90),
        matchSource: 'ocr',
      });
      continue;
    }

    const printoutText = p.printouts.map((pr) => pr.extractedText || '').join(' ');
    const prIdx = printoutText.toLowerCase().indexOf(q);
    if (prIdx >= 0) {
      const start = Math.max(0, prIdx - 24);
      results.push({
        pageId: p.id,
        notebookId: nb.id,
        sectionId: sec.id,
        pageTitle: p.title,
        notebookTitle: nb.title,
        sectionTitle: sec.title,
        snippet: printoutText.slice(start, start + 90),
        matchSource: 'printout',
      });
    }
  }

  return results;
}

/** A find-in-page hit on typed content or (approximately) on printout text. */
export interface InPageHit {
  /** Stable across re-searches of the same content. */
  id: string;
  kind: 'printout' | 'text' | 'table' | 'tag';
  printoutId?: string;
  pageIndex?: number;
  /** 1-based page within the printout. */
  pageNumber?: number;
  /** Id of the text box, table or tag that matched. */
  sourceId?: string;
  snippet: string;
  /** Offsets of the matched text inside `snippet`. */
  matchStart: number;
  matchEnd: number;
  rect: { x: number; y: number; width: number; height: number };
  /** True when the position inside the page is estimated from text order. */
  approximate?: boolean;
}

const pageTextsCache = new WeakMap<PrintoutPlacement, { count: number; texts: string[] | null }>();

/**
 * Per-page printout text from `extractedText`, which imports store as one line
 * per PDF page (worker import, OneNote slices). Returns null when the line
 * count does not match the printout's page count (e.g. the main-thread
 * fallback, which keeps line breaks inside pages). A whole-document text on a
 * printout with a pageRange is sliced to that range.
 */
export function splitPrintoutPageTexts(pr: PrintoutPlacement, pageCount: number): string[] | null {
  const cached = pageTextsCache.get(pr);
  if (cached && cached.count === pageCount) return cached.texts;
  let texts: string[] | null = null;
  const raw = pr.extractedText ?? '';
  if (raw && pageCount > 0) {
    const lines = raw.split('\n');
    if (lines.length === pageCount) {
      texts = lines;
    } else if (pr.pageRange) {
      const [from, to] = pr.pageRange;
      if (to - from + 1 === pageCount && lines.length >= to) {
        texts = lines.slice(from - 1, to);
      }
    }
  }
  pageTextsCache.set(pr, { count: pageCount, texts });
  return texts;
}

const matchesIn = findRawMatches;

const TABLE_ROW_HEIGHT = 32;

/**
 * Finds `query` inside one note page: typed text boxes, table cells and tags
 * (positioned exactly), and printout text from `extractedText` (one hit per
 * occurrence, positioned at an estimate of where it falls on its PDF page).
 * Used by find-in-document for printouts whose document has no text index.
 * Hits are in document order (top to bottom, then left to right).
 */
export function searchWithinPage(
  page: NotePage,
  query: string,
  placed: readonly PlacedPageRect[],
  opts: {
    /** Only search these printouts' text (default: all). */
    printoutIds?: ReadonlySet<string>;
    includeTyped?: boolean;
    includePrintouts?: boolean;
    perPageLimit?: number;
    limit?: number;
  } = {},
): InPageHit[] {
  const q = normalizeForSearch(query);
  if (!q) return [];
  const includeTyped = opts.includeTyped ?? true;
  const includePrintouts = opts.includePrintouts ?? true;
  const perPageLimit = opts.perPageLimit ?? 50;
  const limit = opts.limit ?? 500;
  const hits: InPageHit[] = [];

  if (includeTyped) {
    for (const tb of page.textBoxes) {
      for (const m of matchesIn(tb.text, q, perPageLimit)) {
        const snip = buildSnippet(tb.text, m.start, m.end);
        hits.push({
          id: `tb:${tb.id}:${m.start}`,
          kind: 'text',
          sourceId: tb.id,
          snippet: snip.text,
          matchStart: snip.matchStart,
          matchEnd: snip.matchEnd,
          rect: { x: tb.x, y: tb.y, width: tb.width, height: Math.max(24, tb.height) },
        });
      }
    }
    for (const tbl of page.tables) {
      const cols = Math.max(1, ...tbl.rows.map((r) => r.length));
      const widths = tbl.colWidths?.length === cols ? tbl.colWidths : Array(cols).fill(tbl.width / cols);
      const totalW = widths.reduce((a, b) => a + b, 0) || 1;
      tbl.rows.forEach((row, r) => {
        let left = 0;
        row.forEach((cell, c) => {
          const cellW = ((widths[c] ?? 0) / totalW) * tbl.width;
          for (const m of matchesIn(cell, q, perPageLimit)) {
            const snip = buildSnippet(cell, m.start, m.end);
            hits.push({
              id: `tbl:${tbl.id}:${r}:${c}:${m.start}`,
              kind: 'table',
              sourceId: tbl.id,
              snippet: snip.text,
              matchStart: snip.matchStart,
              matchEnd: snip.matchEnd,
              rect: {
                x: tbl.x + (left / totalW) * tbl.width,
                y: tbl.y + r * TABLE_ROW_HEIGHT,
                width: cellW,
                height: TABLE_ROW_HEIGHT,
              },
            });
          }
          left += widths[c] ?? 0;
        });
      });
    }
    for (const tag of page.tags) {
      const label = tag.label ?? '';
      for (const m of matchesIn(label, q, 1)) {
        hits.push({
          id: `tag:${tag.id}`,
          kind: 'tag',
          sourceId: tag.id,
          snippet: label,
          matchStart: m.start,
          matchEnd: m.end,
          rect: { x: tag.x, y: tag.y, width: Math.max(48, 64 + label.length * 6), height: 26 },
        });
      }
    }
  }

  if (includePrintouts) {
    const byPrintout = new Map<string, Map<number, PlacedPageRect>>();
    for (const r of placed) {
      let m = byPrintout.get(r.printoutId);
      if (!m) {
        m = new Map();
        byPrintout.set(r.printoutId, m);
      }
      m.set(r.pageIndex, r);
    }
    for (const pr of page.printouts) {
      if (opts.printoutIds && !opts.printoutIds.has(pr.id)) continue;
      const rects = byPrintout.get(pr.id);
      if (!rects || rects.size === 0) continue;
      const texts = splitPrintoutPageTexts(pr, rects.size);
      if (!texts) continue;
      texts.forEach((pageText, i) => {
        const rect = rects.get(i);
        if (!rect) return;
        const content = getContentRect(rect);
        const lineH = Math.max(14, content.height * 0.022);
        for (const m of matchesIn(pageText, q, perPageLimit)) {
          const ratio = pageText.length > 0 ? m.start / pageText.length : 0;
          const y = Math.min(
            content.y + content.height - lineH,
            Math.max(content.y, content.y + ratio * content.height - lineH / 2),
          );
          const snip = buildSnippet(pageText, m.start, m.end);
          hits.push({
            id: `pr:${pr.id}:${i}:${m.start}`,
            kind: 'printout',
            printoutId: pr.id,
            pageIndex: i,
            pageNumber: i + 1,
            snippet: snip.text,
            matchStart: snip.matchStart,
            matchEnd: snip.matchEnd,
            rect: { x: content.x, y, width: content.width, height: lineH },
            approximate: true,
          });
        }
      });
    }
  }

  hits.sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x);
  return hits.length > limit ? hits.slice(0, limit) : hits;
}
