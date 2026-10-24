/**
 * src/lib/games/oddOneOut.ts
 * Odd One Out Game Engine:
 * Discrimination training for MCQ exams. Shows 4 cards where 3 belong to the same
 * topic/deck/tag and 1 is the outlier, followed by a 1-line discrimination explanation.
 * Zero em dashes allowed in UI copy.
 */

import type { Deck, SRSCard } from '../../types';
import { shuffle } from '../util';

export interface OddOneOutOption {
  cardId: string;
  text: string;
  isOdd: boolean;
  deckTitle: string;
}

export interface OddOneOutRound {
  id: string;
  commonTheme: string;
  options: OddOneOutOption[];
  outlierCardId: string;
  explanation: string;
}

function getDeckName(d: Deck): string {
  return d.name || d.title || 'Deck';
}

/**
 * Generates an Odd One Out discrimination round from available decks.
 */
export function generateOddOneOutRound(
  decks: Deck[],
  roundIndex = 1,
): OddOneOutRound | null {
  const eligibleDecks = decks.filter((d) => d.cards.filter((c) => !c.hidden).length >= 3);
  if (eligibleDecks.length === 0) return null;

  // Case 1: Multiple decks available (cross-topic discrimination)
  if (decks.length >= 2) {
    const mainDeck = shuffle(eligibleDecks)[0];
    const otherDecks = decks.filter((d) => d.id !== mainDeck.id && d.cards.filter((c) => !c.hidden).length >= 1);

    if (otherDecks.length > 0) {
      const outlierDeck = shuffle(otherDecks)[0];
      const mainCards = shuffle(mainDeck.cards.filter((c) => !c.hidden)).slice(0, 3);
      const outlierCard = shuffle(outlierDeck.cards.filter((c) => !c.hidden))[0];

      const mainTitle = getDeckName(mainDeck);
      const outlierTitle = getDeckName(outlierDeck);

      const options: OddOneOutOption[] = shuffle([
        ...mainCards.map((c) => ({
          cardId: c.id,
          text: c.front.trim(),
          isOdd: false,
          deckTitle: mainTitle,
        })),
        {
          cardId: outlierCard.id,
          text: outlierCard.front.trim(),
          isOdd: true,
          deckTitle: outlierTitle,
        },
      ]);

      return {
        id: `round-${roundIndex}-${Date.now()}`,
        commonTheme: mainTitle,
        options,
        outlierCardId: outlierCard.id,
        explanation: `Outlier: "${outlierCard.front.trim()}" belongs to ${outlierTitle}, whereas the other 3 belong to ${mainTitle}.`,
      };
    }
  }

  // Case 2: Single deck with >= 4 cards (inter-card discrimination)
  const singleDeck = eligibleDecks[0];
  const activeCards = singleDeck.cards.filter((c) => !c.hidden);
  if (activeCards.length < 4) return null;

  const singleTitle = getDeckName(singleDeck);

  // Check if tags exist for grouping
  const taggedCards = activeCards.filter((c) => c.tags && c.tags.length > 0);
  if (taggedCards.length >= 3) {
    const tagMap = new Map<string, SRSCard[]>();
    for (const c of taggedCards) {
      for (const t of c.tags || []) {
        const list = tagMap.get(t) || [];
        list.push(c);
        tagMap.set(t, list);
      }
    }

    const viableTags = Array.from(tagMap.entries()).filter(([_, list]) => list.length >= 3);
    if (viableTags.length > 0) {
      const [themeTag, sameCards] = shuffle(viableTags)[0];
      const otherCards = activeCards.filter((c) => !c.tags?.includes(themeTag));

      if (otherCards.length > 0) {
        const mainCards = shuffle(sameCards).slice(0, 3);
        const outlierCard = shuffle(otherCards)[0];

        const options: OddOneOutOption[] = shuffle([
          ...mainCards.map((c) => ({
            cardId: c.id,
            text: c.front.trim(),
            isOdd: false,
            deckTitle: singleTitle,
          })),
          {
            cardId: outlierCard.id,
            text: outlierCard.front.trim(),
            isOdd: true,
            deckTitle: singleTitle,
          },
        ]);

        return {
          id: `round-${roundIndex}-${Date.now()}`,
          commonTheme: `#${themeTag}`,
          options,
          outlierCardId: outlierCard.id,
          explanation: `Outlier: "${outlierCard.front.trim()}" is not tagged with #${themeTag}, whereas the other 3 cards are.`,
        };
      }
    }
  }

  // Fallback: Pick 3 cards and 1 random distractor
  const picked = shuffle(activeCards).slice(0, 4);
  const outlier = picked[3];
  const options: OddOneOutOption[] = shuffle([
    { cardId: picked[0].id, text: picked[0].front.trim(), isOdd: false, deckTitle: singleTitle },
    { cardId: picked[1].id, text: picked[1].front.trim(), isOdd: false, deckTitle: singleTitle },
    { cardId: picked[2].id, text: picked[2].front.trim(), isOdd: false, deckTitle: singleTitle },
    { cardId: outlier.id, text: outlier.front.trim(), isOdd: true, deckTitle: singleTitle },
  ]);

  return {
    id: `round-${roundIndex}-${Date.now()}`,
    commonTheme: singleTitle,
    options,
    outlierCardId: outlier.id,
    explanation: `Outlier: "${outlier.front.trim()}" is the designated outlier for this discrimination round.`,
  };
}
