/**
 * src/lib/features/journal.ts
 * Accounting journal entry parser for flashcard answers.
 *
 * Parses answers such as:
 *   "Dr Purchases £1,000, Dr VAT £200 | Cr Trade Payables £1,200"
 * into ordered debit and credit lines with account names and optional amounts.
 *
 * Conservative: returns null if the string is not clearly a journal entry
 * (must start with Dr or Cr and contain the "|" separator).
 * Original text is never mutated.
 */

export interface JournalLine {
  type: 'debit' | 'credit';
  account: string;
  amount?: number;
}

export interface JournalEntry {
  /** The unmodified original raw input string */
  raw: string;
  /** Ordered debit lines */
  debits: JournalLine[];
  /** Ordered credit lines */
  credits: JournalLine[];
  /** All ordered lines (debits followed by credits) */
  lines: JournalLine[];
  /**
   * True if total debits equal total credits, false if unbalanced.
   * Null if not every line has an amount (cannot be verified).
   */
  isBalanced: boolean | null;
  /** Sum of debit amounts (only present when all lines have amounts) */
  totalDebit?: number;
  /** Sum of credit amounts (only present when all lines have amounts) */
  totalCredit?: number;
}

/**
 * Splits a pipe-separated segment into individual lines while respecting parentheses
 * (commas inside parentheses do not split lines).
 */
function splitSegmentLines(segment: string): string[] {
  const lines: string[] = [];
  let current = '';
  let parenDepth = 0;

  for (let i = 0; i < segment.length; i++) {
    const char = segment[i];
    if (char === '(') {
      parenDepth++;
      current += char;
    } else if (char === ')') {
      if (parenDepth > 0) parenDepth--;
      current += char;
    } else if (parenDepth === 0 && (char === ',' || char === '\n' || char === ';')) {
      const rest = segment.slice(i + 1).trimStart();
      // If the current buffer is a valid line and the next non-whitespace token starts with Dr or Cr, this is a line separator
      if (/^(?:dr|cr)\b/i.test(rest) && parseLine(current) !== null) {
        lines.push(current.trim());
        current = '';
        continue;
      } else {
        current += char;
      }
    } else {
      current += char;
    }
  }

  if (current.trim()) {
    lines.push(current.trim());
  }

  return lines;
}

/**
 * Parses an individual line e.g. "Dr Purchases £1,000" or "Cr Trade Payables"
 */
function parseLine(line: string): JournalLine | null {
  const trimmed = line.trim();
  const prefixMatch = trimmed.match(/^(dr|cr)\.?\s+(.+)$/i);
  if (!prefixMatch) return null;

  const type: 'debit' | 'credit' = prefixMatch[1].toLowerCase() === 'dr' ? 'debit' : 'credit';
  const rest = prefixMatch[2].trim();
  if (!rest) return null;

  // Extract trailing amount if present
  // Matches optional currency symbol (£, $, €) followed by number with commas/decimals
  const amountMatch = rest.match(/^(.*?)(?:\s+(?:[£$€]\s*)?([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]+)?|[0-9]+(?:\.[0-9]+)?))$/);

  let account: string;
  let amount: number | undefined;

  if (amountMatch) {
    const accountPart = amountMatch[1].trim();
    // Verify account is not empty (e.g. if string was just "Dr £100")
    if (!accountPart) {
      return null;
    }
    account = accountPart;
    const numStr = amountMatch[2].replace(/,/g, '');
    const parsedNum = parseFloat(numStr);
    if (!Number.isNaN(parsedNum)) {
      amount = parsedNum;
    }
  } else {
    account = rest;
  }

  if (!account) return null;

  return {
    type,
    account,
    amount,
  };
}

/**
 * Parses a journal entry string into structured debit and credit components.
 * Returns null if the text is not clearly an accounting journal entry.
 */
export function parseJournalEntry(text: string): JournalEntry | null {
  if (typeof text !== 'string') return null;

  const trimmed = text.trim();
  if (!trimmed) return null;

  // Conservative guard: must contain the '|' separator
  if (!trimmed.includes('|')) return null;

  // Conservative guard: must start with Dr or Cr
  if (!/^(?:dr|cr)\b/i.test(trimmed)) return null;

  const rawSegments = trimmed.split('|');
  if (rawSegments.length < 2) return null;

  const debits: JournalLine[] = [];
  const credits: JournalLine[] = [];

  for (const segment of rawSegments) {
    const segmentTrimmed = segment.trim();
    if (!segmentTrimmed) return null;

    const lines = splitSegmentLines(segmentTrimmed);
    if (lines.length === 0) return null;

    for (const line of lines) {
      const parsed = parseLine(line);
      if (!parsed) return null;

      if (parsed.type === 'debit') {
        debits.push(parsed);
      } else {
        credits.push(parsed);
      }
    }
  }

  // Must have at least one debit line and at least one credit line
  if (debits.length === 0 || credits.length === 0) {
    return null;
  }

  const allLines = [...debits, ...credits];
  const allHaveAmount = allLines.every((line) => typeof line.amount === 'number');

  if (allHaveAmount) {
    const totalDebit = debits.reduce((sum, d) => sum + (d.amount ?? 0), 0);
    const totalCredit = credits.reduce((sum, c) => sum + (c.amount ?? 0), 0);
    const isBalanced = Math.abs(totalDebit - totalCredit) < 0.005;

    return {
      raw: text,
      debits,
      credits,
      lines: allLines,
      isBalanced,
      totalDebit: Math.round(totalDebit * 100) / 100,
      totalCredit: Math.round(totalCredit * 100) / 100,
    };
  }

  return {
    raw: text,
    debits,
    credits,
    lines: allLines,
    isBalanced: null,
  };
}
