import { describe, expect, it } from 'vitest';
import { splitFormula } from './formulaFormatter';

describe('splitFormula', () => {
  it('lifts a labelled formula out of prose (bank overdraft reconciliation)', () => {
    const f = splitFormula(
      'Outstanding lodgements reduce the overdraft; uncleared payments increase it. Formula: (-Bank Overdraft) + Lodgements - Uncleared Payments = (-Corrected Cash Book Overdraft).',
    )!;
    expect(f).not.toBeNull();
    expect(f.before).toBe('Outstanding lodgements reduce the overdraft; uncleared payments increase it.');
    expect(f.label).toBe('Formula');
    expect(f.terms.map((t) => t.op)).toEqual([null, '+', '−', '=']);
    expect(f.terms[0].text).toBe('(−Bank Overdraft)');
    expect(f.terms[3].text).toBe('(−Corrected Cash Book Overdraft)');
    expect(f.after).toBe('');
    expect(f.inline).toBe(false);
  });

  it('treats a short bare equation as an inline formula', () => {
    const f = splitFormula('Assets = Liabilities + Equity')!;
    expect(f.inline).toBe(true);
    expect(f.terms.map((t) => t.text)).toEqual(['Assets', 'Liabilities', 'Equity']);
  });

  it('keeps hyphenated words and ordinary sentences alone', () => {
    expect(splitFormula('A long-term liability is due after twelve months.')).toBeNull();
    expect(splitFormula('What is the accounting equation?')).toBeNull();
    expect(splitFormula('Revenue minus expenses equals profit')).toBeNull();
  });

  it('ignores multi-line or structured text', () => {
    expect(splitFormula('Line one\nA = B + C')).toBeNull();
  });
});
