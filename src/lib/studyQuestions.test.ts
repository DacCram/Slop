import { describe, expect, it } from 'vitest';
import {
  checkWrittenAnswer,
  cleanQuestionTerm,
  normalizeAnswerForGrading,
  resolvePromptAndAnswer,
  splitMultiPartAnswer,
  STOPWORDS,
  isStopword,
  extractSubstantiveTokens,
} from './studyQuestions';
import { buildLearnCardExplanation } from '../modes/LearnMode';
import type { SRSCard } from '../types';

describe('Smart Fuzzy Grader (studyQuestions.ts)', () => {
  it('passes semantically correct accounting paraphrases with synonyms', () => {
    const userAns = 'Debts that must be settled within a year, such as trade payables and short-term loans';
    const targetAns = 'Obligations that must be settled within 12 months, such as trade payables and short-term debt';

    const result = checkWrittenAnswer(userAns, targetAns);
    expect(result.correct).toBe(true);
    expect(result.similarity).toBeGreaterThanOrEqual(0.75);
  });

  it('correctly maps debtors to trade receivables and turnover to revenue', () => {
    const user = 'Amounts owed by trade debtors from sales';
    const expected = 'Amounts owed by trade receivables from revenue';
    const res = checkWrittenAnswer(user, expected);
    expect(res.correct).toBe(true);
  });

  it('strictly enforces numerical figures and rejects mismatched values', () => {
    const resWrong = checkWrittenAnswer('Dr Cash 1200', 'Dr Cash 1500');
    expect(resWrong.correct).toBe(false);

    const resRight = checkWrittenAnswer('Dr Cash £1,200', 'Dr Cash 1200');
    expect(resRight.correct).toBe(true);
  });

  it('forgives minor typographical errors in accounting terminology', () => {
    const res = checkWrittenAnswer('Deprecition of plant', 'Depreciation of plant');
    expect(res.correct).toBe(true);
  });

  it('matches "why cash book and bank statement do not agree" to "differences between the cash book and bank statement" (Section 12.1)', () => {
    const user = 'why cash book and bank statement do not agree';
    const target = 'differences between the cash book and bank statement';
    const res = checkWrittenAnswer(user, target);
    expect(res.correct).toBe(true);
  });

  it('matches equivalent numerical formats: 1000, 1,000, $1000, £1000 and 1000.00 (Section 12.2)', () => {
    const target = '1000';
    expect(checkWrittenAnswer('1000', target).correct).toBe(true);
    expect(checkWrittenAnswer('1,000', target).correct).toBe(true);
    expect(checkWrittenAnswer('$1000', target).correct).toBe(true);
    expect(checkWrittenAnswer('£1000', target).correct).toBe(true);
    expect(checkWrittenAnswer('1000.00', target).correct).toBe(true);
  });

  it('accepts true accounting paraphrase: "used up or turned into cash within a year" for "consumed or realised within 12 months"', () => {
    const user = 'used up or turned into cash within a year';
    const target = 'consumed or realised within 12 months';
    const res = checkWrittenAnswer(user, target);
    expect(res.correct).toBe(true);
  });

  it('verifies that "being careful when making judgements under uncertainty" passes for prudence', () => {
    const user = 'being careful when making judgements under uncertainty';
    const targetPrudence =
      'Exercising caution when making judgements under uncertainty, so that assets and income are not overstated and liabilities and expenses are not understated.';
    const res = checkWrittenAnswer(user, targetPrudence);
    expect(res.correct).toBe(true);
    expect(res.similarity).toBeGreaterThanOrEqual(0.8);
  });

  it('awards partial credit for multi-part answers (e.g. relevance alone for relevance and faithful representation)', () => {
    const target = 'Relevance and faithful representation';
    const resPartial = checkWrittenAnswer('relevance', target);
    expect(resPartial.correct).toBe(false);
    expect(resPartial.status).toBe('partial');
    expect(resPartial.earnedRatio).toBe(0.5);
    expect(resPartial.matchedParts).toContain('Relevance');
    expect(resPartial.missingParts).toContain('faithful representation');

    const resFull = checkWrittenAnswer('relevance and faithful representation', target);
    expect(resFull.correct).toBe(true);
    expect(resFull.status).toBe('correct');
    expect(resFull.earnedRatio).toBe(1);
  });

  it('rejects solitary term when multi-word definition is required', () => {
    const target = 'A process of recording, analysing and summarising transactions of an entity.';
    const res = checkWrittenAnswer('accounting', target);
    expect(res.correct).toBe(false);
    expect(res.status).toBe('incorrect');
    expect(res.earnedRatio).toBe(0);
  });

  describe('cleanQuestionTerm', () => {
    it('cleans question wrappers into clean terms', () => {
      expect(cleanQuestionTerm('What is accounting?')).toBe('Accounting');
      expect(cleanQuestionTerm('What is an asset?')).toBe('Asset');
      expect(cleanQuestionTerm('What are liabilities?')).toBe('Liabilities');
      expect(cleanQuestionTerm('What does prudence mean?')).toBe('Prudence');
      expect(cleanQuestionTerm('Define the going concern assumption:')).toBe('Going concern assumption');
      expect(cleanQuestionTerm('What is meant by accrual accounting?')).toBe('Accrual accounting');
      expect(cleanQuestionTerm('What is the accounting equation?')).toBe('Accounting equation');
      expect(cleanQuestionTerm('Accounting')).toBe('Accounting');
      expect(cleanQuestionTerm('Assets = Liabilities + Equity')).toBe('Assets = Liabilities + Equity');
    });
  });

  describe('Prompt direction audit & data model', () => {
    const card: SRSCard = {
      id: 'c-test-1',
      front: 'What is accounting?',
      back: 'The process of identifying, measuring, and communicating economic information.',
      reps: 0,
      interval: 0,
      easeFactor: 2.5,
      dueDate: '2026-10-16',
      state: 'new',
    };

    it('Question -> Answer (term): prompt is question, expected answer is definition', () => {
      const res = resolvePromptAndAnswer(card, 'term');
      expect(res.promptText).toBe('What is accounting?');
      expect(res.answerText).toBe(card.back);
      expect(res.answerSide).toBe('back');
      expect(res.flippedForLength).toBe(false);

      // Typing "accounting" must NOT pass definition question
      const wrong = checkWrittenAnswer('accounting', res.answerText, res.alternateAnswers);
      expect(wrong.correct).toBe(false);
      expect(wrong.status).toBe('incorrect');

      // Typing full correct definition must pass
      const right = checkWrittenAnswer(card.back, res.answerText, res.alternateAnswers);
      expect(right.correct).toBe(true);
      expect(right.status).toBe('correct');
    });

    it('Answer -> Question (definition): prompt is definition, expected answer is clean term', () => {
      const res = resolvePromptAndAnswer(card, 'definition');
      expect(res.promptText).toBe(card.back);
      expect(res.answerText).toBe('Accounting');
      expect(res.answerSide).toBe('front');
      expect(res.alternateAnswers).toContain('What is accounting?');

      // Typing clean term passes
      expect(checkWrittenAnswer('accounting', res.answerText, res.alternateAnswers).correct).toBe(true);
      expect(checkWrittenAnswer('Accounting', res.answerText, res.alternateAnswers).correct).toBe(true);

      // Typing full question text also passes
      expect(checkWrittenAnswer('What is accounting?', res.answerText, res.alternateAnswers).correct).toBe(true);
    });

    it('Smart Auto: respects direction and lengths cleanly without inverting prompt and expected answer', () => {
      // preferConciseAnswer = false: stays Question -> Answer
      const standard = resolvePromptAndAnswer(card, 'smart', false);
      expect(standard.promptText).toBe('What is accounting?');
      expect(standard.answerText).toBe(card.back);
      expect(standard.answerSide).toBe('back');
      expect(standard.flippedForLength).toBe(false);

      // preferConciseAnswer = true with long definition (>60 chars) and short term (<=60 chars): flips for concise answer
      const flipped = resolvePromptAndAnswer(card, 'smart', true);
      expect(flipped.promptText).toBe(card.back);
      expect(flipped.answerText).toBe('Accounting');
      expect(flipped.answerSide).toBe('front');
      expect(flipped.flippedForLength).toBe(true);

      // Short definition card (<=60 chars) does not flip even with preferConciseAnswer = true
      const shortCard: SRSCard = {
        ...card,
        id: 'c-short',
        front: 'Gross profit',
        back: 'Revenue minus cost of sales',
      };
      const notFlipped = resolvePromptAndAnswer(shortCard, 'smart', true);
      expect(notFlipped.promptText).toBe('Gross profit');
      expect(notFlipped.answerText).toBe('Revenue minus cost of sales');
      expect(notFlipped.answerSide).toBe('back');
      expect(notFlipped.flippedForLength).toBe(false);
    });

    it('buildLearnCardExplanation uses resolved promptText and expectedAnswer and never contradicts the correct answer box', () => {
      const resolved = resolvePromptAndAnswer(card, 'smart', true);
      // Flipped question: prompt is definition, answer is term
      const explanation = buildLearnCardExplanation(
        card,
        'wrong term',
        false,
        false,
        'written',
        [card],
        undefined,
        undefined,
        undefined,
        resolved.promptText,
        resolved.answerText,
      );
      // Must refer to the required answer as Accounting, NOT the card.back definition!
      expect(explanation).toContain('the required answer is "Accounting"');
      expect(explanation).not.toContain(`the required answer is "${card.back}"`);
    });
  });

  describe('Partial credit for multi-part written answers & formulas', () => {
    it('splitMultiPartAnswer splits formulas by equation (=) and formula operators (+, -, /, ÷)', () => {
      expect(splitMultiPartAnswer('Assets = Liabilities + Equity')).toEqual([
        'Assets',
        'Liabilities',
        'Equity',
      ]);
      expect(splitMultiPartAnswer('(Cost - Residual Value) / Useful Life')).toEqual([
        'Cost',
        'Residual Value',
        'Useful Life',
      ]);
      expect(splitMultiPartAnswer('Gross Profit / Revenue')).toEqual([
        'Gross Profit',
        'Revenue',
      ]);
      expect(splitMultiPartAnswer('Operating Profit ÷ Capital Employed')).toEqual([
        'Operating Profit',
        'Capital Employed',
      ]);
    });

    it('"assets = liabilities" for "Assets = Liabilities + Equity" earns partial credit and feedback naming missing part', () => {
      const target = 'Assets = Liabilities + Equity';
      const res = checkWrittenAnswer('assets = liabilities', target);
      expect(res.correct).toBe(false);
      expect(res.status).toBe('partial');
      expect(res.earnedRatio).toBeCloseTo(0.67, 1);
      expect(res.matchedParts).toContain('Assets');
      expect(res.matchedParts).toContain('Liabilities');
      expect(res.missingParts).toContain('Equity');
      expect(res.feedbackText.toLowerCase()).toContain('key term missing: equity');
    });

    it('"depreciation" or partial formula for formula question earns partial credit naming missing part', () => {
      const target = 'Depreciation = (Cost - Residual Value) / Useful Life';
      const res = checkWrittenAnswer('depreciation', target);
      expect(res.correct).toBe(false);
      expect(res.status).toBe('partial');
      expect(res.earnedRatio).toBeGreaterThan(0);
      expect(res.matchedParts).toContain('Depreciation');
      expect(res.missingParts.length).toBeGreaterThan(0);
      expect(res.feedbackText.toLowerCase()).toContain('key term missing');

      const resFormula = checkWrittenAnswer('cost - residual value', target);
      expect(resFormula.correct).toBe(false);
      expect(resFormula.status).toBe('partial');
      expect(resFormula.earnedRatio).toBeCloseTo(0.5, 1);
      expect(resFormula.missingParts).toContain('Useful Life');
    });

    it('judges true accounting paraphrase on meaning: "the business will keep operating" for going concern assumption awards credit', () => {
      const targetGoingConcern =
        'The entity will continue in operational existence for the foreseeable future.';
      const res = checkWrittenAnswer('the business will keep operating', targetGoingConcern);
      expect(res.correct).toBe(true);
      expect(res.status).toBe('close');
      expect(res.earnedRatio).toBe(1);

      const res2 = checkWrittenAnswer('the company will continue operating', targetGoingConcern);
      expect(res2.correct).toBe(true);
      expect(res2.earnedRatio).toBe(1);
    });
  });

  describe('Stopword filtering & missing key term extraction', () => {
    it('excludes stopwords from extractSubstantiveTokens and missing key terms', () => {
      expect(STOPWORDS.has('and')).toBe(true);
      expect(isStopword('and')).toBe(true);
      expect(isStopword('the')).toBe(true);
      expect(isStopword('of')).toBe(true);
      expect(isStopword('for')).toBe(true);
      expect(isStopword('liabilities')).toBe(false);

      const tokens = extractSubstantiveTokens('Assets and liabilities of the business');
      expect(tokens).toEqual(['assets', 'liabilities', 'business']);
      expect(tokens).not.toContain('and');
      expect(tokens).not.toContain('of');
      expect(tokens).not.toContain('the');

      const normTokens = extractSubstantiveTokens(
        normalizeAnswerForGrading('Assets and liabilities of the business'),
      );
      expect(normTokens).toEqual(['assets', 'liabilities', 'entity']); // business normalized to entity
    });

    it('never extracts "and" as a missing key term', () => {
      const target = 'Relevance and faithful representation';
      // User typed "relevance", missing "faithful representation", "and" must NOT be reported as missing
      const res = checkWrittenAnswer('relevance', target);
      expect(res.missingParts).not.toContain('and');
      expect(res.missingParts).not.toContain('&');
      expect(res.feedbackText).not.toMatch(/\bmissing:.*?\band\b/i);

      // Single sentence token overlap check
      const singleTarget = 'Recognition of income and expenses';
      const singleRes = checkWrittenAnswer('income', singleTarget);
      expect(singleRes.missingParts).not.toContain('and');
      expect(singleRes.missingParts).not.toContain('of');
      expect(singleRes.feedbackText).not.toMatch(/\bmissing:.*?\band\b/i);
    });
  });
});
