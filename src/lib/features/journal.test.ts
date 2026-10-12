import { describe, it, expect } from 'vitest';
import { parseJournalEntry } from './journal';

describe('Journal Entry Parser (journal.ts)', () => {
  describe('Required Test Cases (Exact Strings)', () => {
    it('parses: Dr Purchases £1,000, Dr VAT £200 | Cr Trade Payables £1,200', () => {
      const input = 'Dr Purchases £1,000, Dr VAT £200 | Cr Trade Payables £1,200';
      const parsed = parseJournalEntry(input);

      expect(parsed).not.toBeNull();
      expect(parsed?.raw).toBe(input);
      expect(parsed?.debits).toEqual([
        { type: 'debit', account: 'Purchases', amount: 1000 },
        { type: 'debit', account: 'VAT', amount: 200 },
      ]);
      expect(parsed?.credits).toEqual([
        { type: 'credit', account: 'Trade Payables', amount: 1200 },
      ]);
      expect(parsed?.isBalanced).toBe(true);
      expect(parsed?.totalDebit).toBe(1200);
      expect(parsed?.totalCredit).toBe(1200);
    });

    it('parses: Dr Trade Receivables £600 | Cr Sales Revenue £500, Cr VAT £100', () => {
      const input = 'Dr Trade Receivables £600 | Cr Sales Revenue £500, Cr VAT £100';
      const parsed = parseJournalEntry(input);

      expect(parsed).not.toBeNull();
      expect(parsed?.debits).toEqual([
        { type: 'debit', account: 'Trade Receivables', amount: 600 },
      ]);
      expect(parsed?.credits).toEqual([
        { type: 'credit', account: 'Sales Revenue', amount: 500 },
        { type: 'credit', account: 'VAT', amount: 100 },
      ]);
      expect(parsed?.isBalanced).toBe(true);
      expect(parsed?.totalDebit).toBe(600);
      expect(parsed?.totalCredit).toBe(600);
    });

    it('parses: Dr Sales (or Sales Returns) £100, Dr VAT £20 | Cr Trade Receivables £120', () => {
      const input = 'Dr Sales (or Sales Returns) £100, Dr VAT £20 | Cr Trade Receivables £120';
      const parsed = parseJournalEntry(input);

      expect(parsed).not.toBeNull();
      expect(parsed?.debits).toEqual([
        { type: 'debit', account: 'Sales (or Sales Returns)', amount: 100 },
        { type: 'debit', account: 'VAT', amount: 20 },
      ]);
      expect(parsed?.credits).toEqual([
        { type: 'credit', account: 'Trade Receivables', amount: 120 },
      ]);
      expect(parsed?.isBalanced).toBe(true);
    });

    it('parses: Dr Trade Payables £240 | Cr Purchases (or Purchase Returns) £200, Cr VAT £20', () => {
      const input = 'Dr Trade Payables £240 | Cr Purchases (or Purchase Returns) £200, Cr VAT £20';
      const parsed = parseJournalEntry(input);

      expect(parsed).not.toBeNull();
      expect(parsed?.debits).toEqual([
        { type: 'debit', account: 'Trade Payables', amount: 240 },
      ]);
      expect(parsed?.credits).toEqual([
        { type: 'credit', account: 'Purchases (or Purchase Returns)', amount: 200 },
        { type: 'credit', account: 'VAT', amount: 20 },
      ]);
      expect(parsed?.isBalanced).toBe(false);
      expect(parsed?.totalDebit).toBe(240);
      expect(parsed?.totalCredit).toBe(220);
    });

    it('parses: Dr Wages expense | Cr Bank', () => {
      const input = 'Dr Wages expense | Cr Bank';
      const parsed = parseJournalEntry(input);

      expect(parsed).not.toBeNull();
      expect(parsed?.debits).toEqual([
        { type: 'debit', account: 'Wages expense', amount: undefined },
      ]);
      expect(parsed?.credits).toEqual([
        { type: 'credit', account: 'Bank', amount: undefined },
      ]);
      expect(parsed?.isBalanced).toBeNull(); // not checkable when lines lack amounts
      expect(parsed?.totalDebit).toBeUndefined();
      expect(parsed?.totalCredit).toBeUndefined();
    });

    it('parses: Dr Equipment (Asset) | Cr Trade Payables / Other Payables', () => {
      const input = 'Dr Equipment (Asset) | Cr Trade Payables / Other Payables';
      const parsed = parseJournalEntry(input);

      expect(parsed).not.toBeNull();
      expect(parsed?.debits).toEqual([
        { type: 'debit', account: 'Equipment (Asset)', amount: undefined },
      ]);
      expect(parsed?.credits).toEqual([
        { type: 'credit', account: 'Trade Payables / Other Payables', amount: undefined },
      ]);
      expect(parsed?.isBalanced).toBeNull();
    });

    it('parses: Dr Cash/Bank | Cr Sales Revenue', () => {
      const input = 'Dr Cash/Bank | Cr Sales Revenue';
      const parsed = parseJournalEntry(input);

      expect(parsed).not.toBeNull();
      expect(parsed?.debits).toEqual([
        { type: 'debit', account: 'Cash/Bank', amount: undefined },
      ]);
      expect(parsed?.credits).toEqual([
        { type: 'credit', account: 'Sales Revenue', amount: undefined },
      ]);
      expect(parsed?.isBalanced).toBeNull();
    });
  });

  describe('Parentheses & Commas Edge Cases', () => {
    it('does not split lines on commas inside parentheses', () => {
      const input = 'Dr Allowance (General, Specific, Extra) £500 | Cr Bad Debt Expense £500';
      const parsed = parseJournalEntry(input);

      expect(parsed).not.toBeNull();
      expect(parsed?.debits).toHaveLength(1);
      expect(parsed?.debits[0].account).toBe('Allowance (General, Specific, Extra)');
      expect(parsed?.debits[0].amount).toBe(500);
      expect(parsed?.credits[0].account).toBe('Bad Debt Expense');
      expect(parsed?.credits[0].amount).toBe(500);
      expect(parsed?.isBalanced).toBe(true);
    });

    it('handles multiple debit lines with commas inside parentheses on both lines', () => {
      const input = 'Dr Plant (Tools, Fittings) £150, Dr Inventory (Raw, WIP) £350 | Cr Bank £500';
      const parsed = parseJournalEntry(input);

      expect(parsed).not.toBeNull();
      expect(parsed?.debits).toEqual([
        { type: 'debit', account: 'Plant (Tools, Fittings)', amount: 150 },
        { type: 'debit', account: 'Inventory (Raw, WIP)', amount: 350 },
      ]);
      expect(parsed?.credits).toEqual([
        { type: 'credit', account: 'Bank', amount: 500 },
      ]);
      expect(parsed?.isBalanced).toBe(true);
    });
  });

  describe('Amount Variations & Boundary Cases', () => {
    it('parses amounts with decimals like £1,000.50', () => {
      const input = 'Dr Bank £1,000.50 | Cr Capital £1,000.50';
      const parsed = parseJournalEntry(input);

      expect(parsed).not.toBeNull();
      expect(parsed?.debits[0].amount).toBe(1000.5);
      expect(parsed?.credits[0].amount).toBe(1000.5);
      expect(parsed?.isBalanced).toBe(true);
    });

    it('parses zero amounts like £0 without treating 0 as falsy or rejecting it', () => {
      const input = 'Dr Expense £0 | Cr Bank £0';
      const parsed = parseJournalEntry(input);

      expect(parsed).not.toBeNull();
      expect(parsed?.debits[0].amount).toBe(0);
      expect(parsed?.credits[0].amount).toBe(0);
      expect(parsed?.isBalanced).toBe(true);
      expect(parsed?.totalDebit).toBe(0);
      expect(parsed?.totalCredit).toBe(0);
    });

    it('correctly flags unbalanced entries when all amounts exist', () => {
      const input = 'Dr Cash £100 | Cr Revenue £80';
      const parsed = parseJournalEntry(input);

      expect(parsed).not.toBeNull();
      expect(parsed?.isBalanced).toBe(false);
      expect(parsed?.totalDebit).toBe(100);
      expect(parsed?.totalCredit).toBe(80);
    });

    it('returns isBalanced: null if one line has an amount but another line does not', () => {
      const input = 'Dr Cash £100 | Cr Revenue';
      const parsed = parseJournalEntry(input);

      expect(parsed).not.toBeNull();
      expect(parsed?.debits[0].amount).toBe(100);
      expect(parsed?.credits[0].amount).toBeUndefined();
      expect(parsed?.isBalanced).toBeNull();
    });
  });

  describe('Reversed Order (Credit First)', () => {
    it('parses entries where Cr appears before Dr', () => {
      const input = 'Cr Bank £500 | Dr Equipment £500';
      const parsed = parseJournalEntry(input);

      expect(parsed).not.toBeNull();
      expect(parsed?.debits).toEqual([
        { type: 'debit', account: 'Equipment', amount: 500 },
      ]);
      expect(parsed?.credits).toEqual([
        { type: 'credit', account: 'Bank', amount: 500 },
      ]);
      expect(parsed?.isBalanced).toBe(true);
    });
  });

  describe('Conservative Parsing (Invalid Inputs Must Return null)', () => {
    it('returns null for "Debit"', () => {
      expect(parseJournalEntry('Debit')).toBeNull();
    });

    it('returns null for "Sales invoice"', () => {
      expect(parseJournalEntry('Sales invoice')).toBeNull();
    });

    it('returns null for prose containing Dr but lacking pipe separator', () => {
      expect(parseJournalEntry('Dr Smith examined the patient')).toBeNull();
      expect(parseJournalEntry('The doctor said Dr Jekyll')).toBeNull();
    });

    it('returns null for prose containing Dr and pipe but not starting with Dr or Cr', () => {
      expect(parseJournalEntry('Payment made to Dr Smith | Invoice #1234')).toBeNull();
      expect(parseJournalEntry('Check with Dr. Patel | Notes from meeting')).toBeNull();
    });

    it('returns null for empty strings or whitespace', () => {
      expect(parseJournalEntry('')).toBeNull();
      expect(parseJournalEntry('   ')).toBeNull();
    });

    it('returns null for pipe without debit or credit sides', () => {
      expect(parseJournalEntry('|')).toBeNull();
      expect(parseJournalEntry('Dr | Cr')).toBeNull();
      expect(parseJournalEntry('Dr Cash |')).toBeNull();
      expect(parseJournalEntry('| Cr Bank')).toBeNull();
    });

    it('returns null if only one type exists (e.g. Dr on both sides without Cr)', () => {
      expect(parseJournalEntry('Dr Cash £100 | Dr Bank £100')).toBeNull();
    });
  });

  describe('Plausible Wrong Implementation Traps', () => {
    it('handles floating point precision gracefully without false unbalances (e.g. 0.10 + 0.20 === 0.30)', () => {
      const input = 'Dr Expense A £0.10, Dr Expense B £0.20 | Cr Cash £0.30';
      const parsed = parseJournalEntry(input);

      expect(parsed).not.toBeNull();
      expect(parsed?.isBalanced).toBe(true);
      expect(parsed?.totalDebit).toBe(0.3);
      expect(parsed?.totalCredit).toBe(0.3);
    });

    it('does not confuse numbers inside parenthetical account descriptions with amounts', () => {
      const input = 'Dr Equipment (Model 3000) £4,500 | Cr Cash £4,500';
      const parsed = parseJournalEntry(input);

      expect(parsed).not.toBeNull();
      expect(parsed?.debits[0].account).toBe('Equipment (Model 3000)');
      expect(parsed?.debits[0].amount).toBe(4500);
      expect(parsed?.isBalanced).toBe(true);
    });

    it('handles newline separators between lines on a side', () => {
      const input = 'Dr Purchases £1,000\nDr VAT £200 | Cr Trade Payables £1,200';
      const parsed = parseJournalEntry(input);

      expect(parsed).not.toBeNull();
      expect(parsed?.debits).toHaveLength(2);
      expect(parsed?.debits[0].account).toBe('Purchases');
      expect(parsed?.debits[1].account).toBe('VAT');
      expect(parsed?.credits[0].account).toBe('Trade Payables');
      expect(parsed?.isBalanced).toBe(true);
    });
  });

  describe('Immutability Guarantee', () => {
    it('never modifies the original text in raw property', () => {
      const input = '  Dr Purchases £1,000 | Cr Trade Payables £1,000  ';
      const parsed = parseJournalEntry(input);
      expect(parsed).not.toBeNull();
      expect(parsed?.raw).toBe(input);
    });
  });
});
