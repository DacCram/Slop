/**
 * Anki .apkg Importer (Pure TypeScript, Zero External Runtime Dependencies)
 *
 * Parses Anki `.apkg` archives (ZIP containing `collection.anki21` / `collection.anki2` SQLite3 DB)
 * in both browser and Node/Vitest environments:
 *   1. Self-contained ZIP reader supporting Store (method 0) and Deflate (method 8, RFC 1951 inflate).
 *   2. Self-contained SQLite3 B-tree table & overflow page reader for `col`, `notes`, `cards`, `revlog`.
 *   3. HTML, entity, media (`<img>`, `[sound:...]`), and Cloze (`{{c1::answer::hint}}`) sanitizer.
 *   4. Optional Anki scheduling bridge (`cards.type`, `queue`, `ivl`, `factor`, `reps`, `lapses`, `revlog` -> `SRSCard`).
 */

import type { CardState, Rating, ReviewLogEntry, SRSCard } from '../../types';
import { addDays, srsToday } from '../date';
import { MIN_EASE, STARTING_EASE } from '../sm2';
import { uid } from '../util';
import { detectDuplicates } from './duplicates';
import type { ImportResult, ParsedCard as ImportParsedCard } from './types';

export interface ApkgImportOptions {
  /** When true, bridges Anki intervals, ease factor, reps, lapses, and revlog history onto SRSCard. Default false. */
  includeScheduling?: boolean;
  /** Optional reference timestamp (ms) for fresh card due dates. */
  now?: number;
}

export interface ApkgCardEntry {
  front: string;
  back: string;
  tags: string[];
  deckName?: string;
  srsCard: SRSCard;
}

export interface ApkgImportResult {
  deckName: string;
  cards: ApkgCardEntry[];
  skippedMediaCount: number;
  scheduledCardCount: number;
  noteCount: number;
}

export function isApkgFileName(fileName: string): boolean {
  return /\.apkg$/i.test(fileName.trim());
}

/** Reads a browser/jsdom File or Blob into a Uint8Array reliably. */
export async function readFileAsUint8Array(file: File | Blob): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') {
    const buf = await file.arrayBuffer();
    return new Uint8Array(buf);
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result));
      } else {
        reject(new Error('Failed to read file as ArrayBuffer'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
    reader.readAsArrayBuffer(file);
  });
}

// ---------------------------------------------------------------------------------------------
// 1. HTML, Entity, Media & Cloze Sanitizer (Never renders raw HTML)
// ---------------------------------------------------------------------------------------------

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  pound: '£',
  euro: '€',
  yen: '¥',
  cent: '¢',
  copy: '©',
  reg: '®',
  deg: '°',
  plusmn: '±',
  times: '×',
  divide: '÷',
  minus: '−',
  ndash: '-',
  mdash: '-',
  hellip: '...',
  bull: '•',
  lsquo: "'",
  rsquo: "'",
  ldquo: '"',
  rdquo: '"',
};

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z0-9]+);/g, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = parseInt(entity.slice(2), 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : full;
    }
    if (entity.startsWith('#')) {
      const code = parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : full;
    }
    const lower = entity.toLowerCase();
    return NAMED_ENTITIES[lower] ?? full;
  });
}

export interface SanitizedFieldResult {
  text: string;
  skippedMedia: number;
}

/**
 * Sanitizes an Anki HTML field into clean plain text:
 *   - Counts and strips `<img ...>` tags and `[sound:...]` tags
 *   - Converts `<br>`, `<div>`, `<p>`, `<li>`, `<tr>` into clean line breaks
 *   - Strips all remaining HTML tags and decodes HTML entities
 */
export function sanitizeAnkiHtml(raw: string): SanitizedFieldResult {
  if (!raw) return { text: '', skippedMedia: 0 };

  let skippedMedia = 0;

  // Strip [sound:...] media references
  let work = raw.replace(/\[sound:[^\]]+\]/gi, () => {
    skippedMedia++;
    return '';
  });

  // Strip <img ...> tags
  work = work.replace(/<img\b[^>]*>/gi, () => {
    skippedMedia++;
    return '';
  });

  // Strip <audio ...> / <video ...> / <source ...> tags
  work = work.replace(/<(?:audio|video)\b[^>]*>[\s\S]*?<\/(?:audio|video)>/gi, () => {
    skippedMedia++;
    return '';
  });

  // Remove <style> and <script> blocks entirely
  work = work.replace(/<(?:style|script)\b[^>]*>[\s\S]*?<\/(?:style|script)>/gi, '');

  // Convert structural block/break tags to newlines
  work = work
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:div|p|tr|h[1-6]|blockquote|pre)>/gi, '\n')
    .replace(/<(?:div|p|tr|h[1-6]|blockquote|pre)\b[^>]*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<\/li>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' \t ')
    .replace(/<hr\s*\/?>/gi, '\n');

  // Strip all remaining HTML tags
  work = work.replace(/<[^>]+>/g, '');

  // Decode HTML entities
  work = decodeHtmlEntities(work);

  // Normalize line endings and clean up horizontal/vertical whitespace
  const lines = work
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \f\v]+/g, ' ').trim())
    .filter((line) => line.length > 0);

  return {
    text: lines.join('\n').trim(),
    skippedMedia,
  };
}

const CLOZE_REGEX = /\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/gi;

export function hasAnkiCloze(raw: string): boolean {
  return /\{\{c\d+::[\s\S]*?\}\}/i.test(raw);
}

/**
 * Converts Anki `{{c1::answer::hint}}` cloze syntax into clean question and answer strings.
 * @param rawText Primary Cloze text field (already HTML-sanitized or raw)
 * @param rawExtra Optional Extra / Back field
 * @param cardOrd 0-indexed card ordinal (`ord = 0` targets `c1`, `ord = 1` targets `c2`, etc.)
 */
