/**
 * Duplicate Flashcard Detection and Resolution Engine
 */

import type { Deck, SRSCard } from '../types';

export interface DuplicateCardRef {
  id?: string;
  index: number;
  front: string;
  back: string;
}

export interface DuplicateGroup {
  normalizedKey: string;
  cardIndices: number[]; // 0-based indices in the card array
  cardIds?: string[];
  cards: DuplicateCardRef[];
  type: 'exact' | 'question-only'; // exact match vs same question with different answers
}

/**
 * Flexible, case-insensitive normalization function.
 * Strips punctuation, quotes, symbols, and collapses whitespace.
 */
export function normalizeText(text: string): string {
  return (text ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^\w\s]/g, '')   // strip punctuation/symbols (?, !, ., quotes)
    .replace(/\s+/g, ' ');      // collapse multiple whitespace
}

/**
 * Finds all groups of duplicate cards by comparing normalized Front / Question text.
 */
export function findDuplicateGroups<T extends { id?: string; front: string; back: string }>(
  cards: T[],
): DuplicateGroup[] {
  const map = new Map<string, { indices: number[]; cards: DuplicateCardRef[] }>();

  cards.forEach((card, idx) => {
    const key = normalizeText(card.front);
    if (!key) return; // skip empty questions
    if (!map.has(key)) {
      map.set(key, { indices: [], cards: [] });
    }
    const entry = map.get(key)!;
    entry.indices.push(idx);
    entry.cards.push({
      id: card.id,
      index: idx,
      front: card.front,
      back: card.back,
    });
  });

  const duplicateGroups: DuplicateGroup[] = [];

  map.forEach((entry, key) => {
    if (entry.indices.length > 1) {
      // Check if all answers are identical (normalized)
      const firstBackNorm = normalizeText(entry.cards[0].back);
      const isExact = entry.cards.every((c) => normalizeText(c.back) === firstBackNorm);

      duplicateGroups.push({
        normalizedKey: key,
        cardIndices: entry.indices,
        cardIds: entry.cards.map((c) => c.id).filter(Boolean) as string[],
        cards: entry.cards,
        type: isExact ? 'exact' : 'question-only',
      });
    }
  });

  return duplicateGroups;
}

/**
 * Batch resolve duplicate cards according to a resolution strategy:
 * - 'keep-first': For every duplicate question group, retain only the first card (drop subsequent).
 * - 'keep-last': For every duplicate question group, retain only the last card (drop earlier).
 * - 'merge': For duplicate groups, retain the first card with all unique definitions joined, drop others.
 * - 'exact-only': Only remove exact duplicates (same question and same answer), leaving question-only variants untouched.
 */
