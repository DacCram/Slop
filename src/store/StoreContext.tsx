import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AppData, DailyCounters, Deck, DeckSettings, Folder, FolderSettings, MatchScore, ParsedCard, Rating, SRSCard } from '../types';
import { cardsFromParsed, createCard, createDeck, createFolder } from '../lib/storage';
import { getRepository, readSetting, writeSetting, type RepoStatus, type Repository } from '../lib/repo';
import { bumpDaily, dailyFor, resetCard, schedule, scheduleGrade } from '../lib/sm2';
import { srsToday } from '../lib/date';
import { uid } from '../lib/util';
import { getBackupManager } from '../lib/backup';
import { moveDeckToRecycleBin, takeDeckFromRecycleBin } from '../lib/backup/recycleBin';

export interface UndoToken {
  deckId: string;
  card: SRSCard;
  daily: DailyCounters;
  statsDay: string;
  statsPrev: number | undefined;
}

export interface AnswerResult {
  token: UndoToken;
  updated: SRSCard;
  deck: Deck;
}

interface StoreApi {
  data: AppData;
  decks: Deck[];
  folders: Folder[];
  saveError: boolean;
  getDeck: (id: string | null | undefined) => Deck | undefined;
  getFolder: (id: string | null | undefined) => Folder | undefined;
  addDeck: (name: string, parsed: ParsedCard[], source?: string, folderId?: string) => Deck;
  addDecks: (decks: Deck[]) => void;
  appendCards: (deckId: string, parsed: ParsedCard[]) => void;
  updateDeckMeta: (deckId: string, patch: { name?: string; description?: string; folderId?: string; settings?: Partial<DeckSettings> }) => void;
  deleteDeck: (deckId: string) => void;
  restoreTrashedDeck: (deckId: string) => Deck | null;
  restoreSingleDeck: (deck: Deck) => void;
  addFolder: (name: string, color?: string, description?: string, settings?: FolderSettings) => Folder;
  updateFolder: (id: string, patch: Partial<Omit<Folder, 'id'>>) => void;
  deleteFolder: (id: string, deleteDecks?: boolean) => void;
  assignDeckToFolder: (deckId: string, folderId?: string) => void;
  addCard: (deckId: string, front: string, back: string, tags?: string[]) => SRSCard;
  updateCard: (deckId: string, cardId: string, patch: Partial<Pick<SRSCard, 'front' | 'back' | 'tags' | 'starred' | 'hidden' | 'imageUrl' | 'answerImageUrl' | 'questionImageUrl'>>) => void;
  updateCards: (deckId: string, ids: string[], patch: Partial<Pick<SRSCard, 'starred' | 'hidden'>>) => void;
  deleteCards: (deckId: string, ids: string[]) => SRSCard[];
  updateDeckCards: (deckId: string, cards: SRSCard[]) => void;
  restoreCards: (deckId: string, cards: SRSCard[]) => void;
  resetCards: (deckId: string, ids: string[] | 'all') => void;
  /** grade (optional) is the experimental fine-grained slider value in [1, 4]; rating stays its nearest whole value. */
  answerCard: (deckId: string, cardId: string, rating: Rating, now?: number, grade?: number) => AnswerResult | null;
  recordCardMiss: (cardId: string, source?: 'test' | 'game' | 'review') => void;
  recordCardMisses: (cardIds: string[], source?: 'test' | 'game' | 'review') => void;
  removeCardMisses: (cardIds: string[], source?: 'test' | 'game' | 'review') => void;
  recordCardsCovered: (count?: number, now?: number) => void;
  undoAnswer: (token: UndoToken) => void;
  extendLimits: (deckId: string, kind: 'new' | 'review', amount: number) => void;
  addMatchScore: (deckId: string, score: MatchScore) => void;
  replaceAll: (data: AppData) => void;
}

/**
 * Undo must roll back SCHEDULING only. Content the user edited after grading (front, back, tags, flags)
 * is never touched (redteam A4-1).
 */
function withSchedulingFrom(current: SRSCard, before: SRSCard): SRSCard {
  return {
    ...current,
    reps: before.reps,
    interval: before.interval,
    easeFactor: before.easeFactor,
    dueDate: before.dueDate,
    state: before.state,
    step: before.step,
    dueAt: before.dueAt,
    relearning: before.relearning,
    lapses: before.lapses,
    lastReviewed: before.lastReviewed,
    history: before.history,
    fsrs: before.fsrs,
    sm2: before.sm2,
  };
}
const StoreContext = createContext<StoreApi | null>(null);

