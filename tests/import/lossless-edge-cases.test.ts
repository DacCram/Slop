import { describe, it, expect } from 'vitest';
import { parseImport } from '../../src/lib/import';
import fs from 'fs';
import path from 'path';

function readFixture(name: string): string {
  const filePath = path.resolve(__dirname, '../fixtures', name);
  return fs.readFileSync(filePath, 'utf-8');
}

describe('Lossless Import Boundary Edge-Case Suite (EDGE-CASE RULE)', () => {
  it('catches and fails if an implementation trims whitespace inside fields', () => {
    const rawWithSpaces = '  Question with spaces  ,"  Answer with spaces  "\n';
    const result = parseImport(rawWithSpaces);

    expect(result.cards).toHaveLength(1);
    // Boundary invariant: never trim inner or outer whitespace inside fields
    expect(result.cards[0].question).toBe('  Question with spaces  ');
    expect(result.cards[0].answer).toBe('  Answer with spaces  ');
  });

  it('catches and fails if an implementation normalizes or strips curly quotes or currency symbols', () => {
    const raw = '“What is the carrying value of asset?”,"£1,200 at 31 Dec"\n';
    const result = parseImport(raw);

    expect(result.cards).toHaveLength(1);
    expect(result.cards[0].question).toBe('“What is the carrying value of asset?”');
    expect(result.cards[0].answer).toBe('£1,200 at 31 Dec');
  });

  it('catches and fails if an implementation splits accounting journal entries on pipe (|)', () => {
    const raw = readFixture('pipe-characters.csv');
    const result = parseImport(raw);

    expect(result.cards).toHaveLength(3);
    expect(result.cards[0].answer).toContain('Dr Salary expense £1,000 | Cr PAYE liability £200 | Cr Bank £800');
    expect(result.cards[1].answer).toContain('Dr Sales returns £50 | Cr Receivables £50');
  });

  it('catches and fails if an implementation drops a malformed row instead of routing to needsAttention', () => {
    const raw = readFixture('unbalanced-unescaped-quotes.csv');
    const result = parseImport(raw);

    // Malformed rows must NEVER be silently dropped
    expect(result.needsAttention.length).toBeGreaterThan(0);
    const attentionLines = result.needsAttention.map((r) => r.lineNumber);
    expect(attentionLines).toContain(3); // Line with unbalanced quote
    expect(attentionLines).toContain(4); // Line with unescaped quote
    expect(result.reconciliation.isBalanced).toBe(true);
  });

  it('catches and fails if physical line reconciliation does not balance exactly', () => {
    const raw = readFixture('accounting-sample.csv');
    const result = parseImport(raw);

    expect(result.reconciliation.isBalanced).toBe(true);
    const counts = result.reconciliation.counts;
    expect(counts.cardLines + counts.header + counts.blank + counts.ignored + counts.attention).toBe(
      counts.total
    );
  });

  it('preserves multiline cell answers with exact line endings without collapsing to space', () => {
    const raw = readFixture('multiline-newlines.csv');
    const result = parseImport(raw);

    expect(result.cards).toHaveLength(3);
    expect(result.cards[0].answer).toContain('1. Operating activities\n2. Investing activities');
  });

  it('reconciles code fences and surrounding prose with line numbers without losing them', () => {
    const raw = readFixture('code-fence-prose.csv');
    const result = parseImport(raw);

    expect(result.ignored.length).toBeGreaterThan(0);
    const fenceLines = result.ignored.filter((l) => l.reason === 'fence');
    const proseLines = result.ignored.filter((l) => l.reason === 'prose');
    expect(fenceLines.length).toBeGreaterThan(0);
    expect(proseLines.length).toBeGreaterThan(0);
    expect(result.reconciliation.isBalanced).toBe(true);
  });
});
