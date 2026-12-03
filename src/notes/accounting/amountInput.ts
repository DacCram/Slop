import { formatAccountingAmount, parseAccountingAmount } from './accountingShapes';

/**
 * Amount cells take plain numbers ("1250", "£1,250.50", "(300)") and small sums, the way a
 * calculator or spreadsheet would: "=1200+300", "1200*0.2", "20%*5000", "(1500-300)/2".
 * On leaving the cell the result is formatted the accounting way (thousands commas,
 * negatives in brackets). Anything that is not a number or a sum is kept exactly as typed.
 */

const SUM_CHARS = /^[0-9+\-*/().,%\s£$€x×÷]+$/;

/** Evaluates + - * / ( ) and percent with the usual precedence. Null when not a valid sum. */
export function evaluateAmountExpression(raw: string): number | null {
  let src = raw.trim();
  if (src.startsWith('=')) src = src.slice(1);
  if (!src || !SUM_CHARS.test(src)) return null;
  src = src
    .replace(/[£$€,\s]/g, '')
    .replace(/[x×]/g, '*')
    .replace(/÷/g, '/');
  // Accounting brackets around a lone number are a negative, e.g. "(300)".
  if (/^\(\d+(\.\d+)?\)$/.test(src)) return -Number(src.slice(1, -1));

  let i = 0;
  const peek = () => src[i];
  const fail = (): never => {
    throw new Error('bad sum');
  };
  const parseNumber = (): number => {
    const start = i;
    while (i < src.length && /[0-9.]/.test(src[i])) i++;
    if (start === i) fail();
    const n = Number(src.slice(start, i));
    if (!Number.isFinite(n)) fail();
    if (peek() === '%') {
      i++;
      return n / 100;
    }
    return n;
  };
  const parseFactor = (): number => {
    const c = peek();
    if (c === '+') {
      i++;
      return parseFactor();
    }
    if (c === '-') {
      i++;
      return -parseFactor();
    }
    if (c === '(') {
      i++;
      const v = parseSum();
      if (peek() !== ')') fail();
      i++;
      return v;
    }
    return parseNumber();
  };
  const parseTerm = (): number => {
    let v = parseFactor();
    while (peek() === '*' || peek() === '/') {
      const op = src[i++];
      const r = parseFactor();
      if (op === '/' && r === 0) fail();
      v = op === '*' ? v * r : v / r;
    }
    return v;
  };
  const parseSum = (): number => {
    let v = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = src[i++];
      const r = parseTerm();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  };
  try {
    const v = parseSum();
    if (i !== src.length || !Number.isFinite(v)) return null;
    return Math.round(v * 100) / 100;
  } catch {
    return null;
  }
}

/** True when the text holds an operator (so it is a sum, not just a number). */
function looksLikeSum(raw: string): boolean {
  const t = raw.trim();
  if (t.startsWith('=')) return true;
  return /\d\s*[+*/x×÷%]\s*\(?\d|\d\s*-\s*\(?\d|%/.test(t.replace(/^\(|\)$/g, ''));
}

/** What an amount cell should hold once the user leaves it. */
export function normalizeAmountInput(raw: string): string {
  const t = raw.trim();
  if (!t) return '';
  if (looksLikeSum(t)) {
    const v = evaluateAmountExpression(t);
    return v === null ? raw : formatAccountingAmount(v);
  }
  // A plain number: tidy its formatting; words, dashes and notes stay as typed.
  if (/^[£$€]?\s*\(?\s*[£$€]?-?[\d,]*\.?\d+\s*\)?$/.test(t)) {
    return formatAccountingAmount(parseAccountingAmount(t));
  }
  return raw;
}
