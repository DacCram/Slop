/**
 * src/lib/repo/readers.ts
 * Shared, backend-independent read helpers over an AppData value.
 */
import type { AppData, Deck, Folder, ReviewLogEntry, SRSCard } from '../../types';

export function readersFor(getData: () => AppData) {
  return {
    getFolders: (): Folder[] => getData().folders ?? [],
    getFolder: (id: string | null | undefined): Folder | undefined =>
      id ? (getData().folders ?? []).find((f) => f.id === id) : undefined,
    getDecks: (): Deck[] => getData().decks,
    getDeck: (id: string | null | undefined): Deck | undefined => (id ? getData().decks.find((d) => d.id === id) : undefined),
    getCards: (deckId: string): SRSCard[] => getData().decks.find((d) => d.id === deckId)?.cards ?? [],
    getReviewLog: (deckId: string, cardId: string): ReviewLogEntry[] =>
      getData().decks.find((d) => d.id === deckId)?.cards.find((c) => c.id === cardId)?.history ?? [],
    getStatsDays: (): Record<string, number> => getData().stats.days,
  };
}
