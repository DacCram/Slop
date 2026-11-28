import { readSetting, writeSetting } from './repo';

export const CASUAL_HIDDEN_PREFIX = 'recall.casual.hidden.';

export function getCasualHiddenCardIds(deckId: string): Set<string> {
  try {
    const raw = readSetting(`${CASUAL_HIDDEN_PREFIX}${deckId}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((id): id is string => typeof id === 'string'));
    }
  } catch {
    // Ignore parse errors and fallback to empty set
  }
  return new Set();
}

export function saveCasualHiddenCardIds(deckId: string, ids: Set<string> | string[]): void {
  const arr = Array.isArray(ids) ? ids : Array.from(ids);
  writeSetting(`${CASUAL_HIDDEN_PREFIX}${deckId}`, JSON.stringify(arr));
}

export function clearCasualModeState(deckId: string): void {
  writeSetting(`${CASUAL_HIDDEN_PREFIX}${deckId}`, JSON.stringify([]));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('recall:casual-reset', { detail: { deckId } }));
  }
}
