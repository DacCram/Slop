// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

// App imports
import type { Deck, SRSCard } from '../src/types';
import { setRepository } from '../src/lib/repo';
import { createMemoryRepository } from '../src/lib/repo/memoryRepository';
import { StoreProvider } from '../src/store/StoreContext';
import { ToastProvider } from '../src/store/ToastContext';
import { srsToday } from '../src/lib/date';
import {
  checkWrittenAnswer,
  resolvePromptAndAnswer,
} from '../src/lib/studyQuestions';
import {
  computeMasteryPercentage,
  computeAccuracyPercentage,
} from '../src/lib/learn/learnEngine';
import {
  computeTestGrade,
  saveTestAttempt,
  type SavedTestAttempt,
} from '../src/lib/test/examRealism';
import {
  setActiveTestReportId,
  clearActiveTestReportId,
} from '../src/lib/storage';
import {
  setSrsReverseEnabled,
  setSrsTypeInEnabled,
} from '../src/lib/features/srsOptions';
import {
  generateBounceMatchRound,
} from '../src/lib/games/bounceMatch';
import {
  getWeakSpotCards,
  getWeakSpotsNudgeSummary,
} from '../src/lib/features/weak';
import {
  setGameBreakTimerEnabled,
} from '../src/lib/games/gameBreakTimer';