export function resolveDuplicates<T extends { id?: string; front: string; back: string; tags?: string[] }>(
  cards: T[],
  strategy: 'keep-first' | 'keep-last' | 'merge' | 'exact-only',
): {
  resolvedCards: T[];
  removedIndices: number[];
  mergedIndices: number[];
} {
  const groups = findDuplicateGroups(cards);
  if (groups.length === 0) {
    return { resolvedCards: [...cards], removedIndices: [], mergedIndices: [] };
  }

  const indicesToRemove = new Set<number>();
  const mergedCardsMap = new Map<number, T>();

  for (const group of groups) {
    if (strategy === 'exact-only') {
      if (group.type === 'exact') {
        // Keep the first card, mark all others for removal
        for (let i = 1; i < group.cardIndices.length; i++) {
          indicesToRemove.add(group.cardIndices[i]);
        }
      }
      continue;
    }

    if (strategy === 'keep-first') {
      // Keep the first card in the group, remove others
      for (let i = 1; i < group.cardIndices.length; i++) {
        indicesToRemove.add(group.cardIndices[i]);
      }
    } else if (strategy === 'keep-last') {
      // Keep the last card in the group, remove earlier ones
      for (let i = 0; i < group.cardIndices.length - 1; i++) {
        indicesToRemove.add(group.cardIndices[i]);
      }
    } else if (strategy === 'merge') {
      // Pick the primary card: prefer the card with the most mature study progress
      // (higher reps, review state, or FSRS stability data) so scheduling is maintained.
      let primaryIdx = group.cardIndices[0];
      let bestCard = cards[primaryIdx] as any;
      const getCardScore = (c: any) =>
        (c?.reps || 0) + (c?.state === 'review' ? 100 : c?.state === 'learning' ? 10 : 0) + (c?.fsrs ? 50 : 0);

      for (let i = 1; i < group.cardIndices.length; i++) {
        const candidateIdx = group.cardIndices[i];
        const candidate = cards[candidateIdx] as any;
        if (getCardScore(candidate) > getCardScore(bestCard)) {
          primaryIdx = candidateIdx;
          bestCard = candidate;
        }
      }
      const primaryCard = cards[primaryIdx];

      // Collect all unique answer variations
      const uniqueAnswers: string[] = [];
      const seenAnswers = new Set<string>();

      for (const cardRef of group.cards) {
        const normBack = normalizeText(cardRef.back);
        if (!seenAnswers.has(normBack) && cardRef.back.trim()) {
          seenAnswers.add(normBack);
          uniqueAnswers.push(cardRef.back.trim());
        }
      }

      // Format merged answers cleanly
      let mergedBack: string;
      if (uniqueAnswers.length === 1) {
        mergedBack = uniqueAnswers[0];
      } else {
        // Numbered list if multiple distinct answers
        mergedBack = uniqueAnswers
          .map((ans, i) => (uniqueAnswers.length > 1 ? `${i + 1}. ${ans}` : ans))
          .join('\n');
      }

      // Merge tags if present
      const allTags = Array.from(
        new Set(group.cards.flatMap((c) => {
          const original = cards[c.index];
          return original.tags ?? [];
        })),
      );

      mergedCardsMap.set(primaryIdx, {
        ...primaryCard,
        back: mergedBack,
        tags: allTags.length > 0 ? allTags : primaryCard.tags,
      });

      // Remove all other duplicate cards in the group except the primary one
      for (const idx of group.cardIndices) {
        if (idx !== primaryIdx) {
          indicesToRemove.add(idx);
        }
      }
    }
  }

  const resolvedCards: T[] = [];
  const removedIndices = Array.from(indicesToRemove).sort((a, b) => a - b);
  const mergedIndices = Array.from(mergedCardsMap.keys()).sort((a, b) => a - b);

  cards.forEach((card, idx) => {
    if (indicesToRemove.has(idx)) {
      return;
    }
    if (mergedCardsMap.has(idx)) {
      resolvedCards.push(mergedCardsMap.get(idx)!);
    } else {
      resolvedCards.push(card);
    }
  });

  return {
    resolvedCards,
    removedIndices,
    mergedIndices,
  };
}

// ---------------------------------------------------------------------------
// Smart Duplicate & Near-Duplicate Engine
// ---------------------------------------------------------------------------

export type SmartDuplicateKind = 'exact' | 'conflicting-answer' | 'near-duplicate' | 'reversed';

export interface SmartDuplicateCardRef {
  card: SRSCard;
  deckId: string;
  deckName: string;
  indexInDeck: number;
  progressScore: number;
}

export interface SmartDuplicateGroup {
  id: string;
  kind: SmartDuplicateKind;
  similarity: number;
  recommendedKeepCardId: string;
  items: SmartDuplicateCardRef[];
}

function buildBigramMap(s: string): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const bg = s.slice(i, i + 2);
    map.set(bg, (map.get(bg) ?? 0) + 1);
  }
  return map;
}

/**
 * Computes text similarity in [0, 1] by combining normalized token Jaccard similarity
 * and normalized character-bigram Dice coefficient (0.5 * jaccard + 0.5 * dice).
 * Returns 1 when normalized strings are equal and non-empty.
 */
