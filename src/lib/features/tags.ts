/**
 * src/lib/features/tags.ts
 * Pure functional module for card categorization tags, extraction, and tag-filtered study sessions.
 * No React, side effects, or mutations.
 */

import type { SRSCard } from '../../types';

export interface TagSummary {
  tag: string;
  count: number;
}

/**
 * Normalizes a tag string:
 * - Strips all leading `#` characters
 * - Trims whitespace
 * - Lowercases for case-insensitive matching
 */
export function normalizeTag(tag: string): string {
  if (!tag) return '';
  return tag.replace(/^#+/, '').trim().toLowerCase();
}

/**
 * Parses tags from a comma-separated or whitespace-separated string, or array of strings.
 * Returns a deduplicated array of clean normalized tags preserving order.
 */
export function parseTags(input: string | string[]): string[] {
  if (!input) return [];

  const rawList: string[] = Array.isArray(input)
    ? input
    : input.split(/[, ]+/);

  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of rawList) {
    const clean = normalizeTag(raw);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      result.push(clean);
    }
  }

  return result;
}

/**
 * Extracts and aggregates all unique tags across a set of cards,
 * sorted by frequency descending (then alphabetically).
 */
export function extractAllTags(cards: SRSCard[]): TagSummary[] {
  if (!cards || cards.length === 0) return [];

  const counts = new Map<string, number>();

  for (const card of cards) {
    const cardTags = card.tags ?? [];
    const seenOnCard = new Set<string>();

    for (const t of cardTags) {
      const clean = normalizeTag(t);
      if (clean && !seenOnCard.has(clean)) {
        seenOnCard.add(clean);
        counts.set(clean, (counts.get(clean) ?? 0) + 1);
      }
    }
  }

  const summaries: TagSummary[] = Array.from(counts.entries()).map(([tag, count]) => ({
    tag,
    count,
  }));

  // Sort by count desc, then alphabetically
  summaries.sort((a, b) => {
    if (b.count !== a.count) {
      return b.count - a.count;
    }
    return a.tag.localeCompare(b.tag);
  });

  return summaries;
}

/**
 * Filters a collection of cards by selected tags.
 * - If selectedTags is empty, returns cards unmodified.
 * - 'any' mode: Card must contain at least one of the selected tags.
 * - 'all' mode: Card must contain all of the selected tags.
 */
export function filterCardsByTags(
  cards: SRSCard[],
  selectedTags: string[],
  matchMode: 'any' | 'all' = 'any'
): SRSCard[] {
  if (!selectedTags || selectedTags.length === 0) {
    return cards;
  }

  const normalizedTargets = parseTags(selectedTags);
  if (normalizedTargets.length === 0) {
    return cards;
  }

  const targetSet = new Set(normalizedTargets);

  return cards.filter((card) => {
    const cardTags = new Set((card.tags ?? []).map(normalizeTag).filter(Boolean));

    if (matchMode === 'any') {
      for (const target of targetSet) {
        if (cardTags.has(target)) return true;
      }
      return false;
    }

    // 'all' mode: all target tags must be present
    for (const target of targetSet) {
      if (!cardTags.has(target)) return false;
    }
    return true;
  });
}

/**
 * Adds a tag to a card immutably without duplicating.
 */
export function addTagToCard(card: SRSCard, tag: string): SRSCard {
  const clean = normalizeTag(tag);
  if (!clean) return card;

  const currentTags = card.tags ?? [];
  const normalizedCurrent = currentTags.map(normalizeTag);

  if (normalizedCurrent.includes(clean)) {
    return card;
  }

  return {
    ...card,
    tags: [...currentTags, clean],
  };
}

/**
 * Removes a tag from a card immutably.
 */
export function removeTagFromCard(card: SRSCard, tag: string): SRSCard {
  const clean = normalizeTag(tag);
  if (!clean || !card.tags || card.tags.length === 0) return card;

  return {
    ...card,
    tags: card.tags.filter((t) => normalizeTag(t) !== clean),
  };
}
