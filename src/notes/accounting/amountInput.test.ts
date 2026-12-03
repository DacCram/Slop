import { describe, expect, it } from 'vitest';
import { evaluateAmountExpression, normalizeAmountInput } from './amountInput';

describe('amount cells', () => {
  it('evaluates sums with precedence, brackets and percent', () => {
    expect(evaluateAmountExpression('=1200+300')).toBe(1500);
    expect(evaluateAmountExpression('1200*0.2')).toBe(240);
    expect(evaluateAmountExpression('20%*5000')).toBe(1000);
    expect(evaluateAmountExpression('(1500-300)/2')).toBe(600);
    expect(evaluateAmountExpression('£1,000 + £250.50')).toBe(1250.5);
    expect(evaluateAmountExpression('10/3')).toBe(3.33);
    expect(evaluateAmountExpression('(300)')).toBe(-300);
    expect(evaluateAmountExpression('1/0')).toBeNull();
    expect(evaluateAmountExpression('rent')).toBeNull();
    expect(evaluateAmountExpression('2++')).toBeNull();
  });

  it('formats numbers and sums the accounting way; keeps words as typed', () => {
    expect(normalizeAmountInput('1250')).toBe('1,250');
    expect(normalizeAmountInput('=1200+300')).toBe('1,500');
    expect(normalizeAmountInput('100-250')).toBe('(150)');
    expect(normalizeAmountInput('-75')).toBe('(75)');
    expect(normalizeAmountInput('(1,250)')).toBe('(1,250)');
    expect(normalizeAmountInput('1250.5')).toBe('1,250.50');
    expect(normalizeAmountInput('Nil')).toBe('Nil');
    expect(normalizeAmountInput('—')).toBe('—');
    expect(normalizeAmountInput('')).toBe('');
  });
});
