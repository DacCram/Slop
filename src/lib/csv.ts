import type { ParsedCard, SRSCard } from '../types';
import { recoverTwoFields } from './import';

/**
 * RFC 4180 CSV tooling tailored for Google Gemini Notebook flashcard exports:
 *   What is accounting?,"A process of recording, analysing and summarising transactions of an entity."
 *
 * - Quoted fields may contain delimiters, CR/LF line breaks and escaped quotes ("").
 * - CRLF, LF and lone CR row terminators are all accepted.
 * - UTF-8 BOM is stripped.
 * - Delimiter (comma / tab / semicolon) is auto-detected, so Quizlet/Anki TSV pastes also work.
 */

export type Delimiter = ',' | '\t' | ';' | '|';

const CANDIDATES: Delimiter[] = ['\t', ',', ';', '|'];

export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Picks the delimiter that appears (outside quotes) on the most records of a sample. */
export function detectDelimiter(text: string): Delimiter {
  const sample = stripBom(text).slice(0, 20_000);
  const linesWith: Record<Delimiter, number> = { '\t': 0, ',': 0, ';': 0, '|': 0 };
  let seen: Record<Delimiter, boolean> = { '\t': false, ',': false, ';': false, '|': false };
  let inQuotes = false;

  const endRecord = () => {
    for (const d of CANDIDATES) if (seen[d]) linesWith[d]++;
    seen = { '\t': false, ',': false, ';': false, '|': false };
  };

  for (let i = 0; i < sample.length; i++) {
    const ch = sample[i];
    if (ch === '"') {
      if (inQuotes && sample[i + 1] === '"') i++;
      else inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === '\n' || ch === '\r') endRecord();
      else if (ch === '\t' || ch === ',' || ch === ';' || ch === '|') seen[ch] = true;
    }
  }
  endRecord();

  let best: Delimiter = ',';
  let bestCount = 0;
  for (const d of CANDIDATES) {
    if (linesWith[d] > bestCount) {
      best = d;
      bestCount = linesWith[d];
    }
  }
  return best;
}

