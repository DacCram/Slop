import type {
  AccountingShapeItem,
  FinancialLineRow,
  TAccountRow,
} from '../data/types';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function round2(n: number): number {
  const rounded = Math.round(n * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Parses an accounting amount string into a signed number.
 * Supports currency symbols (£, $, €), commas, spaces, leading +/-, and
 * accounting negative parentheses such as `(1,250)` or `£(1,250.50)`.
 */
export function parseAccountingAmount(raw: string): number {
  if (typeof raw !== 'string') return 0;
  const trimmed = raw.trim();
  if (!trimmed) return 0;

  let isNegative = false;
  let cleaned = trimmed;

  // Detect accounting parentheses anywhere wrapping the value, e.g. "(1,250)", "£(1,250)", "(£1,250)"
  const hasParenNegative = /\([^)]*\d[^)]*\)/.test(cleaned);
  if (hasParenNegative) {
    isNegative = true;
  }

  cleaned = cleaned.replace(/[£$€,\s()]/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '+' || cleaned === '—' || cleaned === '–') {
    return 0;
  }

  if (cleaned.startsWith('-')) {
    isNegative = true;
    cleaned = cleaned.slice(1);
  } else if (cleaned.startsWith('+')) {
    cleaned = cleaned.slice(1);
  }

  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return 0;

  const signed = isNegative ? -Math.abs(parsed) : parsed;
  return round2(signed);
}

/**
 * Formats a numeric accounting value with thousands commas and parentheses
 * for negative numbers (e.g. `-1250` -> `'(1,250)'`).
 */
export function formatAccountingAmount(val: number): string {
  if (!Number.isFinite(val)) return '0';
  const normalized = round2(val);
  if (normalized === 0) return '0';

  const absVal = Math.abs(normalized);
  const hasDecimals = Math.abs(absVal - Math.round(absVal)) > 1e-6;
  const formattedAbs = absVal.toLocaleString('en-GB', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  });

  return normalized < 0 ? `(${formattedAbs})` : formattedAbs;
}

export interface TAccountTotals {
  debitTotal: number;
  creditTotal: number;
  balancedTotal: number;
  balanceSide: 'debit' | 'credit' | 'balanced';
  balanceAmount: number;
}

/**
 * Computes debit total, credit total, balanced total, and net balance side/amount
 * for a T-Account item.
 */
export function computeTAccountTotals(item: AccountingShapeItem): TAccountTotals {
  const debitTotal = round2(
    (item.debitRows ?? []).reduce((sum, row) => sum + parseAccountingAmount(row.amount), 0),
  );
  const creditTotal = round2(
    (item.creditRows ?? []).reduce((sum, row) => sum + parseAccountingAmount(row.amount), 0),
  );

  const diff = round2(debitTotal - creditTotal);
  if (Math.abs(diff) <= 1e-6) {
    return {
      debitTotal,
      creditTotal,
      balancedTotal: debitTotal,
      balanceSide: 'balanced',
      balanceAmount: 0,
    };
  }

  if (diff > 0) {
    return {
      debitTotal,
      creditTotal,
      balancedTotal: debitTotal,
      balanceSide: 'debit',
      balanceAmount: diff,
    };
  }

  return {
    debitTotal,
    creditTotal,
    balancedTotal: creditTotal,
    balanceSide: 'credit',
    balanceAmount: round2(Math.abs(diff)),
  };
}

/**
 * Computes auto-calculated subtotal and total row values for SPL and SOFP statements.
 * Preserves user-entered values when `autoComputeTotals` is explicitly false.
 */
export function computeStatementRows(
  item: AccountingShapeItem,
): FinancialLineRow[] {
  const rows = item.statementRows ?? [];
  const auto = item.autoComputeTotals ?? true;
  if (!auto) {
    return rows.map((r) => ({ ...r }));
  }

  if (item.kind === 'sofp') {
    let sectionRunning = 0;
    let grandRunning = 0;
    return rows.map((row) => {
      if (row.isHeader) {
        return { ...row };
      }
      if (row.isSubtotal) {
        const val = round2(sectionRunning);
        grandRunning = round2(grandRunning + val);
        sectionRunning = 0;
        return { ...row, amount: formatAccountingAmount(val) };
      }
      if (row.isTotal) {
        const val = round2(grandRunning + sectionRunning);
        grandRunning = 0;
        sectionRunning = 0;
        return { ...row, amount: formatAccountingAmount(val) };
      }
      sectionRunning = round2(sectionRunning + parseAccountingAmount(row.amount));
      return { ...row };
    });
  }

  // SPL: cumulative running profit across revenue, expenses (bracketed/negative), and subtotals
  let running = 0;
  return rows.map((row) => {
    if (row.isHeader) {
      return { ...row };
    }
    if (row.isSubtotal || row.isTotal) {
      return { ...row, amount: formatAccountingAmount(round2(running)) };
    }
    running = round2(running + parseAccountingAmount(row.amount));
    return { ...row };
  });
}

