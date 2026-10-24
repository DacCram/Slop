import { describe, it, expect, beforeEach } from 'vitest';
import {
  getCardFaceContent,
  normalizeAnswer,
  compareAnswer,
  isSrsReverseEnabled,
  setSrsReverseEnabled,
  isSrsTypeInEnabled,
  setSrsTypeInEnabled,
} from './srsOptions';
import { setRepository } from '../repo';
import { createMemoryRepository } from '../repo/memoryRepository';

describe('srsOptions - getCardFaceContent', () => {
  const card = { front: 'What is EBITDA?', back: 'Earnings Before Interest, Taxes, Depreciation, and Amortisation' };

  it('returns standard front/back when isReverse is false', () => {
    const face = getCardFaceContent(card, false);
    expect(face.prompt).toBe(card.front);
    expect(face.answer).toBe(card.back);
    expect(face.promptLabel).toBe('Question');
    expect(face.answerLabel).toBe('Answer');
  });

  it('swaps prompt and answer when isReverse is true', () => {
    const face = getCardFaceContent(card, true);
    expect(face.prompt).toBe(card.back);
    expect(face.answer).toBe(card.front);
    expect(face.promptLabel).toBe('Answer (Reverse)');
    expect(face.answerLabel).toBe('Question');
  });

  it('never mutates the input card object', () => {
    const original = { front: 'Debit Cash', back: 'Credit Capital' };
    const frozen = Object.freeze({ ...original });
    const face = getCardFaceContent(frozen, true);
    expect(frozen.front).toBe('Debit Cash');
    expect(frozen.back).toBe('Credit Capital');
    expect(face.prompt).toBe('Credit Capital');
  });
});

describe('srsOptions - normalizeAnswer', () => {
  it('handles empty and whitespace-only strings', () => {
    expect(normalizeAnswer('')).toBe('');
    expect(normalizeAnswer('   ')).toBe('');
  });

  it('lowercases and collapses multiple whitespaces', () => {
    expect(normalizeAnswer('  Hello    World  ')).toBe('hello world');
  });

  it('strips common trailing punctuation without corrupting numbers', () => {
    expect(normalizeAnswer('Asset.')).toBe('asset');
    expect(normalizeAnswer('£1,200.50')).toBe('£1,200.50');
  });
});

describe('srsOptions - compareAnswer', () => {
  it('detects exact matches ignoring case and trailing punctuation', () => {
    const result = compareAnswer('Depreciation', 'depreciation.');
    expect(result.isExactMatch).toBe(true);
    expect(result.isCloseMatch).toBe(true);
    expect(result.similarityScore).toBe(1);
  });

  it('handles empty typed answer gracefully without crashing', () => {
    const result = compareAnswer('', 'Deferred Tax Asset');
    expect(result.isExactMatch).toBe(false);
    expect(result.isCloseMatch).toBe(false);
    expect(result.similarityScore).toBe(0);
  });

  it('detects close matches with minor typos or small differences', () => {
    const result = compareAnswer('Depreciaton', 'Depreciation');
    expect(result.isExactMatch).toBe(false);
    expect(result.isCloseMatch).toBe(true);
    expect(result.similarityScore).toBeGreaterThanOrEqual(0.8);
  });

  it('detects completely incorrect answers', () => {
    const result = compareAnswer('Banana', 'Debentures');
    expect(result.isExactMatch).toBe(false);
    expect(result.isCloseMatch).toBe(false);
    expect(result.similarityScore).toBeLessThan(0.4);
  });

  it('matches typed cloze answers against cloze deletion syntax', () => {
    const result = compareAnswer('mitochondria', 'The {{c1::mitochondria::organelle}} is the powerhouse of the cell.');
    expect(result.isExactMatch).toBe(true);
    expect(result.isCloseMatch).toBe(true);
  });
});

describe('srsOptions - settings persistence', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
  });

  it('defaults to false when settings are unset', () => {
    expect(isSrsReverseEnabled()).toBe(false);
    expect(isSrsTypeInEnabled()).toBe(false);
  });

  it('persists reverse mode and type in toggles via repository', () => {
    setSrsReverseEnabled(true);
    expect(isSrsReverseEnabled()).toBe(true);
    setSrsReverseEnabled(false);
    expect(isSrsReverseEnabled()).toBe(false);

    setSrsTypeInEnabled(true);
    expect(isSrsTypeInEnabled()).toBe(true);
    setSrsTypeInEnabled(false);
    expect(isSrsTypeInEnabled()).toBe(false);
  });
});