/** Full RFC 4180 state-machine parser. Returns raw (untrimmed) records. */
export function parseCSV(input: string, delimiter: Delimiter = ','): string[][] {
  const text = stripBom(input);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let fieldStarted = false; // any char (incl. quotes) consumed for the current field
  const n = text.length;

  for (let i = 0; i < n; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      // Opening quote is only special at the start of a field (leading whitespace tolerated).
      if (field.trim() === '') {
        field = '';
        inQuotes = true;
        fieldStarted = true;
      } else {
        field += ch; // lenient: stray quote inside an unquoted field
      }
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
      fieldStarted = false;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      fieldStarted = false;
      if (ch === '\r' && text[i + 1] === '\n') i++;
    } else {
      field += ch;
      fieldStarted = true;
    }
  }

  if (fieldStarted || field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const HEADER_WORDS = new Set([
  'front',
  'back',
  'front side',
  'back side',
  'side 1',
  'side 2',
  'side a',
  'side b',
  'question',
  'questions',
  'answer',
  'answers',
  'term',
  'terms',
  'definition',
  'definitions',
  'prompt',
  'response',
  'q',
  'a',
  'word',
  'meaning',
  'concept',
  'explanation',
  'card front',
  'card back',
  'flashcard front',
  'flashcard back',
  'text',
  'extra',
  'tags',
  'cue',
  'key',
  'value',
  'clue',
  'hint',
  'translation',
  'translations',
  'phrase',
  'phrases',
  'vocabulary',
  'vocab',
]);

function normHeader(s: string | undefined): string {
  return (s ?? '')
    .toLowerCase()
    .replace(/[\s_]+/g, ' ')
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')
    .trim();
}

function looksLikeHeaderWord(s: string | undefined): boolean {
  const norm = normHeader(s);
  if (!norm) return false;
  if (HEADER_WORDS.has(norm)) return true;
  const words = norm.split(' ');
  return words.some((w) => HEADER_WORDS.has(w));
}

/** True when the first record looks like a column header such as "Front,Back", "Term,Definition", "Word,Translation". */
export function isHeaderRow(row: string[] | undefined): boolean {
  if (!row || row.length < 2) return false;
  return looksLikeHeaderWord(row[0]) && looksLikeHeaderWord(row[1]);
}

export interface MalformedRow {
  rowNumber: number;
  rawText: string;
  reason: string;
}

export interface ParseOptions {
  /** 'auto' detects generic headers; 'yes'/'no' force the behaviour. */
  header?: 'auto' | 'yes' | 'no';
  delimiter?: Delimiter;
}

export interface ParseResult {
  cards: ParsedCard[];
  headerDetected: boolean;
  headerRow?: string[];
  skipped: number;
  delimiter: Delimiter;
  totalRecords: number;
  totalCardRows: number;
  malformedRows: MalformedRow[];
  unclosedQuote?: boolean;
}

/**
 * Normalizes multiline lists and auto-formats sequential numbered items
 * (e.g. "1. Integrity, 2. Objectivity, 3. Professional Competence...") into distinct block lines.
 * Preserves all explicit newlines (\n) without collapsing into spaces.
 */
export function formatNumberedList(text: string): string {
  if (!text) return '';
  // 1. Normalize line endings
  let str = text.replace(/\r\n?/g, '\n');

  // 2. Detect sequential numbered lists
  // Pattern A: "1. ... 2. ..."
  const hasSeqDot = /(?:^|[\s:(])1\.\s+/.test(str) && /(?:,\s*|\s*;\s*|\s+and\s+|\s+)2\.\s+/.test(str);
  // Pattern B: "1) ... 2) ..."
  const hasSeqParen = /(?:^|[\s:(])1\)\s+/.test(str) && /(?:,\s*|\s*;\s*|\s+and\s+|\s+)2\)\s+/.test(str);
  // Pattern C: "(1) ... (2) ..."
  const hasSeqBothParen = /(?:^|\s)\(1\)\s+/.test(str) && /(?:,\s*|\s*;\s*|\s+and\s+|\s+)\(2\)\s+/.test(str);

  if (hasSeqDot) {
    // Break before 1. if preceded by colon/semicolon without newline
    str = str.replace(/([:;])\s*(?=1\.\s+)/gi, '$1\n');
    // Replace comma/semicolon/and before sequential numbers (2., 3., 4., etc.) with newline
    str = str.replace(/(?:,\s*(?:and\s+)?|\s*;\s*(?:and\s+)?|\s+and\s+)(?=\d+\.\s+)/gi, '\n');
  } else if (hasSeqParen) {
    str = str.replace(/([:;])\s*(?=1\)\s+)/gi, '$1\n');
    str = str.replace(/(?:,\s*(?:and\s+)?|\s*;\s*(?:and\s+)?|\s+and\s+)(?=\d+\)\s+)/gi, '\n');
  } else if (hasSeqBothParen) {
    str = str.replace(/([:;])\s*(?=\(1\)\s+)/gi, '$1\n');
    str = str.replace(/(?:,\s*(?:and\s+)?|\s*;\s*(?:and\s+)?|\s+and\s+)(?=\(\d+\)\s+)/gi, '\n');
  }

  // 3. Clean up trailing commas/semicolons on each numbered line and preserve line structure
  const lines = str.split('\n').map((line, idx, arr) => {
    let l = line.trim();
    // If it's a numbered line (and not the very last line), remove trailing comma or semicolon
    if (/^\(?\d+[\.)]/.test(l) && idx < arr.length - 1) {
      l = l.replace(/[,;]$/, '');
    }
    return l;
  });

  return lines.join('\n');
}

/** Detects if input has an unmatched quotation mark outside escaped quotes. */
export function hasUnclosedQuote(text: string): boolean {
  let inQuote = false;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') {
      if (inQuote && text[i + 1] === '"') {
        i++;
      } else {
        inQuote = !inQuote;
      }
    }
  }
  return inQuote;
}

