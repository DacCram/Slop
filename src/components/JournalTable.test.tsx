// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { JournalTable } from './JournalTable';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('JournalTable Component (Journal entry renderer)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    setRepository(createMemoryRepository());
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  function renderTable(text: string) {
    act(() => {
      root.render(createElement(JournalTable, { text }));
    });
  }

  it('renders a balanced journal entry with Debit and Credit ledger rows and balance check', () => {
    const raw = 'Dr Purchases £1,000, Dr VAT £200 | Cr Trade Payables £1,200';
    renderTable(raw);

    const content = container.textContent || '';
    expect(content).toContain('General Journal');
    expect(content).toContain('Purchases');
    expect(content).toContain('VAT');
    expect(content).toContain('Trade Payables');
    expect(content).toContain('£1,000');
    expect(content).toContain('£200');
    expect(content).toContain('£1,200');
    expect(content).toContain('Balanced entry');
  });

  it('renders an unbalanced journal entry with alert status and calculated difference', () => {
    const raw = 'Dr Trade Payables £240 | Cr Purchases (or Purchase Returns) £200, Cr VAT £20';
    renderTable(raw);

    const content = container.textContent || '';
    expect(content).toContain('Trade Payables');
    expect(content).toContain('Purchases (or Purchase Returns)');
    expect(content).toContain('Unbalanced');
    expect(content).toContain('Dr £240 ≠ Cr £220');
  });

  it('renders entries without monetary amounts safely', () => {
    const raw = 'Dr Wages expense | Cr Bank';
    renderTable(raw);

    const content = container.textContent || '';
    expect(content).toContain('Wages expense');
    expect(content).toContain('Bank');
    expect(content).toContain('General Journal');
  });

  it('toggles to raw text view and back when "Show raw" is clicked', () => {
    const raw = 'Dr Purchases £1,000, Dr VAT £200 | Cr Trade Payables £1,200';
    renderTable(raw);

    const toggleBtn = container.querySelector('button[data-testid="toggle-raw-view"]') as HTMLButtonElement;
    expect(toggleBtn).not.toBeNull();
    expect(toggleBtn.textContent?.toLowerCase()).toContain('raw');

    act(() => {
      toggleBtn.click();
    });

    expect(container.textContent).toContain(raw);
    expect(toggleBtn.textContent).toContain('Ledger');

    // Toggle back
    act(() => {
      toggleBtn.click();
    });
    expect(container.textContent).toContain('General Journal');
  });

  it('falls back to raw text if input does not parse as journal entry', () => {
    const notJournal = 'This is just regular accounting prose about depreciation.';
    renderTable(notJournal);

    expect(container.textContent).toContain(notJournal);
    expect(container.textContent).not.toContain('General Journal');
  });
});
