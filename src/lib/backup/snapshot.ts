/**
 * src/lib/backup/snapshot.ts
 * Snapshot creation, canonical serialisation, and checksum verification.
 *
 * Implements:
 * - Canonical JSON generation (stable lexicographical key ordering).
 * - Self-contained standard FIPS 180-4 SHA-256 implementation (pure TypeScript, worker-safe, browser & Node).
 * - Tamper detection: verifySnapshot detects any modification (down to a single character).
 * - Serialisation and parsing with strict schema version boundary enforcement.
 */

import type { Deck, Folder, AppStats } from '../../types';

export const CURRENT_SCHEMA_VERSION = 1;

export interface SnapshotPayload {
  version: number;
  folders: Folder[];
  decks: Deck[];
  settings?: Record<string, unknown>;
  stats?: AppStats;
}

export interface Snapshot {
  id: string;
  createdAt: number;
  schemaVersion: number;
  checksum: string;
  data: SnapshotPayload;
}

/**
 * Serialises any data structure to a canonical JSON string with strictly sorted keys.
 * Guarantees that equivalent objects yield byte-identical JSON strings.
 */
export function canonicalJson(val: unknown): string {
  if (val === null || typeof val !== 'object') {
    return JSON.stringify(val);
  }

  if (Array.isArray(val)) {
    return '[' + val.map((item) => canonicalJson(item)).join(',') + ']';
  }

  const obj = val as Record<string, unknown>;
  const sortedKeys = Object.keys(obj).sort();
  const pairs: string[] = [];

  for (const key of sortedKeys) {
    const v = obj[key];
    if (v !== undefined) {
      pairs.push(`${JSON.stringify(key)}:${canonicalJson(v)}`);
    }
  }

  return '{' + pairs.join(',') + '}';
}

// ---------------------------------------------------------------------------
// Standard FIPS 180-4 SHA-256 (Pure TypeScript, Zero External Dependencies)
// ---------------------------------------------------------------------------
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(n: number, x: number): number {
  return ((x >>> n) | (x << (32 - n))) >>> 0;
}

/**
 * Computes standard SHA-256 hash of a string, returning a 64-character lowercase hexadecimal digest.
 */
export function sha256(input: string): string {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(input);
  const bitLength = bytes.length * 8;

  // Pre-processing: padding
  // Pad with 0x80, then zeros, then 64-bit big-endian bit length
  const extraLen = (bytes.length % 64 < 56) ? (56 - (bytes.length % 64)) : (120 - (bytes.length % 64));
  const totalLen = bytes.length + extraLen + 8;
  const padded = new Uint8Array(totalLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  // Append 64-bit length (big-endian)
  const view = new DataView(padded.buffer);
  // High 32 bits (safe up to 4GB string length)
  const highBits = Math.floor(bitLength / 0x100000000);
  const lowBits = bitLength >>> 0;
  view.setUint32(totalLen - 8, highBits, false);
  view.setUint32(totalLen - 4, lowBits, false);

  // Hash state
  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  // Process 512-bit (64-byte) blocks
  for (let chunk = 0; chunk < totalLen; chunk += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(chunk + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = (rotr(7, w[i - 15]) ^ rotr(18, w[i - 15]) ^ (w[i - 15] >>> 3)) >>> 0;
      const s1 = (rotr(17, w[i - 2]) ^ rotr(19, w[i - 2]) ^ (w[i - 2] >>> 10)) >>> 0;
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const s1 = (rotr(6, e) ^ rotr(11, e) ^ rotr(25, e)) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const temp1 = (h + s1 + ch + K[i] + w[i]) >>> 0;
      const s0 = (rotr(2, a) ^ rotr(13, a) ^ rotr(22, a)) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const toHex = (n: number) => n.toString(16).padStart(8, '0');
  return `${toHex(h0)}${toHex(h1)}${toHex(h2)}${toHex(h3)}${toHex(h4)}${toHex(h5)}${toHex(h6)}${toHex(h7)}`;
}

export interface BuildSnapshotOptions {
  id?: string;
  createdAt?: number;
}

/**
 * Constructs an immutable Snapshot object with a SHA-256 checksum computed
 * over the canonical JSON representation of the data payload.
 */
export function buildSnapshot(
  data: Partial<SnapshotPayload> | Record<string, unknown>,
  options?: BuildSnapshotOptions
): Snapshot {
  const schemaVersion = (typeof data?.version === 'number') ? data.version : CURRENT_SCHEMA_VERSION;
  const normalizedData: SnapshotPayload = {
    version: schemaVersion,
    folders: (data.folders as Folder[]) ?? [],
    decks: (data.decks as Deck[]) ?? [],
    settings: (data as any).settings,
    stats: (data as any).stats,
  };

  const canonical = canonicalJson(normalizedData);
  const checksum = sha256(canonical);

  const now = options?.createdAt ?? Date.now();
  const id = options?.id ?? `snap_${now}_${Math.random().toString(36).slice(2, 8)}`;

  return {
    id,
    createdAt: now,
    schemaVersion,
    checksum,
    data: normalizedData,
  };
}

/**
 * Verifies that the snapshot has not been tampered with or corrupted.
 * Returns true if the checksum strictly matches the canonical JSON form of the payload.
 */
export function verifySnapshot(snapshot: unknown): boolean {
  if (!snapshot || typeof snapshot !== 'object') {
    return false;
  }

  const s = snapshot as Partial<Snapshot>;
  if (!s.data || typeof s.checksum !== 'string' || typeof s.schemaVersion !== 'number') {
    return false;
  }

  const canonical = canonicalJson(s.data);
  const calculated = sha256(canonical);

  return calculated === s.checksum;
}

/**
 * Serialises a snapshot to a formatted JSON string.
 */
export function serializeSnapshot(snapshot: Snapshot): string {
  return JSON.stringify(snapshot, null, 2);
}

/**
 * Parses and validates a serialized snapshot JSON string.
 * Refuses newer schema versions it does not understand.
 */
export function parseSnapshot(jsonStr: string): Snapshot {
  const parsed = JSON.parse(jsonStr) as Partial<Snapshot>;

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Malformed snapshot: expected JSON object');
  }

  if (typeof parsed.schemaVersion !== 'number') {
    throw new Error('Malformed snapshot: missing schemaVersion');
  }

  if (parsed.schemaVersion > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported schema version: ${parsed.schemaVersion} (max supported: ${CURRENT_SCHEMA_VERSION})`
    );
  }

  if (!parsed.data || typeof parsed.checksum !== 'string') {
    throw new Error('Malformed snapshot: missing data payload or checksum');
  }

  return parsed as Snapshot;
}
