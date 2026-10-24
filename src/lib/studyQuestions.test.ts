import { describe, expect, it } from 'vitest';
import { checkWrittenAnswer } from './studyQuestions';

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
});
