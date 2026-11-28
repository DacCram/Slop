import type { AppData, Deck, Folder, MatchScore, ParsedCard, SRSCard } from '../types';
import { DEMO_DECK_CSV, DEMO_DECK_FILE, DEMO_DECK_NAME } from '../data/demoDeck';
import { parseFlashcards } from './csv';
import { srsToday } from './date';
import { STARTING_EASE, MIN_EASE } from './sm2';
import { uid } from './util';

export const STORAGE_KEY = 'recall.data.v1';
export const THEME_KEY = 'recall.theme';
export const ACTIVE_DECK_KEY = 'recall.activeDeck';
export const ACTIVE_FOLDER_KEY = 'recall.activeFolder';

export const DEFAULT_SETTINGS = {
  newPerDay: 20,
  reviewsPerDay: 200,
  scheduler: 'fsrs' as const,
  desiredRetention: 0.9,
};

export const INITIAL_FOLDERS: Omit<Folder, 'deckIds'>[] = [
  {
    id: 'folder-fin-accounting',
    name: 'AC116',
    description: 'Accounting Principles',
    color: 'indigo',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'folder-commercial-law',
    name: 'Law and Business',
    description: 'Commercial & Business Law',
    color: 'amber',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'folder-macro-econ',
    name: 'AC113',
    description: 'Management Accounting',
    color: 'emerald',
    createdAt: new Date().toISOString(),
  },
];

export function createFolder(name: string, color = 'indigo', description?: string, settings?: { newPerDay?: number }): Folder {
  return {
    id: uid(),
    name: name.trim() || 'Untitled Course',
    description: description?.trim() || undefined,
    color,
    deckIds: [],
    createdAt: new Date().toISOString(),
    settings,
  };
}

export function createCard(front: string, back: string, tags: string[] = [], createdAt = Date.now()): SRSCard {
  return {
    id: uid(),
    front,
    back,
    reps: 0,
    interval: 0,
    easeFactor: STARTING_EASE,
    dueDate: srsToday(createdAt),
    state: 'new',
    starred: false,
    tags,
    createdAt,
    lapses: 0,
    history: [],
  };
}

export function cardsFromParsed(parsed: ParsedCard[]): SRSCard[] {
  const t = Date.now();
  // Offset createdAt by index so the original file order is preserved when sorting.
  return parsed.map((p, i) => createCard(p.front, p.back, p.tags, t + i));
}

export function createDeck(name: string, cards: SRSCard[], source?: string, folderId?: string): Deck {
  const now = Date.now();
  const trimmedName = name.trim() || 'Untitled Deck';
  return {
    id: uid(),
    name: trimmedName,
    title: trimmedName,
    folderId,
    source,
    createdAt: now,
    updatedAt: now,
    cards,
    settings: { ...DEFAULT_SETTINGS },
    daily: { date: srsToday(now), newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
  };
}

export function createDemoDeck(): { deck: Deck; folders: Folder[] } {
  const { cards } = parseFlashcards(DEMO_DECK_CSV);
  const deck = createDeck(DEMO_DECK_NAME, cardsFromParsed(cards), DEMO_DECK_FILE, 'folder-fin-accounting');
  deck.description = 'Demo deck · 50 cards imported from a Gemini Notebook CSV export';

  const folders: Folder[] = [
    { ...INITIAL_FOLDERS[0], deckIds: [deck.id] },
    { ...INITIAL_FOLDERS[1], deckIds: [] },
    { ...INITIAL_FOLDERS[2], deckIds: [] },
  ];

  return { deck, folders };
}

export function emptyData(): AppData {
  return { version: 1, decks: [], folders: [], stats: { days: {} } };
}

// ---------------------------------------------------------------------------------------------
// Defensive normalisation (used for localStorage and JSON backup restores)
// ---------------------------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);

export function normalizeCard(raw: unknown): SRSCard | null {
  if (!isObj(raw)) return null;
  const front = str(raw.front, '').trim();
  const back = str(raw.back, '').trim();
  if (!front && !back) return null;
  const state = raw.state === 'learning' || raw.state === 'review' ? raw.state : 'new';
  return {
    id: str(raw.id, '') || uid(),
    front,
    back,
    reps: Math.max(0, num(raw.reps, 0)),
    interval: Math.max(0, num(raw.interval, 0)),
    easeFactor: Math.max(MIN_EASE, num(raw.easeFactor, STARTING_EASE)),
    dueDate: /^\d{4}-\d{2}-\d{2}$/.test(str(raw.dueDate, '')) ? (raw.dueDate as string) : srsToday(),
    state,
    starred: raw.starred === true,
    hidden: raw.hidden === true || (raw as any).suspended === true,
    step: num(raw.step, 0),
    dueAt: typeof raw.dueAt === 'number' ? raw.dueAt : undefined,
    relearning: raw.relearning === true,
    lapses: num(raw.lapses, 0),
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t): t is string => typeof t === 'string') : [],
    createdAt: num(raw.createdAt, Date.now()),
    lastReviewed: typeof raw.lastReviewed === 'number' ? raw.lastReviewed : undefined,
    history: Array.isArray(raw.history) ? (raw.history as SRSCard['history']) : [],
  };
}

