import type { Deck, Folder, SRSCard } from '../../types';
import { canonicalJson, type Snapshot, type SnapshotPayload } from './snapshot';

export type SnapshotDataInput =
  | Snapshot
  | SnapshotPayload
  | { decks: Deck[]; folders?: Folder[] };

export type CurrentDataInput =
  | SnapshotPayload
  | { decks: Deck[]; folders?: Folder[] };

export interface DeckCardDiff {
  deckId: string;
  deckName: string;
  addedCardIds: string[];
  removedCardIds: string[];
  changedCardIds: string[];
  unchangedCardIds: string[];
  /** Alias: Cards in snapshot not in current (cards that will be restored) */
  toRestoreCardIds: string[];
  /** Alias: Cards in current not in snapshot (cards created since backup) */
  addedSinceSnapshotCardIds: string[];
  counts: {
    added: number;
    removed: number;
    changed: number;
    unchanged: number;
    snapshotTotal: number;
    currentTotal: number;
  };
}

export interface MovedDeckDiff {
  deckId: string;
  deckName: string;
  snapshotFolderId?: string;
  currentFolderId?: string;
}

export interface DeletedDeckDiff {
  deckId: string;
  deckName: string;
  cardCount: number;
  folderId?: string;
}

export interface AddedDeckDiff {
  deckId: string;
  deckName: string;
  cardCount: number;
  folderId?: string;
}

export interface EmptyDeckDiff {
  deckId: string;
  deckName: string;
  source: 'snapshot' | 'current' | 'both';
}

export interface RestoreDiffCounts {
  addedCards: number;
  removedCards: number;
  changedCards: number;
  unchangedCards: number;
  movedDecks: number;
  deletedDecks: number;
  addedDecks: number;
  emptyDecks: number;
}

export interface RestoreDiff {
  decks: DeckCardDiff[];
  movedDecks: MovedDeckDiff[];
  deletedDecks: DeletedDeckDiff[];
  addedDecks: AddedDeckDiff[];
  emptyDecks: EmptyDeckDiff[];
  counts: RestoreDiffCounts;
  /** Overall list of card IDs to restore (in snapshot, missing from current) */
  cardsToRestore: string[];
  /** Overall list of card IDs added since snapshot (in current, missing from snapshot) */
  cardsAddedSinceBackup: string[];
}

function extractDecks(input: SnapshotDataInput | CurrentDataInput): Deck[] {
  if ('data' in input && input.data && typeof input.data === 'object' && Array.isArray((input.data as SnapshotPayload).decks)) {
    return (input.data as SnapshotPayload).decks;
  }
  if ('decks' in input && Array.isArray(input.decks)) {
    return input.decks;
  }
  return [];
}

function areCardsIdentical(a: SRSCard, b: SRSCard): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