export function computeTextSimilarity(a: string, b: string): number {
  const normA = normalizeText(a);
  const normB = normalizeText(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const tokensA = new Set(normA.split(' ').filter(Boolean));
  const tokensB = new Set(normB.split(' ').filter(Boolean));
  let tokenIntersection = 0;
  tokensA.forEach((tok) => {
    if (tokensB.has(tok)) tokenIntersection++;
  });
  const tokenUnion = tokensA.size + tokensB.size - tokenIntersection;
  const jaccard = tokenUnion === 0 ? 0 : tokenIntersection / tokenUnion;

  let dice = 0;
  if (normA.length >= 2 && normB.length >= 2) {
    const bigramsA = buildBigramMap(normA);
    let bigramIntersection = 0;
    for (let i = 0; i < normB.length - 1; i++) {
      const bg = normB.slice(i, i + 2);
      const count = bigramsA.get(bg) ?? 0;
      if (count > 0) {
        bigramIntersection++;
        bigramsA.set(bg, count - 1);
      }
    }
    const totalBigrams = (normA.length - 1) + (normB.length - 1);
    dice = totalBigrams === 0 ? 0 : (2 * bigramIntersection) / totalBigrams;
  }

  return Math.max(0, Math.min(1, 0.5 * jaccard + 0.5 * dice));
}

/**
 * Scores a card's SRS review history so the card with strongest progress is preserved.
 */
export function cardProgressRank(card: SRSCard): number {
  return (
    (card.reps ?? 0) * 100 +
    (card.fsrs?.reps ?? 0) * 100 +
    (card.history?.length ?? 0) * 50 +
    (card.interval ?? 0) +
    (card.fsrs?.stability ?? 0)
  );
}

class UnionFind {
  private parent: number[];
  private rank: number[];

  constructor(n: number) {
    this.parent = Array.from({ length: n }, (_, i) => i);
    this.rank = new Array<number>(n).fill(0);
  }

  find(x: number): number {
    while (this.parent[x] !== x) {
      this.parent[x] = this.parent[this.parent[x]];
      x = this.parent[x];
    }
    return x;
  }

  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    if (this.rank[ra] < this.rank[rb]) {
      this.parent[ra] = rb;
    } else if (this.rank[ra] > this.rank[rb]) {
      this.parent[rb] = ra;
    } else {
      this.parent[rb] = ra;
      this.rank[ra]++;
    }
  }
}

interface IndexedSmartRef {
  ref: SmartDuplicateCardRef;
  normFront: string;
  normBack: string;
  frontTokens: string[];
  globalIndex: number;
}

interface PairEdge {
  i: number;
  j: number;
  kind: SmartDuplicateKind;
  similarity: number;
}

/**
 * Detects exact, conflicting-answer, reversed, and near-duplicate cards within or across decks.
 * Uses Union-Find connected components so overlapping pairs form clean, disjoint groups.
 */
