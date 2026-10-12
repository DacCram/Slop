import type { LineReconciliation } from './types';

export class ReconciliationTracker {
  private totalLines: number;
  private header: Set<number> = new Set();
  private cards: Set<number> = new Set();
  private blanks: Set<number> = new Set();
  private ignored: Set<number> = new Set();
  private attention: Set<number> = new Set();

  constructor(totalLines: number) {
    this.totalLines = totalLines;
  }

  addHeaderLine(line: number): void {
    this.header.add(line);
  }

  addCardLines(lines: number[]): void {
    for (const l of lines) {
      this.cards.add(l);
    }
  }

  addBlankLine(line: number): void {
    this.blanks.add(line);
  }

  addIgnoredLine(line: number): void {
    this.ignored.add(line);
  }

  addAttentionLines(lines: number[]): void {
    for (const l of lines) {
      this.attention.add(l);
    }
  }

  build(): LineReconciliation {
    const headerLines = Array.from(this.header).sort((a, b) => a - b);
    const cardLines = Array.from(this.cards).sort((a, b) => a - b);
    const blankLines = Array.from(this.blanks).sort((a, b) => a - b);
    const ignoredLines = Array.from(this.ignored).sort((a, b) => a - b);
    const attentionLines = Array.from(this.attention).sort((a, b) => a - b);

    const counts = {
      total: this.totalLines,
      header: headerLines.length,
      cardLines: cardLines.length,
      blank: blankLines.length,
      ignored: ignoredLines.length,
      attention: attentionLines.length,
    };

    const accountedSum =
      counts.header +
      counts.cardLines +
      counts.blank +
      counts.ignored +
      counts.attention;

    // Strict disjointness and coverage check
    const allLines = [
      ...headerLines,
      ...cardLines,
      ...blankLines,
      ...ignoredLines,
      ...attentionLines,
    ];

    const uniqueCount = new Set(allLines).size;
    const isSumMatching = accountedSum === this.totalLines;
    const isDisjoint = uniqueCount === allLines.length;
    const isBalanced = isSumMatching && isDisjoint && uniqueCount === this.totalLines;

    return {
      totalPhysicalLines: this.totalLines,
      headerLines,
      cardLines,
      blankLines,
      ignoredLines,
      attentionLines,
      counts,
      isBalanced,
    };
  }
}