/** Converts CSV/TSV text into flashcards. Column 0 = front, column 1 = back, optional column 2 = tags. */
export function parseFlashcards(text: string, opts: ParseOptions = {}): ParseResult {
  const delimiter = opts.delimiter ?? detectDelimiter(text);
  const unclosedQuote = hasUnclosedQuote(text);
  let rows = parseCSV(text, delimiter).filter((r) => r.some((c) => c.trim() !== ''));

  // Skip Anki file directives such as "#separator:tab", "#html:true", "#tags column:3".
  let k = 0;
  while (k < rows.length && /^#[a-z ]+:/i.test(rows[k][0]?.trim() ?? '')) k++;
  rows = rows.slice(k);

  const header = opts.header ?? 'auto';
  const likelyHeader = rows.length > 0 && isHeaderRow(rows[0]);
  const headerDetected = rows.length > 0 && (header === 'yes' || (header === 'auto' && likelyHeader));
  const body = headerDetected ? rows.slice(1) : rows;

  // If almost every record has exactly 2 columns, extra columns are most likely an unquoted
  // delimiter inside the answer, so we re-join them instead of silently dropping text.
  const counts = new Map<number, number>();
  for (const r of body) counts.set(r.length, (counts.get(r.length) ?? 0) + 1);
  let modal = 2;
  let modalCount = -1;
  counts.forEach((c, len) => {
    if (c > modalCount) {
      modal = len;
      modalCount = c;
    }
  });
  const hasTagColumn = modal >= 3;

  const cards: ParsedCard[] = [];
  const malformedRows: MalformedRow[] = [];
  let skipped = 0;

  if (unclosedQuote) {
    malformedRows.push({
      rowNumber: 1,
      rawText: text.slice(0, 80) + '...',
      reason: 'Unmatched / unclosed quotation mark detected in CSV input',
    });
  }

  for (let idx = 0; idx < body.length; idx++) {
    const r = body[idx];
    const rowNum = headerDetected ? idx + 2 : idx + 1;
    const rawLine = r.join(delimiter);

    if (r.length < 2) {
      malformedRows.push({
        rowNumber: rowNum,
        rawText: rawLine,
        reason: `Only 1 column found (missing separator '${delimiter === '\t' ? 'Tab' : delimiter}')`,
      });
      skipped++;
      continue;
    }

    let front = (r[0] ?? '').trim();
    let back: string;
    let tags: string[] = [];
    if (!hasTagColumn && r.length > 2) {
      const recovered = recoverTwoFields(rawLine, delimiter);
      if (recovered.question && recovered.answer) {
        front = recovered.question;
        back = recovered.answer;
      } else {
        back = r.slice(1).join(delimiter === '\t' ? ' ' : delimiter + (delimiter === ',' ? ' ' : '')).trim();
        // Only collapse horizontal spacing, NEVER newlines!
        back = back.replace(/[ \t]{2,}/g, ' ');
      }
    } else {
      back = (r[1] ?? '').trim();
      if (hasTagColumn && r[2]) tags = r[2].split(/[\s,]+/).map((t) => t.trim()).filter(Boolean);
    }

    if (!front && !back) {
      malformedRows.push({
        rowNumber: rowNum,
        rawText: rawLine,
        reason: 'Both Question and Answer columns are empty',
      });
      skipped++;
      continue;
    }

    if (!front) {
      malformedRows.push({
        rowNumber: rowNum,
        rawText: rawLine,
        reason: 'Front / Question text is empty',
      });
      skipped++;
      continue;
    }

    if (!back) {
      malformedRows.push({
        rowNumber: rowNum,
        rawText: rawLine,
        reason: 'Back / Answer text is empty',
      });
      skipped++;
      continue;
    }

    cards.push({
      front: formatNumberedList(front),
      back: formatNumberedList(back),
      tags,
    });
  }

  return {
    cards,
    headerDetected,
    headerRow: likelyHeader || header === 'yes' ? rows[0] : undefined,
    skipped,
    delimiter,
    totalRecords: rows.length,
    totalCardRows: body.length,
    malformedRows,
    unclosedQuote,
  };
}

export interface PasteParseOptions {
  delimiter?: string;
  header?: 'auto' | 'yes' | 'no';
  swapFrontBack?: boolean;
}

export interface PasteParseResult {
  cards: ParsedCard[];
  hasHeader: boolean;
  detectedDelimiter: string;
  headerRow?: string[];
  skipped: number;
  totalRecords: number;
  totalCardRows: number;
  malformedRows: MalformedRow[];
  warnings: string[];
  unclosedQuote?: boolean;
}

/** Robust, resilient RFC 4180 copy-paste parser with real-time feedback support. */
export function parsePastedText(text: string, opts: PasteParseOptions = {}): PasteParseResult {
  const warnings: string[] = [];
  const malformedRows: MalformedRow[] = [];
  const clean = stripBom(text);
  if (!clean.trim()) {
    return {
      cards: [],
      hasHeader: false,
      detectedDelimiter: ',',
      skipped: 0,
      totalRecords: 0,
      totalCardRows: 0,
      malformedRows: [],
      warnings: [],
      unclosedQuote: false,
    };
  }

  const unclosedQuote = hasUnclosedQuote(clean);
  if (unclosedQuote) {
    warnings.push('Unmatched / unclosed quotation mark detected in text.');
    malformedRows.push({
      rowNumber: 1,
      rawText: clean.slice(0, 80) + '...',
      reason: 'Unmatched / unclosed quotation mark detected in text',
    });
  }

  // Determine delimiter
  let delim: Delimiter | string = opts.delimiter ?? 'auto';
  if (delim === 'auto' || !delim) {
    delim = detectDelimiter(clean);
  }

  let rawRows: string[][];
  if (delim === ',' || delim === '\t' || delim === ';' || delim === '|') {
    rawRows = parseCSV(clean, delim as Delimiter);
  } else {
    // Custom single-char or multichar delimiter fallback
    rawRows = clean.split(/\r?\n/).map((line) => line.split(delim));
  }

  const rows = rawRows.filter((r) => r.some((c) => c.trim() !== ''));
  if (rows.length === 0) {
    return {
      cards: [],
      hasHeader: false,
      detectedDelimiter: delim,
      skipped: 0,
      totalRecords: 0,
      totalCardRows: 0,
      malformedRows: [],
      warnings: [],
      unclosedQuote,
    };
  }

  const headerOpt = opts.header ?? 'auto';
  const likelyHeader = rows.length > 0 && isHeaderRow(rows[0]);
  const hasHeader = rows.length > 0 && (headerOpt === 'yes' || (headerOpt === 'auto' && likelyHeader));
  const body = hasHeader ? rows.slice(1) : rows;

  const cards: ParsedCard[] = [];
  let skipped = 0;

  for (let idx = 0; idx < body.length; idx++) {
    const r = body[idx];
    const rowNum = hasHeader ? idx + 2 : idx + 1;
    const rawLine = r.join(typeof delim === 'string' ? delim : ',');

    if (r.length < 2) {
      const msg = `Row ${rowNum}: only 1 column detected. Skipped.`;
      warnings.push(msg);
      malformedRows.push({
        rowNumber: rowNum,
        rawText: rawLine,
        reason: `Only 1 column detected (missing separator '${delim === '\t' ? 'Tab' : delim}')`,
      });
      skipped++;
      continue;
    }

    let f = (r[0] ?? '').trim();
    let b: string;
    if (r.length > 2) {
      // Re-join extra parts into back in case an unquoted delimiter was inside answer
      b = r
        .slice(1)
        .join(delim === '\t' ? ' ' : String(delim) + (delim === ',' ? ' ' : ''))
        .trim();
      // DO NOT collapse \n to spaces! Only collapse multiple horizontal spaces/tabs:
      b = b.replace(/[ \t]{2,}/g, ' ');
    } else {
      b = (r[1] ?? '').trim();
    }

    if (opts.swapFrontBack) {
      const tmp = f;
      f = b;
      b = tmp;
    }

    if (!f && !b) {
      malformedRows.push({
        rowNumber: rowNum,
        rawText: rawLine,
        reason: 'Both Front and Back columns are empty',
      });
      skipped++;
      continue;
    }

    if (!f) {
      const msg = `Row ${rowNum}: Front / Term is empty.`;
      warnings.push(msg);
      malformedRows.push({
        rowNumber: rowNum,
        rawText: rawLine,
        reason: 'Front / Term is empty',
      });
      skipped++;
      continue;
    }
    if (!b) {
      const msg = `Row ${rowNum}: Back / Definition is empty.`;
      warnings.push(msg);
      malformedRows.push({
        rowNumber: rowNum,
        rawText: rawLine,
        reason: 'Back / Definition is empty',
      });
      skipped++;
      continue;
    }

    cards.push({
      front: formatNumberedList(f),
      back: formatNumberedList(b),
      tags: [],
    });
  }

  return {
    cards,
    hasHeader,
    detectedDelimiter: delim,
    headerRow: likelyHeader || headerOpt === 'yes' ? rows[0] : undefined,
    skipped,
    totalRecords: rows.length,
    totalCardRows: body.length,
    malformedRows,
    warnings,
    unclosedQuote,
  };
}

/** Parses directory subfolder or filename prefix to extract Course Folder & Deck Name */
export function parseCourseAndDeckName(relativePath: string): { courseFolder?: string; deckName: string } {
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = normalized.split('/');

  if (parts.length > 1) {
    // Inside a subfolder: e.g. "AC116/flashcards.csv" or "AC116/Topic 1 - Principles.csv"
    const courseFolder = parts[0].trim();
    const fileName = parts[parts.length - 1];
    const deckName = deckNameFromFile(fileName);
    return { courseFolder: courseFolder || undefined, deckName };
  }

  // Root level file: check for prefix like "AC116 - Financial Accounting.csv"
  const fileNameWithoutExt = parts[0].replace(/\.[^.]+$/, '');
  const dashMatch = fileNameWithoutExt.match(/^([A-Za-z0-9\s]+?)\s*[-–\u2014]\s*(.+)$/);
  if (dashMatch && dashMatch[1].trim() && dashMatch[2].trim()) {
    return {
      courseFolder: dashMatch[1].trim(),
      deckName: deckNameFromFile(dashMatch[2].trim() + '.csv'),
    };
  }

  return {
    deckName: deckNameFromFile(parts[0]),
  };
}

/** "gemini_notebook-accounting basics.csv" -> "Gemini Notebook Accounting Basics" */
export function deckNameFromFile(filename: string): string {
  const base = filename.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
  const words = base
    .replace(/[_\-.]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
  if (!words) return 'Imported Deck';
  return words
    .split(' ')
    .map((w) => (w.length > 1 && w === w.toUpperCase() ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

// ---------------------------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------------------------

function quoteField(value: string, delimiter: string, safeForSpreadsheets?: boolean): string {
  let val = value;
  if (safeForSpreadsheets && /^[=+\-@\t\r]/.test(val)) {
    val = `'${val}`;
  }
  const needs =
    val.includes('"') ||
    val.includes(delimiter) ||
    val.includes('\n') ||
    val.includes('\r') ||
    /^\s|\s$/.test(val);
  return needs ? `"${val.replace(/"/g, '""')}"` : val;
}

export function toCSV(rows: string[][], delimiter: string = ',', options?: { safeForSpreadsheets?: boolean }): string {
  return rows.map((r) => r.map((f) => quoteField(f, delimiter, options?.safeForSpreadsheets)).join(delimiter)).join('\r\n');
}

/** Gemini-compatible 2-column CSV (no header) so files round-trip through this importer. */
export function cardsToCSV(cards: Pick<SRSCard, 'front' | 'back'>[], options?: { safeForSpreadsheets?: boolean }): string {
  return toCSV(cards.map((c) => [c.front, c.back]), ',', options);
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Anki-compatible TSV with file directives (Anki 2.1.54+): Front, Back, Tags. */
export function cardsToAnkiTSV(cards: Pick<SRSCard, 'front' | 'back' | 'tags'>[]): string {
  const cell = (s: string) => escapeHtml(s).replace(/\t/g, '    ').replace(/\r?\n/g, '<br>');
  const lines = cards.map((c) =>
    [cell(c.front), cell(c.back), (c.tags ?? []).map((t) => t.replace(/\s+/g, '_')).join(' ')].join('\t'),
  );
  return ['#separator:tab', '#html:true', '#tags column:3', ...lines].join('\n');
}