export function findSmartDuplicateGroups(
  decks: Deck[],
  options?: { threshold?: number; includeCrossDeck?: boolean },
): SmartDuplicateGroup[] {
  const threshold = options?.threshold ?? 0.78;
  const includeCrossDeck = options?.includeCrossDeck ?? false;

  const entries: IndexedSmartRef[] = [];
  for (const deck of decks) {
    if (
      deck.isTemporaryExamSet ||
      deck.expiresAfterDate ||
      /\[temp\]/i.test(deck.name) ||
      /\bexam speedrun\b/i.test(deck.name)
    ) {
      continue;
    }
    deck.cards.forEach((card, indexInDeck) => {
      const normFront = normalizeText(card.front);
      if (!normFront) return;
      const normBack = normalizeText(card.back);
      const frontTokens = Array.from(new Set(normFront.split(' ').filter(Boolean)));
      entries.push({
        ref: {
          card,
          deckId: deck.id,
          deckName: deck.name,
          indexInDeck,
          progressScore: cardProgressRank(card),
        },
        normFront,
        normBack,
        frontTokens,
        globalIndex: entries.length,
      });
    });
  }

  const n = entries.length;
  if (n < 2) return [];

  const tokenIndex = new Map<string, number[]>();
  const normBackIndex = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    for (const tok of entries[i].frontTokens) {
      let arr = tokenIndex.get(tok);
      if (!arr) {
        arr = [];
        tokenIndex.set(tok, arr);
      }
      arr.push(i);
    }
    if (entries[i].normBack) {
      let arr = normBackIndex.get(entries[i].normBack);
      if (!arr) {
        arr = [];
        normBackIndex.set(entries[i].normBack, arr);
      }
      arr.push(i);
    }
  }

  // Because computeTextSimilarity = 0.5 * jaccard + 0.5 * dice and dice <= 1,
  // any pair achieving similarity > 0.5 MUST share at least one normalized token.
  const canUseTokenPruning = Math.min(threshold, 0.65) > 0.5;
  const uf = new UnionFind(n);
  const edges: PairEdge[] = [];

  const evaluatePair = (i: number, j: number) => {
    const a = entries[i];
    const b = entries[j];
    if (!includeCrossDeck && a.ref.deckId !== b.ref.deckId) return;

    let kind: SmartDuplicateKind | null = null;
    let similarity = 0;

    if (a.normFront === b.normFront) {
      kind = a.normBack === b.normBack ? 'exact' : 'conflicting-answer';
      similarity = 100;
    } else if (a.normBack && b.normBack && a.normFront === b.normBack && a.normBack === b.normFront) {
      kind = 'reversed';
      similarity = 92;
    } else {
      const frontSim = computeTextSimilarity(a.ref.card.front, b.ref.card.front);
      if (frontSim >= threshold) {
        kind = 'near-duplicate';
        similarity = Math.round(frontSim * 100);
      } else if (frontSim >= 0.65) {
        const backSim = computeTextSimilarity(a.ref.card.back, b.ref.card.back);
        if (backSim >= 0.72) {
          kind = 'near-duplicate';
          similarity = Math.round(((frontSim + backSim) / 2) * 100);
        }
      }
    }

    if (kind) {
      uf.union(i, j);
      edges.push({ i, j, kind, similarity });
    }
  };

  for (let i = 0; i < n; i++) {
    if (canUseTokenPruning) {
      const candidates = new Set<number>();
      for (const tok of entries[i].frontTokens) {
        const list = tokenIndex.get(tok);
        if (!list) continue;
        for (const j of list) {
          if (j > i) candidates.add(j);
        }
      }
      const reversedMatches = normBackIndex.get(entries[i].normFront);
      if (reversedMatches) {
        for (const j of reversedMatches) {
          if (j > i) candidates.add(j);
        }
      }
      const sortedCandidates = Array.from(candidates).sort((a, b) => a - b);
      for (const j of sortedCandidates) {
        evaluatePair(i, j);
      }
    } else {
      for (let j = i + 1; j < n; j++) {
        evaluatePair(i, j);
      }
    }
  }

  const components = new Map<number, IndexedSmartRef[]>();
  for (let i = 0; i < n; i++) {
    const root = uf.find(i);
    let comp = components.get(root);
    if (!comp) {
      comp = [];
      components.set(root, comp);
    }
    comp.push(entries[i]);
  }

  const edgesByRoot = new Map<number, PairEdge[]>();
  for (const edge of edges) {
    const root = uf.find(edge.i);
    let list = edgesByRoot.get(root);
    if (!list) {
      list = [];
      edgesByRoot.set(root, list);
    }
    list.push(edge);
  }

  const groups: SmartDuplicateGroup[] = [];

  components.forEach((compEntries, root) => {
    if (compEntries.length < 2) return;

    const compEdges = edgesByRoot.get(root) ?? [];
    const firstFront = compEntries[0].normFront;
    const firstBack = compEntries[0].normBack;
    const allSameFront = compEntries.every((e) => e.normFront === firstFront);
    const allSameBack = compEntries.every((e) => e.normBack === firstBack);

    let kind: SmartDuplicateKind = 'near-duplicate';
    let similarity = compEdges.reduce((max, e) => Math.max(max, e.similarity), 0);

    if (allSameFront && allSameBack) {
      kind = 'exact';
      similarity = 100;
    } else if (allSameFront) {
      kind = 'conflicting-answer';
      similarity = 100;
    } else if (compEdges.some((e) => e.kind === 'reversed')) {
      kind = 'reversed';
      similarity = 92;
    } else if (compEdges.some((e) => e.kind === 'conflicting-answer')) {
      kind = 'conflicting-answer';
    }

    const sortedEntries = [...compEntries].sort((a, b) => {
      if (b.ref.progressScore !== a.ref.progressScore) {
        return b.ref.progressScore - a.ref.progressScore;
      }
      if (a.ref.indexInDeck !== b.ref.indexInDeck) {
        return a.ref.indexInDeck - b.ref.indexInDeck;
      }
      const backDiff = b.ref.card.back.trim().length - a.ref.card.back.trim().length;
      if (backDiff !== 0) return backDiff;
      return a.globalIndex - b.globalIndex;
    });

    const items = sortedEntries.map((e) => e.ref);
    const recommendedKeepCardId = items[0].card.id;
    const idParts = items
      .map((it) => `${it.deckId}:${it.card.id}`)
      .sort();

    groups.push({
      id: `sdg-${idParts.join('|')}`,
      kind,
      similarity,
      recommendedKeepCardId,
      items,
    });
  });

  groups.sort((a, b) => {
    if (b.similarity !== a.similarity) return b.similarity - a.similarity;
    return (a.items[0]?.indexInDeck ?? 0) - (b.items[0]?.indexInDeck ?? 0);
  });

  return groups;
}

