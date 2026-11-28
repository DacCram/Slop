/**
 * Import Core - Pure Logic Engine
 *
 * Parsing and verification engine for flashcards CSV/TSV data.
 * Pure logic only: no storage, no React, no DOM/browser APIs.
 */

import type { ImportOptions, ImportResult } from './types';
import { ReconciliationTracker } from './reconciliation';
import { extractTableAndFences } from './fences';
import { parseTabularData } from './parser';
import { detectDuplicates } from './duplicates';

export * from './types';
export { ReconciliationTracker } from './reconciliation';
export { extractTableAndFences } from './fences';
export { parseTabularData, recoverTwoFields, unquoteField, findUnquotedDelimiters } from './parser';
export { detectDuplicates } from './duplicates';
export { exportToCsv, verifyRoundTrip } from './roundtrip';
export * from './history';
export * from './workerClient';
export * from './apkg';

export function parseImport(rawInput: string, options?: ImportOptions): ImportResult {
  let cleanInput = rawInput;
  if (cleanInput.charCodeAt(0) === 0xfeff) {
    cleanInput = cleanInput.slice(1);
  }

  const totalPhysicalLines = cleanInput.split(/\r\n|\n|\r/).length;
  const tracker = new ReconciliationTracker(totalPhysicalLines);

  const { tabularLines, ignored } = extractTableAndFences(rawInput, tracker);
  const parseData = parseTabularData(tabularLines, options, tracker);
  const duplicates = detectDuplicates(parseData.cards, options?.existingQuestions);
  const reconciliation = tracker.build();

  return {
    cards: parseData.cards,
    needsAttention: parseData.needsAttention,
    ignored,
    reconciliation,
    duplicates,
    delimiterWarning: parseData.delimiterWarning,
    delimiter: parseData.delimiter,
    hasHeader: parseData.hasHeader,
    headerColumns: parseData.headerColumns,
  };
}
