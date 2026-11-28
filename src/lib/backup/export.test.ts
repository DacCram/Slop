import { describe, it, expect } from 'vitest';
import type { Deck, SRSCard } from '../../types';
import { exportDeckToCsv, exportAllDecksToCsv, getDeckCsvFilename } from './export';

function makeCard(id: string, front: string, back: string, overrides: Partial<SRSCard> = {}): SRSCard {
  return {
    id,
    front,
    back,
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-12',
    state: 'new',
    ...overrides,
  };
}

function makeDeck(id: string, name: string, cards: SRSCard[] = []): Deck {
  return {
    id,
    name,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    cards,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-12', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
  };
}

describe('Deck CSV Export (export.ts)', () => {
  describe('Header and Basic Export', () => {
    it('generates standard Question,Answer CSV with header and trailing newline', () => {
      const cards = [
        makeCard('c1', 'Asset Definition', 'A resource controlled by the entity'),
        makeCard('c2', 'Liability Definition', 'A present obligation of the entity'),
      ];
      const deck = makeDeck('d1', 'IAS Framework', cards);

      const csv = exportDeckToCsv(deck);

      expect(csv).toBe(
        'Question,Answer\n' +
        'Asset Definition,A resource controlled by the entity\n' +
        'Liability Definition,A present obligation of the entity\n'
      );
    });

    it('exports an empty deck as only the header with newline', () => {
      const deck = makeDeck('d-empty', 'Empty Deck', []);

      const csv = exportDeckToCsv(deck);

      expect(csv).toBe('Question,Answer\n');
    });
  });

  describe('RFC 4180 Quoting and Accounting Figures', () => {
    it('properly quotes fields containing commas, including figures like £1,200', () => {
      const cards = [
        makeCard('c1', 'Purchase Invoice', 'Dr Purchases £1,000, Dr VAT £200 | Cr Trade Payables £1,200'),
      ];
      const deck = makeDeck('d1', 'Journals', cards);

      const csv = exportDeckToCsv(deck);

      expect(csv).toBe(
        'Question,Answer\n' +
        'Purchase Invoice,"Dr Purchases £1,000, Dr VAT £200 | Cr Trade Payables £1,200"\n'
      );
    });

    it('escapes existing double quotes as double-double quotes ("")', () => {
      const cards = [
        makeCard('c1', 'What does "IAS" mean?', 'International Accounting Standards'),
      ];
      const deck = makeDeck('d1', 'Acronyms', cards);

      const csv = exportDeckToCsv(deck);

      expect(csv).toBe(
        'Question,Answer\n' +
        '"What does ""IAS"" mean?",International Accounting Standards\n'
      );
    });

    it('properly quotes multi-line answers with embedded newlines', () => {
      const cards = [
        makeCard('c1', 'Three financial statements', '1. Income Statement\n2. Balance Sheet\n3. Cash Flow'),
      ];
      const deck = makeDeck('d1', 'Statements', cards);

      const csv = exportDeckToCsv(deck);

      expect(csv).toBe(
        'Question,Answer\n' +
        'Three financial statements,"1. Income Statement\n2. Balance Sheet\n3. Cash Flow"\n'
      );
    });

    it('handles legitimate zero and empty strings without rejecting or corrupting', () => {
      const cards = [
        makeCard('c1', 'Zero balance', '£0'),
        makeCard('c2', '', 'Empty front'),
        makeCard('c3', 'Empty back', ''),
      ];
      const deck = makeDeck('d1', 'Edge Cases', cards);

      const csv = exportDeckToCsv(deck);

      expect(csv).toBe(
        'Question,Answer\n' +
        'Zero balance,£0\n' +
        ',Empty front\n' +
        'Empty back,\n'
      );
    });
  });

  describe('Batch Export and Filename Sanitisation', () => {
    it('exports all decks individually with sanitized filenames', () => {
      const deckA = makeDeck('da', 'Financial Accounting / Intro', [makeCard('ca', 'Q1', 'A1')]);
      const deckB = makeDeck('db', 'Taxation & VAT (UK)', [makeCard('cb', 'Q2', 'A2')]);

      const exports = exportAllDecksToCsv([deckA, deckB]);

      expect(exports).toHaveLength(2);

      expect(exports[0].deckId).toBe('da');
      expect(exports[0].deckName).toBe('Financial Accounting / Intro');
      expect(exports[0].filename).toBe('Financial Accounting - Intro.csv');
      expect(exports[0].csv).toBe('Question,Answer\nQ1,A1\n');

      expect(exports[1].deckId).toBe('db');
      expect(exports[1].deckName).toBe('Taxation & VAT (UK)');
      expect(exports[1].filename).toBe('Taxation & VAT (UK).csv');
      expect(exports[1].csv).toBe('Question,Answer\nQ2,A2\n');
    });

    it('sanitizes illegal filesystem characters in deck names', () => {
      expect(getDeckCsvFilename('Deck / with : illegal * chars ?')).toBe('Deck - with - illegal - chars -.csv');
      expect(getDeckCsvFilename('')).toBe('deck.csv');
      expect(getDeckCsvFilename('   ')).toBe('deck.csv');
    });

    it('guards against Windows reserved device names and dot names (A1-1)', () => {
      expect(getDeckCsvFilename('CON')).toBe('deck_CON.csv');
      expect(getDeckCsvFilename('prn')).toBe('deck_prn.csv');
      expect(getDeckCsvFilename('AUX')).toBe('deck_AUX.csv');
      expect(getDeckCsvFilename('NUL')).toBe('deck_NUL.csv');
      expect(getDeckCsvFilename('COM1')).toBe('deck_COM1.csv');
      expect(getDeckCsvFilename('LPT9')).toBe('deck_LPT9.csv');
      expect(getDeckCsvFilename('con.csv')).toBe('deck_con.csv');
      expect(getDeckCsvFilename('.')).toBe('deck.csv');
      expect(getDeckCsvFilename('..')).toBe('deck.csv');
      expect(getDeckCsvFilename('...')).toBe('deck.csv');
    });

    it('exports tags column when includeTags option is enabled', () => {
      const cards = [
        makeCard('c1', 'Cash Book', 'Book of prime entry', { tags: ['accounting', 'books'] }),
      ];
      const deck = makeDeck('d1', 'Prime Entry', cards);

      const csvWithTags = exportDeckToCsv(deck, { includeTags: true });
      expect(csvWithTags).toBe(
        'Question,Answer,Tags,Hint,Notes\n' +
        'Cash Book,Book of prime entry,accounting books,,\n'
      );

      const csvWithoutTags = exportDeckToCsv(deck, { includeTags: false });
      expect(csvWithoutTags).toBe(
        'Question,Answer\n' +
        'Cash Book,Book of prime entry\n'
      );
    });

    it('preserves formula characters losslessly by default and escapes them when safeForSpreadsheets is enabled (A6-1)', () => {
      const cards = [
        makeCard('c1', '=SUM(A1:B1)', '-£500'),
        makeCard('c2', '+44 7000', '@tax_rate'),
      ];
      const deck = makeDeck('d1', 'Formula Deck', cards);

      // Default: 100% lossless, never prefixes or alters
      const losslessCsv = exportDeckToCsv(deck);
      expect(losslessCsv).toBe(
        'Question,Answer\n' +
        '=SUM(A1:B1),-£500\n' +
        '+44 7000,@tax_rate\n'
      );

      // Safe for spreadsheets: prefixes leading =, +, -, @ with single quote
      const safeCsv = exportDeckToCsv(deck, { safeForSpreadsheets: true });
      expect(safeCsv).toBe(
        'Question,Answer\n' +
        "'=SUM(A1:B1),'-£500\n" +
        "'+44 7000,'@tax_rate\n"
      );
    });

    it('includes hidden cards and marks them as hidden when present in a deck', () => {
      const cards = [
        makeCard('c1', 'Visible Term', 'Visible Def'),
        makeCard('c2', 'Hidden Term', 'Hidden Def', { hidden: true }),
      ];
      const deck = makeDeck('d-hidden', 'Mixed Visibility', cards);

      const csv = exportDeckToCsv(deck);
      expect(csv).toBe(
        'Question,Answer,Hidden\n' +
        'Visible Term,Visible Def,\n' +
        'Hidden Term,Hidden Def,hidden\n'
      );
    });
  });
});