export function normalizeDeck(raw: unknown): Deck | null {
  if (!isObj(raw) || !Array.isArray(raw.cards)) return null;
  const cards = raw.cards.map(normalizeCard).filter((c): c is SRSCard => c !== null);
  const settings = isObj(raw.settings) ? raw.settings : {};
  const daily = isObj(raw.daily) ? raw.daily : {};
  const now = Date.now();
  const name = str(raw.name, 'Imported Deck');
  return {
    id: str(raw.id, '') || uid(),
    name,
    title: str(raw.title, name),
    folderId: typeof raw.folderId === 'string' && raw.folderId.trim() ? raw.folderId.trim() : undefined,
    description: typeof raw.description === 'string' ? raw.description : undefined,
    source: typeof raw.source === 'string' ? raw.source : undefined,
    createdAt: num(raw.createdAt, now),
    updatedAt: num(raw.updatedAt, now),
    lastStudied: typeof raw.lastStudied === 'string' ? raw.lastStudied : undefined,
    cards,
    settings: {
      newPerDay: Math.max(0, num(settings.newPerDay, DEFAULT_SETTINGS.newPerDay)),
      reviewsPerDay: Math.max(0, num(settings.reviewsPerDay, DEFAULT_SETTINGS.reviewsPerDay)),
      ...(settings.scheduler === 'fsrs' || settings.scheduler === 'sm2' ? { scheduler: settings.scheduler } : {}),
      ...(typeof settings.desiredRetention === 'number' && Number.isFinite(settings.desiredRetention)
        ? { desiredRetention: settings.desiredRetention }
        : {}),
      ...(typeof settings.overrideGlobal === 'boolean' ? { overrideGlobal: settings.overrideGlobal } : {}),
    },
    daily: {
      date: str(daily.date, srsToday()),
      newDone: num(daily.newDone, 0),
      reviewDone: num(daily.reviewDone, 0),
      newBonus: num(daily.newBonus, 0),
      reviewBonus: num(daily.reviewBonus, 0),
    },
    matchScores: Array.isArray(raw.matchScores)
      ? (raw.matchScores as MatchScore[]).filter((s) => isObj(s) && typeof s.ms === 'number')
      : [],
  };
}

export function normalizeFolder(raw: unknown): Folder | null {
  if (!isObj(raw)) return null;
  const name = str(raw.name, '').trim();
  if (!name) return null;
  const deckIds = Array.isArray(raw.deckIds) ? raw.deckIds.filter((id): id is string => typeof id === 'string') : [];
  return {
    id: str(raw.id, '') || uid(),
    name,
    description: typeof raw.description === 'string' ? raw.description : undefined,
    color: str(raw.color, 'indigo'),
    deckIds,
    createdAt: str(raw.createdAt, new Date().toISOString()),
    settings:
      isObj(raw.settings) && typeof raw.settings.newPerDay === 'number'
        ? { newPerDay: Math.max(0, raw.settings.newPerDay) }
        : undefined,
  };
}

export function normalizeData(raw: unknown): AppData | null {
  if (!isObj(raw) || !Array.isArray(raw.decks)) return null;
  const decks = raw.decks.map(normalizeDeck).filter((d): d is Deck => d !== null);
  const folders = Array.isArray(raw.folders)
    ? raw.folders.map(normalizeFolder).filter((f): f is Folder => f !== null)
    : [];

  const days: Record<string, number> = {};
  if (isObj(raw.stats) && isObj(raw.stats.days)) {
    for (const [k, v] of Object.entries(raw.stats.days)) if (typeof v === 'number') days[k] = v;
  }
  return enforceReferentialIntegrity({ version: 1, decks, folders, stats: { days } });
}

/**
 * Ids must be unique across the data set (redteam A3-3): the FIRST occurrence keeps its id, later
 * duplicates get a fresh one. Nothing is dropped and no content is changed. Folder deckIds that point at
 * missing decks, or repeat, are removed (redteam A3-5); the decks themselves are never touched.
 */
