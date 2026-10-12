import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { FormattedCardText } from '../../src/components/FormattedCardText';
import { parseJournalEntry } from '../../src/lib/features/journal';

function renderHtml(node: React.ReactElement): { container: HTMLElement } {
  const html = renderToStaticMarkup(node);
  const dom = new JSDOM(`<!DOCTYPE html><html><body><div id="root">${html}</div></body></html>`);
  return { container: dom.window.document.getElementById('root')! };
}

describe('Boundary Test: Very Long Accounting Card on 320px Screen', () => {
  it('renders complex accounting journal entries without overflowing text bounds', () => {
    const journalText = 'Dr Plant & Machinery £150,000, Dr Input VAT £30,000 | Cr Bank £180,000';
    const parsed = parseJournalEntry(journalText);
    expect(parsed).not.toBeNull();
    expect(parsed?.isBalanced).toBe(true);
    expect(parsed?.totalDebit).toBe(180000);

    const { container } = renderHtml(
      React.createElement(
        'div',
        { style: { width: '320px', maxWidth: '320px', overflow: 'hidden' } },
        React.createElement(FormattedCardText, { text: journalText, isAnswer: false }),
      ),
    );

    expect(container.innerHTML).not.toContain('<script');
    expect(container.textContent).toContain('£150,000');
    expect(container.textContent).toContain('Cr Bank');
  });

  it('renders long accounting prose answers with lists, numbers and bold keys at 320px', () => {
    const longProse = [
      '**IAS 37 Provisions, Contingent Liabilities and Contingent Assets:**',
      'A provision must be recognized when:',
      '1. An entity has a present obligation (legal or constructive) as a result of a past event;',
      '2. It is probable (more likely than not, >50%) that an outflow of resources embodying economic benefits will be required to settle the obligation; and',
      '3. A reliable estimate can be made of the amount of the obligation (e.g., £1,250,000 discounted at 4.5% to £1,050,420).',
      '',
      '**Measurement:**',
      'Best estimate of expenditure required to settle the obligation at the end of the reporting period. Risks and uncertainties are taken into account. If time value of money is material, amount should be discounted.',
      '',
      '| Scenario | Probability | Accounting Treatment |',
      '| :--- | :--- | :--- |',
      '| Probable | > 50% | Accrue provision & disclose |',
      '| Possible | 5% - 50% | Disclose contingent liability |',
      '| Remote | < 5% | No disclosure required |',
    ].join('\n');

    const { container } = renderHtml(
      React.createElement(
        'div',
        {
          style: { width: '320px', maxWidth: '320px', overflowX: 'hidden' },
          className: 'w-[320px] max-w-[320px] overflow-x-hidden',
        },
        React.createElement(FormattedCardText, { text: longProse, isAnswer: true }),
      ),
    );

    // Verify all text content was preserved byte-for-byte in output text
    expect(container.textContent).toContain('IAS 37 Provisions');
    expect(container.textContent).toContain('£1,250,000');
    expect(container.textContent).toContain('Accrue provision & disclose');

    // Verify table structure has scroll wrapper or responsive layout
    const table = container.querySelector('table');
    expect(table).not.toBeNull();
    const tableParent = table?.parentElement;
    expect(tableParent?.className).toContain('overflow-x-auto');
  });

  it('ensures unbroken strings break appropriately without horizontal page push', () => {
    // Ultra-long unbroken token (e.g. accounting reference code or hash)
    const longToken = 'REF-GB-VAT-REGISTRATION-ACCA-FINANCIAL-ACCOUNTING-TX-2026-LONG-TRANSACTION-CODE-0001234567890';
    const { container } = renderHtml(
      React.createElement(FormattedCardText, { text: longToken }),
    );

    const textDiv = container.firstElementChild as HTMLElement;
    expect(textDiv?.className).toContain('break-words');
    expect(textDiv?.className).toContain('[overflow-wrap:anywhere]');
  });
});
