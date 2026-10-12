import { readSetting, writeSetting } from './repo';

export const SESSIONS_COMPLETED_KEY = 'recall.study.sessionsCompleted';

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
