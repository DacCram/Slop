/**
 * src/lib/backup/export.ts
 * Deck CSV export with RFC 4180 quoting.
 * Reuses the canonical CSV serializer from src/lib/import/roundtrip.ts.
 */

import type { Deck, SRSCard } from '../../types';
import { exportToCsv } from '../import/roundtrip';

export interface DeckCsvExportOptions {
  includeTags?: boolean;
  delimiter?: string;
  safeForSpreadsheets?: boolean;
}

export interface DeckCsvExportResult {
  deckId: string;
  deckName: string;
  filename: string;
  csv: string;
}

/**
 * Sanitizes a deck name for use as a file system-safe CSV filename.
 * Replaces illegal characters (/ \ : * ? " < > |) with ' - '.
 * Guards against Windows reserved device names (CON, PRN, AUX, NUL, COM1-9, LPT1-9) and dot paths.
 */
export function getDeckCsvFilename(deckName: string): string {
  const trimmed = deckName.trim();
  if (!trimmed) {
    return 'deck.csv';
  }
  const sanitized = trimmed
    .replace(/[/\\:*?"<>|]+/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim();

  const base = sanitized.replace(/\.csv$/i, '');
  if (!base || /^\.+$/.test(base)) {
    return 'deck.csv';
  }

  const WINDOWS_RESERVED = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
  if (WINDOWS_RESERVED.test(base)) {
    return `deck_${base}.csv`;
  }

  return `${base}.csv`;
}

/**
 * Exports a single deck to a Question,Answer CSV string with RFC 4180 quoting.
 * Preserves exact text without modifying or inventing data.
 */
export function exportDeckToCsv(
  deck: Deck | { cards: SRSCard[] },
  options?: DeckCsvExportOptions
): string {
  const cards = deck.cards || [];
  const rows = cards.map((card) => {
    const row: { question: string; answer: string; tags?: string; hidden?: boolean } = {
      question: card.front,
      answer: card.back,
    };
    if (options?.includeTags && card.tags && card.tags.length > 0) {
      row.tags = card.tags.join(' ');
    }
    if (card.hidden) {
      row.hidden = true;
    }
    return row;
  });

  return exportToCsv(rows, { delimiter: options?.delimiter, safeForSpreadsheets: options?.safeForSpreadsheets });
}

/**
 * Exports multiple decks into an array of individual CSV files.
 */
export function exportAllDecksToCsv(
  decks: Deck[],
  options?: DeckCsvExportOptions
): DeckCsvExportResult[] {
  return decks.map((deck) => ({
    deckId: deck.id,
    deckName: deck.name,
    filename: getDeckCsvFilename(deck.name),
    csv: exportDeckToCsv(deck, options),
  }));
}