export function formatAnkiCloze(
  rawText: string,
  rawExtra: string = '',
  cardOrd: number = 0,
): { front: string; back: string; skippedMedia: number } {
  const sanitizedMain = sanitizeAnkiHtml(rawText);
  const sanitizedExtra = sanitizeAnkiHtml(rawExtra);
  const targetClozeNum = cardOrd + 1;

  const targetAnswers: string[] = [];
  let matchedTarget = false;

  const buildQuestion = (targetNum: number | null) =>
    sanitizedMain.text.replace(CLOZE_REGEX, (_full, numStr: string, ans: string, hint?: string) => {
      const n = parseInt(numStr, 10);
      const cleanAns = ans.trim();
      const cleanHint = hint ? hint.trim() : '';
      if (targetNum === null || n === targetNum) {
        matchedTarget = true;
        if (cleanAns) targetAnswers.push(cleanAns);
        return cleanHint ? `[... (${cleanHint})]` : '[...]';
      }
      return cleanAns;
    });

  let front = buildQuestion(targetClozeNum);
  if (!matchedTarget) {
    // Fallback if ordinal didn't match a specific cN tag: mask all clozes
    front = buildQuestion(null);
  }

  const unmaskedText = sanitizedMain.text.replace(
    CLOZE_REGEX,
    (_full, _numStr: string, ans: string) => ans.trim(),
  );

  const answerHeadline = targetAnswers.length > 0 ? targetAnswers.join('; ') : unmaskedText;
  const backParts = [answerHeadline];
  if (sanitizedExtra.text && sanitizedExtra.text !== answerHeadline) {
    backParts.push(sanitizedExtra.text);
  }

  return {
    front: front.trim(),
    back: backParts.filter(Boolean).join('\n\n').trim(),
    skippedMedia: sanitizedMain.skippedMedia + sanitizedExtra.skippedMedia,
  };
}

// ---------------------------------------------------------------------------------------------
// 2. Pure-TS RFC 1951 Raw INFLATE & ZIP Reader / Builder
// ---------------------------------------------------------------------------------------------

const FIXED_LIT_LENGTHS = new Uint8Array(288);
for (let i = 0; i <= 143; i++) FIXED_LIT_LENGTHS[i] = 8;
for (let i = 144; i <= 255; i++) FIXED_LIT_LENGTHS[i] = 9;
for (let i = 256; i <= 279; i++) FIXED_LIT_LENGTHS[i] = 7;
for (let i = 280; i <= 287; i++) FIXED_LIT_LENGTHS[i] = 8;

const FIXED_DIST_LENGTHS = new Uint8Array(32);
FIXED_DIST_LENGTHS.fill(5);

const LENGTH_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
  35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258,
];
const LENGTH_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
  3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
];
const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193,
  257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const DIST_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
  7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
];
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

interface HuffmanTable {
  counts: Uint16Array;
  symbols: Uint16Array;
}

function buildHuffman(lengths: Uint8Array): HuffmanTable {
  const counts = new Uint16Array(16);
  for (let i = 0; i < lengths.length; i++) {
    if (lengths[i] > 0) counts[lengths[i]]++;
  }
  const offsets = new Uint16Array(16);
  let total = 0;
  for (let len = 1; len <= 15; len++) {
    offsets[len] = total;
    total += counts[len];
  }
  const symbols = new Uint16Array(total);
  for (let sym = 0; sym < lengths.length; sym++) {
    const len = lengths[sym];
    if (len > 0) {
      symbols[offsets[len]++] = sym;
    }
  }
  return { counts, symbols };
}

/** Pure-TS RFC 1951 raw INFLATE decompressor. */
export function inflateRaw(data: Uint8Array, expectedSize?: number): Uint8Array {
  let bytePos = 0;
  let bitBuf = 0;
  let bitCount = 0;

  let out = new Uint8Array(expectedSize && expectedSize > 0 ? expectedSize : Math.max(4096, data.length * 3));
  let outPos = 0;

  const ensureCapacity = (needed: number) => {
    if (outPos + needed <= out.length) return;
    let nextLen = out.length * 2;
    while (nextLen < outPos + needed) nextLen *= 2;
    const grown = new Uint8Array(nextLen);
    grown.set(out.subarray(0, outPos));
    out = grown;
  };

  const bits = (n: number): number => {
    while (bitCount < n) {
      if (bytePos >= data.length) throw new Error('Unexpected EOF in deflate stream');
      bitBuf |= data[bytePos++] << bitCount;
      bitCount += 8;
    }
    const val = bitBuf & ((1 << n) - 1);
    bitBuf >>>= n;
    bitCount -= n;
    return val;
  };

  const decodeSymbol = (table: HuffmanTable): number => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len <= 15; len++) {
      code |= bits(1);
      const count = table.counts[len];
      if (code - count < first) {
        return table.symbols[index + (code - first)];
      }
      index += count;
      first += count;
      first <<= 1;
      code <<= 1;
    }
    throw new Error('Invalid Huffman code in deflate stream');
  };

  const fixedLitTable = buildHuffman(FIXED_LIT_LENGTHS);
  const fixedDistTable = buildHuffman(FIXED_DIST_LENGTHS);

  let isFinal = 0;
  do {
    isFinal = bits(1);
    const btype = bits(2);

    if (btype === 0) {
      // Stored block
      bitBuf = 0;
      bitCount = 0;
      if (bytePos + 4 > data.length) throw new Error('Truncated stored block header');
      const len = data[bytePos] | (data[bytePos + 1] << 8);
      bytePos += 4; // skip len & nlen
      if (bytePos + len > data.length) throw new Error('Truncated stored block data');
      ensureCapacity(len);
      out.set(data.subarray(bytePos, bytePos + len), outPos);
      outPos += len;
      bytePos += len;
    } else if (btype === 1 || btype === 2) {
      let litTable = fixedLitTable;
      let distTable = fixedDistTable;

      if (btype === 2) {
        const hlit = bits(5) + 257;
        const hdist = bits(5) + 1;
        const hclen = bits(4) + 4;
        const codeLengths = new Uint8Array(19);
        for (let i = 0; i < hclen; i++) {
          codeLengths[CODE_LENGTH_ORDER[i]] = bits(3);
        }
        const codeTable = buildHuffman(codeLengths);
        const allLengths = new Uint8Array(hlit + hdist);
        let idx = 0;
        while (idx < hlit + hdist) {
          const sym = decodeSymbol(codeTable);
          if (sym < 16) {
            allLengths[idx++] = sym;
          } else if (sym === 16) {
            const repeat = bits(2) + 3;
            const prev = idx > 0 ? allLengths[idx - 1] : 0;
            for (let r = 0; r < repeat; r++) allLengths[idx++] = prev;
          } else if (sym === 17) {
            const repeat = bits(3) + 3;
            for (let r = 0; r < repeat; r++) allLengths[idx++] = 0;
          } else {
            const repeat = bits(7) + 11;
            for (let r = 0; r < repeat; r++) allLengths[idx++] = 0;
          }
        }
        litTable = buildHuffman(allLengths.subarray(0, hlit));
        distTable = buildHuffman(allLengths.subarray(hlit, hlit + hdist));
      }

      while (true) {
        const sym = decodeSymbol(litTable);
        if (sym === 256) break;
        if (sym < 256) {
          ensureCapacity(1);
          out[outPos++] = sym;
        } else {
          const lenIdx = sym - 257;
          const length = LENGTH_BASE[lenIdx] + bits(LENGTH_EXTRA[lenIdx]);
          const distSym = decodeSymbol(distTable);
          const dist = DIST_BASE[distSym] + bits(DIST_EXTRA[distSym]);
          ensureCapacity(length);
          let src = outPos - dist;
          for (let i = 0; i < length; i++) {
            out[outPos++] = out[src++];
          }
        }
      }
    } else {
      throw new Error(`Unsupported deflate block type ${btype}`);
    }
  } while (isFinal === 0);

  return out.subarray(0, outPos);
}

