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

  return `${sanitized || 'deck'}.csv`;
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
    const row: { question: string; answer: string; tags?: string } = {
      question: card.front,
      answer: card.back,
    };
    if (options?.includeTags && card.tags && card.tags.length > 0) {
      row.tags = card.tags.join(' ');
    }
    return row;
  });

  return exportToCsv(rows, { delimiter: options?.delimiter });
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
