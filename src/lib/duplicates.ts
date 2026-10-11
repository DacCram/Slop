/**
 * Duplicate Flashcard Detection and Resolution Engine
 */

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
      const primaryIdx = group.cardIndices[0];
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

      // Remove the subsequent duplicates
      for (let i = 1; i < group.cardIndices.length; i++) {
        indicesToRemove.add(group.cardIndices[i]);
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
