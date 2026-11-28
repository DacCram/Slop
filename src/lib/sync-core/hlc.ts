import type { HLC, HLCString } from './types';

const HEX_MILLIS_LEN = 12;
const HEX_COUNTER_LEN = 4;
const DEFAULT_MAX_DRIFT_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Creates an in-memory HLC object.
 */
export function createHLC(nodeId: string, millis?: number, counter: number = 0): HLC {
  return {
    millis: millis ?? Date.now(),
    counter,
    nodeId,
  };
}

/**
 * Formats an HLC into a fixed-width, lexicographically sortable string.
 * Format: `<millis_hex_12>:<counter_hex_4>:<nodeId>`
 */
export function formatHLC(clock: HLC): HLCString {
  const m = clock.millis.toString(16).padStart(HEX_MILLIS_LEN, '0');
  const c = clock.counter.toString(16).padStart(HEX_COUNTER_LEN, '0');
  return `${m}:${c}:${clock.nodeId}`;
}

/**
 * Parses a serialized HLC string back into an HLC object.
 */
export function parseHLC(raw: string): HLC {
  if (typeof raw !== 'string') {
    throw new Error(`Malformed HLC: input must be a string, got ${typeof raw}`);
  }

  const parts = raw.split(':');
  if (parts.length < 3) {
    throw new Error(`Malformed HLC: expected 3 colon-separated parts in '${raw}'`);
  }

  const millisHex = parts[0];
  const counterHex = parts[1];
  const nodeId = parts.slice(2).join(':'); // Support nodeIds containing colons safely

  if (
    !/^[0-9a-fA-F]+$/.test(millisHex) ||
    !/^[0-9a-fA-F]+$/.test(counterHex) ||
    nodeId.length === 0
  ) {
    throw new Error(`Malformed HLC: invalid hex or empty nodeId in '${raw}'`);
  }

  const millis = parseInt(millisHex, 16);
  const counter = parseInt(counterHex, 16);

  if (Number.isNaN(millis) || Number.isNaN(counter)) {
    throw new Error(`Malformed HLC: failed to parse hex values in '${raw}'`);
  }

  return { millis, counter, nodeId };
}

/**
 * Strict total ordering comparator between two HLC instances:
 * Returns -1 if a < b, 1 if a > b, 0 if a === b.
 */
export function compareHLC(a: HLC, b: HLC): -1 | 0 | 1 {
  if (a.millis < b.millis) return -1;
  if (a.millis > b.millis) return 1;

  if (a.counter < b.counter) return -1;
  if (a.counter > b.counter) return 1;

  if (a.nodeId < b.nodeId) return -1;
  if (a.nodeId > b.nodeId) return 1;

  return 0;
}

/**
 * Compares two serialized HLC strings directly.
 * Because formatHLC pads with fixed-width hex, lexicographical comparison
 * matches compareHLC.
 */
export function compareHLCString(a: HLCString, b: HLCString): -1 | 0 | 1 {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Increments local clock when a local event (edit, review, deletion) occurs.
 * If physical wall clock has advanced, updates millis and resets counter to 0.
 * If physical wall clock is behind or equal (e.g. reverse clock drift),
 * preserves highest observed millis and increments monotonic counter.
 */
export function tickHLC(local: HLC, wallTime: number = Date.now()): HLC {
  if (wallTime > local.millis) {
    return {
      millis: wallTime,
      counter: 0,
      nodeId: local.nodeId,
    };
  }

  return normalizeCounter({
    millis: local.millis,
    counter: local.counter + 1,
    nodeId: local.nodeId,
  });
}

/** Largest counter that still fits the fixed-width 4-hex-digit encoding. */
const MAX_COUNTER = 0xffff;

/**
 * Keeps the counter inside its fixed-width encoding. If it would overflow, the
 * clock borrows one millisecond instead, so string ordering stays correct.
 */
function normalizeCounter(clock: HLC): HLC {
  if (clock.counter <= MAX_COUNTER) return clock;
  return { millis: clock.millis + 1, counter: 0, nodeId: clock.nodeId };
}

/**
 * Advances local clock upon receiving a remote HLC timestamp.
 * Guarantees that the resulting clock is strictly greater than both
 * local and remote timestamps, preserving distributed causality.
 */
export function receiveHLC(
  local: HLC,
  remote: HLC,
  wallTime: number = Date.now(),
  maxDriftMs: number = DEFAULT_MAX_DRIFT_MS,
): HLC {
  if (remote.millis - wallTime > maxDriftMs) {
    throw new Error(
      `Exceeds maximum allowable clock drift: remote is ${remote.millis - wallTime}ms ahead (limit ${maxDriftMs}ms)`,
    );
  }

  const nextMillis = Math.max(local.millis, remote.millis, wallTime);

  let nextCounter: number;
  if (nextMillis === local.millis && nextMillis === remote.millis) {
    nextCounter = Math.max(local.counter, remote.counter) + 1;
  } else if (nextMillis === local.millis) {
    nextCounter = local.counter + 1;
  } else if (nextMillis === remote.millis) {
    nextCounter = remote.counter + 1;
  } else {
    nextCounter = 0;
  }

  return normalizeCounter({
    millis: nextMillis,
    counter: nextCounter,
    nodeId: local.nodeId,
  });
}

/**
 * Returns an HLC string that sorts before every timestamp issued within
 * `windowMs` before `hlc`. The server uses it to give its pull queries a
 * safety window: rows that commit slightly out of order still get picked up.
 */
export function rewindHLCString(hlc: HLCString, windowMs: number): HLCString {
  try {
    const parsed = parseHLC(hlc);
    const millis = Math.max(0, parsed.millis - windowMs);
    return `${millis.toString(16).padStart(HEX_MILLIS_LEN, '0')}:${'0'.repeat(HEX_COUNTER_LEN)}:`;
  } catch {
    return '';
  }
}
