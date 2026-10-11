import type { ParsedCard, SRSCard } from '../types';
import { createCard } from './storage';

export interface SmartMergeDiff {
  newCards: ParsedCard[];
  updatedCards: { existing: SRSCard; newBack: string; newTags?: string[] }[];
  unchangedCards: SRSCard[];
  removedCards: SRSCard[];
}

export interface SmartMergeResult {
  cards: SRSCard[];
  diff: {
    added: number;
    updated: number;
    unchanged: number;
    removed: number;
  };
}

/**
 * Normalizes question/term text for robust matching across varied whitespace & casing.
 */
export function normalizeKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Computes a smart diff comparing incoming cards against existing cards:
 * - Existing cards matched by Front/Question text retain SM-2 scheduling history.
 * - If answer text differs, it is marked as updated while keeping SRS stats.
 * - New questions are marked as additions.
 * - Existing cards missing from incoming are marked as removed (optional toggle).
 */
export function computeSmartMergeDiff(
  existingCards: SRSCard[],
  incomingCards: ParsedCard[],
): SmartMergeDiff {
  const existingMap = new Map<string, SRSCard>();
  existingCards.forEach((c) => {
    const key = normalizeKey(c.front);
    if (!existingMap.has(key)) {
      existingMap.set(key, c);
    }
  });

  const matchedExistingIds = new Set<string>();
  const newCards: ParsedCard[] = [];
  const updatedCards: { existing: SRSCard; newBack: string; newTags?: string[] }[] = [];
  const unchangedCards: SRSCard[] = [];

  for (const incoming of incomingCards) {
    const key = normalizeKey(incoming.front);
    const existing = existingMap.get(key);

    if (existing) {
      matchedExistingIds.add(existing.id);
      const backChanged = existing.back.trim() !== incoming.back.trim();
      const tagsChanged = incoming.tags && incoming.tags.length > 0 &&
        JSON.stringify(incoming.tags) !== JSON.stringify(existing.tags ?? []);

      if (backChanged || tagsChanged) {
        updatedCards.push({
          existing,
          newBack: incoming.back,
          newTags: incoming.tags && incoming.tags.length > 0 ? incoming.tags : existing.tags,
        });
      } else {
        unchangedCards.push(existing);
      }
    } else {
      newCards.push(incoming);
    }
  }

  const removedCards = existingCards.filter((c) => !matchedExistingIds.has(c.id));

  return {
    newCards,
    updatedCards,
    unchangedCards,
    removedCards,
  };
}

/**
 * Applies smart merge to return a new SRSCard array preserving scheduling stats.
 */
export function applySmartMerge(
  existingCards: SRSCard[],
  incomingCards: ParsedCard[],
  removeMissing: boolean = false,
): SmartMergeResult {
  const diff = computeSmartMergeDiff(existingCards, incomingCards);

  // Map of existing IDs to updated cards
  const updatedMap = new Map<string, SRSCard>();
  diff.updatedCards.forEach(({ existing, newBack, newTags }) => {
    updatedMap.set(existing.id, {
      ...existing,
      back: newBack,
      tags: newTags ?? existing.tags,
    });
  });

  const finalCards: SRSCard[] = [];

  // 1. Keep existing cards in their original order (with updates applied)
  for (const existing of existingCards) {
    if (diff.removedCards.some((r) => r.id === existing.id)) {
      if (!removeMissing) {
        finalCards.push(existing);
      }
    } else if (updatedMap.has(existing.id)) {
      finalCards.push(updatedMap.get(existing.id)!);
    } else {
      finalCards.push(existing);
    }
  }

  // 2. Append new cards
  for (const incoming of diff.newCards) {
    finalCards.push(createCard(incoming.front, incoming.back, incoming.tags));
  }

  return {
    cards: finalCards,
    diff: {
      added: diff.newCards.length,
      updated: diff.updatedCards.length,
      unchanged: diff.unchangedCards.length,
      removed: removeMissing ? diff.removedCards.length : 0,
    },
  };
}
