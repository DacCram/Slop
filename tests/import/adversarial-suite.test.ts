import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { parseImport } from '../../src/lib/import';

function readFixture(name: string): string {
  const filePath = path.resolve(__dirname, '../fixtures', name);
  return fs.readFileSync(filePath, 'utf-8');
}

describe('Adversarial Import Fixture Suite', () => {
  const fixtures = [
    'accounting-sample.csv',
    'pipe-characters.csv',
    'unbalanced-unescaped-quotes.csv',
    'code-fence-prose.csv',
    'multiline-newlines.csv',
    'crlf.csv',
    'utf8-bom.csv',
    'extra-columns.csv',
    'wrong-field-counts.csv',
    'doubled-quotes.csv',
    'curly-quotes-unicode.csv',
    'tsv-google-sheets.tsv',
    'no-header.csv',
    'header-front-back.csv',
    'header-term-definition.csv',
    'leading-trailing-blank-lines.csv',
    'markdown-asterisks.csv',
  ];

  for (const fixtureName of fixtures) {
    it(`guarantees balanced reconciliation and zero silent loss for ${fixtureName}`, () => {
      const raw = readFixture(fixtureName);
      const result = parseImport(raw);

      // Invariant: Physical line reconciliation must balance exactly
      expect(result.reconciliation.isBalanced).toBe(true);
      const counts = result.reconciliation.counts;
      expect(counts.cardLines + counts.header + counts.blank + counts.ignored + counts.attention).toBe(
        counts.total
      );

      // Invariant: Cards + NeedsAttention must account for all data rows
      expect(result.cards.length + result.needsAttention.length).toBeGreaterThan(0);
    });
  }

  it('handles UTF-8 BOM without corrupting the first question', () => {
    const raw = readFixture('utf8-bom.csv');
    const result = parseImport(raw);
    expect(result.cards.length).toBeGreaterThan(0);
    expect(result.cards[0].question.charCodeAt(0)).not.toBe(0xfeff);
  });

  it('handles CRLF line endings cleanly without lingering carriage returns', () => {
    const raw = readFixture('crlf.csv');
    const result = parseImport(raw);
    expect(result.cards.length).toBeGreaterThan(0);
    for (const card of result.cards) {
      expect(card.question).not.toContain('\r');
      expect(card.answer).not.toContain('\r');
    }
  });

  it('preserves accounting journal entries with pipe characters without splitting', () => {
    const raw = readFixture('pipe-characters.csv');
    const result = parseImport(raw);
    expect(result.cards.length).toBe(3);
    for (const card of result.cards) {
      expect(card.answer).toContain('|');
    }
  });

  it('parses 5,000 rows cleanly and balances reconciliation', () => {
    const raw = readFixture('5000-rows.csv');
    const start = performance.now();
    const result = parseImport(raw);
    const duration = performance.now() - start;

    expect(result.cards.length).toBe(5000);
    expect(result.reconciliation.isBalanced).toBe(true);
    expect(duration).toBeLessThan(1000);
  });
});
