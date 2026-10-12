import { describe, it, expect } from 'vitest';
import { parseImportAsync } from './workerClient';
import { parseImport } from './index';
import { verifyRoundTrip } from './roundtrip';

describe('Web Worker Parser Client (workerClient.ts)', () => {
  it('parses input asynchronously with exact parity to synchronous parseImport', async () => {
    const raw = 'What is IAS 2?,"Inventories valued at lower of cost and NRV"\nWho sets IFRS?,"IASB"\n';
    const { result, roundTrip } = await parseImportAsync(raw, {}, true);

    const syncResult = parseImport(raw);
    const syncRoundTrip = verifyRoundTrip(raw, syncResult);

    expect(result.cards).toHaveLength(2);
    expect(result.cards[0].question).toBe(syncResult.cards[0].question);
    expect(result.cards[0].answer).toBe(syncResult.cards[0].answer);
    expect(result.reconciliation.isBalanced).toBe(true);
    expect(roundTrip?.isLossless).toBe(syncRoundTrip.isLossless);
  });

  it('handles adversarial CSV input with quotes and multiline answers asynchronously', async () => {
    const raw =
      'Question,Answer\n' +
      '"Dr Purchases £1,000, Dr VAT £200","Cr Trade Payables £1,200"\n' +
      '"Multi-line\nQuestion","Line 1\nLine 2"\n';

    const { result } = await parseImportAsync(raw);
    expect(result.cards).toHaveLength(2);
    expect(result.cards[0].question).toBe('Dr Purchases £1,000, Dr VAT £200');
    expect(result.cards[1].answer).toBe('Line 1\nLine 2');
    expect(result.reconciliation.isBalanced).toBe(true);
  });
});
