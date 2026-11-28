import Papa from 'papaparse';
import type {
  ParsedCard,
  NeedsAttentionRow,
  DelimiterWarning,
  ImportOptions,
} from './types';
import type { TabularLine } from './fences';
import type { ReconciliationTracker } from './reconciliation';

interface RawRecord {
  lineStart: number;
  lineEnd: number;
  physicalLines: number[];
  rawText: string;
}

const QUESTION_HEADERS = new Set(['question', 'front', 'term']);
const ANSWER_HEADERS = new Set(['answer', 'back', 'definition']);
const TAGS_HEADERS = new Set(['tags', 'tag']);
const HINT_HEADERS = new Set(['hint', 'hints']);
const NOTES_HEADERS = new Set(['notes', 'note']);

function countUnescapedQuotes(str: string): number {
  let count = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === '"') {
      if (i + 1 < str.length && str[i + 1] === '"') {
        // Escaped quote "" -> skip second quote
        i++;
      } else {
        count++;
      }
    }
  }
  return count;
}

export function unquoteField(s: string): string {
  let str = s.trim();
  if (str.startsWith('"') && str.endsWith('"') && str.length >= 2) {
    str = str.slice(1, -1);
  }
  return str.replace(/""/g, '"').trim();
}

export function findUnquotedDelimiters(text: string, delimiter: string): number[] {
  const indices: number[] = [];
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && ch === delimiter) {
      indices.push(i);
    }
  }
  return indices;
}

export function recoverTwoFields(
  rawText: string,
  delimiter: string = ','
): { question: string; answer: string } {
  const trimmed = rawText.trim();
  const delimIndices = findUnquotedDelimiters(trimmed, delimiter);

  if (delimIndices.length === 0) {
    return { question: unquoteField(trimmed), answer: '' };
  }

  if (delimIndices.length === 1) {
    const splitIdx = delimIndices[0];
    return {
      question: unquoteField(trimmed.slice(0, splitIdx)),
      answer: unquoteField(trimmed.slice(splitIdx + 1)),
    };
  }

  // Multiple unquoted delimiters:
  // Rule 1: Line ends with a quote (unquoted question with commas, quoted answer)
  // e.g. What statutes govern money laundering, and what are its phases?,"Proceeds of Crime Act..."
  if (trimmed.endsWith('"')) {
    const splitIdx = delimIndices[delimIndices.length - 1];
    const q = unquoteField(trimmed.slice(0, splitIdx));
    const a = unquoteField(trimmed.slice(splitIdx + 1));
    if (q && a) return { question: q, answer: a };
  }

  // Rule 2: Line starts with a quote (quoted question with commas, unquoted answer)
  // e.g. "Who was Henry VIII, and who were his wives?",He had six wives: Catherine...
  if (trimmed.startsWith('"')) {
    const splitIdx = delimIndices[0];
    const q = unquoteField(trimmed.slice(0, splitIdx));
    const a = unquoteField(trimmed.slice(splitIdx + 1));
    if (q && a) return { question: q, answer: a };
  }

  // Rule 3: Any delimiter preceded by a question mark '?'
  // (Search right to left among delimiters to find where the question ends)
  for (let i = delimIndices.length - 1; i >= 0; i--) {
    const idx = delimIndices[i];
    const prefix = trimmed.slice(0, idx).trimEnd();
    if (prefix.endsWith('?') || prefix.endsWith('?"')) {
      const q = unquoteField(trimmed.slice(0, idx));
      const a = unquoteField(trimmed.slice(idx + 1));
      if (q && a) return { question: q, answer: a };
    }
  }

  // Rule 4: Default split at the first unquoted delimiter (Question is first token, Answer is remainder)
  const firstIdx = delimIndices[0];
  return {
    question: unquoteField(trimmed.slice(0, firstIdx)),
    answer: unquoteField(trimmed.slice(firstIdx + 1)),
  };
}

function shouldRecoverRow(
  rawText: string,
  rowData: string[],
  delimiter: string,
  hasHeader: boolean,
  _expectedMaxCols?: number
): boolean {
  const trimmed = rawText.trim();
  if (rowData.length < 2) return false;

  // Unquoted question with commas, quoted answer: e.g. What statutes...,"Answer"
  if (!trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return true;
  }

  // Quoted question, unquoted answer with commas: e.g. "Question",Answer part 1, part 2
  if (trimmed.startsWith('"') && !trimmed.endsWith('"')) {
    return true;
  }

  // Question mark precedes delimiter: e.g. What is X, and what is Y?,Answer
  const delimIndices = findUnquotedDelimiters(trimmed, delimiter);
  for (let i = delimIndices.length - 1; i >= 0; i--) {
    const idx = delimIndices[i];
    const prefix = trimmed.slice(0, idx).trimEnd();
    if (prefix.endsWith('?') || prefix.endsWith('?"')) {
      return true;
    }
  }

  // If there is no header and rowData has more fields than expected (e.g. unquoted answer with commas)
  if (!hasHeader) {
    return true;
  }

  return false;
}

