import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { Deck, Folder, MatchScore, SRSCard, StudyMode } from './types';
import { useStore } from './store/StoreContext';
import { useToast } from './store/ToastContext';
import { useTheme } from './hooks/useTheme';
import { useHotkeys } from './hooks/useHotkeys';
import { usePwa } from './hooks/usePwa';
import { useVisualViewport } from './hooks/useVisualViewport';
import { Sidebar } from './components/Sidebar';
import { AppHeader } from './components/AppHeader';
import { BottomNav } from './components/BottomNav';
import { DropOverlay } from './components/DropOverlay';
import { ImportModal, type ImportSeed } from './components/ImportModal';
import { DeckSettingsModal } from './components/DeckSettingsModal';
import { FolderModal } from './components/FolderModal';
import { FolderAiExportSyncModal } from './components/FolderAiExportSyncModal';
import { CreateDeckModal } from './components/CreateDeckModal';
import { AssignFolderModal } from './components/AssignFolderModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { StudyOptionsModal } from './components/StudyOptionsModal';
import { RestoreModal } from './components/RestoreModal';
import { CommandPalette } from './components/CommandPalette';
import { QuickTodoPanel } from './components/tasks/QuickTodoPanel';
import { WeakSpotsModal } from './components/WeakSpotsModal';
import { CombineDecksModal } from './components/CombineDecksModal';
import { GamesHubModal, saveGamesHubSourceKey, type GameSource } from './components/GamesHubModal';
import { StudyHistorySection } from './components/StudyHistorySection';
import { DashboardHome } from './modes/DashboardHome';
import { TodoMode } from './modes/TodoMode';
import { addTask, loadTasks } from './lib/tasks/taskStore';
import { parseQuickTaskInput } from './lib/tasks/quickParse';
import { LibraryView } from './modes/LibraryView';
import { GlobalReviewMode } from './modes/GlobalReviewMode';
import { ReviewMode } from './modes/ReviewMode';
import { LearnMode } from './modes/LearnMode';
import { FlashcardMode } from './modes/FlashcardMode';
import { TestMode } from './modes/TestMode';
import { BlocksMode } from './modes/BlocksMode';
import { CrossyRoadMode, isRoadsterIncentiveEnabled } from './modes/CrossyRoadMode';
import { FallingMode } from './modes/FallingMode';
import { MatchMode } from './modes/MatchMode';
import { QuickLearnMode } from './modes/QuickLearnMode';
import { TypeRushMode } from './modes/TypeRushMode';
import { BounceMatchMode } from './modes/BounceMatchMode';
const loadSilverSurferMode = () =>
  import('./modes/SilverSurferMode').then((m) => ({ default: m.SilverSurferMode }));
const SilverSurferMode = lazy(loadSilverSurferMode);
import { SurfMode } from './modes/SurfMode';
import { CrossyRoadBreakModal } from './components/CrossyRoadBreakModal';
import { DeckEditorView } from './modes/DeckEditorView';
import { ACTIVE_DECK_KEY, ACTIVE_FOLDER_KEY, downloadFile } from './lib/storage';
import { getRepository, readSetting, writeSetting } from './lib/repo';
import { getDeckCounts, getQueueCounts } from './lib/counts';
import { toDateStr, srsToday } from './lib/date';
import { getApiEndpoint, getSyncAdapter, getSyncUserEmail, setSyncSession } from './lib/sync/index';
import { getBackupManager, getDriveAuthMode, markDriveConnectedViaServer } from './lib/backup';
import { ModeErrorBoundary } from './components/ModeErrorBoundary';
import { repairFoldersAndDemoDeck } from './lib/repair';
import {
  buildExamSpeedrunCards,
  createTemporaryExamSetDeck,
  getExamSpeedrunFolderId,
  isExamSpeedrunDeckId,
  loadExamSpeedrunConfig,
  pruneExpiredTemporaryExamDecks,
} from './lib/examSpeedrun';
import { clearCasualModeState } from './lib/casualMode';
import { loadFolderExamConfig } from './lib/examCountdown';
import { countTotalReviews, maybeAutoOptimizeFsrsParameters, OPTIMIZER_THRESHOLD } from './lib/fsrsOptimizer';
import { cx } from './lib/util';
import { haptic } from './lib/haptics';

const MAX_FILE_BYTES = 15 * 1024 * 1024;
const TEXT_EXT = /\.(csv|tsv|txt|tab)$/i;
const MODE_KEY = 'recall.mode';
const VIEW_KEY = 'recall.view';
const isMode = (m: string | null): m is StudyMode =>
  m === 'review' ||
  m === 'learn' ||
  m === 'flashcards' ||
  m === 'test' ||
  m === 'blocks' ||
  m === 'roadster' ||
  m === 'falling' ||
  m === 'match' ||
  m === 'quick-learn' ||
  m === 'typerush' ||
  m === 'bouncematch' ||
  m === 'silversurfer' ||
  m === 'surf' ||
  m === 'browse';

export function normalizeStudyMode(m: string | null | undefined): StudyMode {
  if (m === 'crossy' || m === 'roadster') return 'roadster';
  if (m === 'falling') return 'falling';
  if (m === 'blocks') return 'blocks';
  if (m === 'match') return 'match';
  if (m === 'learn') return 'learn';
  if (m === 'quick-learn') return 'quick-learn';
  if (m === 'typerush') return 'typerush';
  if (m === 'bouncematch') return 'bouncematch';
  if (m === 'silversurfer') return 'silversurfer';
  if (m === 'surf') return 'surf';
  if (m === 'flashcards') return 'flashcards';
  if (m === 'test') return 'test';
  if (m === 'browse' || m === 'edit') return 'browse';
  return 'review';
}

export type NavView = 'home' | 'library' | 'global-srs' | 'stats' | 'todo';

export interface RouteState {
  activeDeckId: string | null;
  activeFolderId: string | null;
  currentNavView: NavView;
  mode: StudyMode;
}

export function computeHash(state: RouteState): string {
  if (state.activeDeckId) {
    if (state.mode === 'browse') {
      return `#/deck/${encodeURIComponent(state.activeDeckId)}/edit`;
    }
    const studySub =
      state.mode === 'learn'
        ? 'learn'
        : state.mode === 'flashcards'
          ? 'flashcards'
          : state.mode === 'test'
            ? 'test'
            : state.mode === 'blocks'
              ? 'blocks'
              : state.mode === 'roadster'
                ? 'roadster'
                : state.mode === 'falling'
                  ? 'falling'
                  : state.mode === 'match'
                    ? 'match'
                    : state.mode === 'quick-learn'
                      ? 'quick-learn'
                      : state.mode === 'typerush'
                        ? 'typerush'
                        : state.mode === 'bouncematch'
                          ? 'bouncematch'
                          : state.mode === 'silversurfer'
                            ? 'silversurfer'
                            : state.mode === 'surf'
                              ? 'surf'
                              : 'review';
    return `#/study/${encodeURIComponent(state.activeDeckId)}/${studySub}`;
  }
  if (state.currentNavView === 'global-srs') {
    return '#/review';
  }
  if (state.currentNavView === 'stats') {
    return '#/stats';
  }
  if (state.currentNavView === 'todo') {
    return '#/todo';
  }
  if (state.currentNavView === 'library') {
    return state.activeFolderId ? `#/library/${encodeURIComponent(state.activeFolderId)}` : '#/library';
  }
  // home
  return state.activeFolderId ? `#/course/${encodeURIComponent(state.activeFolderId)}` : '#/';
}

export function parseHash(hash: string): Partial<RouteState> | null {
  const clean = hash.replace(/^#\/?/, '').trim();
  if (!clean || clean === '') {
    return { activeDeckId: null, activeFolderId: null, currentNavView: 'home' };
  }
  const parts = clean.split('/').map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  });

  // #/course/:folderId
  if (parts[0] === 'course' && parts[1]) {
    return { activeDeckId: null, activeFolderId: parts[1], currentNavView: 'home' };
  }
  // #/library or #/library/:folderId
  if (parts[0] === 'library') {
    return {
      activeDeckId: null,
      activeFolderId: parts[1] || null,
      currentNavView: 'library',
    };
  }
  // #/stats
  if (parts[0] === 'stats') {
    return { activeDeckId: null, currentNavView: 'stats' };
  }
  // #/todo
  if (parts[0] === 'todo') {
    return { activeDeckId: null, currentNavView: 'todo' };
  }
  // #/review
  if (parts[0] === 'review') {
    return { activeDeckId: null, currentNavView: 'global-srs' };
  }
  // #/study/:deckId/:mode
  if (parts[0] === 'study' && parts[1]) {
    const deckId = parts[1];
    const subMode = parts[2];
    const mode: StudyMode = normalizeStudyMode(subMode);
    return { activeDeckId: deckId, mode };
  }
  // #/deck/:deckId/edit
  if (parts[0] === 'deck' && parts[1]) {
    const deckId = parts[1];
    return { activeDeckId: deckId, mode: 'browse' };
  }
  return null;
}

export function parseAllowedHandoffOrigin(candidate: string | null | undefined): string | null {
  if (!candidate || typeof candidate !== 'string') return null;
  let parsed: URL;
  try {
    parsed = new URL(candidate.trim());
  } catch {
    return null;
  }
  const { protocol, hostname, port, origin } = parsed;
  if (
    (protocol === 'http:' || protocol === 'https:') &&
    (hostname === 'localhost' || hostname === '127.0.0.1')
  ) {
    return origin;
  }
  if (
    protocol === 'https:' &&
    !port &&
    (hostname === 'slopcards.pages.dev' || /^[a-z0-9-]+\.slopcards\.pages\.dev$/i.test(hostname))
  ) {
    return origin;
  }
  return null;
}

