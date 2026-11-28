import type { NoteNotebook, NotePage, NoteSection } from '../data/types';
import { getSlopcardsApiEndpoint } from '../sync/endpoint';
import { callNotesGeminiGenerateContent } from './geminiConfig';

export interface SlopcardsDeckTarget {
  courseCode: string;
  deckName: string;
}

export function resolveSlopcardsDeckTarget(
  notebook?: NoteNotebook | null,
  section?: NoteSection | null,
  page?: NotePage | null,
): SlopcardsDeckTarget {
  const rawCourse = notebook?.courseCode || notebook?.title || 'General';
  const upper = rawCourse.toUpperCase();
  let courseCode = rawCourse;
  if (upper.includes('AC116')) courseCode = 'AC116';
  else if (upper.includes('AC113')) courseCode = 'AC113';
  else if (upper.includes('LAW') || upper.includes('LW1LBS')) courseCode = 'Law and Business';

  const chapter = section?.linkedDeckName || section?.title || page?.title || 'Chapter 1';
  return {
    courseCode,
    deckName: `${courseCode} - ${chapter}`,
  };
}

export function buildSlopcards30CardPrompt(params: {
  target: SlopcardsDeckTarget;
  pageTitle: string;
  contentText: string;
}): string {
  return [
    `Generate exactly 30 high-yield flashcards from these university lecture/seminar notes for "${params.target.deckName}" (page: "${params.pageTitle}").`,
    ``,
    `STRICT CSV OUTPUT FORMAT (for Slopcards import):`,
    `1. Output ONLY valid RFC-4180 CSV with exact header: card_id,deck,front,back,tags,hidden`,
    `2. Leave card_id BLANK on every row (so Slopcards creates new cards in the deck without touching any existing SRS cards).`,
    `3. Set deck to: ${params.target.deckName}`,
    `4. Quote any field containing commas, quotes, or newlines.`,
    `5. Leave hidden blank.`,
    ``,
    `NOTES CONTENT:`,
    params.contentText.slice(0, 12000),
  ].join('\n');
}

export async function generateSlopcardsCsvWithGemini(params: {
  target: SlopcardsDeckTarget;
  pageTitle: string;
  contentText: string;
  apiKey: string;
}): Promise<string> {
  const key = params.apiKey.trim();
  if (!key) {
    throw new Error('Please add your Google Gemini API key in Settings.');
  }
  const prompt = buildSlopcards30CardPrompt(params);
  const { text: rawCsv } = await callNotesGeminiGenerateContent({
    apiKey: key,
    body: {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.25, maxOutputTokens: 4096 },
    },
  });
  let csv = rawCsv.trim();
  const fence = csv.match(/```(?:csv)?\s*\r?\n([\s\S]*?)```/i);
  if (fence?.[1]) csv = fence[1].trim();
  if (!csv.toLowerCase().startsWith('card_id,deck,front,back')) {
    throw new Error('Gemini output did not match expected Slopcards CSV header.');
  }
  return csv;
}

function csvEscape(val: string): string {
  const clean = val.replace(/\r?\n/g, ' ').trim();
  if (/[",]/.test(clean)) {
    return `"${clean.replace(/"/g, '""')}"`;
  }
  return clean;
}

/**
 * Generates an offline, deterministic RFC-4180 Slopcards CSV from page tables,
 * tags, text boxes, OCR text, and printouts without touching SRS state.
 */
export function generateDeterministicSlopcardsCsv(
  target: SlopcardsDeckTarget,
  page: NotePage,
): string {
  const rows: Array<{ front: string; back: string; tags: string }> = [];

  for (const tbl of page.tables) {
    for (let r = 1; r < tbl.rows.length; r++) {
      const cells = tbl.rows[r].map((c) => c.trim()).filter(Boolean);
      if (cells.length >= 2) {
        rows.push({
          front: cells[0],
          back: cells.slice(1).join(' | '),
          tags: 'slopnotes table',
        });
      }
    }
  }

  for (const tag of page.tags) {
    if (tag.label.trim()) {
      rows.push({
        front: `${page.title}: ${tag.kind}`,
        back: tag.label.trim(),
        tags: `slopnotes ${tag.kind}`,
      });
    }
  }

  for (const tb of page.textBoxes) {
    const txt = tb.text.trim();
    if (!txt) continue;
    const eq = txt.match(/^(.+?)\s*(?:=|:|-)\s*(.+)$/s);
    if (eq && eq[1].length < 90) {
      rows.push({
        front: eq[1].trim(),
        back: eq[2].trim(),
        tags: 'slopnotes note',
      });
    } else {
      rows.push({
        front: `Key point from ${page.title}`,
        back: txt.slice(0, 320),
        tags: 'slopnotes note',
      });
    }
  }

  if (rows.length === 0) {
    const fallbackText = [page.ocrText, ...page.printouts.map((p) => p.extractedText || '')]
      .join('\n')
      .split(/\n+/)
      .map((l) => l.trim())
      .filter((l) => l.length > 10);
    for (let i = 0; i < Math.min(10, fallbackText.length); i++) {
      rows.push({
        front: `${page.title} (Excerpt ${i + 1})`,
        back: fallbackText[i].slice(0, 320),
        tags: 'slopnotes printout',
      });
    }
  }

  if (rows.length === 0) {
    rows.push({
      front: page.title || 'Study Note',
      back: `Notes from ${target.deckName}`,
      tags: 'slopnotes',
    });
  }

  const lines = ['card_id,deck,front,back,tags,hidden'];
  for (const r of rows) {
    lines.push(
      [
        '',
        csvEscape(target.deckName),
        csvEscape(r.front),
        csvEscape(r.back),
        csvEscape(r.tags),
        '',
      ].join(','),
    );
  }
  return lines.join('\n');
}

export interface SlopcardsTaskImportItem {
  title: string;
  dueDate?: string;
  space: string;
  source: string;
  sourceId: string;
  details?: string;
}

export function buildTasksImportPayloadFromPage(
  page: NotePage,
  notebook?: NoteNotebook | null,
): SlopcardsTaskImportItem[] {
  const items: SlopcardsTaskImportItem[] = [];
  const space = 'uni';
  const course = notebook?.title || 'Notes';

  for (const tag of page.tags) {
    if (tag.kind === 'todo' && !tag.done) {
      items.push({
        title: tag.label || `Review ${page.title}`,
        space,
        source: 'blackboard',
        sourceId: `slopnotes_${page.id}_${tag.id}`,
        details: `From ${course} / ${page.title}`,
      });
    }
  }

  for (const tb of page.textBoxes) {
    if ((tb.tag === 'todo' || tb.isChecklist) && !tb.checked && tb.text.trim()) {
      items.push({
        title: tb.text.trim().slice(0, 140),
        space,
        source: 'blackboard',
        sourceId: `slopnotes_${page.id}_${tb.id}`,
        details: `From ${course} / ${page.title}`,
      });
    }
  }

  return items;
}

export async function pushTasksToSlopcards(
  tasks: SlopcardsTaskImportItem[],
  importToken: string,
): Promise<{ created: number; updated: number; unchanged: number }> {
  if (!importToken.trim()) {
    throw new Error('Slopcards Tasks Import token is required in Settings.');
  }
  const res = await fetch(getSlopcardsApiEndpoint('/api/tasks/import'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${importToken.trim()}`,
    },
    body: JSON.stringify({ tasks }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error || `Tasks import failed (${res.status})`);
  }
  return res.json();
}
