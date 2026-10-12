/** Shared deterministic fixtures for data-layer tests. */
import type { AppData, Deck, Folder, SRSCard } from '../../src/types';

/** Hostile and realistic accounting texts (mirrors the red-team hostile text set). */
export const HOSTILE_TEXTS: string[] = [
  '<script>alert("xss")</script><img src=x onerror=alert(1)>',
  '[Click here](javascript:alert(document.cookie))',
  'Dr Machinery £1,200 | Cr Bank £1,200',
  'Dr Inventory £100, Dr VAT £20 | Cr Payables £120',
  '\u202Eevil rtl\u202C and zero\u200Bwidth\uFEFF',
  'unpaired surrogate \uD800 and \uDFFF end',
  '=HYPERLINK("http://x","y")',
  '"quoted, with commas" and ""doubled""',
  'multi\nline\r\nanswer with\ttabs',
  'emoji 😀 and accents café — £ € ¥',
  '__proto__ constructor prototype',
  'A'.repeat(5000),
];

export function makeCard(over: Partial<SRSCard> & { id: string }): SRSCard {
  return {
    front: 'Question ' + over.id,
    back: 'Answer ' + over.id,
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-03-10',
    state: 'new',
    starred: false,
    tags: [],
    createdAt: 1_700_000_000_000,
    lapses: 0,
    history: [],
    ...over,
  };
}

export function makeDeck(over: Partial<Deck> & { id: string }): Deck {
  return {
    name: 'Deck ' + over.id,
    title: 'Deck ' + over.id,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    cards: [],
    settings: { newPerDay: 20, reviewsPerDay: 200 },
    daily: { date: '2026-03-10', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    ...over,
  };
}

export function makeFolder(over: Partial<Folder> & { id: string }): Folder {
  return { name: 'Folder ' + over.id, color: 'indigo', deckIds: [], createdAt: '2026-01-01T00:00:00.000Z', ...over };
}

export function makeData(over: Partial<AppData> = {}): AppData {
  return { version: 1, decks: [], folders: [], stats: { days: {} }, ...over };
}

/** Serialised legacy blob exactly as recall.data.v1 stores it. */
export function legacyBlob(over: { decks?: unknown[]; folders?: unknown[]; stats?: unknown } = {}): string {
  return JSON.stringify({ version: 1, decks: over.decks ?? [], folders: over.folders ?? [], stats: over.stats ?? { days: {} } });
}

/** A card with a realistic review history (all fields present). */
export function reviewedCard(id: string, reviews: number, startT = 1_700_000_000_000): SRSCard {
  const history = Array.from({ length: reviews }, (_, i) => ({
    t: startT + i * 86_400_000,
    r: ((i % 4) + 1) as 1 | 2 | 3 | 4,
    ivl: i,
    ef: 2.5 - (i % 5) * 0.05,
    s: (i === 0 ? 'new' : 'review') as 'new' | 'review',
  }));
  return makeCard({ id, reps: reviews, interval: reviews, state: 'review', history, lastReviewed: history.at(-1)?.t });
}