export function makeEmptyTAccountRow(): TAccountRow {
  return {
    id: makeId('trow'),
    date: '',
    details: '',
    amount: '',
  };
}

/**
 * Creates a new editable vector T-Account shape with 3 starter debit & credit rows.
 */
export function createTAccountShape(
  x: number,
  y: number,
  opts?: { title?: string; titleInputMode?: 'keyboard' | 'stylus-blank' },
): AccountingShapeItem {
  return {
    id: makeId('tacc'),
    kind: 't-account',
    x,
    y,
    width: 520,
    title: opts?.title ?? '',
    showTitle: true,
    titleInputMode: opts?.titleInputMode ?? 'keyboard',
    currencySymbol: '£',
    showDateCol: true,
    showDetailsCol: true,
    showAmountCol: true,
    debitRows: [makeEmptyTAccountRow(), makeEmptyTAccountRow(), makeEmptyTAccountRow()],
    creditRows: [makeEmptyTAccountRow(), makeEmptyTAccountRow(), makeEmptyTAccountRow()],
    showTotals: true,
    showBalanceLines: true,
    balanceLabel: 'Balance c/d',
  };
}

/**
 * Creates a Statement of Profit or Loss (SPL) accounting template shape.
 */
export function createSplShape(x: number, y: number): AccountingShapeItem {
  const statementRows: FinancialLineRow[] = [
    { id: makeId('spl'), label: 'Revenue', amount: '' },
    { id: makeId('spl'), label: 'Cost of sales', amount: '' },
    { id: makeId('spl'), label: 'Gross profit', amount: '0', isSubtotal: true },
    { id: makeId('spl'), label: 'Operating expenses', amount: '' },
    { id: makeId('spl'), label: 'Operating profit', amount: '0', isSubtotal: true },
    { id: makeId('spl'), label: 'Finance costs', amount: '' },
    { id: makeId('spl'), label: 'Profit before tax', amount: '0', isSubtotal: true },
    { id: makeId('spl'), label: 'Tax', amount: '' },
    { id: makeId('spl'), label: 'Profit for the year', amount: '0', isTotal: true },
  ];

  return {
    id: makeId('spl_tbl'),
    kind: 'spl',
    x,
    y,
    width: 520,
    title: 'Statement of Profit or Loss',
    showTitle: true,
    currencySymbol: '£',
    statementRows,
    autoComputeTotals: true,
  };
}

/**
 * Creates a Statement of Financial Position (SOFP) accounting template shape.
 */
export function createSofpShape(x: number, y: number): AccountingShapeItem {
  const statementRows: FinancialLineRow[] = [
    { id: makeId('sofp'), label: 'Non-current assets', amount: '', isHeader: true },
    { id: makeId('sofp'), label: 'Property, plant & equipment', amount: '', indent: true },
    { id: makeId('sofp'), label: 'Total non-current assets', amount: '0', isSubtotal: true },
    { id: makeId('sofp'), label: 'Current assets', amount: '', isHeader: true },
    { id: makeId('sofp'), label: 'Cash & receivables', amount: '', indent: true },
    { id: makeId('sofp'), label: 'Total current assets', amount: '0', isSubtotal: true },
    { id: makeId('sofp'), label: 'Total assets', amount: '0', isTotal: true },
    { id: makeId('sofp'), label: 'Equity', amount: '', isHeader: true },
    { id: makeId('sofp'), label: 'Share capital & reserves', amount: '', indent: true },
    { id: makeId('sofp'), label: 'Total equity', amount: '0', isSubtotal: true },
    { id: makeId('sofp'), label: 'Non-current liabilities', amount: '', isHeader: true },
    { id: makeId('sofp'), label: 'Long-term borrowings', amount: '', indent: true },
    { id: makeId('sofp'), label: 'Total non-current liabilities', amount: '0', isSubtotal: true },
    { id: makeId('sofp'), label: 'Current liabilities', amount: '', isHeader: true },
    { id: makeId('sofp'), label: 'Trade & other payables', amount: '', indent: true },
    { id: makeId('sofp'), label: 'Total current liabilities', amount: '0', isSubtotal: true },
    { id: makeId('sofp'), label: 'Total equity and liabilities', amount: '0', isTotal: true },
  ];

  return {
    id: makeId('sofp_tbl'),
    kind: 'sofp',
    x,
    y,
    width: 520,
    title: 'Statement of Financial Position',
    showTitle: true,
    currencySymbol: '£',
    statementRows,
    autoComputeTotals: true,
  };
}
