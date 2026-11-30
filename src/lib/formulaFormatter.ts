/**
 * Detects arithmetic formulas written in card text and splits them into terms so they can be
 * laid out like a ledger (one term per row, operators in a gutter, result under a rule).
 *
 * Handles both labelled formulas ("... Formula: (-Bank Overdraft) + Lodgements - Uncleared
 * Payments = (-Corrected Cash Book Overdraft).") and bare equations ("Assets = Liabilities + Equity").
 */

export type FormulaOp = '+' | '−' | '×' | '÷' | '=';

export interface FormulaTerm {
  /** Operator placed before this term; null for the first term. */
  op: FormulaOp | null;
  text: string;
}

export interface FormulaSplit {
  before: string;
  label: string | null;
  terms: FormulaTerm[];
  after: string;
  /** True for short equations that read better on one line. */
  inline: boolean;
}

const LABEL_RE = /\b(formula|equation|calculation|calc)\s*:\s*/i;
// Operators must be surrounded by spaces so hyphenated words and "(-x)" negatives stay intact.
const OP_SPLIT_RE = /\s+([+\-−–*×x/÷=])\s+/;

function normaliseOp(raw: string): FormulaOp {
  if (raw === '+') return '+';
  if (raw === '-' || raw === '−' || raw === '–') return '−';
  if (raw === '*' || raw === '×' || raw === 'x') return '×';
  if (raw === '/' || raw === '÷') return '÷';
  return '=';
}

function tidyTerm(t: string): string {
  return t
    .trim()
    .replace(/^\(\s*-\s*/, '(−')
    .replace(/^-\s*/, '−')
    .replace(/\s+/g, ' ');
}

function splitTerms(expr: string): FormulaTerm[] | null {
  const parts = expr.split(OP_SPLIT_RE);
  // parts alternates term, op, term, op, term ...
  if (parts.length < 3 || parts.length % 2 === 0) return null;
  const terms: FormulaTerm[] = [{ op: null, text: tidyTerm(parts[0]) }];
  for (let i = 1; i < parts.length; i += 2) {
    terms.push({ op: normaliseOp(parts[i]), text: tidyTerm(parts[i + 1]) });
  }
  if (terms.some((t) => !t.text || t.text.length > 80)) return null;
  const eqCount = terms.filter((t) => t.op === '=').length;
  if (eqCount !== 1) return null;
  // Bare (unlabelled) "x" is too ambiguous as multiplication unless the label told us it is a formula.
  return terms;
}

/** Splits text into prose before, the formula terms, and prose after; null when no formula. */
export function splitFormula(text: string): FormulaSplit | null {
  const src = text.trim();
  if (!src || src.length > 600 || src.includes('\n')) return null;

  const labelMatch = LABEL_RE.exec(src);
  if (labelMatch) {
    const before = src.slice(0, labelMatch.index).trim();
    let rest = src.slice(labelMatch.index + labelMatch[0].length);
    // Expression runs to the first sentence end that is not inside parentheses.
    let depth = 0;
    let end = rest.length;
    for (let i = 0; i < rest.length; i++) {
      const ch = rest[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if ((ch === '.' || ch === ';') && depth === 0 && (i === rest.length - 1 || rest[i + 1] === ' ')) {
        end = i;
        break;
      }
    }
    const expr = rest.slice(0, end);
    const after = rest.slice(end + 1).trim();
    rest = expr;
    const terms = splitTerms(rest);
    if (!terms) return null;
    const label = labelMatch[1].charAt(0).toUpperCase() + labelMatch[1].slice(1).toLowerCase();
    return { before, label, terms, after, inline: false };
  }

  // Bare equation: the whole text (optionally ending in a period) must be the formula.
  const bare = src.replace(/[.;]\s*$/, '');
  if (!bare.includes(' = ')) return null;
  if (/[!?]/.test(bare)) return null;
  const words = bare.split(/\s+/).length;
  if (words > 40) return null;
  const terms = splitTerms(bare.replace(/\s+x\s+/g, ' × '));
  if (!terms || terms.length < 2) return null;
  const inline = terms.length <= 3 && bare.length <= 48;
  return { before: '', label: null, terms, after: '', inline };
}
