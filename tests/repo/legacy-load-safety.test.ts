// @vitest-environment jsdom
/**
 * Redteam A3-1 (P0): an unreadable stored payload must be quarantined and never silently overwritten
 * with the demo deck. Written RED first (see commit history).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QUARANTINE_PREFIX, STORAGE_KEY, loadDataResult } from '../../src/lib/storage';
import { createLegacyRepository } from '../../src/lib/repo/legacyRepository';
import { makeData, makeDeck } from '../helpers/fixtures';

const quarantined = () =>
  Object.keys(localStorage)
    .filter((k) => k.startsWith(QUARANTINE_PREFIX))
    .map((k) => localStorage.getItem(k));

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const CORRUPT = ['{"decks":[{"id":"precious","cards":[{"front":"Q","back":"£1,200"', '[]', 'null', '42', '{}', '{"decks":"nope"}', '<<<not json>>>'];

describe('loadDataResult', () => {
  it.each(CORRUPT)('quarantines an unreadable payload byte-for-byte: %s', (raw) => {
    localStorage.setItem(STORAGE_KEY, raw);
    const r = loadDataResult(1234);
    expect(r.outcome).toBe('recovered');
    expect(r.quarantineKey).toBe(QUARANTINE_PREFIX + '1234');
    expect(localStorage.getItem(r.quarantineKey!)).toBe(raw);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(raw); // main key untouched by loading
    expect(r.data.decks.length).toBeGreaterThanOrEqual(0);
  });

  it('does not create duplicate quarantine copies of the same payload on repeated loads', () => {
    localStorage.setItem(STORAGE_KEY, '{broken');
    loadDataResult(1);
    loadDataResult(2);
    loadDataResult(3);
    expect(quarantined()).toEqual(['{broken']);
  });

  it('reports "failed" and writes nothing when the payload cannot be quarantined', () => {
    localStorage.setItem(STORAGE_KEY, '{broken');
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.startsWith(QUARANTINE_PREFIX)) throw new DOMException('full', 'QuotaExceededError');
      return real.call(this, k, v);
    });
    expect(loadDataResult().outcome).toBe('failed');
    expect(localStorage.getItem(STORAGE_KEY)).toBe('{broken');
  });

  it('reports "failed" when storage itself is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(loadDataResult().outcome).toBe('failed');
  });

  it('missing, empty and valid payloads are never quarantined', () => {
    expect(loadDataResult().outcome).toBe('fresh');
    localStorage.setItem(STORAGE_KEY, '');
    expect(loadDataResult().outcome).toBe('fresh');
    localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData({ decks: [makeDeck({ id: 'a' })] })));
    expect(loadDataResult().outcome).toBe('ok');
    expect(quarantined()).toEqual([]);
  });
});

describe('legacy repository with an unreadable payload', () => {
  it('does not overwrite the stored payload merely by running (no initial persist)', async () => {
    localStorage.setItem(STORAGE_KEY, '{broken');
    const repo = createLegacyRepository();
    repo.getData();
    vi.advanceTimersByTime(1000);
    await repo.flush();
    expect(localStorage.getItem(STORAGE_KEY)).toBe('{broken');
    expect(repo.getStatus()).toMatchObject({ load: 'recovered', readOnly: false });
    expect(repo.getStatus().quarantineKey).toBeDefined();
    repo.dispose();
  });

  it('after the user makes a change the new data is saved and the quarantined copy stays', async () => {
    localStorage.setItem(STORAGE_KEY, '{broken');
    const repo = createLegacyRepository();
    const d = repo.getData();
    expect(repo.commit({ ...d, decks: [makeDeck({ id: 'mine' })] })).toBe(true);
    await repo.flush();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).decks[0].id).toBe('mine');
    expect(quarantined()).toEqual(['{broken']);
    repo.dispose();
  });

  it('a failed load is read-only: commits are refused and nothing is ever written', async () => {
    localStorage.setItem(STORAGE_KEY, '{broken');
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.startsWith(QUARANTINE_PREFIX)) throw new DOMException('full', 'QuotaExceededError');
      return real.call(this, k, v);
    });
    const repo = createLegacyRepository();
    const d = repo.getData();
    expect(repo.getStatus()).toMatchObject({ load: 'failed', readOnly: true, readOnlyReason: 'load-failed' });
    expect(repo.commit({ ...d, decks: [] })).toBe(false);
    vi.advanceTimersByTime(1000);
    await repo.flush();
    expect(localStorage.getItem(STORAGE_KEY)).toBe('{broken');
    repo.dispose();
  });
});
