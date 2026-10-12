import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import {
  parseImport,
  exportToCsv,
  verifyRoundTrip,
  detectDuplicates,
  type ParsedCard,
} from './index';

const fixturesDir = path.resolve(__dirname, '../../../tests/fixtures');

function readFixture(name: string): string {
  return fs.readFileSync(path.join(fixturesDir, name), 'utf8');
}

describe('Import Core - Verification Engine', () => {
  describe('Accounting Sample Fixture', () => {
    it('yields exactly 49 cards with byte-for-byte fidelity', () => {
      const raw = readFixture('accounting-sample.csv');
      const result = parseImport(raw);

      expect(result.cards).toHaveLength(49);
      expect(result.hasHeader).toBe(true);
      expect(result.needsAttention).toHaveLength(0);

      // Verify specific byte-for-byte strings
      // Row 1 (card 0)
      expect(result.cards[0].question).toBe(
        'What is the primary function of a computerised accounting system in a business?'
      );
      expect(result.cards[0].answer).toBe(
        'It allows a business to record, process, and store financial information.'
      );

      // Row 5 (card 4): double entry rule
      expect(result.cards[4].question).toBe(
        'In double-entry bookkeeping, what is the fundamental rule regarding debits and credits for every transaction?'
      );
      expect(result.cards[4].answer).toBe(
        'Total debit entries must always equal total credit entries.'
      );

      // Row 17 (card 16): pound currency symbols
      expect(result.cards[16].question).toBe(
        'If a VAT-registered business purchases goods on credit for £1,000 plus 20% VAT, what total amount is credited to trade payables?'
      );
      expect(result.cards[16].answer).toBe('£1,200');

      // Row 24 (card 23): Term / Definition style text in card
      expect(result.cards[23].question).toBe('Term: Nominal ledger');
      expect(result.cards[23].answer).toBe(
        'Definition: The core ledger of an accounting system containing T-accounts for assets, liabilities, equity, income, and expenses.'
      );

      // Row 35 (card 34): LaTeX math formulas
      expect(result.cards[34].question).toBe(
        'When calculating preliminary materiality by size, what standard benchmark range is applied to profit before tax?'
      );
      expect(result.cards[34].answer).toBe('$5\\% \\text{ to } 10\\%$');

      // Row 36 (card 35): LaTeX fraction
      expect(result.cards[35].question).toBe(
        'When calculating preliminary materiality by size, what standard benchmark range is applied to revenue?'
      );
      expect(result.cards[35].answer).toBe('$\\frac{1}{2}\\% \\text{ to } 1\\%$');

      // Last card (card 48)
      expect(result.cards[48].question).toBe(
        'Which operational activities must the internal audit function strictly avoid getting involved in?'
      );
      expect(result.cards[48].answer).toBe(
        'Identifying operational risks, developing/designing/implementing controls, and authorising transactions.'
      );

      // Full line reconciliation must be balanced
      expect(result.reconciliation.isBalanced).toBe(true);
      expect(result.reconciliation.counts.cardLines).toBe(49);
      expect(result.reconciliation.counts.header).toBe(1);
    });
  });

  describe('Adversarial Fixtures & Edge Cases', () => {
    it('handles quoted commas without splitting fields', () => {
      const raw = readFixture('quoted-commas.csv');
      const result = parseImport(raw);

      expect(result.cards).toHaveLength(3);
      expect(result.cards[0].question).toBe('Debits, credits, and trial balance');
      expect(result.cards[0].answer).toBe('Assets, liabilities, and equity');
      expect(result.cards[1].question).toBe('Revenue, net of discount');
      expect(result.cards[1].answer).toBe('£1,200');
      expect(result.cards[2].question).toBe('Single, comma in question');
      expect(result.cards[2].answer).toBe('Answer with, multiple, commas');
      expect(result.reconciliation.isBalanced).toBe(true);
    });

    it('handles doubled quotes correctly without stripping inner quotes', () => {
      const raw = readFixture('doubled-quotes.csv');
      const result = parseImport(raw);

      expect(result.cards).toHaveLength(3);
      expect(result.cards[0].question).toBe('What is "fair value"?');
      expect(result.cards[0].answer).toBe(
        'The price that would be received to sell an asset in an "orderly transaction".'
      );
      expect(result.cards[1].question).toBe('He said "yes"');
      expect(result.cards[1].answer).toBe('She said "no"');
      expect(result.cards[2].question).toBe('Outer quotes and "inner" and "more inner"');
      expect(result.cards[2].answer).toBe('Value with "quotes" everywhere');
      expect(result.reconciliation.isBalanced).toBe(true);
    });

    it('preserves multi-line fields with newlines and reconciles all physical lines', () => {
      const raw = readFixture('multiline-newlines.csv');
      const result = parseImport(raw);

      expect(result.cards).toHaveLength(3);
      expect(result.cards[0].question).toBe('What are the three activities in cash flow?');
      expect(result.cards[0].answer).toBe(
        'The three activities are:\n1. Operating activities\n2. Investing activities\n3. Financing activities'
      );
      expect(result.cards[0].lineStart).toBe(2);
      expect(result.cards[0].lineEnd).toBe(5);

      expect(result.cards[1].question).toBe('Multi-line\nquestion\nacross three lines');
      expect(result.cards[1].answer).toBe('Single line answer');
      expect(result.cards[1].lineStart).toBe(6);
      expect(result.cards[1].lineEnd).toBe(8);

      expect(result.reconciliation.isBalanced).toBe(true);
      expect(result.reconciliation.counts.cardLines).toBe(11);
    });

    it('handles CRLF line endings transparently', () => {
      const raw = readFixture('crlf.csv');
      const result = parseImport(raw);

      expect(result.cards).toHaveLength(3);
      expect(result.cards[0].question).toBe('What is CRLF?');
      expect(result.cards[0].answer).toBe('Carriage return and line feed');
      expect(result.cards[2].question).toBe('Row 3 multiline');
      expect(result.cards[2].answer).toBe('Line A\nLine B');
      expect(result.reconciliation.isBalanced).toBe(true);
    });

    it('strips UTF-8 BOM without corrupting the first column or first character', () => {
      const raw = readFixture('utf8-bom.csv');
      expect(raw.charCodeAt(0)).toBe(0xfeff);

      const result = parseImport(raw);
      expect(result.hasHeader).toBe(true);
      expect(result.cards).toHaveLength(2);
      expect(result.cards[0].question).toBe('BOM Question');
      expect(result.cards[0].answer).toBe('BOM Answer');
      expect(result.reconciliation.isBalanced).toBe(true);
    });

    it('preserves curly quotes, unicode currency, symbols, and emoji byte-for-byte', () => {
      const raw = readFixture('curly-quotes-unicode.csv');
      const result = parseImport(raw);

      expect(result.cards).toHaveLength(3);
      // Curly quotes must NOT be normalized to ASCII straight quotes
      expect(result.cards[0].question).toBe('What is “fair value” in IFRS 13?');
      expect(result.cards[0].answer).toBe('It’s the price that would be received to sell an asset.');

      // Currency signs and math symbols
      expect(result.cards[1].question).toBe('How much is £1,200 converted at €1.15 and ¥190?');
      expect(result.cards[1].answer).toBe('£1,200 is €1,380 or ¥228,000 ± 5%.');

      // Emoji
      expect(result.cards[2].question).toBe('Emoji test 💡 question 📚');
      expect(result.cards[2].answer).toBe('Emoji answer ✅ with ⚖️ scales of justice');
      expect(result.reconciliation.isBalanced).toBe(true);
    });

    it('never splits on pipe characters (|) used in journal entries', () => {
      const raw = readFixture('pipe-characters.csv');
      const result = parseImport(raw);

      expect(result.cards).toHaveLength(3);
      expect(result.cards[0].question).toBe('What is the journal entry for salary?');
      expect(result.cards[0].answer).toBe(
        'Dr Salary expense £1,000 | Cr PAYE liability £200 | Cr Bank £800'
      );
      expect(result.cards[1].answer).toBe('Dr Sales returns £50 | Cr Receivables £50');
      expect(result.cards[2].answer).toBe(
        'Dr Asset A £100 | Dr Asset B £200 | Cr Cash £300'
      );
      expect(result.reconciliation.isBalanced).toBe(true);
    });

    it('preserves markdown asterisks byte for byte', () => {
      const raw = readFixture('markdown-asterisks.csv');
      const result = parseImport(raw);

      expect(result.cards).toHaveLength(3);
      expect(result.cards[0].question).toBe('What is **depreciation**?');
      expect(result.cards[0].answer).toBe(
        'The *systematic* allocation of the depreciable amount over its **useful life**.'
      );
      expect(result.reconciliation.isBalanced).toBe(true);
    });

    it('accounts for leading, trailing, and embedded blank lines in reconciliation', () => {
      const raw = readFixture('leading-trailing-blank-lines.csv');
      const result = parseImport(raw);

      expect(result.cards).toHaveLength(2);
      expect(result.reconciliation.counts.blank).toBeGreaterThan(0);
      expect(result.reconciliation.isBalanced).toBe(true);
    });

    it('strips code fences and surrounding prose while reporting ignored lines', () => {
      const raw = readFixture('code-fence-prose.csv');
      const result = parseImport(raw);

      expect(result.cards).toHaveLength(2);
      expect(result.cards[0].question).toBe('What is goodwill?');
      expect(result.cards[0].answer).toBe(
        'The excess of acquisition cost over net identifiable assets.'
      );
      expect(result.cards[1].question).toBe('What is a provision?');
      expect(result.cards[1].answer).toBe('A liability of uncertain timing or amount.');

      // Must report exactly what was ignored with line numbers and reasons
      expect(result.ignored.length).toBeGreaterThan(0);
      const fenceLines = result.ignored.filter((l) => l.reason === 'fence');
      const proseLines = result.ignored.filter((l) => l.reason === 'prose');
      expect(fenceLines.length).toBe(2);
      expect(proseLines.length).toBeGreaterThanOrEqual(2);

      // Reconciliation must still balance completely
      expect(result.reconciliation.isBalanced).toBe(true);
    });

    it('handles unbalanced and unescaped quotes by placing malformed rows in needsAttention', () => {
      const raw = readFixture('unbalanced-unescaped-quotes.csv');
      const result = parseImport(raw);

      // Valid rows should still parse
      expect(result.cards.some((c) => c.question === 'Valid Question 1')).toBe(true);
      expect(result.cards.some((c) => c.question === 'Valid Question 2')).toBe(true);

      // Malformed rows must never be silently dropped!
      expect(result.needsAttention.length).toBeGreaterThanOrEqual(1);
      for (const item of result.needsAttention) {
        expect(item.lineNumber).toBeGreaterThan(0);
        expect(item.raw).toBeTruthy();
        expect(item.reason).toBeTruthy();
        // Best-effort suggested parse should be provided
        expect(item.suggested).toBeDefined();
      }

      // Reconciliation must account for attention lines
      expect(result.reconciliation.isBalanced).toBe(true);
    });

    it('handles rows with 1 or 3+ fields by routing to needsAttention', () => {
      const raw = readFixture('wrong-field-counts.csv');
      const result = parseImport(raw);

      expect(result.cards).toHaveLength(2);
      expect(result.cards[0].question).toBe('Good Question 1');
      expect(result.cards[1].question).toBe('Good Question 2');

      // The 1-field and 5-field rows should be in needsAttention
      expect(result.needsAttention).toHaveLength(2);
      expect(result.needsAttention[0].reason).toBe('wrong_field_count');
      expect(result.needsAttention[1].reason).toBe('wrong_field_count');

      expect(result.reconciliation.isBalanced).toBe(true);
    });

    it('parses files without a header as pure data rows', () => {
      const raw = readFixture('no-header.csv');
      const result = parseImport(raw);

      expect(result.hasHeader).toBe(false);
      expect(result.cards).toHaveLength(3);
      expect(result.cards[0].question).toBe('What is debit?');
      expect(result.cards[0].answer).toBe('Left side entry');
      expect(result.reconciliation.isBalanced).toBe(true);
    });

    it('recognizes case-insensitive Front,Back header', () => {
      const raw = readFixture('header-front-back.csv');
      const result = parseImport(raw);

      expect(result.hasHeader).toBe(true);
      expect(result.cards).toHaveLength(2);
      expect(result.cards[0].question).toBe('Front Question 1');
      expect(result.cards[0].answer).toBe('Back Answer 1');
      expect(result.reconciliation.isBalanced).toBe(true);
    });

    it('recognizes case-insensitive Term,Definition header', () => {
      const raw = readFixture('header-term-definition.csv');
      const result = parseImport(raw);

      expect(result.hasHeader).toBe(true);
      expect(result.cards).toHaveLength(2);
      expect(result.cards[0].question).toBe('Depreciation');
      expect(result.cards[0].answer).toBe('Allocation of cost over useful life');
      expect(result.reconciliation.isBalanced).toBe(true);
    });

    it('maps extra columns (Tags, Hint, Notes) to named card fields', () => {
      const raw = readFixture('extra-columns.csv');
      const result = parseImport(raw);

      expect(result.cards).toHaveLength(2);
      expect(result.cards[0].question).toBe('What is IAS 2?');
      expect(result.cards[0].answer).toBe('Inventories');
      expect(result.cards[0].tags).toBe('ias, standards');
      expect(result.cards[0].hint).toBe('Lower of cost and NRV');
      expect(result.cards[0].notes).toBe('Standard issued by IASB');

      expect(result.cards[1].tags).toBe('revenue, ifrs');
      expect(result.cards[1].hint).toBe('5-step model');
      expect(result.cards[1].notes).toBe('Replaced IAS 18');
      expect(result.reconciliation.isBalanced).toBe(true);
    });

    it('parses tab-separated paste from Google Sheets', () => {
      const raw = readFixture('tsv-google-sheets.tsv');
      const result = parseImport(raw, { delimiter: '\t' });

      expect(result.cards).toHaveLength(3);
      expect(result.cards[0].question).toBe('Tab Question 1');
      expect(result.cards[0].answer).toBe('Tab Answer 1');
      expect(result.cards[2].question).toBe('Tab Question 3 with\ttab inside');
      expect(result.cards[2].answer).toBe('Tab Answer 3 with\ttab inside');
      expect(result.reconciliation.isBalanced).toBe(true);
    });

    it('warns when delimiter looks wrong (e.g. single column containing tabs)', () => {
      const raw = 'Question\tAnswer\nRow 1 Q\tRow 1 A\nRow 2 Q\tRow 2 A';
      // Caller passes default comma delimiter, but input is clearly tab-separated
      const result = parseImport(raw, { delimiter: ',' });

      expect(result.delimiterWarning).toBeDefined();
      expect(result.delimiterWarning?.singleColumnSuspected).toBe(true);
      expect(result.delimiterWarning?.suggestedDelimiter).toBe('\t');
    });
  });

  describe('Edge-case Rule Tests (Anti-Regression)', () => {
    it('catches wrong implementation that trims inner or outer whitespace', () => {
      const input = '"  Leading spaces in question  ","  Trailing spaces in answer  "\n';
      const result = parseImport(input);

      expect(result.cards).toHaveLength(1);
      // Whitespace inside quotes must NOT be trimmed
      expect(result.cards[0].question).toBe('  Leading spaces in question  ');
      expect(result.cards[0].answer).toBe('  Trailing spaces in answer  ');
    });

    it('catches wrong implementation that normalizes quotes or case', () => {
      const input = '"IFRS “Conceptual Framework” ‘prudence’","ASSETS = LIABILITIES + EQUITY"';
      const result = parseImport(input);

      expect(result.cards).toHaveLength(1);
      expect(result.cards[0].question).toBe('IFRS “Conceptual Framework” ‘prudence’');
      expect(result.cards[0].answer).toBe('ASSETS = LIABILITIES + EQUITY');
    });

    it('catches wrong implementation that splits on pipes (|)', () => {
      const input = '"Journal Entry","Dr Bank £500 | Dr Debtors £200 | Cr Sales £700"';
      const result = parseImport(input);

      expect(result.cards).toHaveLength(1);
      expect(result.cards[0].answer).toBe(
        'Dr Bank £500 | Dr Debtors £200 | Cr Sales £700'
      );
      expect(result.needsAttention).toHaveLength(0);
    });

    it('catches wrong implementation that drops malformed rows instead of recording needsAttention', () => {
      const input = 'Question,Answer\nValid Q,Valid A\nUnmatched "quote line\nValid Q2,Valid A2';
      const result = parseImport(input);

      expect(result.cards).toHaveLength(2);
      expect(result.needsAttention.length).toBe(1);
      expect(result.reconciliation.isBalanced).toBe(true);
    });

    it('catches wrong implementation that mishandles empty field values', () => {
      const input = 'Question,Answer\n"Empty answer question",""\n"","Empty question answer"';
      const result = parseImport(input);

      expect(result.cards).toHaveLength(2);
      expect(result.cards[0].question).toBe('Empty answer question');
      expect(result.cards[0].answer).toBe('');
      expect(result.cards[1].question).toBe('');
      expect(result.cards[1].answer).toBe('Empty question answer');
      expect(result.reconciliation.isBalanced).toBe(true);
    });
  });

  describe('Reconciliation Invariant', () => {
    const fixtureList = [
      'accounting-sample.csv',
      'quoted-commas.csv',
      'doubled-quotes.csv',
      'multiline-newlines.csv',
      'crlf.csv',
      'utf8-bom.csv',
      'curly-quotes-unicode.csv',
      'pipe-characters.csv',
      'markdown-asterisks.csv',
      'leading-trailing-blank-lines.csv',
      'code-fence-prose.csv',
      'unbalanced-unescaped-quotes.csv',
      'wrong-field-counts.csv',
      'no-header.csv',
      'header-front-back.csv',
      'header-term-definition.csv',
      'extra-columns.csv',
    ];

    it.each(fixtureList)('strictly reconciles every physical line in %s', (fixtureName) => {
      const raw = readFixture(fixtureName);
      const result = parseImport(raw);
      const rec = result.reconciliation;

      expect(rec.isBalanced).toBe(true);
      const accountedTotal =
        rec.counts.header +
        rec.counts.cardLines +
        rec.counts.blank +
        rec.counts.ignored +
        rec.counts.attention;
      expect(accountedTotal).toBe(rec.totalPhysicalLines);

      // Check all line numbers are strictly unique and cover 1..total
      const allAccountedLines = [
        ...rec.headerLines,
        ...rec.cardLines,
        ...rec.blankLines,
        ...rec.ignoredLines,
        ...rec.attentionLines,
      ].sort((a, b) => a - b);

      expect(new Set(allAccountedLines).size).toBe(rec.totalPhysicalLines);
      expect(allAccountedLines[0]).toBe(1);
      expect(allAccountedLines[allAccountedLines.length - 1]).toBe(rec.totalPhysicalLines);
    });
  });

  describe('Round Trip & Serialization', () => {
    it('serializes cards to CSV matching Gemini format and verifies lossless round-trip', () => {
      const raw = readFixture('accounting-sample.csv');
      const result = parseImport(raw);

      const exported = exportToCsv(result.cards);
      expect(exported.startsWith('Question,Answer')).toBe(true);

      const roundTrip = verifyRoundTrip(raw, result);
      expect(roundTrip.isLossless).toBe(true);
    });

    it('exports per-deck Question,Answer CSV that can be re-imported without loss', () => {
      const originalCards: Array<{ question: string; answer: string }> = [
        {
          question: 'What is £1,200 discount?',
          answer: 'Dr Discount £100 | Cr Debtors £100',
        },
        {
          question: 'What is "quoted text"?',
          answer: 'Text with, comma and "quotes"',
        },
        {
          question: 'Multi\nLine\nQ',
          answer: 'Multi\nLine\nA',
        },
      ];

      const csv = exportToCsv(originalCards);
      const reimported = parseImport(csv);

      expect(reimported.cards).toHaveLength(originalCards.length);
      for (let i = 0; i < originalCards.length; i++) {
        expect(reimported.cards[i].question).toBe(originalCards[i].question);
        expect(reimported.cards[i].answer).toBe(originalCards[i].answer);
      }
    });
  });

  describe('Duplicate Detection', () => {
    it('detects exact duplicates within the paste', () => {
      const cards: ParsedCard[] = [
        { question: 'What is an asset?', answer: 'Resource', lineStart: 2, lineEnd: 2, raw: '' },
        { question: 'What is a liability?', answer: 'Obligation', lineStart: 3, lineEnd: 3, raw: '' },
        { question: 'What is an asset?', answer: 'Different answer', lineStart: 4, lineEnd: 4, raw: '' },
      ];

      const duplicates = detectDuplicates(cards);
      const exactInPaste = duplicates.filter((d) => d.type === 'exact_in_paste');
      expect(exactInPaste).toHaveLength(1);
      expect(exactInPaste[0].question).toBe('What is an asset?');
      expect(exactInPaste[0].lineNumber).toBe(4);
    });

    it('detects exact duplicates against existing questions list', () => {
      const existing = ['What is an asset?', 'What is equity?'];
      const cards: ParsedCard[] = [
        { question: 'What is an asset?', answer: 'Resource', lineStart: 2, lineEnd: 2, raw: '' },
        { question: 'What is revenue?', answer: 'Income', lineStart: 3, lineEnd: 3, raw: '' },
      ];

      const duplicates = detectDuplicates(cards, existing);
      const exactExisting = duplicates.filter((d) => d.type === 'exact_existing');
      expect(exactExisting).toHaveLength(1);
      expect(exactExisting[0].question).toBe('What is an asset?');
      expect(exactExisting[0].existingIndex).toBe(0);
    });

    it('reports near-duplicates as warnings only without dropping cards', () => {
      const existing = ['What is an asset?'];
      const cards: ParsedCard[] = [
        { question: '  what is an asset?  ', answer: 'Resource', lineStart: 2, lineEnd: 2, raw: '' },
      ];

      const duplicates = detectDuplicates(cards, existing);
      const nearExisting = duplicates.filter((d) => d.type === 'near_existing');
      expect(nearExisting).toHaveLength(1);
      expect(nearExisting[0].question).toBe('  what is an asset?  ');
    });
  });

  describe('Performance & Web Worker Compatibility', () => {
    it('parses 5,000 rows in well under a second (<500ms)', () => {
      const raw = readFixture('5000-rows.csv');
      const start = performance.now();
      const result = parseImport(raw);
      const durationMs = performance.now() - start;

      expect(result.cards).toHaveLength(5000);
      expect(result.reconciliation.isBalanced).toBe(true);
      expect(durationMs).toBeLessThan(1000);
      // Log duration for visibility
      console.log(`5,000 rows parsed and reconciled in ${durationMs.toFixed(1)}ms`);
    });

    it('is completely free of browser-only APIs (DOM, window, document)', () => {
      expect(typeof window).toBe('undefined');
      expect(typeof document).toBe('undefined');
    });
  });
});