function looksLikeNewRow(text: string, delimiter: string): boolean {
  const trimmed = text.trim();
  if (trimmed === '') return false;
  // If it contains a quote but does not start with one, it is a multiline continuation (e.g. text",...)
  if (!trimmed.startsWith('"') && trimmed.includes('"')) {
    return false;
  }
  // If it starts with a quote, it must have a closed first field and delimiter
  if (trimmed.startsWith('"')) {
    return countUnescapedQuotes(trimmed) >= 2 && trimmed.includes(delimiter);
  }
  // If completely unquoted: must have delimiter separating two non-empty tokens
  const parts = trimmed.split(delimiter);
  if (parts.length >= 2 && parts[0].trim() !== '' && parts[1].trim() !== '') {
    return true;
  }
  return false;
}

/**
 * Groups physical tabular lines into raw CSV records, correctly handling
 * multiline quoted fields and unbalanced quotes.
 */
function groupRecords(
  tabularLines: TabularLine[],
  delimiter: string,
  tracker: ReconciliationTracker
): RawRecord[] {
  const records: RawRecord[] = [];
  let i = 0;

  while (i < tabularLines.length) {
    const cur = tabularLines[i];
    if (cur.text.trim() === '') {
      tracker.addBlankLine(cur.lineNumber);
      i++;
      continue;
    }

    const lineStart = cur.lineNumber;
    const physicalLines: number[] = [cur.lineNumber];
    let rawText = cur.text;
    let quotes = countUnescapedQuotes(cur.text);

    // If odd quotes, determine if this is a multiline field or a malformed row
    if (quotes % 2 !== 0) {
      const nextLine = i + 1 < tabularLines.length ? tabularLines[i + 1].text : '';
      const isUnbalancedSingleLine =
        nextLine !== '' && looksLikeNewRow(nextLine, delimiter);

      if (isUnbalancedSingleLine) {
        // Next line is clearly an independent row; treat current line as malformed single line
        i++;
      } else {
        // Legitimate multiline field: accumulate lines until quotes balance
        let j = i + 1;
        while (j < tabularLines.length) {
          const next = tabularLines[j];
          physicalLines.push(next.lineNumber);
          rawText += '\n' + next.text;
          quotes += countUnescapedQuotes(next.text);
          j++;
          if (quotes % 2 === 0) {
            break;
          }
        }
        i = j;
      }
    } else {
      i++;
    }

    records.push({
      lineStart,
      lineEnd: physicalLines[physicalLines.length - 1],
      physicalLines,
      rawText,
    });
  }

  return records;
}

function parseSuggestedRow(
  rawText: string,
  delimiter: string
): { question: string; answer: string; notes?: string } {
  const recovered = recoverTwoFields(rawText, delimiter);
  if (recovered.question && recovered.answer) {
    return {
      question: recovered.question,
      answer: recovered.answer,
    };
  }

  // Best-effort extraction fallback
  const parts = rawText.split(delimiter);
  if (parts.length >= 2) {
    const cleanQ = parts[0].trim().replace(/^"|"$/g, '').replace(/""/g, '"');
    const cleanA = parts[1].trim().replace(/^"|"$/g, '').replace(/""/g, '"');
    const extra = parts.slice(2).map((p) => p.trim().replace(/^"|"$/g, '').replace(/""/g, '"')).join(', ');
    return {
      question: cleanQ,
      answer: cleanA,
      notes: extra || undefined,
    };
  }
  return {
    question: rawText.trim().replace(/^"|"$/g, '').replace(/""/g, '"'),
    answer: '',
  };
}

export interface ParseResultData {
  cards: ParsedCard[];
  needsAttention: NeedsAttentionRow[];
  hasHeader: boolean;
  headerColumns?: string[];
  delimiterWarning?: DelimiterWarning;
  delimiter: string;
}