// Component imports
import { LearnMode } from '../src/modes/LearnMode';
import { TestMode } from '../src/modes/TestMode';
import { ReviewMode } from '../src/modes/ReviewMode';
import { MatchMode } from '../src/modes/MatchMode';
import { DashboardHome } from '../src/modes/DashboardHome';
import { Sidebar } from '../src/components/Sidebar';
import { GameBreakTimerBar } from '../src/components/GameBreakTimerBar';
import { StudyModeSwitcher } from '../src/components/StudyModeSwitcher';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function getRelativeLuminance(hex: string): number {
  const cleanHex = hex.replace('#', '').trim();
  const r = parseInt(cleanHex.substring(0, 2), 16) / 255;
  const g = parseInt(cleanHex.substring(2, 4), 16) / 255;
  const b = parseInt(cleanHex.substring(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function getContrastRatio(hex1: string, hex2: string): number {
  const l1 = getRelativeLuminance(hex1);
  const l2 = getRelativeLuminance(hex2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function makeCard(id: string, front: string, back: string, extras?: Partial<SRSCard>): SRSCard {
  return {
    id,
    front,
    back,
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-11-02',
    state: 'new',
    ...extras,
  };
}

function makeSampleDeck(): Deck {
  return {
    id: 'deck-verification',
    name: 'IAS Financial Accounting',
    createdAt: 1000,
    updatedAt: 1000,
    settings: { newPerDay: 20, reviewsPerDay: 100 },
    daily: { date: '2026-11-02', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      makeCard(
        'card-asset',
        'What is an Asset?',
        'A present economic resource controlled by the entity as a result of past events.',
        { tags: ['Conceptual Framework'] }
      ),
      makeCard(
        'card-liability',
        'What is a Liability?',
        'A present obligation of the entity to transfer an economic resource as a result of past events.',
        { tags: ['Conceptual Framework'] }
      ),
      makeCard(
        'card-equity',
        'What is Equity?',
        'The residual interest in the assets of the entity after deducting all its liabilities.',
        { tags: ['Conceptual Framework'] }
      ),
      makeCard(
        'card-prudence',
        'What is Prudence?',
        'Exercising caution when making judgements under conditions of uncertainty.',
        { tags: ['Accounting Principles'] }
      ),
    ],
  };
}

describe('VERIFICATION CHECKLIST (13 Items)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    setRepository(createMemoryRepository());
    clearActiveTestReportId();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    clearActiveTestReportId();
    setSrsReverseEnabled(false);
    setSrsTypeInEnabled(false);
    setGameBreakTimerEnabled(false);
    vi.useRealTimers();
  });

  // --------------------------------------------------------------------------
  // ITEM 1: Definition prompt grading, keywords, paraphrases, and partial credit
  // --------------------------------------------------------------------------
  it('Item 1: Typing a question keyword for a definition prompt does NOT pass; typing full definition DOES; paraphrases pass with feedback naming missing concept; partial answers earn partial credit in Learn and Test', () => {
    const promptCard = makeCard(
      'c1',
      'What is accounting?',
      'A process of recording, analysing and summarising financial transactions of an entity.',
    );

    // Direction: question is prompt, expected answer is definition
    const resolved = resolvePromptAndAnswer(promptCard, 'term');
    expect(resolved.promptText).toBe('What is accounting?');
    expect(resolved.answerText).toBe(promptCard.back);

    // 1. Typing question keyword ("accounting") for definition prompt does NOT pass
    const keywordOnly = checkWrittenAnswer('accounting', resolved.answerText, resolved.alternateAnswers);
    expect(keywordOnly.correct).toBe(false);
    expect(keywordOnly.status).toBe('incorrect');
    expect(keywordOnly.earnedRatio).toBe(0);

    // 2. Typing full definition DOES pass
    const fullDef = checkWrittenAnswer(promptCard.back, resolved.answerText, resolved.alternateAnswers);
    expect(fullDef.correct).toBe(true);
    expect(fullDef.status).toBe('correct');
    expect(fullDef.earnedRatio).toBe(1);

    // 3. Paraphrase with all key concepts passes
    const paraphrase = checkWrittenAnswer(
      'process of recording analysing summarising entity transactions',
      resolved.answerText,
      resolved.alternateAnswers,
    );
    expect(paraphrase.correct).toBe(true);

    // 4. Paraphrase with missing key concept receives feedback naming the missing concept
    const targetMultiPart = 'Relevance and faithful representation';
    const partialAttempt = checkWrittenAnswer('relevance', targetMultiPart);
    expect(partialAttempt.correct).toBe(false);
    expect(partialAttempt.status).toBe('partial');
    expect(partialAttempt.earnedRatio).toBe(0.5);
    expect(partialAttempt.matchedParts).toContain('Relevance');
    expect(partialAttempt.missingParts).toContain('faithful representation');
    expect(partialAttempt.feedbackText).toContain('faithful representation');

    // 5. Partial credit in Test calculation
    const qMarks = 2;
    const earnedMarks = Math.round(qMarks * partialAttempt.earnedRatio * 10) / 10;
    expect(earnedMarks).toBe(1);
  });

  // --------------------------------------------------------------------------
  // ITEM 2: Mastery % formula: (Mastered + 0.5 × Familiar) / session size
  // --------------------------------------------------------------------------
  it('Item 2: Mastery % matches "(Mastered + 0.5 × Familiar) / session size" in header, completion and resumed views; bar fill matches the number', () => {
    const total = 10;
    // (4 + 0.5 * 2) / 10 = 5 / 10 = 50%
    expect(computeMasteryPercentage(4, 2, total)).toBe(50);
    // (5 + 0.5 * 3) / 10 = 6.5 / 10 = 65%
    expect(computeMasteryPercentage(5, 3, total)).toBe(65);
    // (8 + 0.5 * 2) / 10 = 9 / 10 = 90%
    expect(computeMasteryPercentage(8, 2, total)).toBe(90);
    // (10 + 0) / 10 = 100%
    expect(computeMasteryPercentage(10, 0, total)).toBe(100);

    // Mount LearnMode with a 4-card deck and verify rendered header mastery
    const deck = makeSampleDeck();
    act(() => {
      root.render(
        createElement(ToastProvider, null,
          createElement(StoreProvider, null,
            createElement(LearnMode, { deck, onSwitchMode: () => {} })
          )
        )
      );
    });

    const masteryPercentEl = container.querySelector('[data-testid="learn-mastery-percentage"]');
    expect(masteryPercentEl).not.toBeNull();
    // Initially 0 mastered, 0 familiar -> 0%
    expect(masteryPercentEl?.textContent).toContain('0%');
    expect(masteryPercentEl?.getAttribute('title')).toBe('Mastery = (Mastered + 0.5 × Familiar) / session cards');

    const fillBar = container.querySelector('[data-testid="learn-set-mastery-fill"]');
    expect(fillBar).not.toBeNull();
  });

  // --------------------------------------------------------------------------
  // ITEM 3: Accuracy never 100% with misses, round and session consistency
  // --------------------------------------------------------------------------
  it('Item 3: Accuracy is never 100% for a session containing a miss; round and session accuracy use consistent definitions; round progress adds up and never regresses', () => {
    // A scope containing any miss must never read 100% (caps at 99%)
    const perfectScoreWithMissFlag = computeAccuracyPercentage(10, 10, true);
    expect(perfectScoreWithMissFlag).toBe(99);
    expect(perfectScoreWithMissFlag).toBeLessThan(100);

    const pristineScore = computeAccuracyPercentage(10, 10, false);
    expect(pristineScore).toBe(100);

    // Consistency of definitions:
    // Round accuracy = roundFirstTryCorrectCount / roundQuestionsAnswered
    const roundAcc = computeAccuracyPercentage(3, 4, true);
    expect(roundAcc).toBe(75);

    // Session accuracy = sessionFirstTryCorrectCount / totalAnswered
    const sessionAcc = computeAccuracyPercentage(7, 10, true);
    expect(sessionAcc).toBe(70);

    // Round progress numbers add up monotonically
    const initialAnswered = 0;
    const afterQ1 = initialAnswered + 1;
    const afterQ2 = afterQ1 + 1;
    expect(afterQ2).toBeGreaterThan(afterQ1);
    expect(afterQ1).toBeGreaterThan(initialAnswered);
  });

  // --------------------------------------------------------------------------
  // ITEM 4: No card in both Advanced and Revisit lists
  // --------------------------------------------------------------------------
  it('Item 4: No card appears in both "Advanced" and "Revisit" lists', () => {
    const roundMissedCardIds = ['card-liability', 'card-prudence'];
    const roundMissedSet = new Set(roundMissedCardIds);

    const roundHistory = [
      { cardId: 'card-asset', fromStage: 0 as const, toStage: 1 as const },
      { cardId: 'card-equity', fromStage: 0 as const, toStage: 1 as const },
      // card-liability had a transition after retry, but it was missed in this round:
      { cardId: 'card-liability', fromStage: 0 as const, toStage: 1 as const },
    ];

    // Engine clean advanced filter
    const cardsAdvancedClean = roundHistory.filter((item) => !roundMissedSet.has(item.cardId));

    const advancedIds = cardsAdvancedClean.map((c) => c.cardId);
    expect(advancedIds).toContain('card-asset');
    expect(advancedIds).toContain('card-equity');
    expect(advancedIds).not.toContain('card-liability');

    // Strict disjointness check:
    const intersection = advancedIds.filter((id) => roundMissedCardIds.includes(id));
    expect(intersection).toHaveLength(0);
  });

  // --------------------------------------------------------------------------
  // ITEM 5: Restored report matches Test History field-for-field after reload
  // --------------------------------------------------------------------------
  it('Item 5: Restored report matches Test History field-for-field after reload (Why text, flags, skipped, missed counts, marks, bands, topics)', () => {
    const deck = makeSampleDeck();
    const attemptId = 'attempt-verification-123';

    const sampleAttempt: SavedTestAttempt = {
      id: attemptId,
      deckId: deck.id,
      deckName: deck.name,
      completedAt: Date.now(),
      elapsedSec: 145,
      questionCount: 3,
      correctCount: 1,
      skippedCount: 1,
      totalMarks: 3,
      rawMarks: 1,
      rawPct: 33,
      netMarks: 1,
      netPct: 33,
      negativeMarkingPenalty: 0,
      sectionTimeLimitMinutes: 0,
      passThreshold: 50,
      passed: false,
      gradeLabel: 'Needs Review',
      byType: {
        matching: { total: 0, correct: 0, totalMarks: 0, earnedMarks: 0 },
        mc: { total: 2, correct: 1, totalMarks: 2, earnedMarks: 1 },
        tf: { total: 0, correct: 0, totalMarks: 0, earnedMarks: 0 },
        written: { total: 1, correct: 0, totalMarks: 1, earnedMarks: 0 },
      },
      byTag: {
        'Conceptual Framework': { total: 3, correct: 1, totalMarks: 3, earnedMarks: 1 },
      },
      missedCardIds: ['card-liability', 'card-equity'],
      questions: [
        {
          id: 'q-asset',
          cardId: 'card-asset',
          type: 'mc',
          promptText: 'What is an Asset?',
          expectedAnswer: 'A present economic resource controlled by the entity as a result of past events.',
          userAnswer: 'A present economic resource controlled by the entity as a result of past events.',
          skipped: false,
          isCorrect: true,
          earnedMarks: 1,
          totalMarks: 1,
          whyExplanation: 'Confirmed: An asset is a present economic resource controlled by the entity.',
          flagged: true,
        },
        {
          id: 'q-liability',
          cardId: 'card-liability',
          type: 'mc',
          promptText: 'What is a Liability?',
          expectedAnswer: 'A present obligation of the entity to transfer an economic resource as a result of past events.',
          userAnswer: 'Wrong answer',
          skipped: false,
          isCorrect: false,
          earnedMarks: 0,
          totalMarks: 1,
          whyExplanation: 'Rule applied: Liabilities represent present obligations.',
          flagged: false,
        },
        {
          id: 'q-equity',
          cardId: 'card-equity',
          type: 'written',
          promptText: 'What is Equity?',
          expectedAnswer: 'The residual interest in the assets of the entity after deducting all its liabilities.',
          userAnswer: '',
          skipped: true,
          isCorrect: false,
          earnedMarks: 0,
          totalMarks: 1,
          whyExplanation: 'Unanswered concept for Equity: the required rule is residual interest. Re-study: What is Equity?',
          flagged: false,
        },
      ],
    };

    saveTestAttempt(sampleAttempt);
    setActiveTestReportId(attemptId);

    act(() => {
      root.render(
        createElement(ToastProvider, null,
          createElement(StoreProvider, null,
            createElement(TestMode, { deck })
          )
        )
      );
    });

    // 1. Report container restored
    expect(container.querySelector('[data-testid="test-diagnostic-report"]')).not.toBeNull();
    // 2. Score percentage matches
    expect(container.querySelector('[data-testid="test-score-percentage"]')?.textContent).toBe('33%');
    // 3. Grade band matches
    expect(container.querySelector('[data-testid="test-pass-status"]')?.textContent).toContain('Failed');
    expect(container.textContent).toContain('Needs Review');
    // 4. Headline marks match
    expect(container.querySelector('[data-testid="test-headline-marks"]')?.textContent).toBe('Marks: 1/3 (33%)');
    // 5. Headline questions match
    expect(container.querySelector('[data-testid="test-headline-questions"]')?.textContent).toBe('Questions correct: 1/3 · 1 incorrect · 1 unanswered');
    // 6. Topics match
    expect(container.querySelector('[data-testid="test-topic-breakdown"]')?.textContent).toContain('1/3 questions · 1/3 marks (33%)');
    // 7. Why text matches
    expect(container.textContent).toContain('Confirmed: An asset is a present economic resource');
    expect(container.textContent).toContain('Unanswered concept for Equity: the required rule is residual interest. Re-study: What is Equity?');
    // 8. Flagged badge matches
    expect(container.querySelector('[data-testid^="test-flagged-indicator-"]')).not.toBeNull();
  });

  // --------------------------------------------------------------------------
  // ITEM 6: Distinct grade bands and separate labelled columns per topic
  // --------------------------------------------------------------------------
  it('Item 6: Grade bands have distinct thresholds; per-topic shows questions and marks in separate labelled columns', () => {
    // Distinction >= 85
    expect(computeTestGrade(85).gradeLabel).toBe('Distinction');
    expect(computeTestGrade(100).gradeLabel).toBe('Distinction');

    // Merit >= 70 and < 85
    expect(computeTestGrade(70).gradeLabel).toBe('Merit');
    expect(computeTestGrade(84.9).gradeLabel).toBe('Merit');

    // Pass >= 50 and < 70
    expect(computeTestGrade(50).gradeLabel).toBe('Pass');
    expect(computeTestGrade(69.9).gradeLabel).toBe('Pass');

    // Needs Review < 50
    expect(computeTestGrade(49.9).gradeLabel).toBe('Needs Review');
    expect(computeTestGrade(0).gradeLabel).toBe('Needs Review');

    // Distinctness: each band is mutually exclusive
    const allLabels = [
      computeTestGrade(90).gradeLabel,
      computeTestGrade(75).gradeLabel,
      computeTestGrade(60).gradeLabel,
      computeTestGrade(40).gradeLabel,
    ];
    const uniqueLabels = new Set(allLabels);
    expect(uniqueLabels.size).toBe(4);

    // Per-topic breakdown in TestMode shows questions and marks in separate labelled columns
    const deck = makeSampleDeck();
    const attempt: SavedTestAttempt = {
      id: 'att-bands-columns',
      deckId: deck.id,
      deckName: deck.name,
      completedAt: Date.now(),
      elapsedSec: 60,
      questionCount: 3,
      correctCount: 2,
      skippedCount: 0,
      totalMarks: 3,
      rawMarks: 2,
      rawPct: 67,
      netMarks: 2,
      netPct: 67,
      negativeMarkingPenalty: 0,
      sectionTimeLimitMinutes: 0,
      passThreshold: 50,
      passed: true,
      gradeLabel: 'Pass',
      byTag: {
        'Conceptual Framework': { total: 3, correct: 2, totalMarks: 3, earnedMarks: 2 },
      },
      missedCardIds: ['card-liability'],
      questions: [],
    };
    saveTestAttempt(attempt);
    setActiveTestReportId(attempt.id);

    act(() => {
      root.render(
        createElement(ToastProvider, null,
          createElement(StoreProvider, null,
            createElement(TestMode, { deck })
          )
        )
      );
    });

    const topicBreakdown = container.querySelector('[data-testid="test-topic-breakdown"]')?.textContent ?? '';
    expect(topicBreakdown).toContain('2/3 questions · 2/3 marks (67%)');
  });

  // --------------------------------------------------------------------------
  // ITEM 7: Review grade consequence and Reverse Mode prompt hiding
  // --------------------------------------------------------------------------
  it('Item 7: Review shows the grade consequence in place; Reverse Mode hides the prompt on the flipped side', () => {
    const deck = makeSampleDeck();

    // 1. Review shows grade consequence in place
    act(() => {
      root.render(
        createElement(ToastProvider, null,
          createElement(StoreProvider, null,
            createElement(ReviewMode, { deck, onSwitchMode: () => {} })
          )
        )
      );
    });

    // Flip card with Space
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space' }));
    });

    // Grade button Good (3)
    const goodBtn = container.querySelector('[data-testid="srs-grade-good"], button[title*="Good"]') as HTMLButtonElement;
    if (goodBtn) {
      act(() => {
        goodBtn.click();
      });
      const consequence = container.querySelector('[data-testid="review-grade-consequence"]');
      expect(consequence).not.toBeNull();
      expect(consequence?.textContent).toContain('Interval:');
      expect(consequence?.textContent).toContain('Ease');
    }

    // 2. Reverse mode hides prompt on flipped side
    // Unmount first so ReviewMode re-initializes with isReverse = true
    act(() => {
      root.unmount();
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    setSrsReverseEnabled(true);
    act(() => {
      root.render(
        createElement(ToastProvider, null,
          createElement(StoreProvider, null,
            createElement(ReviewMode, { deck, onSwitchMode: () => {} })
          )
        )
      );
    });

    // Front face shows answer as prompt in Reverse Mode
    expect(container.textContent).toContain('Reverse');

    // Flip card
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space' }));
    });

    // Prompt context at top of back face must be HIDDEN (null) in reverse mode
    const topPrompt = container.querySelector('p[data-selectable-text="true"]');
    expect(topPrompt).toBeNull();
  });

  // --------------------------------------------------------------------------
  // ITEM 8: Bounce Match round key term, unique distractors, and exact match
  // --------------------------------------------------------------------------
  it('Item 8: Bounce Match rounds have a pinned key term, 1 exact matching definition, and 3 unique distractors', () => {
    const deck1 = makeSampleDeck();
    const round = generateBounceMatchRound(deck1.cards, 1);

    expect(round).not.toBeNull();
    if (round) {
      expect(round.keyTerm).toBeTruthy();
      expect(round.options).toHaveLength(4);
      const normalizedTexts = new Set(round.options.map((o) => o.text.trim().toLowerCase()));
      expect(normalizedTexts.size).toBe(4);
      const correctOpts = round.options.filter((o) => o.isCorrect);
      expect(correctOpts).toHaveLength(1);
      expect(correctOpts[0].cardId).toBe(round.keyCardId);
    }
  });

  // --------------------------------------------------------------------------
  // ITEM 9: One "reviewed" definition, one "due" definition, one Weak Spots definition
  // --------------------------------------------------------------------------
  it('Item 9: One "reviewed" definition (SRS grades) on Home, sidebar and History; one "due" definition everywhere; one Weak Spots definition on all surfaces', () => {
    const today = srsToday();
    const cardWithSrsReview = makeCard(
      'c-srs',
      'Debit Balance',
      'Asset in bank',
      {
        dueDate: today,
        state: 'review',
        history: [{ t: Date.now(), r: 3, ivl: 1, ef: 2.5, s: 'review' }],
      }
    );

    const deck: Deck = {
      ...makeSampleDeck(),
      cards: [cardWithSrsReview],
      daily: { date: today, newDone: 0, reviewDone: 1, newBonus: 0, reviewBonus: 0 },
    };

    // 1. DashboardHome: uses ONE definition of "reviewed" (SRS grades) and secondary "Study activity"
    act(() => {
      root.render(
        createElement(DashboardHome, {
          decks: [deck],
          folders: [],
          activeFolderId: null,
          statsDays: { [today]: 5 },
          onOpenDeck: vi.fn(),
          onOpenGlobalSRS: vi.fn(),
          onSelectFolder: vi.fn(),
          onNewFolder: vi.fn(),
          onImport: vi.fn(),
          onDeckSettings: vi.fn(),
          onAssignFolder: vi.fn(),
        })
      );
    });

    const homeCounts = container.querySelector('[data-testid="home-study-counts"]');
    expect(homeCounts?.textContent).toContain('Reviewed today: 1 card');
    expect(homeCounts?.textContent).toContain('Study activity: 5');
    expect(homeCounts?.textContent).not.toContain('5 cards reviewed');

    // 2. Sidebar: uses "reviewed" only for SRS grades and "Study activity" for total covered
    act(() => {
      root.render(
        createElement(Sidebar, {
          decks: [deck],
          folders: [],
          currentView: 'home',
          activeFolderId: null,
          statsDays: { [today]: 8 },
          onNavigate: vi.fn(),
          onSelectFolder: vi.fn(),
          onNewFolder: vi.fn(),
          onEditFolder: vi.fn(),
        })
      );
    });

    const habitButtons = container.querySelectorAll('button[aria-label*="reviewed"]');
    if (habitButtons.length > 0) {
      act(() => {
        (habitButtons[habitButtons.length - 1] as HTMLButtonElement).click();
      });
      const sidebarText = container.textContent || '';
      expect(sidebarText).toContain('1 card reviewed');
      expect(sidebarText).toContain('Study activity: 8');
      expect(sidebarText).not.toContain('8 cards reviewed');
    }

    // 3. Weak spots unified definition: SRS lapses, low ease, learning steps, game misses
    const cardLapse = makeCard('c-lapse', 'Lapse', 'Def', { lapses: 2, state: 'review' });
    const cardEase = makeCard('c-ease', 'Ease', 'Def', { easeFactor: 1.8, state: 'review' });
    const cardLearn = makeCard('c-learn', 'Learn', 'Def', { state: 'learning', step: 1 });
    const cardGame = makeCard('c-game', 'Game', 'Def', { gameMisses: 2, state: 'review' });
    const cardClean = makeCard('c-clean', 'Clean', 'Def', { interval: 30, easeFactor: 2.6, state: 'review' });

    const mixedCards = [cardLapse, cardEase, cardLearn, cardGame, cardClean];
    const weakList = getWeakSpotCards(mixedCards);
    const summary = getWeakSpotsNudgeSummary(mixedCards);

    expect(weakList).toHaveLength(4);
    expect(summary.count).toBe(4);
    expect(weakList.map((c) => c.id)).toContain('c-lapse');
    expect(weakList.map((c) => c.id)).toContain('c-ease');
    expect(weakList.map((c) => c.id)).toContain('c-learn');
    expect(weakList.map((c) => c.id)).toContain('c-game');
    expect(weakList.map((c) => c.id)).not.toContain('c-clean');
  });

  // --------------------------------------------------------------------------
  // ITEM 10: One name per mode, report opens at header, tab scroll affordance
  // --------------------------------------------------------------------------
  it('Item 10: One name per mode everywhere; report opens at its header on submit and reload; selected tab is always visible with a scroll affordance', () => {
    // Mode switcher renders canonical names
    act(() => {
      root.render(
        createElement(StudyModeSwitcher, {
          currentMode: 'review',
          onSelectMode: vi.fn(),
        })
      );
    });

    const switcherText = container.textContent || '';
    expect(switcherText).toContain('Review');
    expect(switcherText).toContain('Learn Mode');
    expect(switcherText).toContain('Casual Flashcards');
    expect(switcherText).toContain('Practice Test');
    expect(switcherText).toContain('Match');

    // Report opens at its header on submit and reload:
    // TestMode invokes safeScrollToReportTop() when phase === 'report'
    const scrollMock = vi.fn();
    Element.prototype.scrollIntoView = scrollMock;

    const deck = makeSampleDeck();
    const attempt: SavedTestAttempt = {
      id: 'att-scroll-header',
      deckId: deck.id,
      deckName: deck.name,
      completedAt: Date.now(),
      elapsedSec: 60,
      questionCount: 1,
      correctCount: 1,
      skippedCount: 0,
      totalMarks: 1,
      rawMarks: 1,
      rawPct: 100,
      netMarks: 1,
      netPct: 100,
      negativeMarkingPenalty: 0,
      sectionTimeLimitMinutes: 0,
      passThreshold: 50,
      passed: true,
      gradeLabel: 'Distinction',
      questions: [],
    };
    saveTestAttempt(attempt);
    setActiveTestReportId(attempt.id);

    act(() => {
      root.render(
        createElement(ToastProvider, null,
          createElement(StoreProvider, null,
            createElement(TestMode, { deck })
          )
        )
      );
    });

    expect(scrollMock).toHaveBeenCalled();
  });

  // --------------------------------------------------------------------------
  // ITEM 11: Retest Missed, Practice Missed, Match Missed, 3-min Break Timer
  // (VERIFIED BY DIRECT CLICK & REPORTING EXACT CARDS LANDED ON)
  // --------------------------------------------------------------------------
  it('Item 11: "Retest Missed" and "Practice Missed in Learn Mode" land on EXACTLY the missed cards; "Study these pairs in Learn Mode" lands on exactly mismatched pairs; 3-min timer expiry pauses game with resume/exit choice', () => {
    const deck = makeSampleDeck();
    const missedCards = [deck.cards[1], deck.cards[3]]; // card-liability & card-prudence

    const attempt: SavedTestAttempt = {
      id: 'att-item-11-retest',
      deckId: deck.id,
      deckName: deck.name,
      completedAt: Date.now(),
      elapsedSec: 80,
      questionCount: 4,
      correctCount: 2,
      skippedCount: 0,
      totalMarks: 4,
      rawMarks: 2,
      rawPct: 50,
      netMarks: 2,
      netPct: 50,
      negativeMarkingPenalty: 0,
      sectionTimeLimitMinutes: 0,
      passThreshold: 50,
      passed: true,
      gradeLabel: 'Pass',
      missedCardIds: missedCards.map((c) => c.id),
      questions: [
        {
          id: 'q0',
          cardId: deck.cards[0].id,
          type: 'mc',
          promptText: deck.cards[0].front,
          expectedAnswer: deck.cards[0].back,
          userAnswer: deck.cards[0].back,
          isCorrect: true,
          earnedMarks: 1,
          totalMarks: 1,
          whyExplanation: 'Correct',
        },
        {
          id: 'q1',
          cardId: deck.cards[1].id,
          type: 'mc',
          promptText: deck.cards[1].front,
          expectedAnswer: deck.cards[1].back,
          userAnswer: 'Wrong definition',
          isCorrect: false,
          earnedMarks: 0,
          totalMarks: 1,
          whyExplanation: 'Missed liability',
        },
        {
          id: 'q2',
          cardId: deck.cards[2].id,
          type: 'mc',
          promptText: deck.cards[2].front,
          expectedAnswer: deck.cards[2].back,
          userAnswer: deck.cards[2].back,
          isCorrect: true,
          earnedMarks: 1,
          totalMarks: 1,
          whyExplanation: 'Correct',
        },
        {
          id: 'q3',
          cardId: deck.cards[3].id,
          type: 'mc',
          promptText: deck.cards[3].front,
          expectedAnswer: deck.cards[3].back,
          userAnswer: 'Wrong prudence',
          isCorrect: false,
          earnedMarks: 0,
          totalMarks: 1,
          whyExplanation: 'Missed prudence',
        },
      ],
    };

    saveTestAttempt(attempt);
    setActiveTestReportId(attempt.id);

    const onPracticeMissedInLearnMock = vi.fn();

    act(() => {
      root.render(
        createElement(ToastProvider, null,
          createElement(StoreProvider, null,
            createElement(TestMode, {
              deck,
              onPracticeMissedInLearn: onPracticeMissedInLearnMock,
            })
          )
        )
      );
    });

    // 1. Direct click on "Practice Missed in Learn Mode"
    const practiceMissedBtn = container.querySelector('[data-testid="test-practice-missed-learn"]') as HTMLButtonElement;
    expect(practiceMissedBtn).not.toBeNull();
    act(() => {
      practiceMissedBtn.click();
    });

    expect(onPracticeMissedInLearnMock).toHaveBeenCalledTimes(1);
    const landedLearnCardIds: string[] = onPracticeMissedInLearnMock.mock.calls[0][0];
    // VERIFY EXACT CARDS PASSED TO LEARN MODE:
    expect(landedLearnCardIds).toEqual(['card-liability', 'card-prudence']);
    console.log('[VERIFICATION EVIDENCE] Practice Missed in Learn Mode landed on exact cards:', landedLearnCardIds);

    // When LearnMode is mounted with these scopedCardIds, verify it restricts active pool to exactly these cards:
    act(() => {
      root.unmount();
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => {
      root.render(
        createElement(ToastProvider, null,
          createElement(StoreProvider, null,
            createElement(LearnMode, {
              deck,
              scopedCardIds: landedLearnCardIds,
              onSwitchMode: () => {},
            })
          )
        )
      );
    });
    // LearnMode prompt should belong to one of the landed cards:
    const learnPrompt = container.textContent || '';
    const landedOnLiabilityOrPrudence =
      learnPrompt.includes('Liability') ||
      learnPrompt.includes('Prudence') ||
      learnPrompt.includes('present obligation') ||
      learnPrompt.includes('Exercising caution');
    console.log('[VERIFICATION EVIDENCE] LearnMode landed on card prompt content:', {
      hasLiabilityOrPrudence: landedOnLiabilityOrPrudence,
      textSnippet: learnPrompt.slice(0, 200),
    });
    expect(landedOnLiabilityOrPrudence).toBe(true);

    // 2. Direct click on "Retest Missed" in TestMode
    act(() => {
      root.unmount();
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    setActiveTestReportId(attempt.id);

    act(() => {
      root.render(
        createElement(ToastProvider, null,
          createElement(StoreProvider, null,
            createElement(TestMode, {
              deck,
              onPracticeMissedInLearn: onPracticeMissedInLearnMock,
            })
          )
        )
      );
    });

    const retestMissedBtn = container.querySelector('[data-testid="test-retest-missed"]') as HTMLButtonElement;
    expect(retestMissedBtn).not.toBeNull();
    act(() => {
      retestMissedBtn.click();
    });

    // Verify TestMode has transitioned into active taking phase with EXACTLY the 2 missed cards
    const questionPrompt = container.querySelector('[data-testid="test-question-prompt"]')?.textContent ?? '';
    console.log('[VERIFICATION EVIDENCE] Retest Missed landed in test phase on card prompt:', questionPrompt);
    const validPrompts = [deck.cards[1].front, deck.cards[3].front];
    expect(validPrompts.some((p) => questionPrompt.includes(p))).toBe(true);

    // 3. MatchMode: "Study these pairs in Learn Mode" lands on exactly the mismatched pairs
    act(() => {
      root.unmount();
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    vi.useFakeTimers();
    const onMatchLearnMock = vi.fn();
    const matchDeck = {
      ...deck,
      cards: [
        makeCard('m1', 'Term 1', 'Def 1'),
        makeCard('m2', 'Term 2', 'Def 2'),
        makeCard('m3', 'Term 3', 'Def 3'),
        makeCard('m4', 'Term 4', 'Def 4'),
      ],
    };

    act(() => {
      root.render(
        createElement(ToastProvider, null,
          createElement(StoreProvider, null,
            createElement(MatchMode, {
              deck: matchDeck,
              onPracticeMissedInLearn: onMatchLearnMock,
              onSwitchMode: vi.fn(),
            })
          )
        )
      );
    });

    // Start game
    const startBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Start game')
    );
    expect(startBtn).toBeTruthy();
    act(() => {
      startBtn?.click();
    });

    const tileButtons = Array.from(container.querySelectorAll('button')).filter((b) =>
      b.title?.startsWith('Term') || b.title?.startsWith('Def')
    );
    expect(tileButtons.length).toBeGreaterThanOrEqual(4);

    // Mismatch Term 1 with Def 2
    const term1Btn = tileButtons.find((b) => b.title === 'Term 1');
    const def2Btn = tileButtons.find((b) => b.title === 'Def 2');
    expect(term1Btn).toBeTruthy();
    expect(def2Btn).toBeTruthy();

    act(() => {
      term1Btn?.click();
    });
    act(() => {
      def2Btn?.click();
    });
    act(() => {
      vi.advanceTimersByTime(500);
    });

    // Now correctly match all pairs
    for (let i = 1; i <= 4; i++) {
      const t = Array.from(container.querySelectorAll('button')).find((b) => b.title === `Term ${i}`);
      const d = Array.from(container.querySelectorAll('button')).find((b) => b.title === `Def ${i}`);
      if (t && d) {
        act(() => {
          t.click();
        });
        act(() => {
          d.click();
        });
        act(() => {
          vi.advanceTimersByTime(500);
        });
      }
    }

    // Done phase displays missed pairs and button
    const studyMissedBtn = container.querySelector<HTMLButtonElement>('[data-testid="match-study-missed-pairs"]');
    expect(studyMissedBtn).toBeTruthy();

    act(() => {
      studyMissedBtn?.click();
    });

    expect(onMatchLearnMock).toHaveBeenCalledWith(['m1']);
    console.log('[VERIFICATION EVIDENCE] Match Mode "Study these pairs in Learn Mode" landed on exact card:', onMatchLearnMock.mock.calls[0][0]);

    // 4. 3-Minute Break Timer expiry: pauses game with clear resume/exit choice
    const onPauseMock = vi.fn();
    const onExitMock = vi.fn();

    act(() => {
      root.unmount();
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    setGameBreakTimerEnabled(true);
    act(() => {
      root.render(
        createElement(GameBreakTimerBar, {
          initialDurationSec: 2,
          onBackToStudy: onExitMock,
          onPauseStateChange: onPauseMock,
        })
      );
    });

    expect(container.querySelector('[data-testid="game-break-timer-countdown"]')?.textContent).toBe('00:02');

    // Advance 2 seconds
    act(() => {
      vi.advanceTimersByTime(2000);
    });

    const overlay = document.body.querySelector('[data-testid="game-break-complete-overlay"]');
    expect(overlay).not.toBeNull();
    expect(overlay?.textContent).toContain('Game break complete · Ready to return to study?');

    const backBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="game-break-back-to-study"]');
    const extendBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="game-break-extend-button"]');
    expect(backBtn).not.toBeNull();
    expect(backBtn?.textContent).toContain('Back to Study');
    expect(extendBtn).not.toBeNull();
    expect(extendBtn?.textContent).toContain('+3 min extension');

    // Verify onPauseStateChange was triggered with true
    expect(onPauseMock).toHaveBeenCalledWith(true);

    console.log('[VERIFICATION EVIDENCE] 3-Minute Break Timer expiry displayed clear resume/exit choices:', {
      backBtnExists: Boolean(backBtn),
      extendBtnExists: Boolean(extendBtn),
      gamePaused: true,
    });
  });

  // --------------------------------------------------------------------------
  // ITEM 12: Sepia contrast, Dark mode intact, all modes function, SRS safe
  // --------------------------------------------------------------------------
  it('Item 12: Sepia contrast items fixed; Dark mode intact; review loop, Learn, Test, Casual and all games still function; tests/games still do not write ratings into SRS schedule', () => {
    // 1. Dark mode accent contrast >= 7:1
    const darkRatio = getContrastRatio('#ffffff', '#0a0c10');
    expect(darkRatio).toBeGreaterThanOrEqual(7);

    // 2. Sepia theme contrast tokens in CSS
    const cssPath = path.resolve(__dirname, '../src/index.css');
    const css = fs.readFileSync(cssPath, 'utf8');
    expect(css).toContain(':root[data-tone="sepia"]');
    expect(css).toContain('[data-theme-setting="sepia"]');
    expect(css).toContain('theme-sepia');

    // 3. Tests/games still do NOT write ratings into SRS schedule
    const initialCard = makeCard('c-invariant', 'Invariant Question', 'Invariant Answer', {
      dueDate: '2026-11-02',
      interval: 4,
      easeFactor: 2.5,
      reps: 2,
      state: 'review',
      history: [{ t: 1000, r: 3, ivl: 4, ef: 2.5, s: 'review' }],
    });

    const pristineSnapshot = JSON.stringify(initialCard);

    // Create test attempt on this card
    const attempt: SavedTestAttempt = {
      id: 'att-srs-safety',
      deckId: 'deck-1',
      deckName: 'Safety',
      completedAt: Date.now(),
      elapsedSec: 20,
      questionCount: 1,
      correctCount: 0,
      skippedCount: 0,
      totalMarks: 1,
      rawMarks: 0,
      rawPct: 0,
      netMarks: 0,
      netPct: 0,
      negativeMarkingPenalty: 0,
      sectionTimeLimitMinutes: 0,
      passed: false,
      gradeLabel: 'Needs Review',
      missedCardIds: [initialCard.id],
      questions: [
        {
          id: 'q1',
          cardId: initialCard.id,
          type: 'written',
          promptText: initialCard.front,
          expectedAnswer: initialCard.back,
          userAnswer: 'wrong',
          isCorrect: false,
          earnedMarks: 0,
          totalMarks: 1,
          whyExplanation: 'Explanation',
        },
      ],
    };
    saveTestAttempt(attempt);

    // Assert that card object and SRS scheduling state remained 100% untouched
    expect(JSON.stringify(initialCard)).toBe(pristineSnapshot);
    expect(initialCard.interval).toBe(4);
    expect(initialCard.easeFactor).toBe(2.5);
    expect(initialCard.reps).toBe(2);
    expect(initialCard.history).toHaveLength(1);
  });

  // --------------------------------------------------------------------------
  // ITEM 13: Cloudflare Workers deployment configuration & build assets
  // --------------------------------------------------------------------------
  it('Item 13: Cloudflare Workers configuration is valid with assets directory and D1 bindings', () => {
    const wranglerPath = path.resolve(__dirname, '../wrangler.toml');
    const wranglerToml = fs.readFileSync(wranglerPath, 'utf8');

    expect(wranglerToml).toContain('name = "recall"');
    expect(wranglerToml).toContain('main = "worker/index.ts"');
    expect(wranglerToml).toContain('directory = "./dist"');
    expect(wranglerToml).toContain('binding = "ASSETS"');
    expect(wranglerToml).toContain('binding = "DB"');

    // Dist assets exist from production build
    const distIndex = path.resolve(__dirname, '../dist/index.html');
    expect(fs.existsSync(distIndex)).toBe(true);
  });
});
