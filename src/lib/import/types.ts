/**
 * Import Core - Type Definitions
 *
 * Pure logic only. No dependencies on React, UI, or storage.
 */

export interface ParsedCard {
  question: string;
  answer: string;
  tags?: string;
  hint?: string;
  notes?: string;
  lineStart: number;
  lineEnd: number;
  raw: string;
}

export interface IgnoredLine {
  lineNumber: number;
  text: string;
  reason: 'fence' | 'prose';
}

export interface NeedsAttentionRow {
  lineNumber: number;
  lineEndNumber: number;
  raw: string;
  reason: 'wrong_field_count' | 'unbalanced_quotes' | 'unescaped_quotes' | 'parse_error';
  suggested?: {
    question: string;
    answer: string;
    tags?: string;
    hint?: string;
    notes?: string;
  };
  message: string;
}

export interface LineReconciliationCounts {
  total: number;
  header: number;
  cardLines: number;
  blank: number;
  ignored: number;
  attention: number;
}

export interface LineReconciliation {
  totalPhysicalLines: number;
  headerLines: number[];
  cardLines: number[];
  blankLines: number[];
  ignoredLines: number[];
  attentionLines: number[];
  counts: LineReconciliationCounts;
  isBalanced: boolean;
}

export interface DuplicateMatch {
  type: 'exact_in_paste' | 'exact_existing' | 'near_in_paste' | 'near_existing';
  question: string;
  matchedQuestion: string;
  lineNumber: number;
  existingIndex?: number;
}

export interface DelimiterWarning {
  delimiter: string;
  singleColumnSuspected: boolean;
  suggestedDelimiter?: string;
  message: string;
}

export interface ImportResult {
  cards: ParsedCard[];
  needsAttention: NeedsAttentionRow[];
  ignored: IgnoredLine[];
  reconciliation: LineReconciliation;
  duplicates: DuplicateMatch[];
  delimiterWarning?: DelimiterWarning;
  delimiter: string;
  hasHeader: boolean;
  headerColumns?: string[];
}

export interface ImportOptions {
  delimiter?: string;
  existingQuestions?: string[];
  allowSingleColumn?: boolean;
}

export interface RoundTripResult {
  isLossless: boolean;
  diff?: string;
  originalNormalised: string;
  roundTripCsv: string;
}
