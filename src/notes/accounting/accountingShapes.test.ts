import { describe, expect, it } from 'vitest';
import {
  computeStatementRows,
  computeTAccountTotals,
  createSofpShape,
  createSplShape,
  createTAccountShape,
  formatAccountingAmount,
  parseAccountingAmount,
} from './accountingShapes';

describe('parseAccountingAmount & formatAccountingAmount', () => {
  it('parses currency symbols, commas, spaces, and accounting parentheses', () => {
    expect(parseAccountingAmount('£1,250')).toBe(1250);
    expect(parseAccountingAmount(' £ 24,500.75 ')).toBe(24500.75);
    expect(parseAccountingAmount('(1,250)')).toBe(-1250);
    expect(parseAccountingAmount('£(3,400.50)')).toBe(-3400.5);
    expect(parseAccountingAmount('(£ 850)')).toBe(-850);
    expect(parseAccountingAmount('-420.25')).toBe(-420.25);
    expect(parseAccountingAmount('')).toBe(0);
    expect(parseAccountingAmount('  -  ')).toBe(0);
  });

  it('formats positive and negative numbers cleanly with commas and brackets', () => {
    expect(formatAccountingAmount(0)).toBe('0');
    expect(formatAccountingAmount(-0)).toBe('0');
    expect(formatAccountingAmount(1250)).toBe('1,250');
    expect(formatAccountingAmount(1250.5)).toBe('1,250.50');
    expect(formatAccountingAmount(-1250)).toBe('(1,250)');
    expect(formatAccountingAmount(-1250.5)).toBe('(1,250.50)');
  });
});

describe('T-Account creation & balancing', () => {
  it('creates a T-account with blank defaults (except Dr/Cr/Date/Details) and 3 starter rows per side', () => {
    const tacc = createTAccountShape(100, 200);
    expect(tacc.kind).toBe('t-account');
    expect(tacc.x).toBe(100);
    expect(tacc.y).toBe(200);
    expect(tacc.width).toBe(520);
    expect(tacc.title).toBe('');
    expect(tacc.showTitle).toBe(true);
    expect(tacc.titleInputMode).toBe('keyboard');
    expect(tacc.currencySymbol).toBe('£');
    expect(tacc.showDateCol).toBe(true);
    expect(tacc.showDetailsCol).toBe(true);
    expect(tacc.showAmountCol).toBe(true);
    expect(tacc.showTotals).toBe(true);
    expect(tacc.showBalanceLines).toBe(true);
    expect(tacc.debitRows).toHaveLength(3);
    expect(tacc.creditRows).toHaveLength(3);
  });

  it('supports stylus-blank title mode option', () => {
    const tacc = createTAccountShape(48, 56, {
      title: 'Trade Receivables',
      titleInputMode: 'stylus-blank',
    });
    expect(tacc.title).toBe('Trade Receivables');
    expect(tacc.titleInputMode).toBe('stylus-blank');
  });

  it('computes debit, credit, balanced totals and net balance side accurately', () => {
    const debitHeavy = createTAccountShape(0, 0);
    debitHeavy.debitRows![0].amount = '£5,000';
    debitHeavy.debitRows![1].amount = '1,250';
    debitHeavy.creditRows![0].amount = '2,000';
    expect(computeTAccountTotals(debitHeavy)).toEqual({
      debitTotal: 6250,
      creditTotal: 2000,
      balancedTotal: 6250,
      balanceSide: 'debit',
      balanceAmount: 4250,
    });

    const creditHeavy = createTAccountShape(0, 0);
    creditHeavy.debitRows![0].amount = '800';
    creditHeavy.creditRows![0].amount = '3,200';
    expect(computeTAccountTotals(creditHeavy)).toEqual({
      debitTotal: 800,
      creditTotal: 3200,
      balancedTotal: 3200,
      balanceSide: 'credit',
      balanceAmount: 2400,
    });

    const balanced = createTAccountShape(0, 0);
    balanced.debitRows![0].amount = '1,500';
    balanced.creditRows![0].amount = '1,500';
    expect(computeTAccountTotals(balanced)).toEqual({
      debitTotal: 1500,
      creditTotal: 1500,
      balancedTotal: 1500,
      balanceSide: 'balanced',
      balanceAmount: 0,
    });
  });
});

describe('SPL & SOFP creation & auto-computation', () => {
  it('creates SPL with exact IFRS/UK rows and auto-computes subtotals', () => {
    const spl = createSplShape(120, 140);
    expect(spl.kind).toBe('spl');
    const labels = spl.statementRows!.map((r) => r.label);
    expect(labels).toEqual([
      'Revenue',
      'Cost of sales',
      'Gross profit',
      'Operating expenses',
      'Operating profit',
      'Finance costs',
      'Profit before tax',
      'Tax',
      'Profit for the year',
    ]);
    expect(spl.statementRows![2].isSubtotal).toBe(true);
    expect(spl.statementRows![4].isSubtotal).toBe(true);
    expect(spl.statementRows![6].isSubtotal).toBe(true);
    expect(spl.statementRows![8].isTotal).toBe(true);

    spl.statementRows![0].amount = '£100,000';
    spl.statementRows![1].amount = '(40,000)';
    spl.statementRows![3].amount = '(18,000)';
    spl.statementRows![5].amount = '(2,000)';
    spl.statementRows![7].amount = '(8,000)';

    const computed = computeStatementRows(spl);
    expect(computed[2].amount).toBe('60,000'); // Gross profit
    expect(computed[4].amount).toBe('42,000'); // Operating profit
    expect(computed[6].amount).toBe('40,000'); // Profit before tax
    expect(computed[8].amount).toBe('32,000'); // Profit for the year
  });

  it('creates SOFP with exact sections and auto-computes section subtotals and totals', () => {
    const sofp = createSofpShape(160, 180);
    expect(sofp.kind).toBe('sofp');
    const rows = sofp.statementRows!;
    const headers = rows.filter((r) => r.isHeader).map((r) => r.label);
    expect(headers).toEqual([
      'Non-current assets',
      'Current assets',
      'Equity',
      'Non-current liabilities',
      'Current liabilities',
    ]);
    const totals = rows.filter((r) => r.isTotal).map((r) => r.label);
    expect(totals).toEqual(['Total assets', 'Total equity and liabilities']);

    // Populate values so Total assets === Total equity and liabilities = 150,000
    rows[1].amount = '100,000'; // PPE
    rows[4].amount = '50,000'; // Cash & receivables
    rows[8].amount = '90,000'; // Equity
    rows[11].amount = '40,000'; // NCL
    rows[14].amount = '20,000'; // CL

    const computed = computeStatementRows(sofp);
    expect(computed[2].amount).toBe('100,000');
    expect(computed[5].amount).toBe('50,000');
    expect(computed[6].amount).toBe('150,000'); // Total assets
    expect(computed[9].amount).toBe('90,000');
    expect(computed[12].amount).toBe('40,000');
    expect(computed[15].amount).toBe('20,000');
    expect(computed[16].amount).toBe('150,000'); // Total equity & liabilities
  });
});