/** Extracts files from a standard ZIP archive buffer. */
export function extractZipEntries(zipBytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);

  // Locate End of Central Directory (0x06054b50)
  let eocdOffset = -1;
  const minEocd = Math.max(0, zipBytes.length - 65557);
  for (let i = zipBytes.length - 22; i >= minEocd; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid .apkg archive: ZIP End of Central Directory not found');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');
  const entries = new Map<string, Uint8Array>();

  let ptr = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (ptr + 46 > zipBytes.length || view.getUint32(ptr, true) !== 0x02014b50) {
      throw new Error('Invalid .apkg archive: corrupted Central Directory header');
    }
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const uncompSize = view.getUint32(ptr + 24, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const name = decoder.decode(zipBytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (localHeaderOffset + 30 > zipBytes.length || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      throw new Error(`Invalid .apkg archive: corrupted Local File Header for ${name}`);
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = zipBytes.subarray(dataStart, dataStart + compSize);

    if (method === 0) {
      entries.set(name, rawSlice);
    } else if (method === 8) {
      entries.set(name, inflateRaw(rawSlice, uncompSize));
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for ${name}`);
    }
  }

  return entries;
}

/** CRC-32 calculation for building ZIP fixtures. */
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipBuildEntry {
  name: string;
  data: Uint8Array;
  compress?: boolean;
  deflateFn?: (raw: Uint8Array) => Uint8Array;
}

/** Builds a valid ZIP archive (used for programmatic `.apkg` test fixtures). */
export function buildZipArchive(files: ZipBuildEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const crc = crc32(file.data);
    const useDeflate = !!(file.compress && file.deflateFn);
    const compData = useDeflate && file.deflateFn ? file.deflateFn(file.data) : file.data;
    const method = useDeflate ? 8 : 0;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, method, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, compData.length, true);
    lv.setUint32(22, file.data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, compData);

    const cdHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, method, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, compData.length, true);
    cv.setUint32(24, file.data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cdHeader.set(nameBytes, 46);

    cdParts.push(cdHeader);
    offset += localHeader.length + compData.length;
  }

  const cdSize = cdParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const totalLen = offset + cdSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const p of cdParts) {
    out.set(p, pos);
    pos += p.length;
  }
  out.set(eocd, pos);
  return out;
}

// ---------------------------------------------------------------------------------------------
// 3. Pure-TS SQLite3 Binary B-Tree Table & Overflow Reader
// ---------------------------------------------------------------------------------------------

type SqlValue = null | number | string | Uint8Array;

/** Reads a SQLite3 big-endian varint (1 to 9 bytes) at `offset`. */
function readVarint(bytes: Uint8Array, offset: number): { value: number; length: number } {
  let val = 0;
  for (let i = 0; i < 8; i++) {
    const b = bytes[offset + i];
    val = val * 128 + (b & 0x7f);
    if ((b & 0x80) === 0) {
      return { value: val, length: i + 1 };
    }
  }
  const b8 = bytes[offset + 8];
  val = val * 256 + b8;
  return { value: val, length: 9 };
}

function readSignedIntBE(bytes: Uint8Array, offset: number, byteLen: number): number {
  if (byteLen === 1) {
    const v = bytes[offset];
    return v & 0x80 ? v - 0x100 : v;
  }
  if (byteLen === 2) {
    const v = (bytes[offset] << 8) | bytes[offset + 1];
    return v & 0x8000 ? v - 0x10000 : v;
  }
  if (byteLen === 3) {
    const v = (bytes[offset] << 16) | (bytes[offset + 1] << 8) | bytes[offset + 2];
    return v & 0x800000 ? v - 0x1000000 : v;
  }
  if (byteLen === 4) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 4);
    return view.getInt32(0, false);
  }
  if (byteLen === 6) {
    const hi = readSignedIntBE(bytes, offset, 2);
    const lo =
      ((bytes[offset + 2] << 24) >>> 0) +
      (bytes[offset + 3] << 16) +
      (bytes[offset + 4] << 8) +
      bytes[offset + 5];
    return hi * 4294967296 + lo;
  }
  if (byteLen === 8) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 8);
    return Number(view.getBigInt64(0, false));
  }
  return 0;
}

function parseSqlRecord(payload: Uint8Array, rowid: number, decoder: TextDecoder): SqlValue[] {
  const hdrVar = readVarint(payload, 0);
  const headerEnd = hdrVar.value;
  let hdrPos = hdrVar.length;
  const serialTypes: number[] = [];

  while (hdrPos < headerEnd && hdrPos < payload.length) {
    const st = readVarint(payload, hdrPos);
    serialTypes.push(st.value);
    hdrPos += st.length;
  }

  let bodyPos = headerEnd;
  const row: SqlValue[] = [];

  for (let i = 0; i < serialTypes.length; i++) {
    const st = serialTypes[i];
    if (st === 0) {
      row.push(null);
    } else if (st === 1) {
      row.push(readSignedIntBE(payload, bodyPos, 1));
      bodyPos += 1;
    } else if (st === 2) {
      row.push(readSignedIntBE(payload, bodyPos, 2));
      bodyPos += 2;
    } else if (st === 3) {
      row.push(readSignedIntBE(payload, bodyPos, 3));
      bodyPos += 3;
    } else if (st === 4) {
      row.push(readSignedIntBE(payload, bodyPos, 4));
      bodyPos += 4;
    } else if (st === 5) {
      row.push(readSignedIntBE(payload, bodyPos, 6));
      bodyPos += 6;
    } else if (st === 6) {
      row.push(readSignedIntBE(payload, bodyPos, 8));
      bodyPos += 8;
    } else if (st === 7) {
      const view = new DataView(payload.buffer, payload.byteOffset + bodyPos, 8);
      row.push(view.getFloat64(0, false));
      bodyPos += 8;
    } else if (st === 8) {
      row.push(0);
    } else if (st === 9) {
      row.push(1);
    } else if (st >= 12 && st % 2 === 0) {
      const len = (st - 12) / 2;
      row.push(payload.subarray(bodyPos, bodyPos + len));
      bodyPos += len;
    } else if (st >= 13 && st % 2 === 1) {
      const len = (st - 13) / 2;
      row.push(decoder.decode(payload.subarray(bodyPos, bodyPos + len)));
      bodyPos += len;
    } else {
      row.push(null);
    }
  }

  // In SQLite, INTEGER PRIMARY KEY columns store NULL in the record and alias the B-tree rowid
  if (row.length > 0 && row[0] === null) {
    row[0] = rowid;
  }

  return row;
}

/** Reads all rows from a SQLite3 table B-tree rooted at 1-indexed `rootPage`. */
function readTableBTree(
  dbBytes: Uint8Array,
  pageSize: number,
  usableSize: number,
  rootPage: number,
  decoder: TextDecoder,
): SqlValue[][] {
  const rows: SqlValue[][] = [];
  const visitedPages = new Set<number>();

  const walkPage = (pageNumber: number) => {
    if (pageNumber < 1 || visitedPages.has(pageNumber)) return;
    visitedPages.add(pageNumber);

    const pageStart = (pageNumber - 1) * pageSize;
    if (pageStart + usableSize > dbBytes.length) return;

    const page = dbBytes.subarray(pageStart, pageStart + usableSize);
    const pageView = new DataView(page.buffer, page.byteOffset, page.byteLength);
    const hdrOffset = pageNumber === 1 ? 100 : 0;
    const pageType = page[hdrOffset];
    const cellCount = pageView.getUint16(hdrOffset + 3, false);

    if (pageType === 0x05) {
      // Interior Table B-Tree page
      const rightMostChild = pageView.getUint32(hdrOffset + 8, false);
      const cellPtrStart = hdrOffset + 12;
      for (let i = 0; i < cellCount; i++) {
        const cellOffset = pageView.getUint16(cellPtrStart + i * 2, false);
        const leftChild = pageView.getUint32(cellOffset, false);
        walkPage(leftChild);
      }
      walkPage(rightMostChild);
    } else if (pageType === 0x0d) {
      // Leaf Table B-Tree page
      const cellPtrStart = hdrOffset + 8;
      const maxLocal = usableSize - 35;
      const minLocal = Math.floor(((usableSize - 12) * 32) / 255) - 23;

      for (let i = 0; i < cellCount; i++) {
        const cellOffset = pageView.getUint16(cellPtrStart + i * 2, false);
        const pVar = readVarint(page, cellOffset);
        const payloadSize = pVar.value;
        const rVar = readVarint(page, cellOffset + pVar.length);
        const rowid = rVar.value;
        const dataOffset = cellOffset + pVar.length + rVar.length;

        let payload: Uint8Array;
        if (payloadSize <= maxLocal) {
          payload = page.subarray(dataOffset, dataOffset + payloadSize);
        } else {
          // Reassemble overflow chain
          const k = minLocal + ((payloadSize - minLocal) % (usableSize - 4));
          const localBytes = k <= maxLocal ? k : minLocal;
          payload = new Uint8Array(payloadSize);
          payload.set(page.subarray(dataOffset, dataOffset + localBytes), 0);
          let written = localBytes;

          let ovPageNum = pageView.getUint32(dataOffset + localBytes, false);
          let safety = 0;
          while (ovPageNum > 0 && written < payloadSize && safety++ < 10000) {
            const ovStart = (ovPageNum - 1) * pageSize;
            if (ovStart + 4 > dbBytes.length) break;
            const ovPage = dbBytes.subarray(ovStart, Math.min(dbBytes.length, ovStart + usableSize));
            const ovView = new DataView(ovPage.buffer, ovPage.byteOffset, ovPage.byteLength);
            const nextOv = ovView.getUint32(0, false);
            const chunkLen = Math.min(payloadSize - written, ovPage.length - 4);
            payload.set(ovPage.subarray(4, 4 + chunkLen), written);
            written += chunkLen;
            ovPageNum = nextOv;
          }
        }

        rows.push(parseSqlRecord(payload, rowid, decoder));
      }
    }
  };

  walkPage(rootPage);
  return rows;
}

interface AnkiSqliteTables {
  col: SqlValue[][];
  notes: SqlValue[][];
  cards: SqlValue[][];
  revlog: SqlValue[][];
}

function readAnkiSqliteDatabase(dbBytes: Uint8Array): AnkiSqliteTables {
  const decoder = new TextDecoder('utf-8');
  const magic = decoder.decode(dbBytes.subarray(0, 15));
  if (magic !== 'SQLite format 3') {
    throw new Error('Invalid Anki database: not a valid SQLite3 file');
  }

  const view = new DataView(dbBytes.buffer, dbBytes.byteOffset, dbBytes.byteLength);
  const rawPageSize = view.getUint16(16, false);
  const pageSize = rawPageSize === 1 ? 65536 : rawPageSize;
  const reserved = dbBytes[20] || 0;
  const usableSize = pageSize - reserved;

  // Read sqlite_master on root page 1: [type, name, tbl_name, rootpage, sql]
  const masterRows = readTableBTree(dbBytes, pageSize, usableSize, 1, decoder);
  const tableRoots = new Map<string, number>();

  for (const row of masterRows) {
    const type = String(row[0] ?? '');
    const tblName = String(row[2] ?? '').toLowerCase();
    const rootPage = Number(row[3] ?? 0);
    if (type === 'table' && rootPage > 0) {
      tableRoots.set(tblName, rootPage);
    }
  }

  const readNamed = (name: string): SqlValue[][] => {
    const root = tableRoots.get(name);
    return root ? readTableBTree(dbBytes, pageSize, usableSize, root, decoder) : [];
  };

  return {
    col: readNamed('col'),
    notes: readNamed('notes'),
    cards: readNamed('cards'),
    revlog: readNamed('revlog'),
  };
}

// ---------------------------------------------------------------------------------------------
// 4. Anki Collection -> Slopcards SRSCard Bridge
// ---------------------------------------------------------------------------------------------

interface AnkiModelInfo {
  id: string;
  name: string;
  type: number; // 0 = standard, 1 = cloze
}

export function parseApkg(
  input: ArrayBuffer | Uint8Array,
  options?: ApkgImportOptions,
): ApkgImportResult {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const includeScheduling = options?.includeScheduling ?? false;
  const now = options?.now ?? Date.now();
  const today = srsToday(now);

  const entries = extractZipEntries(bytes);
  const dbBytes =
    entries.get('collection.anki21') ??
    entries.get('collection.anki2') ??
    Array.from(entries.entries()).find(([name]) => /\.anki21?$/i.test(name))?.[1];

  if (!dbBytes) {
    throw new Error('Invalid .apkg file: missing collection.anki21 or collection.anki2 database');
  }

  const tables = readAnkiSqliteDatabase(dbBytes);

  // 1. Parse `col` metadata (creation timestamp `crt`, `models`, `decks`)
  let crtSeconds = Math.floor(now / 1000);
  const modelsMap = new Map<string, AnkiModelInfo>();
  const decksMap = new Map<string, string>();

  if (tables.col.length > 0) {
    const colRow = tables.col[0];
    if (typeof colRow[1] === 'number' && colRow[1] > 0) {
      crtSeconds = colRow[1];
    }
    const modelsJson = typeof colRow[9] === 'string' ? colRow[9] : '{}';
    const decksJson = typeof colRow[10] === 'string' ? colRow[10] : '{}';

    try {
      const parsedModels = JSON.parse(modelsJson) as Record<string, { id?: number | string; name?: string; type?: number }>;
      for (const [k, m] of Object.entries(parsedModels)) {
        modelsMap.set(String(m?.id ?? k), {
          id: String(m?.id ?? k),
          name: String(m?.name ?? 'Basic'),
          type: Number(m?.type ?? 0),
        });
      }
    } catch {}

    try {
      const parsedDecks = JSON.parse(decksJson) as Record<string, { id?: number | string; name?: string }>;
      for (const [k, d] of Object.entries(parsedDecks)) {
        const rawName = String(d?.name ?? '').trim();
        if (rawName) {
          decksMap.set(String(d?.id ?? k), rawName.replace(/::/g, ' - '));
        }
      }
    } catch {}
  }

  const crtDateStr = srsToday(crtSeconds * 1000);

  // 2. Index `notes` by note id
  interface NoteRecord {
    id: string;
    mid: string;
    tags: string[];
    fields: string[];
  }
  const notesById = new Map<string, NoteRecord>();
  for (const row of tables.notes) {
    const id = String(row[0] ?? '');
    const mid = String(row[2] ?? '');
    const rawTags = String(row[5] ?? '').trim();
    const rawFlds = String(row[6] ?? '');
    if (!id) continue;
    notesById.set(id, {
      id,
      mid,
      tags: rawTags ? rawTags.split(/\s+/).filter(Boolean) : [],
      fields: rawFlds.split('\x1f'),
    });
  }

  // 3. Index `revlog` entries by card id (`cid`) when scheduling is included
  const revlogByCardId = new Map<string, ReviewLogEntry[]>();
  if (includeScheduling && tables.revlog.length > 0) {
    for (const row of tables.revlog) {
      const revTime = Number(row[0] ?? 0);
      const cid = String(row[1] ?? '');
      const ease = Number(row[3] ?? 3);
      const rawIvl = Number(row[4] ?? 0);
      const rawFactor = Number(row[6] ?? 2500);
      const revType = Number(row[8] ?? 1);
      if (!cid || revTime <= 0) continue;

      const rating: Rating = ease <= 1 ? 1 : ease === 2 ? 2 : ease === 3 ? 3 : 4;
      const ivlDays = rawIvl > 0 ? rawIvl : 0;
      const ef = rawFactor > 0 ? Math.max(MIN_EASE, Math.round((rawFactor / 1000) * 100) / 100) : STARTING_EASE;
      const prevState: CardState = revType === 0 ? 'learning' : revType === 1 ? 'review' : 'learning';

      const list = revlogByCardId.get(cid) ?? [];
      list.push({ t: revTime, r: rating, ivl: ivlDays, ef, s: prevState });
      revlogByCardId.set(cid, list);
    }
  }

  // 4. Build cards from `cards` table (or fallback to 1 card per note if `cards` table is empty)
  let skippedMediaCount = 0;
  let scheduledCardCount = 0;
  const importedCards: ApkgCardEntry[] = [];
  const deckNameCounts = new Map<string, number>();

  const cardRows =
    tables.cards.length > 0
      ? tables.cards
      : Array.from(notesById.values()).map((n, idx) => [
          idx + 1,
          n.id,
          1,
          0,
          crtSeconds,
          0,
          0,
          0,
          0,
          0,
          2500,
          0,
          0,
          0,
          0,
          0,
          0,
          '',
        ]);

  cardRows.forEach((row, idx) => {
    const cid = String(row[0] ?? idx + 1);
    const nid = String(row[1] ?? '');
    const did = String(row[2] ?? '');
    const ord = Number(row[3] ?? 0);
    const cardType = Number(row[6] ?? 0);
    const queue = Number(row[7] ?? 0);
    const due = Number(row[8] ?? 0);
    const ivl = Number(row[9] ?? 0);
    const factor = Number(row[10] ?? 2500);
    const reps = Math.max(0, Number(row[11] ?? 0));
    const lapses = Math.max(0, Number(row[12] ?? 0));
    const odue = Number(row[14] ?? 0);

    const note = notesById.get(nid);
    if (!note) return;

    const model = modelsMap.get(note.mid);
    const rawField0 = note.fields[0] ?? '';
    const rawField1 = note.fields[1] ?? '';
    const isCloze = model?.type === 1 || hasAnkiCloze(rawField0) || hasAnkiCloze(rawField1);

    let front = '';
    let back = '';

    if (isCloze) {
      const clozeRes = formatAnkiCloze(rawField0, rawField1, ord);
      front = clozeRes.front;
      back = clozeRes.back;
      skippedMediaCount += clozeRes.skippedMedia;
    } else {
      const f0 = sanitizeAnkiHtml(rawField0);
      const f1 = sanitizeAnkiHtml(rawField1);
      skippedMediaCount += f0.skippedMedia + f1.skippedMedia;

      // Support reverse card templates (ord === 1 on 2-field Basic & Reversed model)
      if (ord === 1 && f0.text && f1.text) {
        front = f1.text;
        back = f0.text;
      } else {
        front = f0.text;
        back = f1.text;
      }

      // Append any non-empty additional fields (e.g. Extra / Notes) to back
      if (note.fields.length > 2) {
        const extraParts: string[] = [];
        for (let fi = 2; fi < note.fields.length; fi++) {
          const sanitizedExtra = sanitizeAnkiHtml(note.fields[fi]);
          skippedMediaCount += sanitizedExtra.skippedMedia;
          if (sanitizedExtra.text) extraParts.push(sanitizedExtra.text);
        }
        if (extraParts.length > 0) {
          back = [back, ...extraParts].filter(Boolean).join('\n\n');
        }
      }
    }

    if (!front && !back) return;
    if (!front) front = '(Untitled question)';

    const deckName = decksMap.get(did);
    if (deckName && deckName !== 'Default') {
      deckNameCounts.set(deckName, (deckNameCounts.get(deckName) ?? 0) + 1);
    }

    // Build SRSCard (fresh by default, or bridged from Anki scheduling when includeScheduling === true)
    const srsCard: SRSCard = {
      id: uid(),
      front,
      back,
      reps: 0,
      interval: 0,
      easeFactor: STARTING_EASE,
      dueDate: today,
      state: 'new',
      starred: false,
      tags: [...note.tags],
      createdAt: now + idx,
      lapses: 0,
      history: [],
    };

    if (includeScheduling) {
      const isSuspended = queue < 0;
      if (isSuspended) {
        srsCard.hidden = true;
      }

      const mappedEase =
        factor > 0
          ? Math.max(MIN_EASE, Math.round((factor / 1000) * 100) / 100)
          : STARTING_EASE;

      const history = (revlogByCardId.get(cid) ?? [])
        .slice()
        .sort((a, b) => a.t - b.t)
        .slice(-60);

      if (cardType === 2 || queue === 2 || (ivl > 0 && reps > 0)) {
        // Review card
        const cleanIvl = Math.max(1, ivl);
        const dueOffsetDays = odue > 0 ? odue : due;
        const computedDue =
          dueOffsetDays > 0 && dueOffsetDays < 100_000
            ? addDays(crtDateStr, dueOffsetDays)
            : addDays(today, cleanIvl);

        srsCard.state = 'review';
        srsCard.interval = cleanIvl;
        srsCard.easeFactor = mappedEase;
        srsCard.reps = Math.max(1, reps);
        srsCard.lapses = lapses;
        srsCard.dueDate = computedDue;
        srsCard.history = history;
        srsCard.lastReviewed = history.length > 0 ? history[history.length - 1].t : undefined;
        scheduledCardCount++;
      } else if (cardType === 1 || cardType === 3 || queue === 1 || queue === 3 || reps > 0 || lapses > 0) {
        // Learning / Relearning card
        const delayMs = ivl < 0 ? Math.abs(ivl) * 1000 : 5 * 60_000;
        srsCard.state = 'learning';
        srsCard.relearning = cardType === 3 || lapses > 0;
        srsCard.interval = ivl > 0 ? ivl : 0;
        srsCard.easeFactor = mappedEase;
        srsCard.reps = reps;
        srsCard.lapses = lapses;
        srsCard.dueDate = today;
        srsCard.dueAt = due > 1_000_000_000 ? due * 1000 : now + delayMs;
        srsCard.history = history;
        srsCard.lastReviewed = history.length > 0 ? history[history.length - 1].t : undefined;
        scheduledCardCount++;
      }
    }

    importedCards.push({
      front,
      back,
      tags: [...note.tags],
      deckName,
      srsCard,
    });
  });

  // Choose primary deck name from col.decks
  let bestDeckName = 'Anki Imported Deck';
  let bestCount = 0;
  for (const [dName, count] of deckNameCounts.entries()) {
    if (count > bestCount) {
      bestDeckName = dName;
      bestCount = count;
    }
  }
  if (bestCount === 0 && decksMap.size > 0) {
    const nonDefault = Array.from(decksMap.values()).find((n) => n !== 'Default');
    if (nonDefault) bestDeckName = nonDefault;
  }

  return {
    deckName: bestDeckName,
    cards: importedCards,
    skippedMediaCount,
    scheduledCardCount,
    noteCount: notesById.size,
  };
}

/**
 * Adapts an `ApkgImportResult` into an `ImportResult` so `ImportModal` can display
 * the full preview list, search, inline card editor, and duplicate detection.
 */
export function apkgResultToImportResult(
  apkg: ApkgImportResult,
  existingQuestions?: string[],
): ImportResult {
  const cards: ImportParsedCard[] = apkg.cards.map((c, idx) => ({
    question: c.front,
    answer: c.back,
    tags: c.tags.join(' '),
    lineStart: idx + 1,
    lineEnd: idx + 1,
    raw: `${c.front}\t${c.back}`,
  }));

  const duplicates = detectDuplicates(cards, existingQuestions);
  const lineNumbers = cards.map((_, i) => i + 1);

  return {
    cards,
    needsAttention: [],
    ignored: [],
    reconciliation: {
      totalPhysicalLines: cards.length,
      headerLines: [],
      cardLines: lineNumbers,
      blankLines: [],
      ignoredLines: [],
      attentionLines: [],
      counts: {
        total: cards.length,
        header: 0,
        cardLines: cards.length,
        blank: 0,
        ignored: 0,
        attention: 0,
      },
      isBalanced: true,
    },
    duplicates,
    delimiter: '\t',
    hasHeader: false,
  };
}

// ---------------------------------------------------------------------------------------------
// 5. Programmatic Anki SQLite3 + .apkg Binary Fixture Builder (for browser/Vitest tests)
// ---------------------------------------------------------------------------------------------

function encodeVarint(value: number): Uint8Array {
  let v = Math.floor(Math.max(0, value));
  if (v < 128) return new Uint8Array([v]);
  const bytes: number[] = [];
  bytes.push(v & 0x7f);
  v = Math.floor(v / 128);
  while (v > 0) {
    bytes.push(0x80 | (v & 0x7f));
    v = Math.floor(v / 128);
  }
  bytes.reverse();
  return new Uint8Array(bytes);
}

function encodeSqlRecord(cols: (null | number | string)[]): Uint8Array {
  const encoder = new TextEncoder();
  const serialTypes: Uint8Array[] = [];
  const bodies: Uint8Array[] = [];

  for (const col of cols) {
    if (col === null) {
      serialTypes.push(encodeVarint(0));
    } else if (typeof col === 'number') {
      if (col === 0) {
        serialTypes.push(encodeVarint(8));
      } else if (col === 1) {
        serialTypes.push(encodeVarint(9));
      } else if (col >= -128 && col <= 127) {
        serialTypes.push(encodeVarint(1));
        bodies.push(new Uint8Array([col & 0xff]));
      } else if (col >= -32768 && col <= 32767) {
        serialTypes.push(encodeVarint(2));
        const b = new Uint8Array(2);
        new DataView(b.buffer).setInt16(0, col, false);
        bodies.push(b);
      } else if (col >= -2147483648 && col <= 2147483647) {
        serialTypes.push(encodeVarint(4));
        const b = new Uint8Array(4);
        new DataView(b.buffer).setInt32(0, col, false);
        bodies.push(b);
      } else {
        serialTypes.push(encodeVarint(6));
        const b = new Uint8Array(8);
        new DataView(b.buffer).setBigInt64(0, BigInt(Math.trunc(col)), false);
        bodies.push(b);
      }
    } else {
      const strBytes = encoder.encode(col);
      serialTypes.push(encodeVarint(strBytes.length * 2 + 13));
      bodies.push(strBytes);
    }
  }

  const stLen = serialTypes.reduce((s, b) => s + b.length, 0);
  let hdrSizeVar = encodeVarint(stLen + 1);
  if (hdrSizeVar.length + stLen !== hdrSizeVar[0]) {
    hdrSizeVar = encodeVarint(stLen + hdrSizeVar.length);
  }

  const bodyLen = bodies.reduce((s, b) => s + b.length, 0);
  const out = new Uint8Array(hdrSizeVar.length + stLen + bodyLen);
  let pos = 0;
  out.set(hdrSizeVar, pos);
  pos += hdrSizeVar.length;
  for (const st of serialTypes) {
    out.set(st, pos);
    pos += st.length;
  }
  for (const b of bodies) {
    out.set(b, pos);
    pos += b.length;
  }
  return out;
}

function writeLeafTablePage(
  page: Uint8Array,
  hdrOffset: number,
  rows: { rowid: number; cols: (null | number | string)[] }[],
): void {
  const view = new DataView(page.buffer, page.byteOffset, page.byteLength);
  page[hdrOffset] = 0x0d; // Leaf table B-tree
  view.setUint16(hdrOffset + 1, 0, false);
  view.setUint16(hdrOffset + 3, rows.length, false);

  let contentCursor = page.length;
  const cellPtrBase = hdrOffset + 8;

  rows.forEach((row, idx) => {
    const payload = encodeSqlRecord(row.cols);
    const pVar = encodeVarint(payload.length);
    const rVar = encodeVarint(row.rowid);
    const cellLen = pVar.length + rVar.length + payload.length;
    contentCursor -= cellLen;

    page.set(pVar, contentCursor);
    page.set(rVar, contentCursor + pVar.length);
    page.set(payload, contentCursor + pVar.length + rVar.length);
    view.setUint16(cellPtrBase + idx * 2, contentCursor, false);
  });

  view.setUint16(hdrOffset + 5, contentCursor, false);
}

export interface TestApkgFixtureSpec {
  deckName?: string;
  crtSeconds?: number;
  notes: {
    id: number;
    front: string;
    back: string;
    tags?: string;
    isCloze?: boolean;
  }[];
  cards?: {
    id: number;
    nid: number;
    ord?: number;
    type?: number;
    queue?: number;
    due?: number;
    ivl?: number;
    factor?: number;
    reps?: number;
    lapses?: number;
  }[];
  revlog?: {
    id: number;
    cid: number;
    ease: number;
    ivl: number;
    factor: number;
    type?: number;
  }[];
}

/**
 * Builds a valid `.apkg` ZIP archive containing a standard 5-page SQLite3 `collection.anki21` database.
 * Runs in both browser/jsdom and Node without any native dependencies.
 */
export function buildTestApkgArchive(spec: TestApkgFixtureSpec): Uint8Array {
  const pageSize = 4096;
  const db = new Uint8Array(pageSize * 5);
  const encoder = new TextEncoder();

  // SQLite 100-byte header on page 1
  db.set(encoder.encode('SQLite format 3\0'), 0);
  const hdrView = new DataView(db.buffer);
  hdrView.setUint16(16, pageSize, false);
  db[18] = 1;
  db[19] = 1;
  db[20] = 0; // reserved space
  db[21] = 64;
  db[22] = 32;
  db[23] = 32;
  hdrView.setUint32(28, 5, false); // 5 pages
  hdrView.setUint32(40, 1, false);
  hdrView.setUint32(44, 4, false);
  hdrView.setUint32(56, 1, false); // UTF-8

  // Page 1: sqlite_master
  writeLeafTablePage(db.subarray(0, pageSize), 100, [
    { rowid: 1, cols: ['table', 'col', 'col', 2, 'CREATE TABLE col (...)'] },
    { rowid: 2, cols: ['table', 'notes', 'notes', 3, 'CREATE TABLE notes (...)'] },
    { rowid: 3, cols: ['table', 'cards', 'cards', 4, 'CREATE TABLE cards (...)'] },
    { rowid: 4, cols: ['table', 'revlog', 'revlog', 5, 'CREATE TABLE revlog (...)'] },
  ]);

  const crt = spec.crtSeconds ?? Math.floor(new Date('2026-01-01T04:00:00Z').getTime() / 1000);
  const models = {
    '1001': { id: 1001, name: 'Basic', type: 0 },
    '1002': { id: 1002, name: 'Cloze', type: 1 },
  };
  const decks = {
    '1': { id: 1, name: 'Default' },
    '2001': { id: 2001, name: spec.deckName ?? 'Anki Accounting Deck' },
  };

  // Page 2: col
  writeLeafTablePage(db.subarray(pageSize, pageSize * 2), 0, [
    {
      rowid: 1,
      cols: [null, crt, crt * 1000, 0, 11, 0, 0, 0, '{}', JSON.stringify(models), JSON.stringify(decks), '{}', '{}'],
    },
  ]);

  // Page 3: notes
  writeLeafTablePage(
    db.subarray(pageSize * 2, pageSize * 3),
    0,
    spec.notes.map((n) => ({
      rowid: n.id,
      cols: [
        null,
        `guid-${n.id}`,
        n.isCloze ? 1002 : 1001,
        crt,
        0,
        n.tags ? ` ${n.tags.trim()} ` : '',
        `${n.front}\x1f${n.back}`,
        n.front,
        0,
        0,
        '',
      ],
    })),
  );

  // Page 4: cards
  const cardDefs =
    spec.cards ??
    spec.notes.map((n, i) => ({
      id: 600 + i + 1,
      nid: n.id,
      ord: 0,
      type: 0,
      queue: 0,
      due: i + 1,
      ivl: 0,
      factor: 2500,
      reps: 0,
      lapses: 0,
    }));

  writeLeafTablePage(
    db.subarray(pageSize * 3, pageSize * 4),
    0,
    cardDefs.map((c) => ({
      rowid: c.id,
      cols: [
        null,
        c.nid,
        2001,
        c.ord ?? 0,
        crt,
        0,
        c.type ?? 0,
        c.queue ?? 0,
        c.due ?? 1,
        c.ivl ?? 0,
        c.factor ?? 2500,
        c.reps ?? 0,
        c.lapses ?? 0,
        0,
        0,
        0,
        0,
        '',
      ],
    })),
  );

  // Page 5: revlog
  writeLeafTablePage(
    db.subarray(pageSize * 4, pageSize * 5),
    0,
    (spec.revlog ?? []).map((r) => ({
      rowid: r.id,
      cols: [null, r.cid, 0, r.ease, r.ivl, 1, r.factor, 4000, r.type ?? 1],
    })),
  );

  return buildZipArchive([{ name: 'collection.anki21', data: db }]);
}
