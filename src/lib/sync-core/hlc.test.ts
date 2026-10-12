import { describe, expect, it } from 'vitest';
import {
  createHLC,
  formatHLC,
  parseHLC,
  compareHLC,
  tickHLC,
  receiveHLC,
  compareHLCString,
} from './hlc';

describe('Hybrid Logical Clock (HLC)', () => {
  it('formats and parses HLC round-trip', () => {
    const clock = createHLC('dev-1', 1728600000000, 42);
    const formatted = formatHLC(clock);
    const parsed = parseHLC(formatted);

    expect(parsed).toEqual(clock);
    expect(parsed.nodeId).toBe('dev-1');
    expect(parsed.millis).toBe(1728600000000);
    expect(parsed.counter).toBe(42);
  });

  it('rejects malformed HLC strings safely', () => {
    expect(() => parseHLC('garbage')).toThrow(/Malformed HLC/);
    expect(() => parseHLC('123:abc')).toThrow(/Malformed HLC/);
    expect(() => parseHLC('invalid:0001:dev-1')).toThrow(/Malformed HLC/);
    expect(() => parseHLC('018e:invalid:dev-1')).toThrow(/Malformed HLC/);
    expect(() => parseHLC('018e:0001:')).toThrow(/Malformed HLC/);
    expect(() => parseHLC(null as unknown as string)).toThrow(/Malformed HLC/);
  });

  it('handles nodeIds with colons, UUIDs, and punctuation', () => {
    const clock = createHLC('device:iphone-14:sub-node', 5000, 1);
    const formatted = formatHLC(clock);
    const parsed = parseHLC(formatted);
    expect(parsed.nodeId).toBe('device:iphone-14:sub-node');
    expect(parsed.millis).toBe(5000);
    expect(parsed.counter).toBe(1);
  });

  it('compares HLC instances with strict total ordering', () => {
    const base = createHLC('dev-b', 1000, 5);

    // Millis difference dominates
    const olderMillis = createHLC('dev-z', 999, 999);
    const newerMillis = createHLC('dev-a', 1001, 0);
    expect(compareHLC(base, olderMillis)).toBe(1);
    expect(compareHLC(olderMillis, base)).toBe(-1);
    expect(compareHLC(base, newerMillis)).toBe(-1);
    expect(compareHLC(newerMillis, base)).toBe(1);

    // Same millis, counter dominates
    const lowerCounter = createHLC('dev-z', 1000, 4);
    const higherCounter = createHLC('dev-a', 1000, 6);
    expect(compareHLC(base, lowerCounter)).toBe(1);
    expect(compareHLC(lowerCounter, base)).toBe(-1);
    expect(compareHLC(base, higherCounter)).toBe(-1);
    expect(compareHLC(higherCounter, base)).toBe(1);

    // Same millis and counter: nodeId tie-breaks deterministically
    const devA = createHLC('dev-a', 1000, 5);
    const devC = createHLC('dev-c', 1000, 5);
    expect(compareHLC(base, devA)).toBe(1); // 'dev-b' > 'dev-a'
    expect(compareHLC(base, devC)).toBe(-1); // 'dev-b' < 'dev-c'

    // Identical
    const identical = createHLC('dev-b', 1000, 5);
    expect(compareHLC(base, identical)).toBe(0);
  });

  it('preserves lexicographical ordering between formatted strings and compareHLC', () => {
    // Crucial property for fast indexing in SQLite/LevelDB/IndexedDB!
    const clocks = [
      createHLC('dev-a', 1000, 0),
      createHLC('dev-b', 1000, 0),
      createHLC('dev-a', 1000, 1),
      createHLC('dev-a', 1001, 0),
      createHLC('dev-z', 1000000, 5),
    ];

    for (let i = 0; i < clocks.length; i++) {
      for (let j = 0; j < clocks.length; j++) {
        const orderStruct = compareHLC(clocks[i], clocks[j]);
        const strA = formatHLC(clocks[i]);
        const strB = formatHLC(clocks[j]);
        const orderStr = compareHLCString(strA, strB);

        expect(orderStr).toBe(orderStruct);
        if (orderStruct < 0) {
          expect(strA < strB).toBe(true);
        } else if (orderStruct > 0) {
          expect(strA > strB).toBe(true);
        } else {
          expect(strA === strB).toBe(true);
        }
      }
    }
  });

  it('ticks forward when physical wall clock advances', () => {
    const initial = createHLC('dev-1', 1000, 10);
    const ticked = tickHLC(initial, 1500);

    expect(ticked.millis).toBe(1500);
    expect(ticked.counter).toBe(0);
    expect(ticked.nodeId).toBe('dev-1');
  });

  it('ticks counter monotonically when physical time is identical (rapid burst edits)', () => {
    let clock = createHLC('dev-1', 1000, 0);
    for (let i = 1; i <= 5; i++) {
      clock = tickHLC(clock, 1000);
      expect(clock.millis).toBe(1000);
      expect(clock.counter).toBe(i);
    }
  });

  it('ticks counter monotonically when physical clock drifts backwards (reverse clock skew)', () => {
    // Phone was at 2000ms, then NTP / user adjusted clock back to 1000ms (-1000ms skew)
    const initial = createHLC('dev-1', 2000, 3);
    const ticked = tickHLC(initial, 1000);

    expect(ticked.millis).toBe(2000); // Keeps highest seen timestamp!
    expect(ticked.counter).toBe(4); // Increments counter
    expect(compareHLC(ticked, initial)).toBe(1); // Guaranteed strictly greater
  });

  it('receives remote clock ahead of local clock and advances causality', () => {
    const local = createHLC('dev-local', 1000, 0);
    const remote = createHLC('dev-remote', 2000, 5);

    // Wall clock is at 1200ms
    const updated = receiveHLC(local, remote, 1200);

    // Must advance past both local and remote
    expect(updated.millis).toBe(2000);
    expect(updated.counter).toBe(6); // Remote counter incremented
    expect(updated.nodeId).toBe('dev-local');
    expect(compareHLC(updated, remote)).toBe(1);
    expect(compareHLC(updated, local)).toBe(1);
  });

  it('receives remote clock behind local clock and maintains local progression', () => {
    const local = createHLC('dev-local', 3000, 2);
    const remote = createHLC('dev-remote', 1000, 10);

    const updated = receiveHLC(local, remote, 2500);

    expect(updated.millis).toBe(3000);
    expect(updated.counter).toBe(3); // Increments local counter
    expect(compareHLC(updated, local)).toBe(1);
  });

  it('receives remote clock with matching millis and resolves counter collision', () => {
    const local = createHLC('dev-local', 5000, 7);
    const remote = createHLC('dev-remote', 5000, 12);

    const updated = receiveHLC(local, remote, 5000);

    expect(updated.millis).toBe(5000);
    expect(updated.counter).toBe(13); // max(7, 12) + 1
    expect(compareHLC(updated, remote)).toBe(1);
    expect(compareHLC(updated, local)).toBe(1);
  });

  it('clamps remote clock if it exceeds max allowed forward skew limit', () => {
    const local = createHLC('dev-local', 1000, 0);
    // Remote is 48 hours in future (> 24 hour max drift)
    const futureRemote = createHLC('dev-remote', 1000 + 48 * 3600 * 1000, 0);

    // Expect clamp or error
    expect(() => receiveHLC(local, futureRemote, 1000, 24 * 3600 * 1000)).toThrow(
      /Exceeds maximum allowable clock drift/,
    );
  });
});