export function parseTabularData(
  tabularLines: TabularLine[],
  options: ImportOptions | undefined,
  tracker: ReconciliationTracker
): ParseResultData {
  const delimiter = options?.delimiter || ',';
  const records = groupRecords(tabularLines, delimiter, tracker);

  if (records.length === 0) {
    return {
      cards: [],
      needsAttention: [],
      hasHeader: false,
      delimiter,
    };
  }

  // Detect header from first record
  let hasHeader = false;
  let headerColumns: string[] | undefined;
  let colMap = {
    question: 0,
    answer: 1,
    tags: -1,
    hint: -1,
    notes: -1,
  };

  const firstRec = records[0];
  const firstParse = Papa.parse<string[]>(firstRec.rawText, {
    delimiter,
    header: false,
    skipEmptyLines: false,
  });

  if (firstParse.data.length > 0 && firstParse.data[0].length >= 2) {
    const cols = firstParse.data[0].map((c) => c.trim().toLowerCase());
    const isQ = QUESTION_HEADERS.has(cols[0]);
    const isA = ANSWER_HEADERS.has(cols[1]);

    if (isQ && isA) {
      hasHeader = true;
      headerColumns = firstParse.data[0];
      tracker.addHeaderLine(firstRec.lineStart);
      for (let k = 1; k < firstRec.physicalLines.length; k++) {
        tracker.addHeaderLine(firstRec.physicalLines[k]);
      }

      // Map extra columns
      for (let c = 2; c < cols.length; c++) {
        if (TAGS_HEADERS.has(cols[c])) colMap.tags = c;
        else if (HINT_HEADERS.has(cols[c])) colMap.hint = c;
        else if (NOTES_HEADERS.has(cols[c])) colMap.notes = c;
      }
    }
  }

  const cards: ParsedCard[] = [];
  const needsAttention: NeedsAttentionRow[] = [];
  let singleColumnCardCount = 0;
  let containsTabCount = 0;
  let containsSemicolonCount = 0;

  const startRecordIdx = hasHeader ? 1 : 0;

  for (let r = startRecordIdx; r < records.length; r++) {
    const rec = records[r];
    const papa = Papa.parse<string[]>(rec.rawText, {
      delimiter,
      header: false,
      skipEmptyLines: false,
    });

    const hasPapaErrors = papa.errors.length > 0;
    const rowData = papa.data.length > 0 ? papa.data[0] : [];

    // Check for delimiter suspicion
    if (rowData.length === 1) {
      singleColumnCardCount++;
      if (rec.rawText.includes('\t')) containsTabCount++;
      if (rec.rawText.includes(';')) containsSemicolonCount++;
    }

    if (hasPapaErrors) {
      // Determine error reason
      const quotesErr = papa.errors.some((e) => e.type === 'Quotes');
      const reason = quotesErr
        ? countUnescapedQuotes(rec.rawText) % 2 !== 0
          ? 'unbalanced_quotes'
          : 'unescaped_quotes'
        : 'parse_error';

      needsAttention.push({
        lineNumber: rec.lineStart,
        lineEndNumber: rec.lineEnd,
        raw: rec.rawText,
        reason,
        suggested: parseSuggestedRow(rec.rawText, delimiter),
        message: papa.errors.map((e) => e.message).join('; '),
      });
      tracker.addAttentionLines(rec.physicalLines);
      continue;
    }

    // Check field count
    const expectedMinCols = 2;
    const expectedMaxCols = hasHeader && headerColumns ? headerColumns.length : 2;

    if (rowData.length < expectedMinCols || rowData.length > expectedMaxCols) {
      if (
        rowData.length > expectedMaxCols &&
        shouldRecoverRow(rec.rawText, rowData, delimiter, hasHeader, expectedMaxCols)
      ) {
        const recovered = recoverTwoFields(rec.rawText, delimiter);
        if (recovered.question.trim() && recovered.answer.trim()) {
          cards.push({
            question: recovered.question.trim(),
            answer: recovered.answer.trim(),
            lineStart: rec.lineStart,
            lineEnd: rec.lineEnd,
            raw: rec.rawText,
          });
          tracker.addCardLines(rec.physicalLines);
          continue;
        }
      }

      needsAttention.push({
        lineNumber: rec.lineStart,
        lineEndNumber: rec.lineEnd,
        raw: rec.rawText,
        reason: 'wrong_field_count',
        suggested: parseSuggestedRow(rec.rawText, delimiter),
        message: `Expected 2 fields, received ${rowData.length}`,
      });
      tracker.addAttentionLines(rec.physicalLines);
      continue;
    }

    // Valid card
    const question = rowData[colMap.question] ?? '';
    const answer = rowData[colMap.answer] ?? '';
    const tags = colMap.tags !== -1 ? rowData[colMap.tags] : undefined;
    const hint = colMap.hint !== -1 ? rowData[colMap.hint] : undefined;
    const notes = colMap.notes !== -1 ? rowData[colMap.notes] : undefined;

    cards.push({
      question,
      answer,
      tags,
      hint,
      notes,
      lineStart: rec.lineStart,
      lineEnd: rec.lineEnd,
      raw: rec.rawText,
    });
    tracker.addCardLines(rec.physicalLines);
  }

  // Detect delimiter warning if parse looks wrong
  let delimiterWarning: DelimiterWarning | undefined;
  if (
    delimiter === ',' &&
    (singleColumnCardCount > 0 || needsAttention.some((a) => a.reason === 'wrong_field_count')) &&
    (containsTabCount > 0 || containsSemicolonCount > 0)
  ) {
    const suggestedDelimiter = containsTabCount >= containsSemicolonCount ? '\t' : ';';
    delimiterWarning = {
      delimiter: ',',
      singleColumnSuspected: true,
      suggestedDelimiter,
      message: `Parsed as single column with comma delimiter. Suggest using '${suggestedDelimiter === '\t' ? 'Tab' : ';'}' delimiter.`,
    };
  }

  return {
    cards,
    needsAttention,
    hasHeader,
    headerColumns,
    delimiterWarning,
    delimiter,
  };
}
