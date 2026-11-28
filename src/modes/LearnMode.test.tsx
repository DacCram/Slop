// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LearnMode, buildLearnCardExplanation } from './LearnMode';
import type { Deck, SRSCard } from '../types';
import { getRepository, setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { isFeatureEnabled, setFeatureEnabled } from '../lib/features/featureSettings';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeCard(id: string, front: string, back: string, overrides: Partial<SRSCard> = {}): SRSCard {
  return {
    id,
    front,
    back,
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-16',
    state: 'new',
    ...overrides,
  };
}

function makeDeck(cards: SRSCard[]): Deck {
  return {
    id: 'deck-learn-test',
    name: 'AC116 Audit Learn Test',
    createdAt: 1000,
    updatedAt: 1000,
    cards,
    settings: { newPerDay: 20, reviewsPerDay: 100 },
    daily: { date: '2026-10-16', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
  };
}

function setNativeInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('LearnMode', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    setRepository(createMemoryRepository());
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('progresses cards from Still Learning (0) -> Familiar (1) -> Mastered (2) with 2-strike mastery and supports Smart Accounting Adaptation', () => {
    const longAuditDefinition =
      'An independent examination of financial statements to express an opinion on whether they give a true and fair view in accordance with the applicable reporting framework.';
    const deck = makeDeck([
      makeCard('c1', 'External Audit', longAuditDefinition),
      makeCard('c2', 'Going Concern', 'Enterprise will continue in operational existence for the foreseeable future.'),
    ]);
    const onSyncSrs = vi.fn();

    act(() => {
      root.render(createElement(LearnMode, { deck, onSyncSrs }));
    });

    const getByTestId = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    expect(getByTestId('learn-count-still-learning')?.textContent).toContain('Still Learning: 2');
    expect(getByTestId('learn-count-familiar')?.textContent).toContain('Familiar: 0');
    expect(getByTestId('learn-count-mastered')?.textContent).toContain('Mastered: 0');
    expect(getByTestId('learn-stage-pips')).not.toBeNull();

    // Round 1, Strike 1 of 2 on c1 at Stage 0 (Multiple Choice)
    const clickMcWithText = (substr: string) => {
      const opt = [0, 1, 2, 3]
        .map((i) => getByTestId(`learn-mc-option-${i}`))
        .find((btn) => btn?.textContent?.includes(substr));
      expect(opt).toBeTruthy();
      act(() => {
        opt!.click();
      });
    };

    clickMcWithText('independent examination');
    expect(getByTestId('learn-feedback-panel')?.textContent).toContain('Correct · 1 of 2 for Familiar');
    expect(getByTestId('learn-count-familiar')?.textContent).toContain('Familiar: 0');

    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Interleaved: next card is c2 (Strike 1 of 2 at Stage 0)
    clickMcWithText('operational existence');
    expect(getByTestId('learn-feedback-panel')?.textContent).toContain('Correct · 1 of 2 for Familiar');

    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Interleaved Strike 2 of 2 on c1 at Stage 0 -> advances to Familiar!
    expect(getByTestId('learn-stage-pips')?.getAttribute('data-pips')).toBe('1');
    clickMcWithText('independent examination');
    expect(getByTestId('learn-feedback-panel')?.textContent).toContain('Correct! Advanced to Familiar');
    expect(getByTestId('learn-count-familiar')?.textContent).toContain('Familiar: 1');

    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Interleaved Strike 2 of 2 on c2 at Stage 0 -> advances to Familiar!
    clickMcWithText('operational existence');
    expect(getByTestId('learn-feedback-panel')?.textContent).toContain('Correct! Advanced to Familiar');
    expect(getByTestId('learn-count-familiar')?.textContent).toContain('Familiar: 2');

    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // End of Round 1 -> Round Checkpoint with checkpoint banner (Item 5)
    expect(getByTestId('learn-round-checkpoint')).not.toBeNull();
    expect(getByTestId('learn-checkpoint-banner')?.textContent).toBe(
      '0/2 mastered · pause and resume anytime',
    );

    act(() => {
      getByTestId('learn-continue-next-round')!.click();
    });

    // Round 2: c1 is at Stage 1 (Familiar -> Mastered).
    // Smart Accounting Adaptation flips the prompt to show the long definition and ask for the concise term!
    expect(getByTestId('learn-prompt-text')?.textContent).toContain('independent examination');
    const answerWritten = (val: string) => {
      const writtenInput = getByTestId('learn-written-input') as HTMLInputElement;
      act(() => {
        setNativeInputValue(writtenInput, val);
      });
      act(() => {
        getByTestId('learn-submit-written')!.click();
      });
    };

    // Strike 1 of 2 for Mastered on c1
    answerWritten('External Audit');
    expect(getByTestId('learn-feedback-panel')?.textContent).toContain('Correct · 1 of 2 for Mastered');
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Interleaved Strike 1 of 2 for Mastered on c2
    answerWritten('Going Concern');
    expect(getByTestId('learn-feedback-panel')?.textContent).toContain('Correct · 1 of 2 for Mastered');
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Interleaved Strike 2 of 2 for Mastered on c1 -> Mastered!
    answerWritten('External Audit');
    expect(getByTestId('learn-feedback-panel')?.textContent).toContain('Correct! Card Mastered');
    expect(getByTestId('learn-count-mastered')?.textContent).toContain('Mastered: 1');
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Interleaved Strike 2 of 2 for Mastered on c2 -> Mastered!
    answerWritten('Going Concern');
    expect(getByTestId('learn-feedback-panel')?.textContent).toContain('Correct! Card Mastered');
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // All cards mastered -> Session Complete screen
    expect(getByTestId('learn-session-complete')).not.toBeNull();
    // Only Mastered cards graduate to SRS with interval (Familiar cards do not touch SRS schedule)
    expect(onSyncSrs).toHaveBeenCalledTimes(2);
  });

  it('re-queues missed cards in the current round and supports "Override: I was right" with full recourse', () => {
    const deck = makeDeck([
      makeCard('c1', 'Accruals Concept', 'Transactions are recognised when they occur, not when cash is received or paid.'),
    ]);

    act(() => {
      root.render(createElement(LearnMode, { deck }));
    });

    const getByTestId = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    // Click "Don't know" on c1
    act(() => {
      getByTestId('learn-dont-know')!.click();
    });
    expect(getByTestId('learn-feedback-panel')).not.toBeNull();
    expect(getByTestId('learn-explain-gemini')).not.toBeNull();
    // Override is NOT offered on "Don't know" (Item 7)
    expect(getByTestId('learn-override-correct')).toBeNull();
    expect(getByTestId('learn-count-still-learning')?.textContent).toContain('Still Learning: 1');

    // Click Continue -> card was re-queued in the same round!
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });
    expect(container.textContent).toContain('Retry in Round');

    // Now answer incorrectly, then use "Override: I was right" with confirmation (Strike 1 of 2)
    const answerWrongAndOverride = () => {
      const opt0 = getByTestId('learn-mc-option-0');
      const opt1 = getByTestId('learn-mc-option-1');
      if (opt0 && opt1) {
        const correctText = 'Transactions are recognised';
        if (opt0.textContent?.includes(correctText)) {
          act(() => {
            opt1.click();
          });
        } else {
          act(() => {
            opt0.click();
          });
        }
      } else {
        const input = container.querySelector('input') as HTMLInputElement | null;
        if (input) {
          act(() => {
            setNativeInputValue(input, 'Wrong answer');
          });
          act(() => {
            getByTestId('learn-submit-written')!.click();
          });
        }
      }
      expect(getByTestId('learn-override-correct')).not.toBeNull();
      act(() => {
        getByTestId('learn-override-correct')!.click();
      });
      act(() => {
        getByTestId('learn-confirm-override')!.click();
      });
      // Verify audit marker (Item 7)
      expect(getByTestId('learn-override-audit-marker')).not.toBeNull();
    };

    answerWrongAndOverride();

    // Strike 2 of 2 interleaved in the round -> answer wrong then override to complete Stage 0 -> Familiar (1)
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });
    answerWrongAndOverride();

    // Click Continue after override to advance to round checkpoint
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Should have promoted c1 to Familiar (1) and triggered the Round 1 Checkpoint!
    expect(getByTestId('learn-count-familiar')?.textContent).toContain('Familiar: 1');
    expect(getByTestId('learn-round-checkpoint')).not.toBeNull();
  });

  it('supports session length, mastery goal threshold, and session checkpointing across remounts', () => {
    const cards = [
      makeCard('c1', 'Term 1', 'Answer 1'),
      makeCard('c2', 'Term 2', 'Answer 2'),
      makeCard('c3', 'Term 3', 'Answer 3'),
      makeCard('c4', 'Term 4', 'Answer 4'),
      makeCard('c5', 'Term 5', 'Answer 5'),
      makeCard('c6', 'Term 6', 'Answer 6'),
      makeCard('c7', 'Term 7', 'Answer 7'),
    ];
    const deck = makeDeck(cards);

    // Initial mount
    act(() => {
      root.render(createElement(LearnMode, { deck }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    // Open options
    act(() => {
      getByTestId('learn-options-button')!.click();
    });

    // Session length preset: select 5 cards limit
    expect(getByTestId('learn-length-5')).not.toBeNull();
    act(() => {
      getByTestId('learn-length-5')!.click();
    });

    // Check count of cards in session: total should be 5
    expect(getByTestId('learn-count-still-learning')?.textContent).toContain('Still Learning: 5');

    // Mastery goal preset: select 80%
    expect(getByTestId('learn-goal-80')).not.toBeNull();
    act(() => {
      getByTestId('learn-goal-80')!.click();
    });

    // Answer Term 1 strike 1, then advance through interleaved cards until Term 1 reaches Familiar (2/2)
    const answerCurrentCorrectly = () => {
      const promptText = getByTestId('learn-prompt-text')?.textContent ?? '';
      const matchNum = promptText.match(/Term (\d+)/)?.[1] ?? '1';
      const correctOpt = [0, 1, 2, 3]
        .map((i) => getByTestId(`learn-mc-option-${i}`))
        .find((btn) => btn?.textContent?.includes(`Answer ${matchNum}`));
      expect(correctOpt).toBeTruthy();
      act(() => {
        correctOpt!.click();
      });
    };

    // Answer first question (Term 1 strike 1/2)
    answerCurrentCorrectly();

    // Options popover should be auto-closed after answering
    expect(container.querySelector('[data-testid="learn-length-5"]')).toBeNull();

    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Answer two interleaved cards (Term 2, Term 3) so Term 1 comes back for strike 2/2
    answerCurrentCorrectly();
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });
    answerCurrentCorrectly();
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Now Term 1 is presented for strike 2/2 -> advances to Familiar: 1
    expect(getByTestId('learn-prompt-text')?.textContent).toContain('Term 1');
    answerCurrentCorrectly();
    expect(getByTestId('learn-count-familiar')?.textContent).toContain('Familiar: 1');
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Unmount LearnMode to simulate navigating away
    act(() => {
      root.unmount();
    });

    // Remount LearnMode for the same deck
    root = createRoot(container);
    act(() => {
      root.render(createElement(LearnMode, { deck }));
    });

    // Checkpoint should be restored!
    expect(getByTestId('learn-resumed-banner')).not.toBeNull();
    expect(getByTestId('learn-count-familiar')?.textContent).toContain('Familiar: 1');

    // Clicking "Start Fresh" prompts confirmation and resets progress
    act(() => {
      getByTestId('learn-start-fresh-button')!.click();
    });
    const confirmBtn = document.body.querySelector('[data-testid="confirm-reset-learn-btn"]') as HTMLButtonElement | null;
    if (confirmBtn) {
      act(() => {
        confirmBtn.click();
      });
    }
    expect(getByTestId('learn-resumed-banner')).toBeNull();
    expect(getByTestId('learn-count-familiar')?.textContent).toContain('Familiar: 0');
  });

  it('adapts difficulty: repeated misses get forced written when enableWritten is true, and respects enableWritten = false', () => {
    const deck = makeDeck([
      makeCard('c1', 'Confident Term', 'Confident Answer'),
      makeCard('c2', 'Hard Term', 'Hard Answer'),
    ]);

    act(() => {
      root.render(createElement(LearnMode, { deck }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    // Answer or miss until Hard Term has 2 misses
    for (let step = 0; step < 6; step++) {
      if (getByTestId('learn-written-input')) break;
      const prompt = getByTestId('learn-prompt-text')?.textContent ?? '';
      if (prompt.includes('Hard Term')) {
        act(() => {
          getByTestId('learn-dont-know')!.click();
        });
      } else {
        const opt = [0, 1, 2, 3]
          .map((i) => getByTestId(`learn-mc-option-${i}`))
          .find((btn) => btn?.textContent?.includes('Confident Answer'));
        act(() => {
          opt!.click();
        });
      }
      act(() => {
        getByTestId('learn-continue-button')!.click();
      });
    }

    // With 2 misses on Hard Term, the adaptivity engine forces Written (type-in) mode!
    expect(getByTestId('learn-written-input')).not.toBeNull();
  });

  it('Item 1 & 4: wrong written answer offers Explain with Gemini and Override: I was right reverses miss & credits strike', () => {
    const deck = makeDeck([
      makeCard('c1', 'Deferred Tax', 'Tax payable or recoverable in future periods in respect of temporary differences.'),
    ]);
    const onSyncSrs = vi.fn();

    act(() => {
      root.render(createElement(LearnMode, { deck, onSyncSrs }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    // Enable only Written in options to test written wrong answer directly
    act(() => {
      getByTestId('learn-options-button')!.click();
    });
    const mcCheckbox = container.querySelector('[data-testid="learn-toggle-mc"]') as HTMLInputElement | null;
    if (mcCheckbox) {
      act(() => {
        mcCheckbox.click();
      });
    }
    act(() => {
      getByTestId('learn-options-close')!.click();
    });

    // Submit a slightly mis-typed written answer that strict grader marks wrong
    const input = getByTestId('learn-written-input') as HTMLInputElement;
    expect(input).not.toBeNull();
    act(() => {
      setNativeInputValue(input, 'Completely wrong answer');
    });
    act(() => {
      getByTestId('learn-submit-written')!.click();
    });

    // Feedback shows wrong answer, Explain with Gemini button (Item 4), and Override button (Item 1)
    expect(getByTestId('learn-feedback-panel')).not.toBeNull();
    const geminiBtn = getByTestId('learn-explain-gemini');
    expect(geminiBtn).not.toBeNull();
    expect(geminiBtn?.textContent).toContain('Explain with Gemini');

    // Click Override: I was right -> confirms -> credits strike 1 of 2
    act(() => {
      getByTestId('learn-override-correct')!.click();
    });
    act(() => {
      getByTestId('learn-confirm-override')!.click();
    });
    expect(getByTestId('learn-stage-pips')?.getAttribute('data-pips')).toBe('1');
  });

  it('Item 5 & 13: supports daily mastery goal ("Master X cards today") and Link Game Results toggle in Learn options', () => {
    const deck = makeDeck([
      makeCard('c1', 'Normal Card', 'Answer Normal', { easeFactor: 2.5, gameMisses: 0 }),
      makeCard('c2', 'Game Missed Card', 'Answer Game Missed', { easeFactor: 2.5, gameMisses: 5 }),
    ]);

    act(() => {
      root.render(createElement(LearnMode, { deck }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    // Open options
    act(() => {
      getByTestId('learn-options-button')!.click();
    });

    // Set daily mastery goal to 10 cards today
    const dailyGoal10 = getByTestId('learn-daily-goal-10');
    expect(dailyGoal10).not.toBeNull();
    act(() => {
      dailyGoal10!.click();
    });
    expect(getRepository().getSetting('recall.learn.daily_goal')).toBe('10');
    expect(getByTestId('learn-daily-goal-badge')?.textContent).toContain('0/10 today');

    // Toggle Link Game Results in Learn options
    const gamePriorityToggle = getByTestId('learn-toggle-game-priority');
    expect(gamePriorityToggle).not.toBeNull();
    expect(isFeatureEnabled('linkGameResults')).toBe(false);
    act(() => {
      gamePriorityToggle!.click();
    });
    expect(isFeatureEnabled('linkGameResults')).toBe(true);

    // Clean up global feature toggle inside act
    act(() => {
      setFeatureEnabled('linkGameResults', false);
    });
  });

  it('guarantees Written questions are completely disabled when enableWritten is false, even after repeated misses', () => {
    const deck = makeDeck([
      makeCard('c1', 'Short Term', 'Short Answer'),
    ]);

    act(() => {
      root.render(createElement(LearnMode, { deck }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    // Open options and disable Written / Type-In
    act(() => {
      getByTestId('learn-options-button')!.click();
    });
    const writtenCheckbox = getByTestId('learn-toggle-written') as HTMLInputElement;
    expect(writtenCheckbox.checked).toBe(true);
    act(() => {
      writtenCheckbox.click();
    });
    act(() => {
      getByTestId('learn-options-close')!.click();
    });

    // Miss the card twice -> must NOT force written input because enableWritten is false!
    act(() => {
      getByTestId('learn-dont-know')!.click();
    });
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });
    act(() => {
      getByTestId('learn-dont-know')!.click();
    });
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    expect(getByTestId('learn-written-input')).toBeNull();
    expect(getByTestId('learn-mc-option-0')).not.toBeNull();
  });

  it('updates progress bar and question position including repeat cards in the round', () => {
    const deck = makeDeck([
      makeCard('c1', 'Term A', 'Answer A'),
      makeCard('c2', 'Term B', 'Answer B'),
    ]);

    act(() => {
      root.render(createElement(LearnMode, { deck }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    // Initially at Question 1 of 2, 0% round progress
    expect(container.textContent).toContain('Question 1 of 2');
    expect(container.textContent).toContain('0 of 2 questions');

    const clickCorrectMc = (answerSubstr: string) => {
      const opt = [0, 1, 2, 3]
        .map((i) => getByTestId(`learn-mc-option-${i}`))
        .find((btn) => btn?.textContent?.includes(answerSubstr));
      expect(opt).toBeTruthy();
      act(() => {
        opt!.click();
      });
    };

    // Answer Term A (strike 1) -> repeat card is scheduled for strike 2 -> round length expands to 3!
    clickCorrectMc('Answer A');
    // On feedback: 1 of 3 questions answered
    expect(container.textContent).toContain('1 of 3 questions');

    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Question 2 of 3 (Term B strike 1)
    expect(container.textContent).toContain('Question 2 of 3');
    clickCorrectMc('Answer B');
    // Term B also scheduled for strike 2 -> round length expands to 4!
    expect(container.textContent).toContain('2 of 4 questions');

    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Question 3 of 4 is a REPEAT card (Term A strike 2)
    expect(container.textContent).toContain('Question 3 of 4');
    clickCorrectMc('Answer A');
    expect(container.textContent).toContain('3 of 4 questions');

    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Question 4 of 4 is a REPEAT card (Term B strike 2)
    expect(container.textContent).toContain('Question 4 of 4');
    clickCorrectMc('Answer B');
    expect(container.textContent).toContain('4 of 4 questions');

    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Round checkpoint reached
    expect(getByTestId('learn-round-checkpoint')).not.toBeNull();
  });

  it('strictly excludes hidden cards and sanitizes any hidden cards from saved checkpoints', () => {
    const deck = makeDeck([
      makeCard('c1', 'Visible Term 1', 'Answer 1'),
      makeCard('c2', 'Hidden Term', 'Hidden Answer', { hidden: true }),
      makeCard('c3', 'Visible Term 2', 'Answer 2'),
    ]);

    // Simulate an existing checkpoint that was saved when c2 was not hidden
    const staleCheckpoint = {
      deckId: deck.id,
      roundNumber: 1,
      mastery: { c1: 0, c2: 0, c3: 0 },
      stagePips: { c1: 0, c2: 0, c3: 0 },
      roundQueue: [
        { queueId: 'c1-1', cardId: 'c1', stageAtAttempt: 0, kind: 'mc', seed: 1 },
        { queueId: 'c2-2', cardId: 'c2', stageAtAttempt: 0, kind: 'mc', seed: 2 },
        { queueId: 'c3-3', cardId: 'c3', stageAtAttempt: 0, kind: 'mc', seed: 3 },
      ],
      roundIndex: 0,
      roundHistory: [],
      totalAnswered: 0,
      totalCorrect: 0,
      cardStreaks: {},
      cardMisses: {},
      timestamp: Date.now(),
    };
    localStorage.setItem(`recall.learn.session.${deck.id}`, JSON.stringify(staleCheckpoint));

    act(() => {
      root.render(createElement(LearnMode, { deck }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    // Must only have 2 cards in Still Learning (c1 and c3), NEVER the hidden c2!
    expect(getByTestId('learn-count-still-learning')?.textContent).toContain('Still Learning: 2');
    // Round queue must only contain 2 questions
    expect(container.textContent).toContain('Question 1 of 2');

    // Distractors must never include Hidden Answer
    const optionTexts = [0, 1, 2, 3]
      .map((i) => getByTestId(`learn-mc-option-${i}`)?.textContent)
      .filter(Boolean);
    for (const opt of optionTexts) {
      expect(opt).not.toContain('Hidden Answer');
    }
  });

  it('shows exit summary modal on exiting mid-session with accuracy, counts, and revisit list', () => {
    const onExit = vi.fn();
    const deck = makeDeck([
      makeCard('c1', 'Card 1', 'Answer 1'),
      makeCard('c2', 'Card 2', 'Answer 2'),
    ]);

    act(() => {
      root.render(createElement(LearnMode, { deck, onExit }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    // Answer "Don't know" on first question
    act(() => {
      getByTestId('learn-dont-know')!.click();
    });

    // Click exit button
    act(() => {
      getByTestId('learn-exit-button')!.click();
    });

    // Modal should be shown with session summary (rendered via portal into document.body)
    expect(onExit).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Learn Session Summary');
    expect(document.body.textContent).toContain('Cards to Revisit');
    expect(document.body.textContent).toContain('Card 1');

    // Confirm exit from modal
    const confirmExitBtn = document.body.querySelector('[data-testid="learn-confirm-exit-btn"]') as HTMLButtonElement | null;
    expect(confirmExitBtn).not.toBeNull();
    act(() => {
      confirmExitBtn!.click();
    });
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  describe('SECTION 2: Mastery %, Accuracy, Round Progress & Summary Lists', () => {
    it('applies mastery formula (Mastered + 0.5 * Familiar) / session size to header %, resumed banner, and progress bar fill', () => {
      const cards = Array.from({ length: 10 }, (_, i) =>
        makeCard(`c${i + 1}`, `Term ${i + 1}`, `Answer ${i + 1}`),
      );
      const deck = makeDeck(cards);

      // 1. Simulate checkpoint with 0 Mastered, 6 Familiar of 10 cards -> 30%
      const checkpoint30 = {
        deckId: deck.id,
        roundNumber: 2,
        mastery: { c1: 1, c2: 1, c3: 1, c4: 1, c5: 1, c6: 1, c7: 0, c8: 0, c9: 0, c10: 0 },
        stagePips: {},
        roundQueue: [{ queueId: 'c7-1', cardId: 'c7', stageAtAttempt: 0, kind: 'mc', seed: 1 }],
        roundIndex: 0,
        roundHistory: [],
        totalAnswered: 12,
        totalCorrect: 12,
        cardStreaks: {},
        cardMisses: {},
        timestamp: Date.now(),
      };
      getRepository().setSetting(`recall.learn.session.${deck.id}`, JSON.stringify(checkpoint30));

      act(() => {
        root.render(createElement(LearnMode, { deck }));
      });

      const getByTestId = (id: string) =>
        container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

      // Header % must read 30% Mastery (NOT 0%!)
      expect(getByTestId('learn-mastery-percentage')?.textContent).toContain('30% Mastery');

      // Resumed banner must read (30%)
      expect(getByTestId('learn-resumed-banner')?.textContent).toContain('(30%)');

      // Progress bar fill must have width: 30%
      const fillBar = getByTestId('learn-set-mastery-fill');
      expect(fillBar?.style.width).toBe('30%');

      // Unmount
      act(() => {
        root.unmount();
      });

      // 2. Simulate checkpoint with 1 Mastered, 6 Familiar of 10 cards -> 40%
      const checkpoint40 = {
        ...checkpoint30,
        mastery: { c1: 2, c2: 1, c3: 1, c4: 1, c5: 1, c6: 1, c7: 1, c8: 0, c9: 0, c10: 0 },
      };
      getRepository().setSetting(`recall.learn.session.${deck.id}`, JSON.stringify(checkpoint40));

      root = createRoot(container);
      act(() => {
        root.render(createElement(LearnMode, { deck }));
      });

      // Header % must read 40% Mastery (NOT 10%!)
      expect(getByTestId('learn-mastery-percentage')?.textContent).toContain('40% Mastery');
      expect(getByTestId('learn-resumed-banner')?.textContent).toContain('(40%)');
      expect(getByTestId('learn-set-mastery-fill')?.style.width).toBe('40%');
    });

    it('ensures summary lists strictly partition: cards advanced with a miss appear ONLY in Cards To Revisit, never in Cards Advanced', () => {
      const deck = makeDeck([
        makeCard('c1', 'Card Missed Then Advanced', 'Answer 1'),
        makeCard('c2', 'Card Clean Advanced', 'Answer 2'),
      ]);

      act(() => {
        root.render(createElement(LearnMode, { deck }));
      });

      const getByTestId = (id: string) =>
        container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

      // 1. Card 1 is answered "Don't know" (missed!) -> re-queued later in round
      act(() => {
        getByTestId('learn-dont-know')!.click();
      });
      act(() => {
        getByTestId('learn-continue-button')!.click();
      });

      // 2. Card 2 is answered correctly (strike 1)
      const clickCorrectMc = (answerText: string) => {
        const opt = [0, 1, 2, 3]
          .map((i) => getByTestId(`learn-mc-option-${i}`))
          .find((btn) => btn?.textContent?.includes(answerText));
        expect(opt).toBeTruthy();
        act(() => {
          opt!.click();
        });
      };

      clickCorrectMc('Answer 2');
      act(() => {
        getByTestId('learn-continue-button')!.click();
      });

      // 3. Card 1 (requeued retry): answer correctly for strike 1
      clickCorrectMc('Answer 1');
      act(() => {
        getByTestId('learn-continue-button')!.click();
      });

      // 4. Card 2 (strike 2): answer correctly -> advances to Familiar!
      clickCorrectMc('Answer 2');
      act(() => {
        getByTestId('learn-continue-button')!.click();
      });

      // 5. Card 1 (strike 2): answer correctly -> advances to Familiar!
      clickCorrectMc('Answer 1');
      act(() => {
        getByTestId('learn-continue-button')!.click();
      });

      // Now at Round Checkpoint!
      expect(getByTestId('learn-round-checkpoint')).not.toBeNull();

      // Card 2 graduated with NO miss -> must appear in Cards Advanced
      // Card 1 graduated WITH a miss -> must appear in Cards To Revisit, and MUST NOT appear in Cards Advanced!
      const checkpointText = getByTestId('learn-round-checkpoint')?.textContent ?? '';
      expect(checkpointText).toContain('Cards Advanced This Round (1)');
      expect(checkpointText).toContain('Cards To Revisit (1)');

      // Verify exact list membership
      expect(checkpointText).toContain('Card Clean Advanced');
      expect(checkpointText).toContain('Card Missed Then Advanced');

      // The Advanced section must ONLY contain Card Clean Advanced
      const advancedSection = container.querySelector('.max-h-52');
      expect(advancedSection?.textContent).toContain('Card Clean Advanced');
      expect(advancedSection?.textContent).not.toContain('Card Missed Then Advanced');

      // The Revisit section must contain Card Missed Then Advanced
      const revisitSection = container.querySelector('.max-h-40');
      expect(revisitSection?.textContent).toContain('Card Missed Then Advanced');
      expect(revisitSection?.textContent).not.toContain('Card Clean Advanced');
    });

    it('displays round progress arithmetic with cards, answered, and re-queued adding up and prevents header regression', () => {
      const deck = makeDeck([
        makeCard('c1', 'Card A', 'Answer A'),
        makeCard('c2', 'Card B', 'Answer B'),
      ]);

      act(() => {
        root.render(createElement(LearnMode, { deck }));
      });

      const getByTestId = (id: string) =>
        container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

      // Miss first card with Don't know
      act(() => {
        getByTestId('learn-dont-know')!.click();
      });

      // Feedback shows: 1 answered · 1 re-queued
      expect(container.textContent).toContain('2 cards · 1 answered · 1 re-queued');

      act(() => {
        getByTestId('learn-continue-button')!.click();
      });

      // Answer Card B correctly
      const optB = [0, 1, 2, 3]
        .map((i) => getByTestId(`learn-mc-option-${i}`))
        .find((btn) => btn?.textContent?.includes('Answer B'));
      act(() => {
        optB!.click();
      });

      // Feedback shows: 2 answered · 1 re-queued
      expect(container.textContent).toContain('2 cards · 2 answered · 1 re-queued');
    });

    it('enforces that a session or round containing any miss never reads 100% accuracy', () => {
      const deck = makeDeck([
        makeCard('c1', 'Audit Card', 'Audit Answer'),
      ]);

      act(() => {
        root.render(createElement(LearnMode, { deck, onExit: vi.fn() }));
      });

      const getByTestId = (id: string) =>
        container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

      // Miss via "Don't know"
      act(() => {
        getByTestId('learn-dont-know')!.click();
      });

      // Open exit modal
      act(() => {
        getByTestId('learn-exit-button')!.click();
      });

      // In exit modal: Accuracy must NOT be 100% (0% since 0 first try correct out of 1 answered)
      expect(document.body.textContent).toContain('Learn Session Summary');
      expect(document.body.textContent).toContain('0%');
      expect(document.body.textContent).not.toContain('100%');
    });
  });

  describe('Section 6 Finishing Items', () => {
    it('Item 1: generates non-tautological explanations that agree with correct-answer box', () => {
      const card1 = makeCard('c1', 'Materiality', 'Threshold influencing economic decisions of users.');
      const card2 = makeCard('c2', 'Audit Risk', 'Risk auditor expresses inappropriate opinion.');
      const pool = [card1, card2];

      // Correct MC explanation
      const correctMcExp = buildLearnCardExplanation(card1, card1.back, true, false, 'mc', pool, undefined, undefined, undefined, card1.front, card1.back);
      expect(correctMcExp).toContain('Threshold influencing economic decisions');
      expect(correctMcExp).not.toContain('distinguishing it from "Threshold influencing economic decisions"');

      // Skipped ("Don't know") explanation
      const skippedExp = buildLearnCardExplanation(card1, '', false, true, 'mc', pool, undefined, undefined, undefined, card1.front, card1.back);
      expect(skippedExp).toContain('Study this answer');
      expect(skippedExp).toContain('Threshold influencing economic decisions');
      expect(skippedExp).toContain('Audit Risk');

      // Written question explanation
      const writtenExp = buildLearnCardExplanation(card1, 'Threshold', true, false, 'written', pool, undefined, undefined, undefined, card1.front, card1.back);
      expect(writtenExp).toContain('Threshold influencing economic decisions');
    });

    it('Item 2: displays per-card adaptation rationale and grading consequence in place', () => {
      const deck = makeDeck([
        makeCard('c1', 'Weak Card', 'Weak Answer', { lapses: 2, easeFactor: 2.1 }),
        makeCard('c2', 'Normal Card', 'Normal Answer'),
      ]);

      act(() => {
        root.render(createElement(LearnMode, { deck }));
      });

      const getByTestId = (id: string) =>
        container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

      // Rationale explains card position based on properties
      const rationale = getByTestId('learn-card-adaptive-rationale');
      expect(rationale?.textContent).toContain('Positioned early because of 2 previous lapses and low ease (210%)');

      // Answer card
      const clickMc = [0, 1, 2, 3]
        .map((i) => getByTestId(`learn-mc-option-${i}`))
        .find((btn) => btn?.textContent?.includes('Weak Answer'));
      expect(clickMc).toBeTruthy();
      act(() => {
        clickMc!.click();
      });

      // Consequence shown in feedback panel
      const consequence = getByTestId('learn-card-consequence');
      expect(consequence).not.toBeNull();
      expect(consequence?.textContent).toContain('Stage: Still Learning');
      expect(consequence?.textContent).toContain('Ease: 210%');
      expect(consequence?.textContent).toContain('Interval: 0d');
    });

    it('Item 3: supports matching question type with pair matching interaction, feedback, and toggle', () => {
      const deck = makeDeck([
        makeCard('c1', 'Term 1', 'Def 1'),
        makeCard('c2', 'Term 2', 'Def 2'),
        makeCard('c3', 'Term 3', 'Def 3'),
        makeCard('c4', 'Term 4', 'Def 4'),
      ]);

      act(() => {
        root.render(createElement(LearnMode, { deck }));
      });

      const getByTestId = (id: string) =>
        container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

      // Check Options dialog has Matching checkbox
      act(() => {
        getByTestId('learn-options-button')!.click();
      });
      const matchingToggle = container.querySelector('[data-testid="learn-toggle-matching"]') as HTMLInputElement;
      expect(matchingToggle).not.toBeNull();
      expect(matchingToggle.checked).toBe(true);

      // Enable ONLY matching
      const mcToggle = container.querySelector('[data-testid="learn-toggle-mc"]') as HTMLInputElement;
      const writtenToggle = container.querySelector('[data-testid="learn-toggle-written"]') as HTMLInputElement;
      act(() => {
        mcToggle.click();
        writtenToggle.click();
      });

      // Close options
      act(() => {
        getByTestId('learn-options-button')!.click();
      });

      // Matching exercise should be rendered
      expect(container.textContent).toContain('Select a prompt on the left, then click its matching definition on the right');
      expect(getByTestId('learn-check-matching')).not.toBeNull();

      // Pair each prompt with an answer
      const prompts = [1, 2, 3, 4].map((n) => getByTestId(`learn-matching-prompt-c${n}`)).filter(Boolean);
      expect(prompts.length).toBeGreaterThanOrEqual(3);

      prompts.forEach((promptEl) => {
        act(() => {
          promptEl!.click();
        });
        const promptText = promptEl!.textContent || '';
        const match = promptText.match(/Term (\d+)/);
        const num = match ? match[1] : '';
        const ansBtn = [0, 1, 2, 3]
          .map((i) => getByTestId(`learn-matching-answer-${i}`))
          .find((btn) => btn?.textContent?.includes(`Def ${num}`));
        if (ansBtn) {
          act(() => {
            ansBtn.click();
          });
        }
      });

      // Submit matching
      act(() => {
        getByTestId('learn-check-matching')!.click();
      });

      // Feedback panel should show matching breakdown
      expect(getByTestId('learn-feedback-panel')).not.toBeNull();
      expect(getByTestId('learn-feedback-panel')?.textContent).toContain('Matching Breakdown');

      // Advancing works
      act(() => {
        getByTestId('learn-continue-button')!.click();
      });
    });

    it('Item 4: offers Review Mode and Practice Test buttons in exit summary after Round 2', () => {
      const deck = makeDeck([
        makeCard('c1', 'Card 1', 'Answer 1'),
      ]);
      const onNavigate = vi.fn();
      const onStartTest = vi.fn();

      // Store a checkpoint indicating round 2
      const checkpoint = {
        deckId: deck.id,
        roundNumber: 2,
        mastery: { c1: 0 },
        stagePips: { c1: 0 },
        roundQueue: [{ queueId: 'c1-1', cardId: 'c1', stageAtAttempt: 0, kind: 'mc', seed: 1 }],
        roundIndex: 0,
        roundHistory: [],
        totalAnswered: 4,
        totalCorrect: 3,
        cardStreaks: {},
        cardMisses: {},
        timestamp: Date.now(),
      };
      getRepository().setSetting(`recall.learn.session.${deck.id}`, JSON.stringify(checkpoint));

      act(() => {
        root.render(createElement(LearnMode, { deck, onNavigate, onStartTest, onExit: vi.fn() }));
      });

      const getByTestId = (id: string) =>
        container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
      const getFromModal = (id: string) =>
        document.body.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

      // Open exit modal
      act(() => {
        getByTestId('learn-exit-button')!.click();
      });

      const nextSteps = getFromModal('learn-exit-next-steps');
      expect(nextSteps).not.toBeNull();

      const reviewBtn = getFromModal('learn-exit-review-btn');
      expect(reviewBtn).not.toBeNull();
      act(() => {
        reviewBtn!.click();
      });
      expect(onNavigate).toHaveBeenCalledWith('review');
    });
  });
});