/**
 * Resolves smart duplicate groups across one or more decks.
 * Always preserves the recommendedKeepCardId card and merges unique tags from removed cards.
 * For 'merge-answers', distinct normalized back definitions are joined with "\n---\n".
 */
export function applySmartDuplicateResolution(
  decks: Deck[],
  groups: SmartDuplicateGroup[],
  strategy: 'keep-best' | 'merge-answers',
): { updatedDecks: Map<string, SRSCard[]>; removedCount: number; mergedCount: number } {
  const updatedDecks = new Map<string, SRSCard[]>();
  if (groups.length === 0) {
    return { updatedDecks, removedCount: 0, mergedCount: 0 };
  }

  const deckById = new Map<string, Deck>(decks.map((d) => [d.id, d]));
  const removedKeys = new Set<string>();
  const cardReplacements = new Map<string, SRSCard>();
  let removedCount = 0;
  let mergedCount = 0;

  const makeKey = (deckId: string, cardId: string, indexInDeck: number) =>
    `${deckId}::${indexInDeck}::${cardId}`;

  for (const group of groups) {
    if (group.items.length < 2) continue;

    const keepItem =
      group.items.find((it) => it.card.id === group.recommendedKeepCardId) ?? group.items[0];
    const orderedItems = [keepItem, ...group.items.filter((it) => it !== keepItem)];

    // Merge unique tags across all items in the group
    const mergedTags: string[] = [];
    const seenTags = new Set<string>();
    for (const it of orderedItems) {
      for (const rawTag of it.card.tags ?? []) {
        const trimmed = rawTag.trim();
        const lower = trimmed.toLowerCase();
        if (trimmed && !seenTags.has(lower)) {
          seenTags.add(lower);
          mergedTags.push(trimmed);
        }
      }
    }

    let nextBack = keepItem.card.back;
    if (strategy === 'merge-answers') {
      const uniqueBacks: string[] = [];
      const seenBacks = new Set<string>();
      for (const it of orderedItems) {
        const trimmedBack = it.card.back.trim();
        const normBack = normalizeText(trimmedBack);
        if (trimmedBack && !seenBacks.has(normBack)) {
          seenBacks.add(normBack);
          uniqueBacks.push(trimmedBack);
        }
      }
      if (uniqueBacks.length > 1) {
        nextBack = uniqueBacks.join('\n---\n');
        mergedCount++;
      } else if (uniqueBacks.length === 1) {
        nextBack = uniqueBacks[0];
      }
    }

    const nextCard: SRSCard = {
      ...keepItem.card,
      back: nextBack,
      tags: mergedTags.length > 0 ? mergedTags : keepItem.card.tags,
    };

    const keepKey = makeKey(keepItem.deckId, keepItem.card.id, keepItem.indexInDeck);
    if (
      nextCard.back !== keepItem.card.back ||
      JSON.stringify(nextCard.tags ?? []) !== JSON.stringify(keepItem.card.tags ?? [])
    ) {
      cardReplacements.set(keepKey, nextCard);
    }

    for (const dropItem of orderedItems.slice(1)) {
      const deckExists = deckById.get(dropItem.deckId);
      if (!deckExists) continue;
      const dropKey = makeKey(dropItem.deckId, dropItem.card.id, dropItem.indexInDeck);
      if (!removedKeys.has(dropKey)) {
        removedKeys.add(dropKey);
        removedCount++;
      }
    }
  }

  for (const deck of decks) {
    let changed = false;
    const nextCards: SRSCard[] = [];
    deck.cards.forEach((card, idx) => {
      const key = makeKey(deck.id, card.id, idx);
      if (removedKeys.has(key)) {
        changed = true;
        return;
      }
      const replacement = cardReplacements.get(key);
      if (replacement) {
        changed = true;
        nextCards.push(replacement);
      } else {
        nextCards.push(card);
      }
    });
    if (changed) {
      updatedDecks.set(deck.id, nextCards);
    }
  }

  return { updatedDecks, removedCount, mergedCount };
}
