import { describe, expect, it } from 'vitest';
import type { Deck, SRSCard } from '../types';
import {
  applyFolderAiSyncPlan,
  computeFolderAiSyncPlan,
  exportFolderToAiCsv,
  parseFolderAiCsv,
} from './folderAiSync';

function makeCard(overrides: Partial<SRSCard> & { id: string; front: string; back: string }): SRSCard {
  return {
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-11-21',
    state: 'new',
    ...overrides,
  };
}

function makeDeck(id: string, name: string, cards: SRSCard[]): Deck {
  return {
    id,
    name,
    folderId: 'folder-1',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    cards,
    settings: { newPerDay: 20, reviewsPerDay: 200 },
    daily: { date: '2026-11-21', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
  };
}

describe('Folder AI CSV Export & Lossless Progress-Preserving Sync', () => {
  const learnedCard = makeCard({
    id: 'card-learned-1',
    front: 'What is Accrual Accounting?',
    back: 'Records revenue when earned.',
    reps: 5,
    interval: 18,
    easeFactor: 2.6,
    dueDate: '2026-12-09',
    state: 'review',
    lapses: 1,
    fsrs: {
      stability: 22.4,
      difficulty: 4.8,
      state: 'Review',
      lapses: 1,
      reps: 5,
      due: 1796774400000,
      scheduledDays: 18,
    },
    history: [{ t: 1795000000000, r: 3, ivl: 18, ef: 2.6, s: 'review' }],
    tags: ['ch1'],
  });

  const dueCard = makeCard({
    id: 'card-due-2',
    front: 'What is Matching Principle?',
    back: 'Match expenses to revenues in the same period.',
    reps: 2,
    interval: 4,
    dueDate: '2026-11-21',
    state: 'learning',
  });

  const newCard = makeCard({
    id: 'card-new-3',
    front: 'Obsolete term',
    back: 'To be removed by AI.',
    reps: 0,
    interval: 0,
    state: 'new',
  });

  const hiddenCard = makeCard({
    id: 'card-hidden-4',
    front: 'Hidden note card',
    back: 'Kept out of active study.',
    hidden: true,
    reps: 1,
    interval: 3,
    state: 'review',
  });

  const decks: Deck[] = [
    makeDeck('deck-1', 'Week 1 Basics', [learnedCard, dueCard, hiddenCard]),
    makeDeck('deck-2', 'Week 2 Extra', [newCard]),
  ];

  it('exports all decks in a folder including hidden cards marked as hidden', () => {
    const exported = exportFolderToAiCsv('AC116 Accounting', decks);
    expect(exported.filename).toBe('AC116 Accounting-ai-export.csv');
    expect(exported.deckCount).toBe(2);
    expect(exported.cardCount).toBe(4);
    expect(exported.learnedCount).toBe(3);
    expect(exported.hiddenCount).toBe(1);
    expect(exported.csv).toContain('card_id,deck,front,back,tags,hidden');
    expect(exported.csv).toContain('card-learned-1,Week 1 Basics,What is Accrual Accounting?');
    expect(exported.csv).toContain('card-hidden-4,Week 1 Basics,Hidden note card,Kept out of active study.,,hidden');
  });

  it('preserves 100% of FSRS/SM-2 progress and hidden markers when AI edits by card_id', () => {
    const aiCsv = [
      '```csv',
      'card_id,deck,front,back,tags,hidden',
      'card-learned-1,Week 1 Basics,"Explain the Accrual Basis of Accounting","Recognizes revenues when earned and expenses when incurred, regardless of cash flow.",ch1 core,',
      'card-due-2,Week 1 Basics,What is Matching Principle?,Match expenses to revenues in the same period.,,',
      'card-hidden-4,Week 1 Basics,Hidden note card (updated),Kept out of active study.,,hidden',
      ',Week 1 Basics,What is Prudence?,"Do not overstate assets/income or understate liabilities/expenses.",ch1,',
      ',Week 3 New Topic,What is Depreciation?,"Systematic allocation of depreciable amount over useful life.",ch3,hidden',
      '```',
    ].join('\n');

    const { rows, warnings } = parseFolderAiCsv(aiCsv, 'Week 1 Basics');
    expect(warnings).toHaveLength(0);
    expect(rows).toHaveLength(5);

    const plan = computeFolderAiSyncPlan(decks, rows, {
      removeMissing: true,
      protectLearnedFromRemoval: true,
    });

    expect(plan.edited).toHaveLength(2);
    expect(plan.unchanged).toHaveLength(1);
    expect(plan.added).toHaveLength(2);
    expect(plan.removed).toHaveLength(1); // card-new-3 (unlearned)
    expect(plan.removed[0].card.id).toBe('card-new-3');
    expect(plan.protectedFromRemoval).toHaveLength(0);

    const applied = applyFolderAiSyncPlan(decks, plan);
    const updatedDeck1 = applied.updatedDecks.get('deck-1')!;
    const updatedLearned = updatedDeck1.find((c) => c.id === 'card-learned-1')!;

    // Content updated
    expect(updatedLearned.front).toBe('Explain the Accrual Basis of Accounting');
    expect(updatedLearned.back).toContain('regardless of cash flow');
    expect(updatedLearned.tags).toEqual(['ch1', 'core']);

    // Hidden flag & progress preserved
    const updatedHidden = updatedDeck1.find((c) => c.id === 'card-hidden-4')!;
    expect(updatedHidden.front).toBe('Hidden note card (updated)');
    expect(updatedHidden.hidden).toBe(true);
    expect(updatedHidden.reps).toBe(1);
    expect(updatedHidden.interval).toBe(3);

    // Progress 100% preserved!
    expect(updatedLearned.reps).toBe(5);
    expect(updatedLearned.interval).toBe(18);
    expect(updatedLearned.dueDate).toBe('2026-12-09');
    expect(updatedLearned.state).toBe('review');
    expect(updatedLearned.fsrs?.stability).toBe(22.4);
    expect(updatedLearned.history).toHaveLength(1);

    // New deck created with hidden card respected
    expect(applied.newDecks).toHaveLength(1);
    expect(applied.newDecks[0].name).toBe('Week 3 New Topic');
    expect(applied.newDecks[0].cards).toHaveLength(1);
    expect(applied.newDecks[0].cards[0].hidden).toBe(true);

    // Unlearned card removed from deck-2
    expect(applied.updatedDecks.get('deck-2')).toHaveLength(0);
  });

  it('protects already learned/due cards from accidental deletion when AI omits them', () => {
    const aiCsv = [
      'card_id,deck,front,back,tags,hidden',
      ',Week 1 Basics,Brand New Card,Added by AI,,',
    ].join('\n');

    const { rows } = parseFolderAiCsv(aiCsv, 'Week 1 Basics');
    const plan = computeFolderAiSyncPlan(decks, rows, {
      removeMissing: true,
      protectLearnedFromRemoval: true,
    });

    // Learned, due & reviewed hidden cards are protected; only the unlearned card is removed
    expect(plan.protectedFromRemoval.map((p) => p.card.id)).toEqual([
      'card-learned-1',
      'card-due-2',
      'card-hidden-4',
    ]);
    expect(plan.removed.map((r) => r.card.id)).toEqual(['card-new-3']);

    const applied = applyFolderAiSyncPlan(decks, plan);
    const deck1Cards = applied.updatedDecks.get('deck-1')!;
    expect(deck1Cards.some((c) => c.id === 'card-learned-1')).toBe(true);
    expect(deck1Cards.some((c) => c.id === 'card-due-2')).toBe(true);
    expect(deck1Cards.some((c) => c.front === 'Brand New Card')).toBe(true);
  });

  it('falls back to matching by normalized front if AI drops card_id column', () => {
    const aiCsv = [
      'deck,front,back',
      'Week 1 Basics,  what is matching principle? ,Updated explanation from AI',
    ].join('\n');

    const { rows } = parseFolderAiCsv(aiCsv, 'Week 1 Basics');
    const plan = computeFolderAiSyncPlan(decks, rows, { removeMissing: false });

    expect(plan.edited).toHaveLength(1);
    expect(plan.edited[0].existing.id).toBe('card-due-2');

    const applied = applyFolderAiSyncPlan(decks, plan);
    const updatedDue = applied.updatedDecks.get('deck-1')!.find((c) => c.id === 'card-due-2')!;
    expect(updatedDue.back).toBe('Updated explanation from AI');
    expect(updatedDue.reps).toBe(2);
    expect(updatedDue.interval).toBe(4);
    expect(updatedDue.state).toBe('learning');
  });
});
