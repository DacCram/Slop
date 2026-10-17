import type { Deck, Folder, SRSCard } from '../types';
import { readSetting, writeSetting } from './repo';
import { srsToday } from './date';

export interface FolderExamConfig {
  folderId: string;
  examName: string; // e.g. "AC116 Management Accounting Final"
  targetDate: string; // YYYY-MM-DD
  selectedDeckIds: string[]; // Specific decks included in exam scope
}

export interface FolderExamMetrics {
  config: FolderExamConfig;
  daysRemaining: number;
  isPast: boolean;
  totalCards: number;
  maturedCards: number;
  newCards: number;
  dueCards: number;
  coveragePercent: number;
  requiredDailyPace: number;
  examStatus: 'urgent' | 'approaching' | 'on-track' | 'complete';
  targetDecks: Deck[];
  candidateCards: SRSCard[];
}

export function getExamConfigKey(folderId: string): string {
  return `recall.exam.${folderId}`;
}

export function loadFolderExamConfig(folderId: string, folder?: Folder | null): FolderExamConfig | null {
  const raw = readSetting(getExamConfigKey(folderId));
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.targetDate === 'string') {
        return parsed as FolderExamConfig;
      }
    } catch {
      // Fall through to folder settings
    }
  }

  // Fallback to legacy folder.settings.examDate if present
  if (folder?.settings?.examDate) {
    return {
      folderId,
      examName: `${folder.name} Exam`,
      targetDate: folder.settings.examDate,
      selectedDeckIds: folder.deckIds ?? [],
    };
  }

  return null;
}

export function saveFolderExamConfig(config: FolderExamConfig): void {
  writeSetting(getExamConfigKey(config.folderId), JSON.stringify(config));
}

export function clearFolderExamConfig(folderId: string): void {
  writeSetting(getExamConfigKey(folderId), '');
}

export function calculateFolderExamMetrics(
  config: FolderExamConfig,
  decks: Deck[],
  todayStr?: string,
): FolderExamMetrics {
  const today = todayStr || srsToday();
  const targetDecks = decks.filter((d) =>
    config.selectedDeckIds.length > 0
      ? config.selectedDeckIds.includes(d.id)
      : d.folderId === config.folderId,
  );

  const candidateCards = targetDecks.flatMap((d) => d.cards);
  const totalCards = candidateCards.length;

  // Days remaining calculation
  const [tY, tM, tD] = today.split('-').map(Number);
  const [eY, eM, eD] = config.targetDate.split('-').map(Number);
  const todayMs = Date.UTC(tY, tM - 1, tD);
  const examMs = Date.UTC(eY, eM - 1, eD);
  const diffDays = Math.round((examMs - todayMs) / (1000 * 60 * 60 * 24));
  const daysRemaining = Math.max(0, diffDays);
  const isPast = diffDays < 0;

  // Cards matured/mastered: state === 'review' or interval >= 21 or reps >= 2
  const maturedCards = candidateCards.filter(
    (c) => c.state === 'review' || (c.interval && c.interval >= 21) || (c.reps && c.reps >= 2),
  ).length;

  const newCards = candidateCards.filter((c) => c.state === 'new').length;

  const dueCards = candidateCards.filter(
    (c) => c.state !== 'new' && c.dueDate && c.dueDate <= today,
  ).length;

  const coveragePercent =
    totalCards > 0 ? Math.min(100, Math.round((maturedCards / totalCards) * 100)) : 100;

  const unmastered = Math.max(0, totalCards - maturedCards);
  const requiredDailyPace =
    daysRemaining > 0 ? Math.ceil(unmastered / daysRemaining) : unmastered;

  let examStatus: 'urgent' | 'approaching' | 'on-track' | 'complete' = 'on-track';
  if (coveragePercent >= 100) {
    examStatus = 'complete';
  } else if (daysRemaining <= 7) {
    examStatus = 'urgent';
  } else if (daysRemaining <= 21) {
    examStatus = 'approaching';
  }

  return {
    config,
    daysRemaining,
    isPast,
    totalCards,
    maturedCards,
    newCards,
    dueCards,
    coveragePercent,
    requiredDailyPace,
    examStatus,
    targetDecks,
    candidateCards,
  };
}

/**
 * Creates an exam-prioritized list of card IDs for study:
 * 1. Due reviews in the exam scope first
 * 2. Unseen new cards up to requiredDailyPace
 */
export function buildExamStudyQueue(metrics: FolderExamMetrics, todayStr?: string): string[] {
  const today = todayStr || srsToday();
  const dueReviews = metrics.candidateCards
    .filter((c) => c.state !== 'new' && c.dueDate && c.dueDate <= today)
    .map((c) => c.id);

  const newCards = metrics.candidateCards
    .filter((c) => c.state === 'new')
    .slice(0, Math.max(10, metrics.requiredDailyPace))
    .map((c) => c.id);

  return [...dueReviews, ...newCards];
}