export function enforceReferentialIntegrity(data: AppData): AppData {
  const deckIds = new Set<string>();
  for (const deck of data.decks) {
    if (deckIds.has(deck.id)) deck.id = uid();
    deckIds.add(deck.id);
  }
  const cardIds = new Set<string>();
  for (const deck of data.decks) {
    for (const card of deck.cards) {
      if (cardIds.has(card.id)) card.id = uid();
      cardIds.add(card.id);
    }
  }
  const folderIds = new Set<string>();
  for (const f of data.folders ?? []) {
    if (folderIds.has(f.id)) f.id = uid();
    folderIds.add(f.id);
    f.deckIds = Array.from(new Set(f.deckIds)).filter((id) => deckIds.has(id));
  }
  return data;
}

/** Accepts a full backup ({decks}), a single deck, or an array of decks. */
export function parseBackup(text: string): { decks: Deck[]; folders?: Folder[] } {
  const raw: unknown = JSON.parse(text);
  if (Array.isArray(raw)) return { decks: raw.map(normalizeDeck).filter((d): d is Deck => d !== null) };
  const data = normalizeData(raw);
  if (data) return { decks: data.decks, folders: data.folders };
  const deck = normalizeDeck(raw);
  return { decks: deck ? [deck] : [] };
}

// ---------------------------------------------------------------------------------------------
// localStorage
// ---------------------------------------------------------------------------------------------

export const QUARANTINE_PREFIX = 'recall.data.corrupted.';

export type LegacyLoadOutcome = 'ok' | 'fresh' | 'recovered' | 'failed';
export interface LegacyLoadResult {
  data: AppData;
  outcome: LegacyLoadOutcome;
  /** Key under which an unreadable payload was preserved (outcome 'recovered'). */
  quarantineKey?: string;
}

function demoData(): AppData {
  const demo = createDemoDeck();
  return { version: 1, decks: [demo.deck], folders: demo.folders, stats: { days: {} } };
}

/** Copy an unreadable payload aside. Reuses an identical earlier copy. Returns the key, or null on failure. */
function quarantine(raw: string, now: number): string | null {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(QUARANTINE_PREFIX) && localStorage.getItem(k) === raw) return k;
    }
    const key = QUARANTINE_PREFIX + now;
    localStorage.setItem(key, raw);
    return localStorage.getItem(key) === raw ? key : null;
  } catch {
    return null;
  }
}

/**
 * Load the stored data and say how it went. An unreadable payload is NEVER discarded: it is copied to a
 * quarantine key first. If that is impossible the outcome is 'failed' and callers must not write.
 */
export function loadDataResult(now: number = Date.now()): LegacyLoadResult {
  let raw: string | null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch (err) {
    console.warn('[recall] Storage unavailable, data will not be saved.', err);
    return { data: demoData(), outcome: 'failed' };
  }
  if (!raw) return { data: demoData(), outcome: 'fresh' };

  let data: AppData | null = null;
  try {
    data = normalizeData(JSON.parse(raw));
  } catch (err) {
    console.warn('[recall] Could not parse saved data.', err);
  }
  if (data) {
    // If user already had decks but no folders existed in an earlier version, seed folders
    if (!data.folders || data.folders.length === 0) {
      const firstDeckId = data.decks[0]?.id;
      data.folders = [
        { ...INITIAL_FOLDERS[0], deckIds: firstDeckId ? [firstDeckId] : [] },
        { ...INITIAL_FOLDERS[1], deckIds: [] },
        { ...INITIAL_FOLDERS[2], deckIds: [] },
      ];
      if (firstDeckId && data.decks[0] && !data.decks[0].folderId) {
        data.decks[0].folderId = INITIAL_FOLDERS[0].id;
      }
    }
    return { data, outcome: 'ok' };
  }

  const quarantineKey = quarantine(raw, now);
  if (quarantineKey) return { data: demoData(), outcome: 'recovered', quarantineKey };
  return { data: demoData(), outcome: 'failed' };
}

export function loadData(): AppData {
  return loadDataResult().data;
}

export function saveData(data: AppData): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch (err) {
    console.error('[recall] Failed to save data (storage full?)', err);
    return false;
  }
}

export function readPref(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writePref(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

export function downloadFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function safeFileName(name: string): string {
  return (
    name
      .trim()
      .replace(/[^\w\- ]+/g, '')
      .replace(/\s+/g, '_')
      .toLowerCase() || 'deck'
  );
}

export const ACTIVE_REPORT_STORAGE_KEY = 'recall:active-test-report';

export function getActiveTestReportId(): string | null {
  try {
    if (typeof sessionStorage !== 'undefined') {
      return sessionStorage.getItem(ACTIVE_REPORT_STORAGE_KEY);
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function setActiveTestReportId(attemptId: string): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(ACTIVE_REPORT_STORAGE_KEY, attemptId);
    }
  } catch {
    /* ignore */
  }
}

export function clearActiveTestReportId(): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(ACTIVE_REPORT_STORAGE_KEY);
    }
  } catch {
    /* ignore */
  }
}

