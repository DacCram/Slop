import { computeGroupBBox } from '../ink/lasso';
import { drawStroke } from '../ink/renderer';
import type { InkStroke } from '../ink/types';
import type { NoteNotebook, NotePage, NoteSection } from '../data/types';
import { readNotesSetting, writeNotesSetting } from '../data/idbStore';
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
