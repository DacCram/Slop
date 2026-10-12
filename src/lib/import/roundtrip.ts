import type { ImportResult, RoundTripResult } from './types';

function escapeCsvField(val: string | undefined): string {
  if (val === undefined || val === null) return '';
  // Check if quoting is required
  if (val.includes(',') || val.includes('"') || val.includes('\n') || val.includes('\r')) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

export function exportToCsv(
  cards: Array<{ question: string; answer: string; tags?: string; hint?: string; notes?: string }>,
  options?: { delimiter?: string }
): string {
  const delimiter = options?.delimiter || ',';
  const hasExtra = cards.some((c) => c.tags !== undefined || c.hint !== undefined || c.notes !== undefined);

  const lines: string[] = [];
  if (hasExtra) {
    lines.push(`Question${delimiter}Answer${delimiter}Tags${delimiter}Hint${delimiter}Notes`);
  } else {
    lines.push(`Question${delimiter}Answer`);
  }

  for (const card of cards) {
    const q = escapeCsvField(card.question);
    const a = escapeCsvField(card.answer);
    if (hasExtra) {
      const t = escapeCsvField(card.tags);
      const h = escapeCsvField(card.hint);
      const n = escapeCsvField(card.notes);
      lines.push(`${q}${delimiter}${a}${delimiter}${t}${delimiter}${h}${delimiter}${n}`);
    } else {
      lines.push(`${q}${delimiter}${a}`);
    }
  }

  return lines.join('\n') + '\n';
}

function normalizeNewlines(str: string): string {
  return str.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

export function verifyRoundTrip(
  rawInput: string,
  result: ImportResult
): RoundTripResult {
  // Strip BOM if present
  let cleanOriginal = rawInput;
  if (cleanOriginal.charCodeAt(0) === 0xfeff) {
    cleanOriginal = cleanOriginal.slice(1);
  }

  const origNorm = normalizeNewlines(cleanOriginal.trim());
  const roundTripCsv = normalizeNewlines(exportToCsv(result.cards, { delimiter: result.delimiter }).trim());

  if (origNorm === roundTripCsv) {
    return {
      isLossless: true,
      originalNormalised: origNorm,
      roundTripCsv,
    };
  }

  // Generate line diff or first character diff
  const origLines = origNorm.split('\n');
  const rtLines = roundTripCsv.split('\n');
  const diffLines: string[] = [];

  const maxLen = Math.max(origLines.length, rtLines.length);
  for (let i = 0; i < maxLen; i++) {
    const origLine = origLines[i] ?? '<EOF>';
    const rtLine = rtLines[i] ?? '<EOF>';
    if (origLine !== rtLine) {
      diffLines.push(`Line ${i + 1} diff:\n  - ${origLine}\n  + ${rtLine}`);
      if (diffLines.length >= 5) break; // Limit diff output
    }
  }

  return {
    isLossless: false,
    diff: diffLines.join('\n'),
    originalNormalised: origNorm,
    roundTripCsv,
  };
}