export function diffSnapshot(
  snapshot: SnapshotDataInput,
  current: CurrentDataInput
): RestoreDiff {
  const snapDecks = extractDecks(snapshot);
  const curDecks = extractDecks(current);

  const snapDeckMap = new Map<string, Deck>();
  for (const deck of snapDecks) {
    snapDeckMap.set(deck.id, deck);
  }

  const curDeckMap = new Map<string, Deck>();
  for (const deck of curDecks) {
    curDeckMap.set(deck.id, deck);
  }

  // 1. Deck-level analysis
  const deletedDecks: DeletedDeckDiff[] = [];
  for (const sDeck of snapDecks) {
    if (!curDeckMap.has(sDeck.id)) {
      deletedDecks.push({
        deckId: sDeck.id,
        deckName: sDeck.name,
        cardCount: sDeck.cards.length,
        folderId: sDeck.folderId,
      });
    }
  }

  const addedDecks: AddedDeckDiff[] = [];
  for (const cDeck of curDecks) {
    if (!snapDeckMap.has(cDeck.id)) {
      addedDecks.push({
        deckId: cDeck.id,
        deckName: cDeck.name,
        cardCount: cDeck.cards.length,
        folderId: cDeck.folderId,
      });
    }
  }

  const movedDecks: MovedDeckDiff[] = [];
  for (const sDeck of snapDecks) {
    const cDeck = curDeckMap.get(sDeck.id);
    if (cDeck && sDeck.folderId !== cDeck.folderId) {
      movedDecks.push({
        deckId: sDeck.id,
        deckName: cDeck.name || sDeck.name,
        snapshotFolderId: sDeck.folderId,
        currentFolderId: cDeck.folderId,
      });
    }
  }

  // All distinct deck IDs in deterministic order (snap decks first, then cur decks)
  const seenDeckIds = new Set<string>();
  const allDeckIds: string[] = [];
  for (const d of snapDecks) {
    if (!seenDeckIds.has(d.id)) {
      seenDeckIds.add(d.id);
      allDeckIds.push(d.id);
    }
  }
  for (const d of curDecks) {
    if (!seenDeckIds.has(d.id)) {
      seenDeckIds.add(d.id);
      allDeckIds.push(d.id);
    }
  }

  const emptyDecks: EmptyDeckDiff[] = [];
  for (const deckId of allDeckIds) {
    const sDeck = snapDeckMap.get(deckId);
    const cDeck = curDeckMap.get(deckId);
    const sEmpty = sDeck ? sDeck.cards.length === 0 : false;
    const cEmpty = cDeck ? cDeck.cards.length === 0 : false;

    if (sEmpty || cEmpty) {
      let source: 'snapshot' | 'current' | 'both';
      if (sEmpty && cEmpty) {
        source = 'both';
      } else if (sEmpty) {
        source = 'snapshot';
      } else {
        source = 'current';
      }

      emptyDecks.push({
        deckId,
        deckName: cDeck?.name || sDeck?.name || '',
        source,
      });
    }
  }

  // 2. Card-level analysis per deck
  const decks: DeckCardDiff[] = [];
  const allCardsToRestore: string[] = [];
  const allCardsAddedSinceBackup: string[] = [];

  for (const deckId of allDeckIds) {
    const sDeck = snapDeckMap.get(deckId);
    const cDeck = curDeckMap.get(deckId);
    const sCards = sDeck ? sDeck.cards : [];
    const cCards = cDeck ? cDeck.cards : [];

    const sCardMap = new Map<string, SRSCard>();
    for (const card of sCards) {
      sCardMap.set(card.id, card);
    }

    const cCardMap = new Map<string, SRSCard>();
    for (const card of cCards) {
      cCardMap.set(card.id, card);
    }

    const addedCardIds: string[] = [];
    for (const card of cCards) {
      if (!sCardMap.has(card.id)) {
        addedCardIds.push(card.id);
      }
    }

    const removedCardIds: string[] = [];
    for (const card of sCards) {
      if (!cCardMap.has(card.id)) {
        removedCardIds.push(card.id);
      }
    }

    const changedCardIds: string[] = [];
    const unchangedCardIds: string[] = [];
    for (const cCard of cCards) {
      const sCard = sCardMap.get(cCard.id);
      if (sCard) {
        if (areCardsIdentical(sCard, cCard)) {
          unchangedCardIds.push(cCard.id);
        } else {
          changedCardIds.push(cCard.id);
        }
      }
    }

    allCardsToRestore.push(...removedCardIds);
    allCardsAddedSinceBackup.push(...addedCardIds);

    decks.push({
      deckId,
      deckName: cDeck?.name || sDeck?.name || '',
      addedCardIds,
      removedCardIds,
      changedCardIds,
      unchangedCardIds,
      toRestoreCardIds: removedCardIds,
      addedSinceSnapshotCardIds: addedCardIds,
      counts: {
        added: addedCardIds.length,
        removed: removedCardIds.length,
        changed: changedCardIds.length,
        unchanged: unchangedCardIds.length,
        snapshotTotal: sCards.length,
        currentTotal: cCards.length,
      },
    });
  }

  let totalAddedCards = 0;
  let totalRemovedCards = 0;
  let totalChangedCards = 0;
  let totalUnchangedCards = 0;

  for (const d of decks) {
    totalAddedCards += d.counts.added;
    totalRemovedCards += d.counts.removed;
    totalChangedCards += d.counts.changed;
    totalUnchangedCards += d.counts.unchanged;
  }

  return {
    decks,
    movedDecks,
    deletedDecks,
    addedDecks,
    emptyDecks,
    counts: {
      addedCards: totalAddedCards,
      removedCards: totalRemovedCards,
      changedCards: totalChangedCards,
      unchangedCards: totalUnchangedCards,
      movedDecks: movedDecks.length,
      deletedDecks: deletedDecks.length,
      addedDecks: addedDecks.length,
      emptyDecks: emptyDecks.length,
    },
    cardsToRestore: allCardsToRestore,
    cardsAddedSinceBackup: allCardsAddedSinceBackup,
  };
}