export default function App() {
  const store = useStore();
  const toast = useToast();
  const [, , themeState] = useTheme();

  const hasInitialHash = typeof window !== 'undefined' && window.location.hash.length > 1;
  const initialParsed = hasInitialHash ? parseHash(window.location.hash) : null;

  const [activeDeckId, setActiveDeckId] = useState<string | null>(() => {
    if (initialParsed?.activeDeckId !== undefined) return initialParsed.activeDeckId;
    return readSetting(ACTIVE_DECK_KEY);
  });
  const [activeFolderId, setActiveFolderId] = useState<string | null>(() => {
    if (initialParsed?.activeFolderId !== undefined) return initialParsed.activeFolderId;
    return readSetting(ACTIVE_FOLDER_KEY);
  });
  const [currentNavView, setCurrentNavView] = useState<NavView>(() => {
    if (initialParsed?.currentNavView !== undefined) return initialParsed.currentNavView;
    const v = readSetting(VIEW_KEY);
    return v === 'library' || v === 'global-srs' || v === 'stats' || v === 'todo' ? v : 'home';
  });
  const [mode, setMode] = useState<StudyMode>(() => {
    if (initialParsed?.mode !== undefined) return initialParsed.mode;
    const m = readSetting(MODE_KEY);
    return isMode(m) ? m : 'review';
  });

  // Modals state
  const [importOpen, setImportOpen] = useState(false);
  const [importFolderId, setImportFolderId] = useState<string | null>(null);
  const [seed, setSeed] = useState<ImportSeed | null>(null);
  const [settingsDeckId, setSettingsDeckId] = useState<string | null>(null);
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<Folder | null>(null);
  const [aiExportFolder, setAiExportFolder] = useState<Folder | null>(null);
  const [createDeckOpen, setCreateDeckOpen] = useState(false);
  const [assigningDeck, setAssigningDeck] = useState<Deck | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [studyOptionsDeck, setStudyOptionsDeck] = useState<Deck | null>(null);
  const [studySessionLimit, setStudySessionLimit] = useState<number | undefined>(undefined);
  const [studySessionTags, setStudySessionTags] = useState<string[] | undefined>(undefined);
  const [studySessionCardIds, setStudySessionCardIds] = useState<string[] | undefined>(undefined);
  const [studySessionScopeLabel, setStudySessionScopeLabel] = useState<string | undefined>(undefined);
  const [focusEditorCardId, setFocusEditorCardId] = useState<string | null>(null);
  const [focusNonce, setFocusNonce] = useState(0);
  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false);
  const [restoreModalOpen, setRestoreModalOpen] = useState(false);
  const [restoreSnapshotText, setRestoreSnapshotText] = useState<string | undefined>(undefined);
  const [globalReviewFilter, setGlobalReviewFilter] = useState<'all' | 'learned' | 'new' | 'mixed'>('all');
  const [pausedReview, setPausedReview] = useState<{
    activeDeckId: string | null;
    activeFolderId: string | null;
    mode: StudyMode;
    currentNavView: NavView;
    globalReviewFilter: 'all' | 'learned' | 'new' | 'mixed';
    studySessionLimit?: number;
    studySessionCardIds?: string[];
    studySessionTags?: string[];
    studySessionScopeLabel?: string;
    initialCardId: string | null;
    initialItemRef: { cardId: string; deckId: string } | null;
    label: string;
  } | null>(null);
  const activeReviewCardIdRef = useRef<string | null>(null);
  const activeGlobalItemRef = useRef<{ cardId: string; deckId: string } | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [weakSpotsModalOpen, setWeakSpotsModalOpen] = useState(false);
  const [combineDecksOpen, setCombineDecksOpen] = useState(false);
  const [combineInitialDeckIds, setCombineInitialDeckIds] = useState<string[]>([]);
  const [combineInitialFolderId, setCombineInitialFolderId] = useState<string | null>(null);

  const handleOpenCombine = (folderId?: string | null, deckId?: string | null) => {
    setCombineInitialFolderId(folderId ?? null);
    setCombineInitialDeckIds(deckId ? [deckId] : []);
    setCombineDecksOpen(true);
  };

  const handleStartExamSpeedrun = useCallback(
    (folderIdOrDeck: string | Deck) => {
      let tempDeck: Deck | null = null;
      if (typeof folderIdOrDeck === 'string') {
        const folderId = folderIdOrDeck;
        const folder = store.getFolder(folderId);
        if (!folder) return;
        const existing = store.decks.find(
          (d) => d.folderId === folderId && d.isTemporaryExamSet,
        );
        const cfg = loadExamSpeedrunConfig(folderId);
        const examCfg = loadFolderExamConfig(folderId, folder);
        const built = createTemporaryExamSetDeck(folder, store.decks, {
          deduplicate: cfg?.deduplicate ?? true,
          selectedDeckIds: cfg?.deckIds,
          examDate: cfg?.examDate || examCfg?.targetDate,
          existingDeckId: existing?.id,
        });
        tempDeck = built.deck;
      } else if (folderIdOrDeck && typeof folderIdOrDeck === 'object') {
        tempDeck = folderIdOrDeck;
      }
      if (!tempDeck) return;

      const existing = tempDeck.folderId
        ? store.decks.find((d) => d.folderId === tempDeck!.folderId && d.isTemporaryExamSet)
        : undefined;
      const savedDeckId = existing ? existing.id : tempDeck.id;
      const deckToStore: Deck = {
        ...tempDeck,
        id: savedDeckId,
        isTemporaryExamSet: true,
      };

      if (existing) {
        store.deleteDeck(existing.id);
      }
      store.addDecks([deckToStore]);
      if (deckToStore.folderId) {
        store.assignDeckToFolder(savedDeckId, deckToStore.folderId);
      }
      clearCasualModeState(savedDeckId);
      setActiveDeckId(savedDeckId);
      setMode('flashcards');
    },
    [store],
  );

  const [gamesHubOpen, setGamesHubOpen] = useState(false);
  const [gamesHubFolderId, setGamesHubFolderId] = useState<string | null>(null);
  const [gamesHubDeckId, setGamesHubDeckId] = useState<string | null>(null);
  const [learnSubsetCardIds, setLearnSubsetCardIds] = useState<string[] | undefined>(undefined);
  const [roadsterBreakOpen, setRoadsterBreakOpen] = useState(false);
  const [sessionCardsCovered, setSessionCardsCovered] = useState(0);
  const [syncAuthToken, setSyncAuthToken] = useState<string | null>(() =>
    getSyncAdapter().getAuthToken(),
  );
  const [handoffBannerDismissed, setHandoffBannerDismissed] = useState(false);
  const [switchToSlopcardsDismissed, setSwitchToSlopcardsDismissed] = useState(false);

  useEffect(() => {
    const adapter = getSyncAdapter();
    setSyncAuthToken(adapter.getAuthToken());
    return adapter.subscribe(() => {
      setSyncAuthToken(adapter.getAuthToken());
    });
  }, []);

  // History and modal dismissal tracking
  const isPopStateRef = useRef(false);
  const anyModalOpenRef = useRef(false);
  const currentStateRef = useRef({ activeDeckId, activeFolderId, currentNavView, mode });
  currentStateRef.current = { activeDeckId, activeFolderId, currentNavView, mode };

  const hasOpenModal =
    importOpen ||
    !!settingsDeckId ||
    folderModalOpen ||
    createDeckOpen ||
    !!assigningDeck ||
    shortcutsOpen ||
    !!studyOptionsDeck ||
    restoreModalOpen ||
    sidebarMobileOpen ||
    commandPaletteOpen ||
    weakSpotsModalOpen ||
    combineDecksOpen ||
    gamesHubOpen ||
    roadsterBreakOpen;

  anyModalOpenRef.current = hasOpenModal;

  // Browser Back/Forward (popstate) listener
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handlePopState = () => {
      if (anyModalOpenRef.current) {
        // Dismiss any open modal/drawer first without navigating away
        setImportOpen(false);
        setSettingsDeckId(null);
        setFolderModalOpen(false);
        setCreateDeckOpen(false);
        setAssigningDeck(null);
        setShortcutsOpen(false);
        setStudyOptionsDeck(null);
        setRestoreModalOpen(false);
        setSidebarMobileOpen(false);
        setCommandPaletteOpen(false);
        setWeakSpotsModalOpen(false);
        setCombineDecksOpen(false);
        setGamesHubOpen(false);

        // Re-push the current route so browser URL stays in sync
        const currentHash = computeHash(currentStateRef.current);
        window.history.pushState(null, '', currentHash);
        return;
      }

      isPopStateRef.current = true;
      const parsed = parseHash(window.location.hash);
      if (parsed) {
        if (parsed.activeDeckId !== undefined) {
          setActiveDeckId(parsed.activeDeckId);
        }
        if (parsed.activeFolderId !== undefined) {
          setActiveFolderId(parsed.activeFolderId);
        }
        if (parsed.currentNavView !== undefined) {
          setCurrentNavView(parsed.currentNavView);
        }
        if (parsed.mode !== undefined) {
          setMode(parsed.mode);
        }
      } else {
        // Fallback to home
        setActiveDeckId(null);
        setCurrentNavView('home');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Sync state transitions to URL hash via pushState
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isPopStateRef.current) {
      isPopStateRef.current = false;
      return;
    }
    const targetHash = computeHash({
      activeDeckId,
      activeFolderId,
      currentNavView,
      mode,
    });
    if (window.location.hash !== targetHash) {
      window.history.pushState(
        { activeDeckId, activeFolderId, currentNavView, mode },
        '',
        targetHash,
      );
    }
  }, [activeDeckId, activeFolderId, currentNavView, mode]);

  // Replace state on mount if URL hash is empty
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const initialHash = computeHash({
      activeDeckId,
      activeFolderId,
      currentNavView,
      mode,
    });
    if (!window.location.hash || window.location.hash === '#' || window.location.hash === '#/') {
      window.history.replaceState(null, '', initialHash);
    }
  }, []);

  // 15-Card Study Break: Hovering Tesla Roadster
  useEffect(() => {
    const handleCardsCovered = (e: Event) => {
      if (!isRoadsterIncentiveEnabled()) return;
      const isStudying =
        currentNavView === 'global-srs' ||
        (activeDeckId !== null &&
          (mode === 'review' ||
            mode === 'learn' ||
            mode === 'test'));

      if (!isStudying) return;

      const detail = (e as CustomEvent<{ count?: number }>).detail;
      const count = detail?.count ?? 1;

      setSessionCardsCovered((prev) => {
        const next = Math.max(0, prev + count);
        if (count > 0 && ((prev > 0 && Math.floor(next / 15) > Math.floor(prev / 15)) || (prev === 0 && next >= 15))) {
          setRoadsterBreakOpen(true);
        }
        return next;
      });
    };

    window.addEventListener('slopcards:cards-covered', handleCardsCovered);
    return () => window.removeEventListener('slopcards:cards-covered', handleCardsCovered);
  }, [activeDeckId, currentNavView, mode]);

  // Global Cmd+K / Ctrl+K listener for Command Palette
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useVisualViewport();
  const { canInstall, promptInstall } = usePwa();

  const activeDeck = useMemo(() => {
    if (!activeDeckId) return undefined;
    const loadDeckMatchScores = (id: string, base: MatchScore[] = []): MatchScore[] => {
      try {
        const raw = readSetting(`recall.match.scores.${id}`);
        if (!raw) return base;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return base;
        const map = new Map<string, MatchScore>();
        for (const s of [...base, ...parsed]) {
          map.set(`${s.at}-${s.ms}-${s.pairs}`, s);
        }
        return Array.from(map.values()).sort((a, b) => a.ms - b.ms).slice(0, 30);
      } catch {
        return base;
      }
    };

    if (activeDeckId === 'all') {
      const cards = store.decks.flatMap((d) => d.cards);
      return {
        id: 'all',
        name: 'All Courses (All Cards)',
        description: 'Combined study set across all courses',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        settings: { newPerDay: 20, reviewsPerDay: 50 },
        daily: { date: srsToday(), newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
        matchScores: loadDeckMatchScores('all'),
        cards,
      };
    }
    if (isExamSpeedrunDeckId(activeDeckId)) {
      const fid = getExamSpeedrunFolderId(activeDeckId) || '';
      const folder = store.getFolder(fid);
      const cfg = loadExamSpeedrunConfig(fid);
      const { cards } = buildExamSpeedrunCards(store.decks, fid, {
        deckIds: cfg?.deckIds,
        deduplicate: cfg?.deduplicate ?? true,
      });
      return {
        id: activeDeckId,
        name: `${folder ? folder.name : 'Course'} · Speedrun`,
        description: `Temporary casual exam speedrun for ${folder ? folder.name : 'course'}`,
        folderId: fid || undefined,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        settings: { newPerDay: 20, reviewsPerDay: 50 },
        daily: { date: srsToday(), newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
        matchScores: [],
        cards,
      };
    }
    if (activeDeckId.startsWith('folder:')) {
      const fid = activeDeckId.slice('folder:'.length);
      const folder = store.getFolder(fid);
      const folderDecks = store.decks.filter(
        (d) => d.folderId === fid || (folder?.deckIds && folder.deckIds.includes(d.id)),
      );
      const cards = (folderDecks.length > 0 ? folderDecks : store.decks).flatMap((d) => d.cards);
      return {
        id: activeDeckId,
        name: folder ? folder.name : 'Course Cards',
        description: `All cards in ${folder ? folder.name : 'course'}`,
        folderId: fid,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        settings: { newPerDay: 20, reviewsPerDay: 50 },
        daily: { date: srsToday(), newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
        matchScores: loadDeckMatchScores(activeDeckId),
        cards,
      };
    }
    const realDeck = store.getDeck(activeDeckId) ?? (mode !== 'browse' ? store.decks[0] : undefined);
    if (!realDeck) return undefined;
    return {
      ...realDeck,
      matchScores: loadDeckMatchScores(realDeck.id, realDeck.matchScores || []),
    };
  }, [activeDeckId, store, mode]);

  const totalDue = useMemo(() => {
    if (activeDeck) {
      if (isExamSpeedrunDeckId(activeDeck.id)) return 0;
      const parentFolder = activeDeck.folderId ? store.getFolder(activeDeck.folderId) : undefined;
      return getDeckCounts(activeDeck, { folder: parentFolder ?? undefined, allDecksInFolder: store.decks, now: Date.now() }).totalDue;
    }
    const relevantDecks = activeFolderId
      ? store.decks.filter((d) => d.folderId === activeFolderId || (store.getFolder(activeFolderId)?.deckIds?.includes(d.id)))
      : store.decks;
    return getQueueCounts(relevantDecks, store.folders, Date.now()).totalDue;
  }, [store.decks, store.folders, activeFolderId, activeDeck]);

  const allCards = useMemo(() => store.decks.flatMap((d) => d.cards), [store.decks]);

  const [todoVersion, setTodoVersion] = useState(0);
  useEffect(() => {
    const onTasksChanged = () => setTodoVersion((v) => v + 1);
    window.addEventListener('recall:tasks-changed', onTasksChanged);
    return () => window.removeEventListener('recall:tasks-changed', onTasksChanged);
  }, []);

  const liveTasks = useMemo(() => {
    void todoVersion;
    return loadTasks();
  }, [todoVersion]);

  const todoDueCount = useMemo(() => {
    const today = srsToday();
    return liveTasks.filter((t) => !t.done && t.dueDate && t.dueDate <= today).length;
  }, [liveTasks]);

  const isStudyView =
    (!!activeDeck &&
      (mode === 'review' ||
        mode === 'flashcards' ||
        mode === 'match' ||
        mode === 'learn' ||
        mode === 'test' ||
        mode === 'blocks' ||
        mode === 'roadster' ||
        mode === 'falling' ||
        mode === 'quick-learn' ||
        mode === 'typerush' ||
        mode === 'bouncematch' ||
        mode === 'silversurfer' ||
        mode === 'surf')) ||
    (!activeDeck && currentNavView === 'global-srs');

  useEffect(() => writeSetting(ACTIVE_DECK_KEY, activeDeck ? activeDeck.id : null), [activeDeck]);
  useEffect(() => writeSetting(ACTIVE_FOLDER_KEY, activeFolderId), [activeFolderId]);
  useEffect(() => writeSetting(VIEW_KEY, currentNavView), [currentNavView]);
  useEffect(() => writeSetting(MODE_KEY, mode), [mode]);

  useEffect(() => {
    if (activeDeck) {
      document.title = `${activeDeck.name} · SlopCards`;
    } else if (activeFolderId) {
      const folder = store.getFolder(activeFolderId);
      document.title = folder ? `${folder.name} · SlopCards` : 'SlopCards';
    } else if (currentNavView === 'stats') {
      document.title = 'Stats & Activity · SlopCards';
    } else if (currentNavView === 'todo') {
      document.title = 'To-Do List · SlopCards';
    } else if (currentNavView === 'library') {
      document.title = 'Library · SlopCards';
    } else if (currentNavView === 'global-srs') {
      document.title = 'Study Due · SlopCards';
    } else {
      document.title = 'SlopCards · Spaced Repetition & Study Sets';
    }
  }, [activeDeck, activeFolderId, currentNavView, store]);

  // Handle return from Google Cloud OAuth redirect & cross-origin progress handoff
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const authError = params.get('auth_error');
    if (authError) {
      toast.push(
        'Persistent Google Drive connection requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the Cloudflare Worker. Set them using wrangler secret put.',
      );
    }
    if (params.get('auth_success') === '1') {
      const token = params.get('token');
      const email = params.get('email');
      if (token) {
        setSyncSession(token, email);
        setSyncAuthToken(token);
        writeSetting('recall.handoff.checked', '1');
        if (params.get('drive') === '1' || getDriveAuthMode() === 'server') {
          markDriveConnectedViaServer(email);
          getBackupManager().markReconnected();
          toast.push(`Google Drive connected as ${email || 'your account'}. Backups now run automatically.`);
          getBackupManager().runBackup({ force: true }).catch(() => {});
        } else {
          toast.push(`Connected to cloud account as ${email || 'authorized student'}`);
        }
        const adapter = getSyncAdapter();
        adapter.syncNow().catch(() => {});
      }
    }

    // Cross-Origin Handoff Receiver on recall.recall-flashcards.workers.dev
    const handoffTo = params.get('handoff_to');
    if (handoffTo) {
      const targetOrigin = parseAllowedHandoffOrigin(handoffTo);
      if (targetOrigin) {
        (async () => {
          let token = getSyncAdapter().getAuthToken();
          let email = getSyncUserEmail();
          if (!token) {
            try {
              const res = await fetch('/api/auth/me', { credentials: 'include' });
              if (res.ok) {
                const data = (await res.json()) as {
                  authenticated?: boolean;
                  token?: string;
                  user?: { email?: string };
                };
                if (data?.authenticated && data?.token) {
                  token = data.token;
                  email = data.user?.email ?? email;
                  setSyncSession(token, email);
                }
              }
            } catch {
              // ignore network errors
            }
          }
          if (token) {
            await getSyncAdapter().syncNow().catch(() => {});
            window.location.replace(
              `${targetOrigin}/?auth_success=1&token=${encodeURIComponent(token)}&email=${encodeURIComponent(email || '')}&drive=1`,
            );
          } else {
            window.location.replace(`${targetOrigin}/?handoff_empty=1`);
          }
        })();
        return;
      }
    }

    // Automatic First-Visit Handoff on slopcards.pages.dev
    const hostname = window.location.hostname;
    const isSlopcardsHost =
      hostname === 'slopcards.pages.dev' || hostname.endsWith('.slopcards.pages.dev');
    if (
      isSlopcardsHost &&
      !getSyncAdapter().getAuthToken() &&
      !params.get('auth_success') &&
      !params.get('auth_error') &&
      !params.get('handoff_empty')
    ) {
      const alreadyChecked = readSetting('recall.handoff.checked') === '1';
      if (!alreadyChecked) {
        writeSetting('recall.handoff.checked', '1');
        window.location.replace(
          `https://recall.recall-flashcards.workers.dev/?handoff_to=${encodeURIComponent(window.location.origin)}`,
        );
        return;
      }
    }

    if (
      authError ||
      params.get('auth_success') === '1' ||
      params.has('handoff_empty') ||
      params.has('handoff_to')
    ) {
      const url = new URL(window.location.href);
      url.searchParams.delete('auth_error');
      url.searchParams.delete('auth_success');
      url.searchParams.delete('token');
      url.searchParams.delete('email');
      url.searchParams.delete('drive');
      url.searchParams.delete('handoff_empty');
      url.searchParams.delete('handoff_to');
      window.history.replaceState({}, document.title, url.pathname + (url.search || '') + url.hash);
    }
  }, [toast]);

  // Startup: Canonical Folder & Demo Deck Repair, Silent Token Renewal, Auto-Sync
  useEffect(() => {
    // 1. Repair canonical folders and remove/tombstone demo deck if real decks exist
    const repo = getRepository();
    const currentData = repo.getData();
    const { data: repairedData, modified } = repairFoldersAndDemoDeck(currentData);
    if (modified) {
      repo.commit(repairedData);
    }

    // 2. Auto-sync with cloud worker on app startup to pull any remote progress
    const adapter = getSyncAdapter();
    if (adapter.getAuthToken()) {
      adapter.syncNow().catch(() => {});
    }
  }, []);

  // Automatically delete expired temporary exam speedrun sets the day after the exam passes
  useEffect(() => {
    const { expiredDeckIds } = pruneExpiredTemporaryExamDecks(store.decks, srsToday());
    if (expiredDeckIds.length === 0) return;
    for (const id of expiredDeckIds) {
      store.deleteDeck(id);
    }
    if (activeDeckId && expiredDeckIds.includes(activeDeckId)) {
      setActiveDeckId(null);
      setCurrentNavView('home');
    }
  }, [store.decks, store, activeDeckId]);

  // Mobile touch animation & scroll-past trigger for interactive menu icons
  useEffect(() => {
    const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    if (!isTouch) return;

    const touchTimers = new WeakMap<Element, ReturnType<typeof setTimeout>>();

    const handleTouchStart = (e: TouchEvent) => {
      const target = (e.target as HTMLElement)?.closest('.menu-item-interactive');
      if (target) {
        const existing = touchTimers.get(target);
        if (existing) clearTimeout(existing);
        target.setAttribute('data-touch-active', 'true');
        const timer = setTimeout(() => {
          target.removeAttribute('data-touch-active');
          touchTimers.delete(target);
        }, 450);
        touchTimers.set(target, timer);
      }
    };
    window.addEventListener('touchstart', handleTouchStart, { passive: true, capture: true });

    let observer: IntersectionObserver | null = null;
    let interval: any = null;

    if (typeof window !== 'undefined' && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              const el = entry.target;
              el.classList.add('is-in-view');
              setTimeout(() => {
                el.classList.remove('is-in-view');
              }, 550);
            }
          });
        },
        { threshold: 0.6 }
      );

      const observeItems = () => {
        if (!observer) return;
        document.querySelectorAll('.menu-item-interactive').forEach((el) => observer!.observe(el));
      };
      observeItems();
      interval = setInterval(observeItems, 2500);
    }

    return () => {
      window.removeEventListener('touchstart', handleTouchStart, { capture: true });
      if (observer) observer.disconnect();
      if (interval) clearInterval(interval);
    };
  }, []);

  // Automatically fit and apply personal FSRS weights in the background outside active study views
  const totalFsrsReviewCount = useMemo(() => countTotalReviews(store.decks), [store.decks]);
  useEffect(() => {
    if (isStudyView || totalFsrsReviewCount < OPTIMIZER_THRESHOLD) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) {
        void maybeAutoOptimizeFsrsParameters(store.decks);
      }
    }, 3000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isStudyView, totalFsrsReviewCount, store.decks]);

  const openDeck = useCallback((id: string, m?: StudyMode | 'crossy' | 'edit', cardId?: string) => {
    setPausedReview(null);
    setActiveDeckId(id);
    if (m) {
      const normalized = normalizeStudyMode(m);
      setMode(normalized);
      if (
        normalized === 'blocks' ||
        normalized === 'roadster' ||
        normalized === 'falling' ||
        normalized === 'match' ||
        normalized === 'typerush' ||
        normalized === 'bouncematch' ||
        normalized === 'silversurfer' ||
        normalized === 'surf'
      ) {
        saveGamesHubSourceKey(
          id === 'all' ? 'all' : id.startsWith('folder:') ? id : `deck:${id}`,
        );
      }
    }
    setStudyOptionsDeck(null);
    setFocusEditorCardId(cardId ?? null);
    if (cardId !== undefined) {
      setFocusNonce((n) => n + 1);
      // Clear any stale study session restrictions so the user can freely explore the card and deck
      setStudySessionLimit(undefined);
      setStudySessionCardIds(undefined);
      setStudySessionTags(undefined);
      setStudySessionScopeLabel(undefined);
    }
    setRoadsterBreakOpen(false);
    setSessionCardsCovered(0);
  }, []);

  const handleLaunchGame = useCallback(
    (game: 'blocks' | 'match' | 'roadster' | 'falling' | 'crossy' | 'typerush' | 'bouncematch' | 'silversurfer' | 'surf', source: GameSource) => {
      const targetMode = normalizeStudyMode(game);
      setGamesHubOpen(false);
      if (source.type === 'deck') {
        saveGamesHubSourceKey(`deck:${source.deckId}`);
        openDeck(source.deckId, targetMode);
      } else if (source.type === 'folder') {
        saveGamesHubSourceKey(`folder:${source.folderId}`);
        setActiveFolderId(source.folderId);
        openDeck(`folder:${source.folderId}`, targetMode);
      } else {
        saveGamesHubSourceKey('all');
        setActiveFolderId(null);
        openDeck('all', targetMode);
      }
    },
    [openDeck],
  );

  const handleStartSession = useCallback(
    (deckId: string, m: StudyMode, limit?: number, tags?: string[]) => {
      setStudySessionLimit(limit);
      setStudySessionTags(tags);
      setStudySessionCardIds(undefined);
      setStudySessionScopeLabel(tags?.length ? tags.join(', ') : limit ? `${limit} cards` : 'All cards');
      setStudyOptionsDeck(null);
      openDeck(deckId, m);
    },
    [openDeck],
  );

  const handleOpenEditor = useCallback(
    (deckId: string, cardId?: string) => {
      setStudyOptionsDeck(null);
      setFocusEditorCardId(cardId ?? null);
      setFocusNonce((n) => n + 1);
      openDeck(deckId, 'browse', cardId);
    },
    [openDeck],
  );

  const handleStudyWeakSpots = useCallback(
    (cards: SRSCard[], deckId: string) => {
      setWeakSpotsModalOpen(false);
      setStudySessionLimit(cards.length);
      setStudySessionCardIds(cards.map((c) => c.id));
      setStudySessionScopeLabel('Weak spots');
      openDeck(deckId, 'review');
      toast.push(`Studying ${cards.length} weak spots`);
    },
    [openDeck, toast],
  );

  const pauseActiveReviewIfNeeded = useCallback(() => {
    const inActiveReview =
      (activeDeckId !== null && mode !== 'browse') || currentNavView === 'global-srs';
    if (!inActiveReview) return;

    const folderName = activeFolderId
      ? store.folders.find((f) => f.id === activeFolderId)?.name
      : activeDeck?.folderId
      ? store.folders.find((f) => f.id === activeDeck.folderId)?.name
      : null;

    const label = activeDeck
      ? folderName && !activeDeck.id.startsWith('folder:')
        ? `${folderName} · ${activeDeck.name}`
        : activeDeck.name
      : folderName || 'Review Queue';

    setPausedReview({
      activeDeckId,
      activeFolderId,
      mode,
      currentNavView,
      globalReviewFilter,
      studySessionLimit,
      studySessionCardIds,
      studySessionTags,
      studySessionScopeLabel,
      initialCardId: activeReviewCardIdRef.current,
      initialItemRef: activeGlobalItemRef.current,
      label,
    });
  }, [
    activeDeck,
    activeDeckId,
    activeFolderId,
    currentNavView,
    globalReviewFilter,
    mode,
    store.folders,
    studySessionCardIds,
    studySessionLimit,
    studySessionScopeLabel,
    studySessionTags,
  ]);

  const resumePausedReview = useCallback(() => {
    if (!pausedReview) return;
    setActiveFolderId(pausedReview.activeFolderId);
    setGlobalReviewFilter(pausedReview.globalReviewFilter);
    setStudySessionLimit(pausedReview.studySessionLimit);
    setStudySessionCardIds(pausedReview.studySessionCardIds);
    setStudySessionTags(pausedReview.studySessionTags);
    setStudySessionScopeLabel(pausedReview.studySessionScopeLabel);
    activeReviewCardIdRef.current = pausedReview.initialCardId;
    activeGlobalItemRef.current = pausedReview.initialItemRef;
    setMode(pausedReview.mode);
    setActiveDeckId(pausedReview.activeDeckId);
    setCurrentNavView(pausedReview.currentNavView);
    setPausedReview(null);
    setSidebarMobileOpen(false);
  }, [pausedReview]);

  const goHome = useCallback(() => {
    setPausedReview(null);
    setActiveDeckId(null);
    setCurrentNavView('home');
    setStudySessionLimit(undefined);
    setStudySessionCardIds(undefined);
    setStudySessionTags(undefined);
    setStudySessionScopeLabel(undefined);
  }, []);

  const handleExitGame = useCallback(() => {
    setMode('review');
    goHome();
    setGamesHubOpen(true);
  }, [goHome]);

  const handleReturnToStudyFromGame = useCallback(() => {
    setMode('review');
    goHome();
    setGamesHubOpen(false);
  }, [goHome]);

  useEffect(() => {
    const handleCloseHub = () => setGamesHubOpen(false);
    window.addEventListener('slopcards:close-games-hub', handleCloseHub);
    return () => window.removeEventListener('slopcards:close-games-hub', handleCloseHub);
  }, []);

  useEffect(() => {
    if (gamesHubOpen) void loadSilverSurferMode();
  }, [gamesHubOpen]);

  const handleExitToFolder = useCallback(
    (folderId?: string | null) => {
      const fid = folderId || (activeDeck?.folderId ? activeDeck.folderId : activeFolderId);
      setPausedReview(null);
      setStudySessionLimit(undefined);
      setStudySessionCardIds(undefined);
      setStudySessionTags(undefined);
      setStudySessionScopeLabel(undefined);
      setRoadsterBreakOpen(false);
      setSessionCardsCovered(0);

      if (fid) {
        setActiveDeckId(null);
        setActiveFolderId(fid);
        setCurrentNavView('home');
      } else {
        setActiveDeckId(null);
        setCurrentNavView('library');
      }
    },
    [activeDeck, activeFolderId],
  );

  const handleExitStudy = useCallback(
    (destination?: 'folder' | 'library') => {
      if (destination === 'library') {
        setActiveDeckId(null);
        setCurrentNavView('library');
        setStudySessionLimit(undefined);
        setStudySessionCardIds(undefined);
        setStudySessionTags(undefined);
        setStudySessionScopeLabel(undefined);
        setRoadsterBreakOpen(false);
        setSessionCardsCovered(0);
        return;
      }
      handleExitToFolder();
    },
    [handleExitToFolder],
  );

  const handleSwitchStudyMode = useCallback(
    (m: string) => {
      if (m === 'folder') {
        handleExitToFolder();
        return;
      }
      if (m === 'library') {
        handleExitStudy('library');
        return;
      }
      setRoadsterBreakOpen(false);
      setSessionCardsCovered(0);
      setMode(normalizeStudyMode(m));
    },
    [handleExitToFolder, handleExitStudy],
  );


  const handleFile = useCallback(
    async (file: File) => {
      if (file.size > MAX_FILE_BYTES) {
        toast.push('File is too large (max 15 MB).', { kind: 'error' });
        return;
      }
      const isApkg = /\.apkg$/i.test(file.name);
      if (isApkg) {
        try {
          const buf = await file.arrayBuffer();
          setSeed({ text: '', fileName: file.name, size: file.size, nonce: Date.now(), apkgBytes: new Uint8Array(buf) });
          setImportOpen(true);
        } catch {
          toast.push('Could not read that .apkg file.', { kind: 'error' });
        }
        return;
      }
      const isJson = /\.json$/i.test(file.name) || file.type === 'application/json';
      const isText = TEXT_EXT.test(file.name) || file.type.startsWith('text/') || file.type === '';
      if (!isJson && !isText) {
        toast.push(`Unsupported file type: ${file.name}. Use a .csv, .tsv or .txt export.`, { kind: 'error' });
        return;
      }
      let text: string;
      try {
        text = await file.text();
      } catch {
        toast.push('Could not read that file.', { kind: 'error' });
        return;
      }
      if (isJson) {
        setRestoreSnapshotText(text);
        setRestoreModalOpen(true);
        return;
      }
      setSeed({ text, fileName: file.name, size: file.size, nonce: Date.now() });
      setImportOpen(true);
    },
    [toast],
  );

  const openImport = useCallback((folderId?: string) => {
    setSeed(null);
    setImportFolderId(folderId ?? activeFolderId);
    setImportOpen(true);
  }, [activeFolderId]);

  const exportBackup = () => {
    downloadFile(`recall-backup-${toDateStr(new Date())}.json`, JSON.stringify(store.data, null, 2), 'application/json');
    toast.push('Backup downloaded');
  };

  useHotkeys((e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '?') {
      e.preventDefault();
      setShortcutsOpen(true);
    } else if (e.key === 'i' || e.key === 'I') {
      e.preventDefault();
      openImport();
    }
  }, !(Boolean(activeDeck) && mode === 'surf'));

  const viewKey = activeDeck
    ? `deck:${activeDeck.id}:${mode}`
    : currentNavView === 'global-srs'
    ? `global-srs:${activeFolderId ?? 'all'}`
    : currentNavView === 'library'
    ? `library:${activeFolderId ?? 'all'}`
    : currentNavView === 'stats'
    ? `stats:${activeFolderId ?? 'all'}`
    : currentNavView === 'todo'
    ? 'todo'
    : `home:${activeFolderId ?? 'all'}`;

  // Swipe right on mobile homepage to open navigation menu / sidebar
  const isHomepage = !activeDeck && currentNavView === 'home';
  const homeMainRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (homeMainRef.current) {
      homeMainRef.current.scrollTop = 0;
    }
  }, [viewKey]);
  const touchStartRef = useRef<{ x: number; y: number; time: number; scrollable: boolean } | null>(null);
  const isVerticalScrollRef = useRef(false);
  const touchTriggeredRef = useRef(false);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (!isHomepage || sidebarMobileOpen) return;
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];

    let isScrollable = false;
    let target = e.target as HTMLElement | null;
    while (target && target !== e.currentTarget) {
      if (target.scrollWidth > target.clientWidth) {
        const overflowX = window.getComputedStyle(target).overflowX;
        if ((overflowX === 'auto' || overflowX === 'scroll') && target.scrollLeft > 0) {
          isScrollable = true;
          break;
        }
      }
      target = target.parentElement;
    }

    touchTriggeredRef.current = false;
    isVerticalScrollRef.current = false;
    touchStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      time: Date.now(),
      scrollable: isScrollable,
    };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isHomepage || sidebarMobileOpen || touchTriggeredRef.current || !touchStartRef.current) return;
    if (touchStartRef.current.scrollable || isVerticalScrollRef.current) return;
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];

    const deltaX = touch.clientX - touchStartRef.current.x;
    const deltaY = touch.clientY - touchStartRef.current.y;

    if (Math.abs(deltaY) > 20 && Math.abs(deltaY) > Math.abs(deltaX)) {
      isVerticalScrollRef.current = true;
      return;
    }

    if (deltaX <= 0) return;

    if (deltaX >= 65 && deltaX > Math.abs(deltaY) * 1.35) {
      touchTriggeredRef.current = true;
      haptic('light');
      setSidebarMobileOpen(true);
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!isHomepage || sidebarMobileOpen || touchTriggeredRef.current || !touchStartRef.current) {
      touchStartRef.current = null;
      isVerticalScrollRef.current = false;
      return;
    }
    if (touchStartRef.current.scrollable || isVerticalScrollRef.current) {
      touchStartRef.current = null;
      isVerticalScrollRef.current = false;
      return;
    }

    const touch = e.changedTouches[0];
    if (touch) {
      const deltaX = touch.clientX - touchStartRef.current.x;
      const deltaY = touch.clientY - touchStartRef.current.y;
      const elapsed = Date.now() - touchStartRef.current.time;

      if (deltaX >= 45 && deltaX > Math.abs(deltaY) * 1.25 && elapsed < 600) {
        touchTriggeredRef.current = true;
        haptic('light');
        setSidebarMobileOpen(true);
      }
    }
    touchStartRef.current = null;
    isVerticalScrollRef.current = false;
  };

  const handleTouchCancel = () => {
    touchStartRef.current = null;
    isVerticalScrollRef.current = false;
    touchTriggeredRef.current = false;
  };

  return (
    <div
      className="app-shell fixed inset-0 flex w-full overflow-hidden antialiased transition-colors duration-200 text-[var(--text-primary)]"
      style={{ backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)' }}
    >
      {/* Mobile Drawer Backdrop */}
      {sidebarMobileOpen && (
        <div
          data-testid="sidebar-mobile-backdrop"
          onClick={() => setSidebarMobileOpen(false)}
          className="fixed inset-0 z-50 bg-black/60 md:hidden backdrop-blur-xs transition-opacity touch-none"
        />
      )}

      {/* -------------------------------------------------------------------------------------- */}
      {/* Left Sidebar (Responsive drawer on mobile, fixed w-64 on desktop) */}
      {/* -------------------------------------------------------------------------------------- */}
      <Sidebar
        decks={store.decks}
        folders={store.folders}
        currentView={activeDeck ? 'deck' : currentNavView}
        activeFolderId={activeFolderId}
        onNavigate={(view) => {
          if (!(view === 'global-srs' && !activeDeckId && currentNavView === 'global-srs')) {
            pauseActiveReviewIfNeeded();
          }
          setActiveDeckId(null);
          setCurrentNavView(view);
          setSidebarMobileOpen(false);
        }}
        onSelectFolder={(folderId) => {
          pauseActiveReviewIfNeeded();
          setActiveFolderId(folderId);
          setActiveDeckId(null);
          setCurrentNavView('home');
          setSidebarMobileOpen(false);
        }}
        onNewFolder={() => {
          setEditingFolder(null);
          setFolderModalOpen(true);
        }}
        onEditFolder={(folder) => {
          setEditingFolder(folder);
          setFolderModalOpen(true);
        }}
        onDropFileToFolder={(file, folderId) => {
          setImportFolderId(folderId);
          handleFile(file);
        }}
        onCombineSets={() => setCombineDecksOpen(true)}
        onOpenGames={() => {
          setGamesHubFolderId(null);
          setGamesHubDeckId(null);
          setGamesHubOpen(true);
        }}
        onOpenTodo={() => {
          pauseActiveReviewIfNeeded();
          setActiveDeckId(null);
          setCurrentNavView('todo');
          setSidebarMobileOpen(false);
        }}
        todoDueCount={todoDueCount}
        pausedReviewLabel={pausedReview?.label ?? null}
        onResumeReview={resumePausedReview}
        onDismissPausedReview={() => setPausedReview(null)}
        onOpenMode={(m) => {
          if (activeDeck) {
            openDeck(activeDeck.id, m);
            return;
          }
          const targetDeck = (activeFolderId ? store.decks.find((d) => d.folderId === activeFolderId) : null) || store.decks[0];
          if (targetDeck) {
            openDeck(targetDeck.id, m);
          } else {
            toast.push('Create or import a flashcard set first', { kind: 'info' });
          }
        }}
        statsDays={store.data.stats.days}
        mobileOpen={sidebarMobileOpen}
        onCloseMobile={() => setSidebarMobileOpen(false)}
      />

      {/* -------------------------------------------------------------------------------------- */}
      {/* Main Viewport Column */}
      {/* -------------------------------------------------------------------------------------- */}
      <div className="flex-1 flex flex-col h-full min-h-0 min-w-0 overflow-hidden relative">
        {/* Top Navigation Header (hidden in study view so study screen gets full height) */}
        <div className={cx(isStudyView ? 'hidden' : 'relative z-[35] shrink-0')}>
          <AppHeader
            decks={store.decks}
            folders={store.folders}
            activeDeck={activeDeck}
            activeFolderId={currentNavView === 'home' ? activeFolderId : null}
            mode={mode}
            themeMode={themeState.mode}
            themePreset={themeState.preset}
            fontMode={themeState.fontMode}
            canInstall={canInstall}
            onInstallApp={promptInstall}
            onSelectThemeMode={themeState.setMode}
            onSelectThemePreset={themeState.setPreset}
            onSelectFontMode={themeState.setFontMode}
            onToggleTheme={() => {
              themeState.toggleMode();
            }}
            onHome={goHome}
            onSelectDeck={(id, m, cardId) => openDeck(id, m, cardId)}
            onSelectFolder={(folderId) => {
              setActiveFolderId(folderId);
              setActiveDeckId(null);
              setCurrentNavView('home');
            }}
            onModeChange={(m) => handleSwitchStudyMode(m)}
            onQuickImport={() => openImport()}
            onNewDeck={() => setCreateDeckOpen(true)}
            onNewFolder={() => {
              setEditingFolder(null);
              setFolderModalOpen(true);
            }}
            onExportBackup={exportBackup}
            onRestoreBackup={handleFile}
            onShortcuts={() => setShortcutsOpen(true)}
            onToggleMobileSidebar={() => setSidebarMobileOpen((v) => !v)}
            onOpenCommandPalette={() => setCommandPaletteOpen(true)}
          />
        </div>

        {/* Dynamic Main Content Container: Full-height centered canvas for study sessions, scrollable shelves for dashboard/editor */}
        {isStudyView ? (
          <main
            key="study-main"
            data-study-shell="true"
            style={{ bottom: 'var(--keyboard-inset-bottom, 0px)' }}
            className="fixed inset-0 z-40 w-full overflow-hidden flex flex-col justify-between bg-[var(--bg-base)] md:relative md:inset-auto md:!bottom-auto md:z-auto md:!h-full md:flex-1 md:min-h-0"
          >
            {/* initial={false}: no fade on first paint. The outgoing view is lifted out of the flex flow
                (absolute, pointer-events off) so it never splits the height with the incoming view, even if
                its fade-out stalls (e.g. the iPad app is backgrounded mid-transition). */}
            <AnimatePresence initial={false}>
              <motion.div
                key={viewKey}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, position: 'absolute', inset: 0, pointerEvents: 'none', transition: { duration: 0.12 } }}
                transition={{ duration: 0.12 }}
                className="flex-1 flex flex-col h-full min-h-0 w-full overflow-hidden"
              >
                <ModeErrorBoundary resetKey={viewKey} onExit={goHome}>
                {activeDeck ? (
                  mode === 'review' ? (
                    <ReviewMode
                      deck={activeDeck}
                      // Entering a set's review is Endless unless a fixed-size or scoped session was chosen
                      endlessMode={studySessionLimit === undefined && !(studySessionCardIds && studySessionCardIds.length > 0)}
                      sessionLimit={studySessionLimit}
                      tagFilter={studySessionTags}
                      scopedCardIds={studySessionCardIds}
                      scopeLabel={studySessionScopeLabel}
                      initialCardId={activeReviewCardIdRef.current}
                      onActiveCardChange={(cid) => {
                        activeReviewCardIdRef.current = cid;
                      }}
                      onResetLimits={() => {
                        setStudySessionLimit(undefined);
                        setStudySessionCardIds(undefined);
                        setStudySessionTags(undefined);
                        setStudySessionScopeLabel(undefined);
                      }}
                      onSwitchMode={(m) => handleSwitchStudyMode(m)}
                      parentFolderId={activeFolderId}
                      onExitToFolder={() => handleExitToFolder()}
                      onOpenCardInEditor={(cardId) => {
                        setFocusEditorCardId(cardId);
                        setFocusNonce((n) => n + 1);
                        setMode('browse');
                      }}
                    />
                  ) : mode === 'match' ? (
                    <MatchMode
                      deck={activeDeck}
                      onExit={handleExitGame}
                      onSwitchMode={(m) => handleSwitchStudyMode(m)}
                      onPracticeMissedInLearn={(missedIds) => {
                        setLearnSubsetCardIds(missedIds);
                        setMode('learn');
                      }}
                    />
                  ) : mode === 'learn' ? (
                    <LearnMode
                      deck={activeDeck}
                      initialCardIds={learnSubsetCardIds}
                      initialLimit={studySessionLimit}
                      initialTags={studySessionTags}
                      onExit={() => (activeDeck?.folderId || activeFolderId ? handleExitToFolder() : goHome())}
                      onSwitchMode={(m) => handleSwitchStudyMode(m)}
                      onSelectSource={(sourceId) => openDeck(sourceId, 'learn')}
                      onStartTest={() => {
                        setLearnSubsetCardIds(undefined);
                        setMode('test');
                      }}
                      onSyncSrs={(cardId, rating) =>
                        store.answerCard(activeDeck.id, cardId, rating, Date.now())
                      }
                      onToggleStar={(cardId, starred) =>
                        store.updateCard(activeDeck.id, cardId, { starred })
                      }
                    />
                  ) : mode === 'test' ? (
                    <TestMode
                      deck={activeDeck}
                      initialQuestionCount={studySessionLimit}
                      onExit={() => (activeDeck?.folderId || activeFolderId ? handleExitToFolder() : goHome())}
                      onSwitchMode={(m) => handleSwitchStudyMode(m)}
                      onSelectSource={(sourceId) => openDeck(sourceId, 'test')}
                      onPracticeMissedInLearn={(missedIds) => {
                        setLearnSubsetCardIds(missedIds);
                        setMode('learn');
                      }}
                      onSyncSrs={undefined}
                    />
                  ) : mode === 'blocks' ? (
                    <BlocksMode
                      deck={activeDeck}
                      onExit={handleExitGame}
                      onSwitchMode={(m) => handleSwitchStudyMode(m)}
                      onSelectSource={(sourceId) => openDeck(sourceId, 'blocks')}
                      onSyncSrs={undefined}
                    />
                  ) : mode === 'roadster' ? (
                    <CrossyRoadMode
                      deck={activeDeck}
                      onExit={handleExitGame}
                      onSwitchMode={(m) => handleSwitchStudyMode(m)}
                      onSelectSource={(sourceId) => openDeck(sourceId, 'roadster')}
                      onSyncSrs={undefined}
                    />
                  ) : mode === 'falling' ? (
                    <FallingMode
                      deck={activeDeck}
                      onExit={handleExitGame}
                      onSwitchMode={(m) => handleSwitchStudyMode(m)}
                      onSelectSource={(sourceId) => openDeck(sourceId, 'falling')}
                      onSyncSrs={undefined}
                    />
                  ) : mode === 'quick-learn' ? (
                    <QuickLearnMode
                      deck={activeDeck}
                      onExit={() => (activeDeck?.folderId || activeFolderId ? handleExitToFolder() : goHome())}
                      onStartDeepLearn={() => setMode('learn')}
                    />
                  ) : mode === 'typerush' ? (
                    <TypeRushMode
                      deck={activeDeck ?? store.decks[0]}
                      onExit={handleExitGame}
                      onSwitchMode={(m) => handleSwitchStudyMode(m)}
                    />
                  ) : mode === 'bouncematch' ? (
                    <BounceMatchMode
                      deck={activeDeck ?? store.decks[0]}
                      decks={activeDeck ? [activeDeck] : store.decks}
                      onExit={handleExitGame}
                      onSwitchMode={(m) => handleSwitchStudyMode(m)}
                    />
                  ) : mode === 'silversurfer' ? (
                    <Suspense
                      fallback={
                        <div className="w-full h-dvh bg-[#0a0c10] flex items-center justify-center font-mono text-xs tracking-widest uppercase text-stone-400">
                          Loading Roadster Rush…
                        </div>
                      }
                    >
                      <SilverSurferMode
                        deck={activeDeck}
                        onExit={handleExitGame}
                        onBackToStudy={handleReturnToStudyFromGame}
                        onSelectSource={(sourceId) => openDeck(sourceId, 'silversurfer')}
                      />
                    </Suspense>
                  ) : mode === 'surf' ? (
                    <SurfMode onExit={handleExitGame} />
                  ) : (
                    <FlashcardMode
                      deck={activeDeck}
                      sessionLimit={studySessionLimit}
                      scopedCardIds={studySessionCardIds}
                      scopeLabel={studySessionScopeLabel}
                      onSwitchMode={(m) => handleSwitchStudyMode(m)}
                      parentFolderId={activeFolderId}
                      onExitToFolder={() => handleExitToFolder()}
                      onOpenCardInEditor={(cardId) => {
                        setFocusEditorCardId(cardId);
                        setFocusNonce((n) => n + 1);
                        setMode('browse');
                      }}
                      initialCardId={focusEditorCardId}
                      focusNonce={focusNonce}
                      onResetLimits={() => {
                        setStudySessionLimit(undefined);
                        setStudySessionCardIds(undefined);
                        setStudySessionTags(undefined);
                        setStudySessionScopeLabel(undefined);
                      }}
                      onOpenCommandPalette={() => setCommandPaletteOpen(true)}
                    />
                  )
                ) : (
                  <GlobalReviewMode
                    endlessMode
                    decks={store.decks}
                    folders={store.folders}
                    activeFolderId={activeFolderId}
                    onExit={goHome}
                    initialCardFilter={globalReviewFilter}
                    initialItemRef={activeGlobalItemRef.current}
                    onActiveItemChange={(item) => {
                      activeGlobalItemRef.current = item;
                    }}
                  />
                )}
                </ModeErrorBoundary>
              </motion.div>
            </AnimatePresence>
          </main>
        ) : (
          <main
            ref={homeMainRef}
            key="home-main"
            data-testid="homepage-main"
            onTouchStart={isHomepage ? handleTouchStart : undefined}
            onTouchMove={isHomepage ? handleTouchMove : undefined}
            onTouchEnd={isHomepage ? handleTouchEnd : undefined}
            onTouchCancel={isHomepage ? handleTouchCancel : undefined}
            style={{ overflowAnchor: 'none' }}
            className={cx(
              'relative flex-1 min-h-0 overflow-x-hidden px-4 sm:px-6 lg:px-8 bg-[var(--bg-app)]',
              !activeDeck && currentNavView === 'todo'
                ? 'overflow-y-auto pt-0 pb-24 md:pb-10 scrollbar-thin'
                : 'overflow-y-auto pt-3 pb-12 md:pt-5 md:pb-10 scrollbar-thin',
              !activeDeck && currentNavView === 'home' && 'lg:py-4 lg:pb-12',
            )}
          >
            {typeof window !== 'undefined' &&
              (window.location.hostname === 'slopcards.pages.dev' ||
                window.location.hostname.endsWith('.slopcards.pages.dev')) &&
              !syncAuthToken &&
              !getSyncAdapter().getAuthToken() &&
              !handoffBannerDismissed && (
                <div
                  data-testid="cloud-sync-handoff-banner"
                  className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-2.5 text-xs text-[var(--text-primary)]"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold">Studied on recall.recall-flashcards.workers.dev?</span>{' '}
                    <span className="text-[var(--text-secondary)]">
                      Sign in once to pull all your courses, FSRS progress, and review history onto slopcards.pages.dev.
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        window.location.assign(
                          getApiEndpoint(
                            '/api/auth/google/start?return_to=' +
                              encodeURIComponent(window.location.origin),
                          ),
                        );
                      }}
                      className="rounded-md bg-[var(--accent)] px-3 py-1.5 font-semibold text-[var(--accent-foreground)] transition duration-150 hover:opacity-90 cursor-pointer"
                    >
                      Sync Progress from Cloud (Google Sign-In)
                    </button>
                    <button
                      type="button"
                      aria-label="Dismiss cloud sync banner"
                      onClick={() => setHandoffBannerDismissed(true)}
                      className="rounded-md border border-[var(--border-subtle)] px-2 py-1.5 text-[var(--text-muted)] transition duration-150 hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}

            {typeof window !== 'undefined' &&
              window.location.hostname === 'recall.recall-flashcards.workers.dev' &&
              Boolean(syncAuthToken || getSyncAdapter().getAuthToken()) &&
              !switchToSlopcardsDismissed && (
                <div
                  data-testid="switch-to-slopcards-banner"
                  className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-2.5 text-xs text-[var(--text-primary)]"
                >
                  <button
                    type="button"
                    onClick={async () => {
                      const adapter = getSyncAdapter();
                      const token = adapter.getAuthToken();
                      if (!token) return;
                      await adapter.syncNow().catch(() => {});
                      const email = getSyncUserEmail() || '';
                      window.location.assign(
                        `https://slopcards.pages.dev/?auth_success=1&token=${encodeURIComponent(token)}&email=${encodeURIComponent(email)}&drive=1`,
                      );
                    }}
                    className="text-left font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] transition duration-150 cursor-pointer"
                  >
                    New clean URL ready: Tap to open slopcards.pages.dev with all your progress synced →
                  </button>
                  <button
                    type="button"
                    aria-label="Dismiss slopcards switch banner"
                    onClick={() => setSwitchToSlopcardsDismissed(true)}
                    className="rounded-md border border-[var(--border-subtle)] px-2 py-1 text-[var(--text-muted)] transition duration-150 hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {pausedReview && !activeDeck && (
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--accent-primary)]/25 bg-[var(--accent-subtle)] px-3.5 py-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="h-2 w-2 rounded-full bg-[var(--accent-primary)] shrink-0" />
                    <span className="font-medium text-[var(--text-primary)] truncate">
                      Review paused: <strong className="font-semibold">{pausedReview.label}</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={resumePausedReview}
                      className="rounded-lg bg-[var(--accent-primary)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-foreground)] hover:opacity-90 transition cursor-pointer"
                    >
                      Resume Review
                    </button>
                    <button
                      type="button"
                      onClick={() => setPausedReview(null)}
                      className="rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] transition cursor-pointer"
                    >
                      End
                    </button>
                  </div>
                </div>
              )}

            <AnimatePresence mode="popLayout">
              <motion.div
                key={viewKey}
                className="w-full"
                initial={false}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.15 }}
              >
                {activeDeck ? (
                  <DeckEditorView
                    deck={activeDeck}
                    folders={store.folders}
                    onDone={() => {
                      if (activeDeck?.folderId) {
                        setActiveFolderId(activeDeck.folderId);
                        setCurrentNavView('home');
                      } else {
                        setCurrentNavView('library');
                      }
                      setActiveDeckId(null);
                    }}
                    onSwitchMode={(m) => handleSwitchStudyMode(m)}
                    initialFocusCardId={focusEditorCardId}
                    focusNonce={focusNonce}
                  />
                ) : currentNavView === 'library' ? (
                  <LibraryView
                    data={store.data}
                    activeFolderId={activeFolderId}
                    onOpen={openDeck}
                    onSelectFolder={setActiveFolderId}
                    onOpenCourse={(folderId) => {
                      setActiveFolderId(folderId);
                      setCurrentNavView('home');
                    }}
                    onNewFolder={() => {
                      setEditingFolder(null);
                      setFolderModalOpen(true);
                    }}
                    onImport={() => openImport()}
                    onSettings={setSettingsDeckId}
                    onOpenStudyOptions={(deck) => setStudyOptionsDeck(deck)}
                    onOpenWeakSpots={() => setWeakSpotsModalOpen(true)}
                    onCombineSets={(folderId) => handleOpenCombine(folderId ?? activeFolderId)}
                    onStartExamSpeedrun={handleStartExamSpeedrun}
                  />
                ) : currentNavView === 'todo' ? (
                  <TodoMode
                    decks={store.decks}
                    folders={store.folders}
                    onOpenDeck={(deckId, m) => openDeck(deckId, m ?? 'review')}
                    onOpenSearch={() => setCommandPaletteOpen(true)}
                  />
                ) : currentNavView === 'stats' ? (
                  <div className="space-y-4 w-full">
                    <div className="flex items-center justify-between">
                      <div>
                        <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">Stats & Activity</h1>
                        <p className="text-xs text-[var(--text-secondary)]">12-week review history, retention rate, and weak spots</p>
                      </div>
                    </div>
                    <StudyHistorySection
                      cards={allCards}
                      statsDays={store.data.stats.days}
                      onOpenWeakSpots={() => setWeakSpotsModalOpen(true)}
                      onStartSprint={(count) => {
                        const targetDeck = (activeFolderId ? store.decks.find((d) => d.folderId === activeFolderId) : null) || store.decks[0];
                        if (targetDeck) {
                          handleStartSession(targetDeck.id, 'review', count);
                        } else {
                          setGlobalReviewFilter('all');
                          setCurrentNavView('global-srs');
                        }
                      }}
                    />
                  </div>
                ) : (
                  <DashboardHome
                    decks={store.decks}
                    folders={store.folders}
                    activeFolderId={activeFolderId}
                    statsDays={store.data.stats.days}
                    onOpenDeck={openDeck}
                    onOpenGlobalSRS={(filter: 'all' | 'learned' | 'new' | 'mixed' = 'all') => {
                      setGlobalReviewFilter(filter);
                      setCurrentNavView('global-srs');
                    }}
                    onStartSprint={(count) => {
                      const targetDeck = (activeFolderId ? store.decks.find((d) => d.folderId === activeFolderId) : null) || store.decks[0];
                      if (targetDeck) {
                        handleStartSession(targetDeck.id, 'review', count);
                      } else {
                        setGlobalReviewFilter('all');
                        setCurrentNavView('global-srs');
                      }
                    }}
                    onSelectFolder={setActiveFolderId}
                    onNewFolder={() => {
                      setEditingFolder(null);
                      setFolderModalOpen(true);
                    }}
                    onImport={() => openImport()}
                    onDeckSettings={setSettingsDeckId}
                    onReorderFolderDecks={(folderId, deckOrder) => {
                      const f = store.getFolder(folderId);
                      if (f) {
                        store.updateFolder(folderId, {
                          settings: { ...f.settings, deckOrder },
                        });
                      }
                    }}
                    onAssignFolder={(deck) => setAssigningDeck(deck)}
                    onOpenStudyOptions={(deck) => setStudyOptionsDeck(deck)}
                    onOpenWeakSpots={() => setWeakSpotsModalOpen(true)}
                    onStudyWeakSpots={handleStudyWeakSpots}
                    onCombineSets={() => handleOpenCombine(activeFolderId)}
                    onStartExamSpeedrun={handleStartExamSpeedrun}
                    onOpenGames={(folderId) => {
                      setGamesHubFolderId(folderId ?? null);
                      setGamesHubDeckId(null);
                      setGamesHubOpen(true);
                    }}
                    todoDueCount={todoDueCount}
                    onOpenTodo={() => setCurrentNavView('todo')}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </main>
        )}

        {/* Mobile Bottom Navigation Bar (Non-study views) */}
        {!isStudyView && (
          <BottomNav
            currentView={activeDeck ? 'deck' : currentNavView}
            isGamesActive={gamesHubOpen || Boolean(activeDeck && (mode === 'blocks' || mode === 'match' || mode === 'roadster' || mode === 'falling' || mode === 'typerush' || mode === 'bouncematch' || mode === 'silversurfer' || mode === 'surf'))}
            isMatchActive={Boolean(activeDeck && mode === 'match')}
            onNavigate={(v) => {
              if (v === 'global-srs') {
                setActiveDeckId(null);
                setCurrentNavView('global-srs');
              } else if (v === 'library') {
                setActiveFolderId(null);
                setActiveDeckId(null);
                setCurrentNavView('library');
              } else if (v === 'stats') {
                setActiveDeckId(null);
                setCurrentNavView('stats');
              } else {
                if (!activeDeck) {
                  setActiveFolderId(null);
                }
                goHome();
              }
            }}
            onOpenGames={() => {
              setGamesHubFolderId(null);
              setGamesHubDeckId(null);
              setGamesHubOpen(true);
            }}
            onOpenMatch={() => {
              if (activeDeck) {
                setMode('match');
              } else if (store.decks.length > 0) {
                const today = srsToday(Date.now());
                const sorted = [...store.decks].sort((a, b) => {
                  const dueA = a.cards.filter((c) => c.reps === 0 || c.dueDate <= today).length;
                  const dueB = b.cards.filter((c) => c.reps === 0 || c.dueDate <= today).length;
                  if (dueA !== dueB) return dueB - dueA;
                  return b.cards.length - a.cards.length;
                });
                setActiveDeckId(sorted[0].id);
                setMode('match');
              } else {
                setCurrentNavView('library');
              }
            }}
            onQuickImport={() => openImport()}
            onOpenStats={() => {
              setActiveDeckId(null);
              setCurrentNavView('stats');
            }}
            onOpenSearch={() => setCommandPaletteOpen(true)}
            onToggleSidebar={() => setSidebarMobileOpen((v) => !v)}
            dueCount={totalDue}
          />
        )}
      </div>

      {/* Global Drag-and-Drop Overlay */}
      <DropOverlay onFile={handleFile} />

      {/* Modals */}
      <ImportModal
        open={importOpen}
        seed={seed}
        onClose={() => {
          setImportOpen(false);
          setImportFolderId(null);
        }}
        onPickFile={handleFile}
        defaultTargetDeckId={activeDeck?.id}
        defaultFolderId={importFolderId ?? activeFolderId}
        onImported={(id) => {
          setImportOpen(false);
          setSeed(null);
          setImportFolderId(null);
          openDeck(id, 'review');
        }}
      />

      <DeckSettingsModal
        open={!!settingsDeckId}
        deck={store.getDeck(settingsDeckId)}
        onClose={() => setSettingsDeckId(null)}
        onDeleted={() => {
          if (settingsDeckId === activeDeckId) goHome();
        }}
      />

      <FolderModal
        open={folderModalOpen}
        folder={editingFolder ?? undefined}
        onClose={() => {
          setFolderModalOpen(false);
          setEditingFolder(null);
        }}
        onSave={(name, color, description, settings) => {
          if (editingFolder) {
            store.updateFolder(editingFolder.id, { name, color, description, settings });
            toast.push(`Updated course “${name}”`);
          } else {
            const folder = store.addFolder(name, color, description, settings);
            toast.push(`Created course “${folder.name}”`);
          }
        }}
        onDelete={(id) => {
          store.deleteFolder(id, true);
          if (activeFolderId === id) setActiveFolderId(null);
          if (activeDeckId) {
            const currentDeck = store.getDeck(activeDeckId);
            if (!currentDeck || currentDeck.folderId === id) {
              setActiveDeckId(null);
              setCurrentNavView('home');
            }
          }
          toast.push('Course deleted');
        }}
        onOpenAiExport={(f) => setAiExportFolder(f)}
      />

      <FolderAiExportSyncModal
        open={Boolean(aiExportFolder)}
        onClose={() => setAiExportFolder(null)}
        folderId={aiExportFolder?.id}
        folderName={aiExportFolder?.name ?? ''}
        decks={aiExportFolder ? store.decks.filter((d) => d.folderId === aiExportFolder.id) : []}
      />

      <CreateDeckModal
        open={createDeckOpen}
        folders={store.folders}
        defaultFolderId={activeFolderId ?? undefined}
        onClose={() => setCreateDeckOpen(false)}
        onCreate={(name, folderId, description, initialCards) => {
          const cards = initialCards && initialCards.length > 0 ? initialCards : [];
          const deck = store.addDeck(name, cards, cards.length ? 'Quick Import' : 'Manual creation', folderId);
          if (description) {
            store.updateDeckMeta(deck.id, { description });
          }
          if (cards.length > 0) {
            toast.push(`Created deck “${deck.name}” with ${cards.length} cards`);
            openDeck(deck.id, 'review');
          } else {
            toast.push(`Created deck “${deck.name}”`);
            openDeck(deck.id, 'browse');
          }
        }}
      />

      <AssignFolderModal
        open={!!assigningDeck}
        deck={assigningDeck}
        folders={store.folders}
        onClose={() => setAssigningDeck(null)}
        onAssign={(deckId, folderId) => {
          store.assignDeckToFolder(deckId, folderId);
          toast.push('Assigned course');
        }}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <StudyOptionsModal
        open={!!studyOptionsDeck}
        deck={studyOptionsDeck}
        folder={studyOptionsDeck?.folderId ? store.getFolder(studyOptionsDeck.folderId) : null}
        onClose={() => setStudyOptionsDeck(null)}
        onStartSession={handleStartSession}
        onOpenEditor={handleOpenEditor}
        onCombineSets={(deckId) => {
          const d = store.getDeck(deckId);
          handleOpenCombine(d?.folderId ?? activeFolderId, deckId);
        }}
      />

      <RestoreModal
        open={restoreModalOpen}
        onClose={() => setRestoreModalOpen(false)}
        initialSnapshotText={restoreSnapshotText}
      />

      <QuickTodoPanel
        onOpenFullList={() => {
          setActiveDeckId(null);
          setCurrentNavView('todo');
        }}
      />
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        decks={store.decks}
        courses={store.folders}
        activeDeckId={activeDeckId}
        onSelectDeck={(deckId) => {
          openDeck(deckId, 'review');
        }}
        onSelectCourse={(courseId) => {
          setActiveFolderId(courseId);
          setActiveDeckId(null);
          setCurrentNavView('home');
        }}
        onSelectCard={(deckId, cardId) => {
          openDeck(deckId, 'flashcards', cardId);
        }}
        onNewDeck={() => setCreateDeckOpen(true)}
        onImport={() => openImport()}
        onCombineSets={() => handleOpenCombine(activeFolderId)}
        onToggleTheme={() => {
          themeState.toggleMode();
        }}
        isDarkTheme={themeState.mode === 'dark'}
        onOpenWeakSpots={() => setWeakSpotsModalOpen(true)}
        onSelectMode={(targetMode) => {
          if (activeDeckId) {
            handleSwitchStudyMode(targetMode);
          } else if (store.decks.length > 0) {
            openDeck(store.decks[0].id, targetMode as any);
          } else {
            setCurrentNavView('global-srs');
          }
        }}
        onOpenGamesHub={() => setGamesHubOpen(true)}
        onOpenTodo={() => {
          setActiveDeckId(null);
          setCurrentNavView('todo');
        }}
        tasks={liveTasks}
        onQuickAddTask={(rawInput) => {
          const parsed = parseQuickTaskInput(rawInput);
          const title = parsed.title || rawInput.trim();
          if (!title) return;
          const created = addTask({
            title,
            space: parsed.space ?? 'uni',
            dueDate: parsed.dueDate,
            dueTime: parsed.dueTime,
            priority: parsed.priority ?? 'medium',
            effort: parsed.effort ?? 'quick',
          });
          toast.push(`Task added: "${created.title}"`, {
            kind: 'success',
            action: {
              label: 'Open To-Do',
              onClick: () => {
                setActiveDeckId(null);
                setCurrentNavView('todo');
              },
            },
          });
        }}
        onOpenSettings={() => {
          window.dispatchEvent(new CustomEvent('recall:open-settings'));
        }}
      />

      <WeakSpotsModal
        open={weakSpotsModalOpen}
        decks={store.decks}
        onClose={() => setWeakSpotsModalOpen(false)}
        onStudyWeakSpots={handleStudyWeakSpots}
        onOpenCardInEditor={(deckId, cardId) => handleOpenEditor(deckId, cardId)}
      />

      <CombineDecksModal
        open={combineDecksOpen}
        onClose={() => setCombineDecksOpen(false)}
        initialFolderId={combineInitialFolderId}
        initialDeckIds={combineInitialDeckIds}
        onCreated={(newDeckId) => {
          setCombineDecksOpen(false);
          openDeck(newDeckId, 'browse');
        }}
      />

      {gamesHubOpen && (
        <GamesHubModal
          open={gamesHubOpen}
          onClose={() => {
            setGamesHubOpen(false);
            if (
              mode === 'blocks' ||
              mode === 'roadster' ||
              mode === 'falling' ||
              mode === 'match' ||
              mode === 'typerush' ||
              mode === 'bouncematch' ||
              mode === 'silversurfer' ||
              mode === 'surf'
            ) {
              goHome();
            }
          }}
          folders={store.folders}
          decks={store.decks}
          initialFolderId={gamesHubFolderId}
          initialDeckId={gamesHubDeckId}
          onLaunchGame={handleLaunchGame}
        />
      )}

      {roadsterBreakOpen && (activeDeck || store.decks.find((d) => d.cards.length > 0) || store.decks[0]) && (
        <CrossyRoadBreakModal
          open={roadsterBreakOpen}
          deck={activeDeck || store.decks.find((d) => d.cards.length > 0) || store.decks[0]!}
          cardsCoveredCount={sessionCardsCovered}
          onClose={() => setRoadsterBreakOpen(false)}
          onFinishBreak={() => setRoadsterBreakOpen(false)}
        />
      )}
    </div>
  );
}
