import { createRequire } from 'node:module';
import { deflateRawSync } from 'node:zlib';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildTestApkgArchive,
  buildZipArchive,
  formatAnkiCloze,
  isApkgFileName,
  parseApkg,
  sanitizeAnkiHtml,
} from './apkg';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: any };

/**
 * Helper: builds a genuine SQLite3 binary file using Node's built-in `node:sqlite` (libsqlite3)
 * and packages it into an `.apkg` ZIP archive (supporting both Store and Deflate compression).
 */
function buildRealAnkiApkgBuffer(options?: {
  useDeflate?: boolean;
  entryName?: 'collection.anki2' | 'collection.anki21';
  extraEntries?: { name: string; data: Uint8Array }[];
}): Uint8Array {
  const dir = mkdtempSync(join(tmpdir(), 'slopcards-apkg-test-'));
  const dbPath = join(dir, 'collection.sqlite');
  try {
    const db = new DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE col (
        id integer primary key,
        crt integer not null,
        mod integer not null,
        scm integer not null,
        ver integer not null,
        dty integer not null,
        usn integer not null,
        ls integer not null,
        conf text not null,
        models text not null,
        decks text not null,
        dconf text not null,
        tags text not null
      );
      CREATE TABLE notes (
        id integer primary key,
        guid text not null,
        mid integer not null,
        mod integer not null,
        usn integer not null,
        tags text not null,
        flds text not null,
        sfld integer not null,
        csum integer not null,
        flags integer not null,
        data text not null
      );
      CREATE TABLE cards (
        id integer primary key,
        nid integer not null,
        did integer not null,
        ord integer not null,
        mod integer not null,
        usn integer not null,
        type integer not null,
        queue integer not null,
        due integer not null,
        ivl integer not null,
        factor integer not null,
        reps integer not null,
        lapses integer not null,
        left integer not null,
        odue integer not null,
        odid integer not null,
        flags integer not null,
        data text not null
      );
      CREATE TABLE revlog (
        id integer primary key,
        cid integer not null,
        usn integer not null,
        ease integer not null,
        ivl integer not null,
        lastIvl integer not null,
        factor integer not null,
        time integer not null,
        type integer not null
      );
    `);

    const crtSeconds = Math.floor(new Date('2026-01-01T04:00:00Z').getTime() / 1000);
    const models = {
      '1001': {
        id: 1001,
        name: 'Basic',
        type: 0,
        flds: [
          { name: 'Front', ord: 0 },
          { name: 'Back', ord: 1 },
        ],
      },
      '1002': {
        id: 1002,
        name: 'Cloze',
        type: 1,
        flds: [
          { name: 'Text', ord: 0 },
          { name: 'Extra', ord: 1 },
        ],
      },
    };
    const decks = {
      '1': { id: 1, name: 'Default' },
      '2001': { id: 2001, name: 'AC116::Financial Accounting' },
    };

    db.prepare(
      `INSERT INTO col VALUES (1, ?, ?, 0, 11, 0, 0, 0, '{}', ?, ?, '{}', '{}')`,
    ).run(crtSeconds, crtSeconds * 1000, JSON.stringify(models), JSON.stringify(decks));

    // Note 1: Basic card with HTML formatting, entities, and media references
    db.prepare(
      `INSERT INTO notes VALUES (501, 'guid1', 1001, ?, 0, ' accounting balance-sheet ', ?, 'What is Equity?', 0, 0, '')`,
    ).run(
      crtSeconds,
      '<div>What is <b>Equity</b>?</div><br><img src="balance_sheet.png">[sound:equity.mp3]\x1f<p>Assets &minus; Liabilities = &pound;1,200 &amp; residual interest.</p>',
    );

    // Note 2: Cloze deletion card with hint and Extra field
    db.prepare(
      `INSERT INTO notes VALUES (502, 'guid2', 1002, ?, 0, ' accruals ', ?, 'Accrued expense', 0, 0, '')`,
    ).run(
      crtSeconds,
      'An {{c1::accrued expense::liability or asset?}} is recognised before {{c2::cash is paid}}.\x1f<div>Measured under IAS 1 accrual accounting.</div>',
    );

    // Note 3: Suspended card
    db.prepare(
      `INSERT INTO notes VALUES (503, 'guid3', 1001, ?, 0, '', ?, 'Suspended Q', 0, 0, '')`,
    ).run(crtSeconds, 'What is goodwill impairment?\x1fAnnual impairment test under IAS 36.');

    // Card 1: Review card (type=2, queue=2, due=30 days after crt, ivl=21, factor=2350, reps=6, lapses=1)
    db.prepare(
      `INSERT INTO cards VALUES (601, 501, 2001, 0, ?, 0, 2, 2, 30, 21, 2350, 6, 1, 0, 0, 0, 0, '')`,
    ).run(crtSeconds);

    // Card 2: Learning card from Cloze c1 (ord=0, type=1, queue=1, ivl=-300, factor=2500, reps=1, lapses=0)
    db.prepare(
      `INSERT INTO cards VALUES (602, 502, 2001, 0, ?, 0, 1, 1, ?, -300, 2500, 1, 0, 0, 0, 0, 0, '')`,
    ).run(crtSeconds, crtSeconds + 600);

    // Card 3: Suspended review card (type=2, queue=-1, ivl=10, factor=1900, reps=3, lapses=2)
    db.prepare(
      `INSERT INTO cards VALUES (603, 503, 2001, 0, ?, 0, 2, -1, 15, 10, 1900, 3, 2, 0, 0, 0, 0, '')`,
    ).run(crtSeconds);

    // Revlog entries for Card 1 (601)
    const rev1Time = crtSeconds * 1000 + 86_400_000;
    const rev2Time = crtSeconds * 1000 + 7 * 86_400_000;
    db.prepare(`INSERT INTO revlog VALUES (?, 601, 0, 3, 6, 1, 2500, 4500, 1)`).run(rev1Time);
    db.prepare(`INSERT INTO revlog VALUES (?, 601, 0, 2, 21, 6, 2350, 5200, 1)`).run(rev2Time);

    db.close();

    const sqliteBytes = new Uint8Array(readFileSync(dbPath));
    const entryName = options?.entryName ?? 'collection.anki21';
    const useDeflate = options?.useDeflate ?? true;

    const entries = [
      {
        name: entryName,
        data: sqliteBytes,
        compress: useDeflate,
        deflateFn: (raw: Uint8Array) => new Uint8Array(deflateRawSync(raw)),
      },
      {
        name: 'media',
        data: new TextEncoder().encode(JSON.stringify({ '0': 'balance_sheet.png', '1': 'equity.mp3' })),
        compress: useDeflate,
        deflateFn: (raw: Uint8Array) => new Uint8Array(deflateRawSync(raw)),
      },
      ...(options?.extraEntries ?? []).map((e) => ({
        ...e,
        compress: useDeflate,
        deflateFn: (raw: Uint8Array) => new Uint8Array(deflateRawSync(raw)),
      })),
    ];

    return buildZipArchive(entries);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('Anki .apkg Importer & Sanitizer (src/lib/import/apkg.ts)', () => {
  describe('HTML, Entity, Media & Cloze Sanitization', () => {
    it('converts <br>, <div>, <p> to newlines, strips HTML tags, decode entities, and strips media with count', () => {
      const raw =
        '<div>Dr Purchases &pound;1,000<br/>Dr VAT &pound;200</div><p>Cr Trade Payables &pound;1,200 &amp; settled</p><img src="invoice.png">[sound:ding.mp3]';
      const res = sanitizeAnkiHtml(raw);
      expect(res.text).toBe('Dr Purchases £1,000\nDr VAT £200\nCr Trade Payables £1,200 & settled');
      expect(res.skippedMedia).toBe(2);
      expect(res.text).not.toContain('<');
      expect(res.text).not.toContain('[sound:');
    });

    it('converts {{c1::answer::hint}} and {{c2::other}} cloze deletions into clean question and answer text', () => {
      const rawText = 'The {{c1::accruals concept::accounting principle}} matches {{c2::revenues and expenses}}.';
      const c1 = formatAnkiCloze(rawText, '', 0);
      expect(c1.front).toBe('The [... (accounting principle)] matches revenues and expenses.');
      expect(c1.back).toContain('accruals concept');

      const c2 = formatAnkiCloze(rawText, 'IAS 1 note', 1);
      expect(c2.front).toBe('The accruals concept matches [...].');
      expect(c2.back).toContain('revenues and expenses');
      expect(c2.back).toContain('IAS 1 note');
    });

    it('recognizes .apkg filenames case-insensitively', () => {
      expect(isApkgFileName('Financial_Accounting.apkg')).toBe(true);
      expect(isApkgFileName('DECK.APKG')).toBe(true);
      expect(isApkgFileName('notes.csv')).toBe(false);
    });
  });

  describe('Real SQLite3 Binary & ZIP (.apkg) Parsing', () => {
    it('parses deflated collection.anki21 SQLite3 binary as fresh new cards by default (includeScheduling = false)', () => {
      const apkgBytes = buildRealAnkiApkgBuffer({ useDeflate: true, entryName: 'collection.anki21' });
      const result = parseApkg(apkgBytes, { includeScheduling: false });

      expect(result.deckName).toBe('AC116 - Financial Accounting');
      expect(result.cards).toHaveLength(3);
      expect(result.skippedMediaCount).toBe(2);

      // Card 1: Basic HTML card sanitized
      const c1 = result.cards[0];
      expect(c1.front).toBe('What is Equity?');
      expect(c1.back).toBe('Assets − Liabilities = £1,200 & residual interest.');
      expect(c1.tags).toEqual(['accounting', 'balance-sheet']);
      expect(c1.srsCard.state).toBe('new');
      expect(c1.srsCard.reps).toBe(0);
      expect(c1.srsCard.interval).toBe(0);
      expect(c1.srsCard.easeFactor).toBe(2.5);
      expect(c1.srsCard.history).toEqual([]);

      // Card 2: Cloze c1 formatted cleanly
      const c2 = result.cards[1];
      expect(c2.front).toBe('An [... (liability or asset?)] is recognised before cash is paid.');
      expect(c2.back).toContain('accrued expense');
      expect(c2.back).toContain('Measured under IAS 1 accrual accounting.');
      expect(c2.tags).toEqual(['accruals']);
    });

    it('bridges Anki scheduling data (ivl, factor permille, reps, lapses, queue, revlog) when includeScheduling = true', () => {
      const apkgBytes = buildRealAnkiApkgBuffer({ useDeflate: false, entryName: 'collection.anki2' });
      const result = parseApkg(apkgBytes, { includeScheduling: true });

      expect(result.cards).toHaveLength(3);
      expect(result.scheduledCardCount).toBeGreaterThanOrEqual(2);

      // Card 1: Review card (ivl=21, factor=2350 -> 2.35, reps=6, lapses=1, 2 revlog entries)
      const srs1 = result.cards[0].srsCard;
      expect(srs1.state).toBe('review');
      expect(srs1.interval).toBe(21);
      expect(srs1.easeFactor).toBeCloseTo(2.35, 2);
      expect(srs1.reps).toBe(6);
      expect(srs1.lapses).toBe(1);
      expect(srs1.dueDate).toBe('2026-01-31'); // 30 days after 2026-01-01
      expect(srs1.history).toHaveLength(2);
      expect(srs1.history?.[0].r).toBe(3);
      expect(srs1.history?.[1].r).toBe(2);

      // Card 2: Learning card
      const srs2 = result.cards[1].srsCard;
      expect(srs2.state).toBe('learning');
      expect(srs2.reps).toBe(1);

      // Card 3: Suspended card (queue = -1 -> hidden = true, factor = 1900 -> 1.9)
      const srs3 = result.cards[2].srsCard;
      expect(srs3.hidden).toBe(true);
      expect(srs3.easeFactor).toBeCloseTo(1.9, 2);
      expect(srs3.lapses).toBe(2);
    });

    it('handles multi-page SQLite3 B-tree tables and overflow payloads (>200 cards)', () => {
      const dir = mkdtempSync(join(tmpdir(), 'slopcards-apkg-large-'));
      const dbPath = join(dir, 'large.sqlite');
      try {
        const db = new DatabaseSync(dbPath);
        db.exec(`
          PRAGMA page_size = 1024;
          CREATE TABLE col (id integer primary key, crt integer, mod integer, scm integer, ver integer, dty integer, usn integer, ls integer, conf text, models text, decks text, dconf text, tags text);
          CREATE TABLE notes (id integer primary key, guid text, mid integer, mod integer, usn integer, tags text, flds text, sfld integer, csum integer, flags integer, data text);
          CREATE TABLE cards (id integer primary key, nid integer, did integer, ord integer, mod integer, usn integer, type integer, queue integer, due integer, ivl integer, factor integer, reps integer, lapses integer, left integer, odue integer, odid integer, flags integer, data text);
          CREATE TABLE revlog (id integer primary key, cid integer, usn integer, ease integer, ivl integer, lastIvl integer, factor integer, time integer, type integer);
        `);
        const models = { '1': { id: 1, name: 'Basic', type: 0, flds: [{ name: 'Q', ord: 0 }, { name: 'A', ord: 1 }] } };
        const decks = { '1': { id: 1, name: 'Audit & Assurance Large Set' } };
        db.prepare(`INSERT INTO col VALUES (1, 1700000000, 1700000000, 0, 11, 0, 0, 0, '{}', ?, ?, '{}', '{}')`).run(
          JSON.stringify(models),
          JSON.stringify(decks),
        );

        const insNote = db.prepare(`INSERT INTO notes VALUES (?, ?, 1, 1700000000, 0, 'isa', ?, '', 0, 0, '')`);
        const insCard = db.prepare(`INSERT INTO cards VALUES (?, ?, 1, 0, 1700000000, 0, 2, 2, 10, ?, 2500, 3, 0, 0, 0, 0, 0, '')`);
        const longAnswerSuffix = '  -  ' + 'Detailed audit evidence verification procedure under ISA 500. '.repeat(25);

        for (let i = 1; i <= 150; i++) {
          insNote.run(i, `g${i}`, `Question #${i}\x1fAnswer #${i}${longAnswerSuffix}`);
          insCard.run(1000 + i, i, i);
        }
        db.close();

        const sqliteBytes = new Uint8Array(readFileSync(dbPath));
        const zipBytes = buildZipArchive([
          {
            name: 'collection.anki21',
            data: sqliteBytes,
            compress: true,
            deflateFn: (raw) => new Uint8Array(deflateRawSync(raw)),
          },
        ]);

        const parsed = parseApkg(zipBytes, { includeScheduling: true });
        expect(parsed.cards).toHaveLength(150);
        expect(parsed.cards[0].front).toBe('Question #1');
        expect(parsed.cards[149].front).toBe('Question #150');
        expect(parsed.cards[149].back).toContain('Answer #150');
        expect(parsed.cards[149].srsCard.interval).toBe(150);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('parses programmatic .apkg fixtures built via buildTestApkgArchive in browser/jsdom environments', () => {
      const archive = buildTestApkgArchive({
        deckName: 'Management Accounting::Variance Analysis',
        notes: [
          {
            id: 10,
            front: '<div>Sales price variance formula?</div><img src="formula.png">',
            back: '(Actual Price &minus; Standard Price) &times; Actual Quantity',
            tags: 'variance costing',
          },
          {
            id: 11,
            front: 'A favourable material usage variance occurs when {{c1::actual usage < standard usage::comparison}}.',
            back: 'Check wastage and material grade.',
            isCloze: true,
          },
        ],
        cards: [
          { id: 100, nid: 10, type: 2, queue: 2, due: 12, ivl: 14, factor: 2400, reps: 4, lapses: 1 },
          { id: 101, nid: 11, type: 0, queue: 0, due: 1, ivl: 0, factor: 2500, reps: 0, lapses: 0 },
        ],
        revlog: [
          { id: 1700001000000, cid: 100, ease: 3, ivl: 14, factor: 2400, type: 1 },
        ],
      });

      const freshRes = parseApkg(archive, { includeScheduling: false });
      expect(freshRes.deckName).toBe('Management Accounting - Variance Analysis');
      expect(freshRes.cards).toHaveLength(2);
      expect(freshRes.skippedMediaCount).toBe(1);
      expect(freshRes.cards[0].front).toBe('Sales price variance formula?');
      expect(freshRes.cards[0].back).toBe('(Actual Price − Standard Price) × Actual Quantity');
      expect(freshRes.cards[0].srsCard.state).toBe('new');
      expect(freshRes.cards[1].front).toContain('[... (comparison)]');

      const schedRes = parseApkg(archive, { includeScheduling: true });
      expect(schedRes.scheduledCardCount).toBe(1);
      expect(schedRes.cards[0].srsCard.state).toBe('review');
      expect(schedRes.cards[0].srsCard.interval).toBe(14);
      expect(schedRes.cards[0].srsCard.easeFactor).toBeCloseTo(2.4, 2);
      expect(schedRes.cards[0].srsCard.reps).toBe(4);
      expect(schedRes.cards[0].srsCard.lapses).toBe(1);
      expect(schedRes.cards[0].srsCard.history).toHaveLength(1);
    });
  });
});
