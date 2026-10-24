import { describe, expect, it } from 'vitest';
import {
  extractClozeDeletions,
  getClozeIndices,
  gradeClozeAnswer,
  isClozeCard,
  renderClozeAnswer,
  renderClozePrompt,
} from './cloze';

describe('Cloze Deletion Engine (cloze.ts)', () => {
  it('detects cloze cards correctly', () => {
    expect(isClozeCard({ front: 'The {{c1::mitochondria}} is the powerhouse of the cell', back: '' })).toBe(true);
    expect(isClozeCard({ front: 'Capital Expenditure', back: 'Expenditure on {{c1::non-current assets}}.' })).toBe(true);
    expect(isClozeCard({ front: 'Standard Q', back: 'Standard A' })).toBe(false);
  });

  it('extracts cloze deletions with hints and index numbers', () => {
    const text = 'The {{c1::mitochondria::organelle}} is the {{c2::powerhouse}} of the cell.';
    const deletions = extractClozeDeletions(text);
    expect(deletions).toHaveLength(2);
    expect(deletions[0]).toEqual({
      index: 1,
      answer: 'mitochondria',
      hint: 'organelle',
      raw: '{{c1::mitochondria::organelle}}',
    });
    expect(deletions[1]).toEqual({
      index: 2,
      answer: 'powerhouse',
      hint: undefined,
      raw: '{{c2::powerhouse}}',
    });
    expect(getClozeIndices(text)).toEqual([1, 2]);
  });

  it('renders prompt with active cloze hidden and inactive clozes revealed', () => {
    const text = 'Debit {{c1::Cash £100::asset}} and Credit {{c2::Sales £100::income}}.';
    
    // Active: c1
    const promptC1 = renderClozePrompt(text, 1);
    expect(promptC1).toBe('Debit [...asset] and Credit Sales £100.');

    // Active: c2
    const promptC2 = renderClozePrompt(text, 2);
    expect(promptC2).toBe('Debit Cash £100 and Credit [...income].');

    // Without hint
    const textNoHint = 'The {{c1::mitochondria}} is the {{c2::powerhouse}}.';
    expect(renderClozePrompt(textNoHint, 1)).toBe('The [...] is the powerhouse.');
  });

  it('renders answer with highlighted target blank', () => {
    const text = 'The {{c1::mitochondria::organelle}} is the {{c2::powerhouse}}.';
    const answerC1 = renderClozeAnswer(text, 1);
    expect(answerC1).toContain('mitochondria');
    expect(renderClozeAnswer(text, 2)).toContain('powerhouse');
  });

  it('grades typed cloze answers with whitespace and case tolerance', () => {
    expect(gradeClozeAnswer('mitochondria', 'mitochondria')).toBe(true);
    expect(gradeClozeAnswer(' Mitochondria ', 'mitochondria')).toBe(true);
    expect(gradeClozeAnswer('Cash £100', 'Cash £100')).toBe(true);
    expect(gradeClozeAnswer('ribosome', 'mitochondria')).toBe(false);
  });
});
