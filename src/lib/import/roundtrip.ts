import type { ImportResult, RoundTripResult } from './types';

function escapeCsvField(val: string | undefined, safeForSpreadsheets?: boolean): string {
  if (val === undefined || val === null) return '';
  let clean = val;
  if (safeForSpreadsheets && /^[=+\-@\t\r]/.test(clean)) {
    clean = `'${clean}`;
  }
  // Check if quoting is required
  if (clean.includes(',') || clean.includes('"') || clean.includes('\n') || clean.includes('\r')) {
    return `"${clean.replace(/"/g, '""')}"`;
  }
  return clean;
}

export function exportToCsv(
  cards: Array<{ question: string; answer: string; tags?: string; hint?: string; notes?: string; hidden?: boolean }>,
  options?: { delimiter?: string; safeForSpreadsheets?: boolean }
): string {
  const delimiter = options?.delimiter || ',';
  const safe = options?.safeForSpreadsheets ?? false;
  const hasExtra = cards.some((c) => c.tags !== undefined || c.hint !== undefined || c.notes !== undefined);
  const hasHidden = cards.some((c) => Boolean(c.hidden));

  const lines: string[] = [];
  if (hasExtra && hasHidden) {
    lines.push(`Question${delimiter}Answer${delimiter}Tags${delimiter}Hint${delimiter}Notes${delimiter}Hidden`);
  } else if (hasExtra) {
    lines.push(`Question${delimiter}Answer${delimiter}Tags${delimiter}Hint${delimiter}Notes`);
  } else if (hasHidden) {
    lines.push(`Question${delimiter}Answer${delimiter}Hidden`);
  } else {
    lines.push(`Question${delimiter}Answer`);
  }

  for (const card of cards) {
    const q = escapeCsvField(card.question, safe);
    const a = escapeCsvField(card.answer, safe);
    const hVal = card.hidden ? 'hidden' : '';
    if (hasExtra && hasHidden) {
      const t = escapeCsvField(card.tags, safe);
      const h = escapeCsvField(card.hint, safe);
      const n = escapeCsvField(card.notes, safe);
      lines.push(`${q}${delimiter}${a}${delimiter}${t}${delimiter}${h}${delimiter}${n}${delimiter}${hVal}`);
    } else if (hasExtra) {
      const t = escapeCsvField(card.tags, safe);
      const h = escapeCsvField(card.hint, safe);
      const n = escapeCsvField(card.notes, safe);
      lines.push(`${q}${delimiter}${a}${delimiter}${t}${delimiter}${h}${delimiter}${n}`);
    } else if (hasHidden) {
      lines.push(`${q}${delimiter}${a}${delimiter}${hVal}`);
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