export function StoreProvider({ children, repository }: { children: ReactNode; repository?: Repository }) {
  const repo = useMemo(() => repository ?? getRepository(), [repository]);
  const [data, setData] = useState<AppData>(() => repo.getData());
  const [status, setStatus] = useState<RepoStatus>(() => repo.getStatus());
  const saveError = status.saveError;

  /** Synchronous commit so rapid key presses always see the latest state. */
  const commit = useCallback(
    (updater: (d: AppData) => AppData) => {
      const current = repo.getData();
      const next = updater(current);
      if (next === current) return;
      if (!repo.commit(next)) return; // read-only (e.g. second tab): refuse rather than diverge
      getBackupManager().recordChange();
      setData(next);
    },
    [repo],
  );

  // Persistence (debounce / flush on page hide / retry) lives inside the repository.
  useEffect(
    () =>
      repo.subscribe((e) => {
        if (e.type === 'status') setStatus(repo.getStatus());
        else setData(repo.getData());
      }),
    [repo],
  );

  const mapDeck = useCallback(
    (deckId: string, fn: (d: Deck) => Deck) =>
      commit((d) => ({
        ...d,
        decks: d.decks.map((deck) => (deck.id === deckId ? { ...fn(deck), updatedAt: Date.now() } : deck)),
      })),
    [commit],
  );

  const api = useMemo<StoreApi>(
    () => ({
      data,
      decks: data.decks,
      folders: data.folders ?? [],
      saveError,
      getDeck: (id) => (id ? data.decks.find((d) => d.id === id) : undefined),
      getFolder: (id) => (id ? (data.folders ?? []).find((f) => f.id === id) : undefined),

      addDeck: (name, parsed, source, folderId) => {
        const trimmedName = name.trim();
        const normalizedFolderId = folderId || undefined;
        const currentDecks = repo.getData().decks;
        const now = Date.now();

        // Idempotency guard: prevent duplicate deck creation if an identical import is triggered twice within 2.5s
        const recentDuplicate = currentDecks.find((existing) => {
          if (Math.abs(now - existing.createdAt) > 2500) return false;
          if (existing.name.trim() !== trimmedName) return false;
          if ((existing.folderId || undefined) !== normalizedFolderId) return false;
          if (existing.cards.length !== parsed.length) return false;
          if (parsed.length === 0) return (existing.source || undefined) === (source || undefined);
          return existing.cards.every(
            (c, i) =>
              c.front === (parsed[i].front ?? '').trim() &&
              c.back === (parsed[i].back ?? '').trim(),
          );
        });
        if (recentDuplicate) {
          return recentDuplicate;
        }

        const deck = createDeck(trimmedName, cardsFromParsed(parsed), source, normalizedFolderId);
        commit((d) => {
          if (d.decks.some((x) => x.id === deck.id)) return d;
          const folders = (d.folders ?? []).map((f) =>
            f.id === normalizedFolderId ? { ...f, deckIds: Array.from(new Set([...f.deckIds, deck.id])) } : f,
          );
          return { ...d, decks: [...d.decks, deck], folders };
        });
        return deck;
      },

      addDecks: (decks) => {
        commit((d) => {
          const ids = new Set(d.decks.map((x) => x.id));
          const incoming = decks.map((deck) => (ids.has(deck.id) ? { ...deck, id: uid() } : deck));
          return { ...d, decks: [...d.decks, ...incoming] };
        });
      },

      appendCards: (deckId, parsed) => mapDeck(deckId, (deck) => ({ ...deck, cards: [...deck.cards, ...cardsFromParsed(parsed)] })),

      updateDeckMeta: (deckId, patch) =>
        commit((d) => {
          const trimmed = patch.name !== undefined ? patch.name.trim() : undefined;
          const oldDeck = d.decks.find((x) => x.id === deckId);
          const nextFolderId = patch.folderId !== undefined ? patch.folderId : oldDeck?.folderId;
          const folders = (d.folders ?? []).map((f) => {
            const has = f.deckIds.includes(deckId);
            if (f.id === nextFolderId && !has) {
              return { ...f, deckIds: [...f.deckIds, deckId] };
            }
            if (f.id !== nextFolderId && has) {
              return { ...f, deckIds: f.deckIds.filter((id) => id !== deckId) };
            }
            return f;
          });

          return {
            ...d,
            folders,
            decks: d.decks.map((deck) => {
              if (deck.id !== deckId) return deck;
              const name = trimmed ? trimmed : deck.name;
              return {
                ...deck,
                name,
                title: name,
                folderId: nextFolderId,
                description: patch.description !== undefined ? patch.description : deck.description,
                settings: patch.settings ? { ...deck.settings, ...patch.settings } : deck.settings,
                updatedAt: Date.now(),
              };
            }),
          };
        }),

      deleteDeck: (deckId) => {
        getBackupManager().notifyBeforeRiskyOperation().catch(() => {});
        const current = repo.getData();
        const target = current.decks.find((x) => x.id === deckId);
        if (target) {
          const folderName = target.folderId
            ? (current.folders ?? []).find((f) => f.id === target.folderId)?.name
            : undefined;
          moveDeckToRecycleBin(target, folderName);
        }
        commit((d) => ({
          ...d,
          decks: d.decks.filter((x) => x.id !== deckId),
          folders: (d.folders ?? []).map((f) => ({ ...f, deckIds: f.deckIds.filter((id) => id !== deckId) })),
        }));
      },

      restoreSingleDeck: (incomingDeck) => {
        commit((d) => {
          const folders = d.folders ?? [];
          const hasFolder = Boolean(incomingDeck.folderId && folders.some((f) => f.id === incomingDeck.folderId));
          const restored: Deck = {
            ...JSON.parse(JSON.stringify(incomingDeck)) as Deck,
            folderId: hasFolder ? incomingDeck.folderId : undefined,
            updatedAt: Date.now(),
          };
          const exists = d.decks.some((x) => x.id === restored.id);
          const nextDecks = exists
            ? d.decks.map((x) => (x.id === restored.id ? restored : x))
            : [...d.decks, restored];
          const nextFolders = folders.map((f) => {
            const shouldHave = hasFolder && f.id === restored.folderId;
            if (shouldHave && !f.deckIds.includes(restored.id)) {
              return { ...f, deckIds: [...f.deckIds, restored.id] };
            }
            if (!shouldHave && f.deckIds.includes(restored.id)) {
              return { ...f, deckIds: f.deckIds.filter((id) => id !== restored.id) };
            }
            return f;
          });
          return { ...d, decks: nextDecks, folders: nextFolders };
        });
      },

      restoreTrashedDeck: (deckId) => {
        const entry = takeDeckFromRecycleBin(deckId);
        if (!entry) return null;
        commit((d) => {
          const folders = d.folders ?? [];
          const targetFolderId = entry.originalFolderId ?? entry.deck.folderId;
          const hasFolder = Boolean(targetFolderId && folders.some((f) => f.id === targetFolderId));
          const restored: Deck = {
            ...entry.deck,
            folderId: hasFolder ? targetFolderId : undefined,
            updatedAt: Date.now(),
          };
          const exists = d.decks.some((x) => x.id === restored.id);
          const nextDecks = exists
            ? d.decks.map((x) => (x.id === restored.id ? restored : x))
            : [...d.decks, restored];
          const nextFolders = folders.map((f) => {
            const shouldHave = hasFolder && f.id === restored.folderId;
            if (shouldHave && !f.deckIds.includes(restored.id)) {
              return { ...f, deckIds: [...f.deckIds, restored.id] };
            }
            if (!shouldHave && f.deckIds.includes(restored.id)) {
              return { ...f, deckIds: f.deckIds.filter((id) => id !== restored.id) };
            }
            return f;
          });
          return { ...d, decks: nextDecks, folders: nextFolders };
        });
        return entry.deck;
      },

      addFolder: (name, color = 'indigo', description, settings) => {
        const folder = createFolder(name, color, description, settings);
        commit((d) => ({
          ...d,
          folders: [...(d.folders ?? []), folder],
        }));
        return folder;
      },

      updateFolder: (id, patch) =>
        commit((d) => ({
          ...d,
          folders: (d.folders ?? []).map((f) => (f.id === id ? { ...f, ...patch } : f)),
        })),

      deleteFolder: (id, deleteDecks = false) => {
        getBackupManager().notifyBeforeRiskyOperation().catch(() => {});
        if (deleteDecks) {
          const current = repo.getData();
          const folderToDelete = (current.folders ?? []).find((f) => f.id === id);
          const deckIdsInFolder = new Set(folderToDelete?.deckIds ?? []);
          for (const deck of current.decks) {
            if (deck.folderId === id || deckIdsInFolder.has(deck.id)) {
              moveDeckToRecycleBin(deck, folderToDelete?.name);
            }
          }
        }
        commit((d) => {
          const folderToDelete = (d.folders ?? []).find((f) => f.id === id);
          const deckIdsInFolder = new Set(folderToDelete?.deckIds ?? []);
          return {
            ...d,
            folders: (d.folders ?? []).filter((f) => f.id !== id),
            decks: deleteDecks
              ? d.decks.filter((deck) => deck.folderId !== id && !deckIdsInFolder.has(deck.id))
              : d.decks.map((deck) => (deck.folderId === id ? { ...deck, folderId: undefined } : deck)),
          };
        });
      },

      assignDeckToFolder: (deckId, folderId) =>
        commit((d) => {
          const folders = (d.folders ?? []).map((f) => {
            const has = f.deckIds.includes(deckId);
            if (f.id === folderId && !has) return { ...f, deckIds: [...f.deckIds, deckId] };
            if (f.id !== folderId && has) return { ...f, deckIds: f.deckIds.filter((id) => id !== deckId) };
            return f;
          });
          return {
            ...d,
            folders,
            decks: d.decks.map((deck) => (deck.id === deckId ? { ...deck, folderId } : deck)),
          };
        }),

      addCard: (deckId, front, back, tags = []) => {
        const card = createCard(front.trim(), back.trim(), tags);
        mapDeck(deckId, (deck) => ({ ...deck, cards: [card, ...deck.cards] }));
        return card;
      },

      updateCard: (deckId, cardId, patch) => {
        const isVirtual = deckId === 'all' || deckId.startsWith('folder:');
        const cur = repo.getData();
        const targetDeck = isVirtual
          ? cur.decks.find((d) => d.cards.some((c) => c.id === cardId))
          : cur.decks.find((d) => d.id === deckId);
        if (!targetDeck) return;
        mapDeck(targetDeck.id, (deck) => ({
          ...deck,
          cards: deck.cards.map((c) => (c.id === cardId ? { ...c, ...patch } : c)),
        }));
      },

      updateCards: (deckId, ids, patch) => {
        const set = new Set(ids);
        mapDeck(deckId, (deck) => ({ ...deck, cards: deck.cards.map((c) => (set.has(c.id) ? { ...c, ...patch } : c)) }));
      },

      deleteCards: (deckId, ids) => {
        getBackupManager().notifyBeforeRiskyOperation().catch(() => {});
        const set = new Set(ids);
        const deck = repo.getData().decks.find((d) => d.id === deckId);
        const removed = deck ? deck.cards.filter((c) => set.has(c.id)) : [];
        mapDeck(deckId, (dk) => ({ ...dk, cards: dk.cards.filter((c) => !set.has(c.id)) }));
        return removed;
      },

      updateDeckCards: (deckId, cards) => mapDeck(deckId, (deck) => ({ ...deck, cards })),

      restoreCards: (deckId, cards) =>
        mapDeck(deckId, (deck) => {
          const existing = new Set(deck.cards.map((c) => c.id));
          const merged = [...deck.cards, ...cards.filter((c) => !existing.has(c.id))];
          merged.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
          return { ...deck, cards: merged };
        }),

      resetCards: (deckId, ids) => {
        getBackupManager().notifyBeforeRiskyOperation().catch(() => {});
        const today = srsToday();
        const set = ids === 'all' ? null : new Set(ids);
        mapDeck(deckId, (deck) => ({
          ...deck,
          cards: deck.cards.map((c) => (!set || set.has(c.id) ? resetCard(c, today) : c)),
        }));
      },

      answerCard: (deckId, cardId, rating, now = Date.now(), grade) => {
        const cur = repo.getData();
        const isVirtual = deckId === 'all' || deckId.startsWith('folder:') || deckId.startsWith('virtual:') || deckId.startsWith('combined:');
        const deck = isVirtual
          ? cur.decks.find((d) => d.cards.some((c) => c.id === cardId))
          : cur.decks.find((d) => d.id === deckId);
        const card = deck?.cards.find((c) => c.id === cardId);
        if (!deck || !card) return null;
        const targetDeckId = deck.id;
        const today = srsToday(now);
        const cardSnapshot: SRSCard = {
          ...card,
          history: card.history ? [...card.history] : [],
        };
        const scheduleOpts = {
          deckId: targetDeckId,
          scheduler: deck.settings.scheduler,
          desiredRetention: deck.settings.desiredRetention,
        };
        const updated =
          typeof grade === 'number' && Number.isFinite(grade)
            ? scheduleGrade(card, grade, now, scheduleOpts)
            : schedule(card, rating, now, scheduleOpts);
        if (rating === 1 && (card.state === 'new' || card.state === 'learning')) {
          updated.lapses = (card.lapses ?? 0) + 1;
        }
        const daily = bumpDaily(deck, card.state, now);
        const token: UndoToken = {
          deckId: targetDeckId,
          card: cardSnapshot,
          daily: dailyFor(deck, today),
          statsDay: today,
          statsPrev: cur.stats.days[today],
        };
        const nextDeck: Deck = {
          ...deck,
          daily,
          updatedAt: now,
          cards: deck.cards.map((c) => (c.id === cardId ? updated : c)),
        };
        commit((d) => ({
          ...d,
          decks: d.decks.map((x) => (x.id === targetDeckId ? nextDeck : x)),
          stats: { days: { ...d.stats.days, [today]: (d.stats.days[today] ?? 0) + 1 } },
        }));
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('slopcards:cards-covered', { detail: { count: 1 } }));
        }
        return { token, updated, deck: nextDeck };
      },

      recordCardMiss: (cardId, source = 'test') => {
        const cur = repo.getData();
        const deck = cur.decks.find((d) => d.cards.some((c) => c.id === cardId));
        if (!deck) return;
        mapDeck(deck.id, (dk) => ({
          ...dk,
          cards: dk.cards.map((c) => {
            if (c.id !== cardId) return c;
            return {
              ...c,
              testMisses: source === 'test' ? (c.testMisses ?? 0) + 1 : c.testMisses,
              gameMisses: source === 'game' ? (c.gameMisses ?? 0) + 1 : c.gameMisses,
              lapses: source === 'review' ? (c.lapses ?? 0) + 1 : c.lapses,
            };
          }),
        }));
      },

      recordCardMisses: (cardIds, source = 'test') => {
        if (!cardIds || cardIds.length === 0) return;
        const set = new Set(cardIds);
        const now = Date.now();
        commit((d) => ({
          ...d,
          decks: d.decks.map((deck) => {
            if (!deck.cards.some((c) => set.has(c.id))) return deck;
            return {
              ...deck,
              updatedAt: now,
              cards: deck.cards.map((c) => {
                if (!set.has(c.id)) return c;
                return {
                  ...c,
                  testMisses: source === 'test' ? (c.testMisses ?? 0) + 1 : c.testMisses,
                  gameMisses: source === 'game' ? (c.gameMisses ?? 0) + 1 : c.gameMisses,
                  lapses: source === 'review' ? (c.lapses ?? 0) + 1 : c.lapses,
                };
              }),
            };
          }),
        }));
      },

      removeCardMisses: (cardIds, source = 'test') => {
        if (!cardIds || cardIds.length === 0) return;
        const set = new Set(cardIds);
        const now = Date.now();
        commit((d) => ({
          ...d,
          decks: d.decks.map((deck) => {
            if (!deck.cards.some((c) => set.has(c.id))) return deck;
            return {
              ...deck,
              updatedAt: now,
              cards: deck.cards.map((c) => {
                if (!set.has(c.id)) return c;
                return {
                  ...c,
                  testMisses: source === 'test' ? Math.max(0, (c.testMisses ?? 0) - 1) : c.testMisses,
                  gameMisses: source === 'game' ? Math.max(0, (c.gameMisses ?? 0) - 1) : c.gameMisses,
                  lapses: source === 'review' ? Math.max(0, (c.lapses ?? 0) - 1) : c.lapses,
                };
              }),
            };
          }),
        }));
      },

      recordCardsCovered: (count = 1, now = Date.now()) => {
        const delta = Math.max(0, Math.floor(count));
        if (delta <= 0) return;
        const today = srsToday(now);
        commit((d) => ({
          ...d,
          stats: { days: { ...d.stats.days, [today]: (d.stats.days[today] ?? 0) + delta } },
        }));
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('slopcards:cards-covered', { detail: { count: delta } }));
        }
      },

      undoAnswer: (token) =>
        commit((d) => {
          const days = { ...d.stats.days };
          if (token.statsPrev === undefined) delete days[token.statsDay];
          else days[token.statsDay] = token.statsPrev;
          return {
            ...d,
            stats: { days },
            decks: d.decks.map((deck) =>
              deck.id === token.deckId
                ? {
                    ...deck,
                    daily: token.daily,
                    cards: deck.cards.map((c) => (c.id === token.card.id ? withSchedulingFrom(c, token.card) : c)),
                  }
                : deck,
            ),
          };
        }),

      extendLimits: (deckId, kind, amount) => {
        if (deckId.startsWith('folder:')) {
          const fid = deckId.slice('folder:'.length);
          commit((d) => {
            const memberDecks = d.decks.filter((dk) => dk.folderId === fid);
            if (memberDecks.length === 0) return d;
            const targetDeck =
              memberDecks.find((dk) =>
                dk.cards.some((c) => !c.hidden && c.state === (kind === 'new' ? 'new' : 'review')),
              ) ?? memberDecks[0];
            return {
              ...d,
              decks: d.decks.map((dk) => {
                if (dk.id === targetDeck.id) {
                  const daily = { ...dailyFor(dk, srsToday()) };
                  if (kind === 'new') daily.newBonus += amount;
                  else daily.reviewBonus += amount;
                  return { ...dk, daily, updatedAt: Date.now() };
                }
                return dk;
              }),
            };
          });
          return;
        }
        if (deckId === 'all') {
          commit((d) => {
            if (d.decks.length === 0) return d;
            const targetDeck =
              d.decks.find((dk) =>
                dk.cards.some((c) => !c.hidden && c.state === (kind === 'new' ? 'new' : 'review')),
              ) ?? d.decks[0];
            return {
              ...d,
              decks: d.decks.map((dk) => {
                if (dk.id === targetDeck.id) {
                  const daily = { ...dailyFor(dk, srsToday()) };
                  if (kind === 'new') daily.newBonus += amount;
                  else daily.reviewBonus += amount;
                  return { ...dk, daily, updatedAt: Date.now() };
                }
                return dk;
              }),
            };
          });
          return;
        }
        mapDeck(deckId, (deck) => {
          const daily = { ...dailyFor(deck, srsToday()) };
          if (kind === 'new') daily.newBonus += amount;
          else daily.reviewBonus += amount;
          return { ...deck, daily };
        });
      },

      addMatchScore: (deckId, score) => {
        const today = srsToday(score.at || Date.now());
        const covered = Math.max(1, score.pairs || 6);

        // Persist score in repo settings so virtual decks ('all', 'folder:...') survive reload
        const settingKey = `recall.match.scores.${deckId}`;
        let existing: MatchScore[] = [];
        try {
          const raw = readSetting(settingKey);
          if (raw) existing = JSON.parse(raw);
        } catch {}
        const merged = [...existing, score].sort((a, b) => a.ms - b.ms).slice(0, 30);
        writeSetting(settingKey, JSON.stringify(merged));

        commit((d) => ({
          ...d,
          stats: {
            days: {
              ...d.stats.days,
              [today]: (d.stats.days[today] ?? 0) + covered,
            },
          },
          decks: d.decks.map((deck) =>
            deck.id === deckId
              ? {
                  ...deck,
                  updatedAt: Date.now(),
                  matchScores: [...(deck.matchScores || []), score].sort((a, b) => a.ms - b.ms).slice(0, 30),
                }
              : deck,
          ),
        }));
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('slopcards:cards-covered', { detail: { count: covered } }));
        }
      },

      replaceAll: (next) => {
        getBackupManager().notifyBeforeRiskyOperation().catch(() => {});
        repo.commit(next);
        setData({ ...next });
      },
    }),
    [data, saveError, commit, mapDeck, repo],
  );

  return <StoreContext.Provider value={api}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreApi {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within <StoreProvider>');
  return ctx;
}

export function useOptionalStore(): StoreApi | null {
  return useContext(StoreContext);
}
