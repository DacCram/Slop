import type { Deck, Rating, SRSCard } from '../types';
import { readSetting, writeSetting } from './repo';

export const SESSIONS_COMPLETED_KEY = 'recall.study.sessionsCompleted';
export const ENDLESS_MODE_SETTING_KEY = 'recall.study.endlessMode';
export const SESSION_PRESET_SETTING_KEY = 'recall.study.sessionPreset';
export const REVIEW_CHECKPOINT_INTERVAL = 20;

export type ReviewSessionPreset = '10' | '20' | 'all' | '5m' | '15m' | 'endless' | 'custom';

/**
 * Returns the number of completed SRS study sessions persisted in the repository.
 */
export function getCompletedStudySessions(): number {
  try {
    const val = readSetting(SESSIONS_COMPLETED_KEY);
    return val ? parseInt(val, 10) || 0 : 0;
  } catch {
    return 0;
  }
}

/**
 * Increments and persists the count of completed study sessions.
 */
export function recordCompletedStudySession(): number {
  try {
    const next = getCompletedStudySessions() + 1;
    writeSetting(SESSIONS_COMPLETED_KEY, String(next));
    return next;
  } catch {
    return 1;
  }
}

/**
 * Determines whether keyboard hints should be faded out (> 2 sessions completed).
 */
export function shouldFadeKeyboardHints(sessionsCount: number): boolean {
  return sessionsCount >= 3;
}

/**
 * Returns whether endless review mode (no session cap; stops when nothing is due) is enabled.
 */
export function isEndlessReviewEnabled(): boolean {
  try {
    // Endless is the default way to study; only an explicit choice of a fixed-size session turns it off.
    return readSetting(ENDLESS_MODE_SETTING_KEY) !== 'false';
  } catch {
    return true;
  }
}

/**
 * Persists endless review mode setting via repository key-value store.
 */
export function setEndlessReviewEnabled(enabled: boolean): void {
  try {
    writeSetting(ENDLESS_MODE_SETTING_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

/**
 * Resolves the effective card limit for a given study session preset.
 * Returns undefined for 'endless' so the session does not auto-terminate at a fixed count.
 */
export function resolvePresetCardLimit(
  preset: ReviewSessionPreset,
  targetCardsCount: number,
  customCount = 20,
): number | undefined {
  if (preset === 'endless') return undefined;
  if (preset === '10') return Math.min(10, targetCardsCount);
  if (preset === '20') return Math.min(20, targetCardsCount);
  if (preset === '5m') return Math.min(15, targetCardsCount);
  if (preset === '15m') return Math.min(45, targetCardsCount);
  if (preset === 'all') return targetCardsCount;
  return Math.max(1, Math.min(customCount, targetCardsCount));
}

/**
 * Determines whether a non-blocking review checkpoint banner should be surfaced.
 */
export function shouldShowReviewCheckpoint(
  reviewedCount: number,
  dismissedAtCount: number,
  interval = REVIEW_CHECKPOINT_INTERVAL,
): boolean {
  if (interval <= 0 || reviewedCount < interval) return false;
  return reviewedCount % interval === 0 && dismissedAtCount !== reviewedCount;
}

/**
 * Formats the non-blocking checkpoint banner summary text.
 */
export function formatReviewCheckpointBanner(
  reviewedCount: number,
  counts: Record<Rating, number>,
): string {
  const again = counts[1] ?? 0;
  const hard = counts[2] ?? 0;
  const good = counts[3] ?? 0;
  const easy = counts[4] ?? 0;
  const total = again + hard + good + easy;
  const correct = good + easy;
  const accuracy = total > 0 ? Math.round((correct / total) * 100) : 100;
  return `${reviewedCount} reviewed · ${accuracy}% accuracy · pause and resume anytime`;
}

/**
 * Selects a practice-ahead card when due/new queues are exhausted in Endless mode.
 * Orders by earliest dueDate, then lowest easeFactor, avoiding the just-reviewed card when possible.
 */
export function pickEndlessPracticeCard(
  cards: SRSCard[],
  avoidCardId?: string,
  filter: 'all' | 'learned' | 'new' = 'all',
): SRSCard | null {
  const visible = cards.filter((c) => !c.hidden);
  if (visible.length === 0) return null;

  const filtered = visible.filter((c) => {
    if (filter === 'new') return c.state === 'new';
    if (filter === 'learned') return c.state !== 'new';
    return true;
  });

  const pool = filtered.length > 0 ? filtered : visible;
  const sorted = [...pool].sort((a, b) => {
    if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
    return a.easeFactor - b.easeFactor;
  });

  if (avoidCardId && sorted.length > 1) {
    const candidate = sorted.find((c) => c.id !== avoidCardId);
    if (candidate) return candidate;
  }
  return sorted[0] ?? null;
}

/**
 * Selects a practice-ahead card across multiple decks for GlobalReviewMode in Endless mode.
 */
export function pickEndlessGlobalPracticeItem(
  decks: Deck[],
  avoidCardId?: string,
  filter: 'all' | 'learned' | 'new' = 'all',
): { card: SRSCard; deck: Deck } | null {
  const entries: { card: SRSCard; deck: Deck }[] = [];
  for (const deck of decks) {
    for (const card of deck.cards) {
      if (!card.hidden) {
        entries.push({ card, deck });
      }
    }
  }
  if (entries.length === 0) return null;

  const filtered = entries.filter(({ card }) => {
    if (filter === 'new') return card.state === 'new';
    if (filter === 'learned') return card.state !== 'new';
    return true;
  });

  const pool = filtered.length > 0 ? filtered : entries;
  const sorted = [...pool].sort((a, b) => {
    if (a.card.dueDate !== b.card.dueDate) return a.card.dueDate.localeCompare(b.card.dueDate);
    return a.card.easeFactor - b.card.easeFactor;
  });

  if (avoidCardId && sorted.length > 1) {
    const candidate = sorted.find((it) => it.card.id !== avoidCardId);
    if (candidate) return candidate;
  }
  return sorted[0] ?? null;
}
