import { describe, expect, it } from 'vitest';
import {
  buildDeterministicWhyExplanation,
  buildOneLineGeminiWhyPrompt,
  sanitizeExplanationText,
} from './explanations';
import type { SRSCard } from '../../types';

const sampleCard: SRSCard = {
  id: 'c1',
  front: 'Accruals Concept',
  back: 'Transactions and events are recognised when they occur, not when cash is received or paid.',
  reps: 1,
  interval: 1,
  easeFactor: 2.5,
  dueDate: '2026-10-16',
  state: 'review',
};

describe('test answer explanations helper (Item 16)', () => {
  it('derives deterministic offline one-line Why explanations for MC, Written, TF, and Matching', () => {
    const mcWrong = buildDeterministicWhyExplanation({
      type: 'mc',
      promptText: sampleCard.front,
      expectedAnswer: sampleCard.back,
      userAnswer: 'Cash is recognised only on receipt',
      isCorrect: false,
    });
    expect(mcWrong).toContain('Accruals Concept');
    expect(mcWrong).toContain('Transactions and events are recognised when they occur');
    expect(mcWrong).toContain('Cash is recognised only on receipt');
    expect(mcWrong).not.toContain('\u2014');

    const tfFalse = buildDeterministicWhyExplanation({
      type: 'tf',
      promptText: 'Going Concern',
      expectedAnswer: 'Entity will continue in operational existence for the foreseeable future.',
      tfDisplayedAnswer: 'Entity is being liquidated immediately.',
      tfIsTrue: false,
      userAnswer: 'True',
      isCorrect: false,
    });
    expect(tfFalse).toContain('Statement is False');
    expect(tfFalse).toContain('Entity will continue in operational existence');
    expect(tfFalse).toContain('Entity is being liquidated immediately');

    const matchingMissed = buildDeterministicWhyExplanation({
      type: 'matching',
      promptText: 'Match terms',
      expectedAnswer: 'A -> 1',
      isCorrect: false,
      matchingItems: [
        { cardId: 'm1', promptText: 'Debit Bank', correctAnswer: 'Increase in cash asset' },
        { cardId: 'm2', promptText: 'Credit Payables', correctAnswer: 'Increase in liability' },
      ],
      matchingAnswers: {
        m1: 'Increase in liability',
        m2: 'Increase in cash asset',
      },
    });
    expect(matchingMissed).toContain('Debit Bank');
    expect(matchingMissed).toContain('Increase in cash asset');
  });

  it('strips raw HTML tags and em dashes so explanations are always safe plain text', () => {
    const dirty = `<b>Accrual</b> ${String.fromCharCode(0x2014)} recognised <i>when incurred</i>\nNext line`;
    const clean = sanitizeExplanationText(dirty);
    expect(clean).toBe('Accrual · recognised when incurred Next line');
    expect(clean).not.toContain('<');
    expect(clean).not.toContain(String.fromCharCode(0x2014));
  });

  it('builds a concise one-line Gemini explanation prompt grounded in card facts', () => {
    const prompt = buildOneLineGeminiWhyPrompt(sampleCard, 'Cash basis', false, 'AC113');
    expect(prompt).toContain('Accruals Concept');
    expect(prompt).toContain('Transactions and events are recognised when they occur');
    expect(prompt).toContain('Cash basis');
  });
});
