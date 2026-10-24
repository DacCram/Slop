import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle } from 'lucide-react';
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
import { CreateDeckModal } from './components/CreateDeckModal';
import { AssignFolderModal } from './components/AssignFolderModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { StudyOptionsModal } from './components/StudyOptionsModal';
import { RestoreModal } from './components/RestoreModal';
import { CommandPalette } from './components/CommandPalette';
import { WeakSpotsModal } from './components/WeakSpotsModal';
import { CombineDecksModal } from './components/CombineDecksModal';
import { GamesHubModal, type GameSource } from './components/GamesHubModal';
import { StudyHistorySection } from './components/StudyHistorySection';
import { DashboardHome } from './modes/DashboardHome';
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
import { OddOneOutMode } from './modes/OddOneOutMode';
import { CrossyRoadBreakModal } from './components/CrossyRoadBreakModal';
import { DeckEditorView } from './modes/DeckEditorView';
import { ACTIVE_DECK_KEY, ACTIVE_FOLDER_KEY, downloadFile } from './lib/storage';
import { getRepository, readSetting, writeSetting } from './lib/repo';
import { getDeckCounts } from './lib/counts';
import { toDateStr, srsToday } from './lib/date';
import { getSyncAdapter, setSyncSession } from './lib/sync/index';
import { repairFoldersAndDemoDeck } from './lib/repair';
import { cx } from './lib/util';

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
  m === 'oddoneout' ||
  m === 'browse';

export function normalizeStudyMode(m: string | null | undefined): StudyMode {
  if (m === 'crossy' || m === 'roadster') return 'roadster';
  if (m === 'falling') return 'falling';
  if (m === 'blocks') return 'blocks';
  if (m === 'match') return 'match';
  if (m === 'learn') return 'learn';
  if (m === 'quick-learn') return 'quick-learn';
  if (m === 'typerush') return 'typerush';
  if (m === 'oddoneout') return 'oddoneout';
  if (m === 'flashcards') return 'flashcards';
  if (m === 'test') return 'test';
  if (m === 'browse' || m === 'edit') return 'browse';
  return 'review';
}

export type NavView = 'home' | 'library' | 'global-srs' | 'stats';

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
                        : state.mode === 'oddoneout'
                          ? 'oddoneout'
                          : 'review';
    return `#/study/${encodeURIComponent(state.activeDeckId)}/${studySub}`;
  }
  if (state.currentNavView === 'global-srs') {
    return '#/review';
  }
  if (state.currentNavView === 'stats') {
    return '#/stats';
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
    return v === 'library' || v === 'global-srs' || v === 'stats' ? v : 'home';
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
  const [createDeckOpen, setCreateDeckOpen] = useState(false);
  const [assigningDeck, setAssigningDeck] = useState<Deck | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [studyOptionsDeck, setStudyOptionsDeck] = useState<Deck | null>(null);
  const [studySessionLimit, setStudySessionLimit] = useState<number | undefined>(undefined);
  const [studySessionTags, setStudySessionTags] = useState<string[] | undefined>(undefined);
  const [studySessionCardIds, setStudySessionCardIds] = useState<string[] | undefined>(undefined);
  const [focusEditorCardId, setFocusEditorCardId] = useState<string | null>(null);
  const [focusNonce, setFocusNonce] = useState(0);
  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false);
  const [restoreModalOpen, setRestoreModalOpen] = useState(false);
  const [restoreSnapshotText, setRestoreSnapshotText] = useState<string | undefined>(undefined);
  const [globalReviewFilter, setGlobalReviewFilter] = useState<'all' | 'learned' | 'new' | 'mixed'>('all');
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

  const [gamesHubOpen, setGamesHubOpen] = useState(false);
  const [gamesHubFolderId, setGamesHubFolderId] = useState<string | null>(null);
  const [gamesHubDeckId, setGamesHubDeckId] = useState<string | null>(null);
  const [learnSubsetCardIds, setLearnSubsetCardIds] = useState<string[] | undefined>(undefined);
  const [roadsterBreakOpen, setRoadsterBreakOpen] = useState(false);
  const [sessionCardsCovered, setSessionCardsCovered] = useState(0);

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
    return store.decks.reduce((acc, d) => acc + getDeckCounts(d).totalDue, 0);
  }, [store.decks]);

  const allCards = useMemo(() => store.decks.flatMap((d) => d.cards), [store.decks]);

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
        mode === 'oddoneout')) ||
    (!activeDeck && currentNavView === 'global-srs');

  useEffect(() => writeSetting(ACTIVE_DECK_KEY, activeDeck ? activeDeck.id : null), [activeDeck]);
  useEffect(() => writeSetting(ACTIVE_FOLDER_KEY, activeFolderId), [activeFolderId]);
  useEffect(() => writeSetting(VIEW_KEY, currentNavView), [currentNavView]);
  useEffect(() => writeSetting(MODE_KEY, mode), [mode]);

  useEffect(() => {
    if (activeDeck) {
      document.title = `${activeDeck.name} · Slopcards`;
    } else if (activeFolderId) {
      const folder = store.getFolder(activeFolderId);
      document.title = folder ? `${folder.name} · Slopcards` : 'Slopcards';
    } else if (currentNavView === 'stats') {
      document.title = 'Stats & Activity · Slopcards';
    } else if (currentNavView === 'library') {
      document.title = 'Library · Slopcards';
    } else if (currentNavView === 'global-srs') {
      document.title = 'Study Due · Slopcards';
    } else {
      document.title = 'Slopcards · Spaced Repetition & Study Sets';
    }
  }, [activeDeck, activeFolderId, currentNavView, store]);

  // Handle return from Google Cloud OAuth redirect
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('auth_success') === '1') {
      const token = params.get('token');
      const email = params.get('email');
      if (token) {
        setSyncSession(token, email);
        toast.push(`Connected to cloud account as ${email || 'authorized student'}`);
        const adapter = getSyncAdapter();
        adapter.syncNow().catch(() => {});
      }
      const url = new URL(window.location.href);
      url.searchParams.delete('auth_success');
      url.searchParams.delete('token');
      url.searchParams.delete('email');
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

    // 2. Auto-sync with cloud worker on app startup if authenticated
    const adapter = getSyncAdapter();
    if (adapter.getAuthToken()) {
      adapter.syncNow().catch(() => {});
    }
  }, []);

  const openDeck = useCallback((id: string, m?: StudyMode | 'crossy' | 'edit', cardId?: string) => {
    setActiveDeckId(id);
    if (m) setMode(normalizeStudyMode(m));
    setStudyOptionsDeck(null);
    setFocusEditorCardId(cardId ?? null);
    if (cardId !== undefined) {
      setFocusNonce((n) => n + 1);
    }
    setRoadsterBreakOpen(false);
    setSessionCardsCovered(0);
  }, []);

  const handleLaunchGame = useCallback(
    (game: 'blocks' | 'match' | 'roadster' | 'falling' | 'crossy' | 'typerush' | 'oddoneout', source: GameSource) => {
      const targetMode = normalizeStudyMode(game);
      setGamesHubOpen(false);
      if (source.type === 'deck') {
        openDeck(source.deckId, targetMode);
      } else if (source.type === 'folder') {
        setActiveFolderId(source.folderId);
        openDeck(`folder:${source.folderId}`, targetMode);
      } else {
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
      openDeck(deckId, 'review');
      toast.push(`Studying ${cards.length} weak spots`);
    },
    [openDeck, toast],
  );

  const goHome = useCallback(() => {
    setActiveDeckId(null);
    setCurrentNavView('home');
  }, []);

  const handleSwitchStudyMode = useCallback(
    (m: string) => {
      if (m === 'library') {
        window.location.hash = '#/library';
        setActiveDeckId(null);
        setCurrentNavView('library');
        return;
      }
      setRoadsterBreakOpen(false);
      setSessionCardsCovered(0);
      setMode(normalizeStudyMode(m));
    },
    [goHome],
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
  });

  const viewKey = activeDeck
    ? `deck:${activeDeck.id}:${mode}`
    : currentNavView === 'global-srs'
    ? `global-srs:${activeFolderId ?? 'all'}`
    : currentNavView === 'library'
    ? `library:${activeFolderId ?? 'all'}`
    : currentNavView === 'stats'
    ? `stats:${activeFolderId ?? 'all'}`
    : `home:${activeFolderId ?? 'all'}`;

  return (
    <div
      className="app-shell flex min-h-[100dvh] h-[100dvh] w-full overflow-hidden antialiased transition-colors duration-200 text-[var(--text-primary)]"
      style={{ backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)' }}
    >
      {/* Mobile Drawer Backdrop */}
      {sidebarMobileOpen && (
        <div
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
          setActiveDeckId(null);
          setCurrentNavView(view);
          setSidebarMobileOpen(false);
        }}
        onSelectFolder={(folderId) => {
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
        <div className={cx(isStudyView ? 'hidden' : 'relative z-30 shrink-0')}>
          <AppHeader
            decks={store.decks}
            folders={store.folders}
            activeDeck={activeDeck}
            activeFolderId={activeFolderId}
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
              const nextMode = themeState.mode === 'dark' ? 'light' : 'dark';
              themeState.setMode(nextMode);
              toast.push(`Theme switched to ${nextMode === 'dark' ? 'Soft Charcoal dark' : 'Warm Paper light'}`);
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

        {store.saveError && (
          <div className="flex items-center justify-center gap-2 bg-amber-100 px-4 py-2 text-xs font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-200 shrink-0">
            <AlertTriangle className="h-3.5 w-3.5" />
            Browser storage is full - changes may not persist. Export a backup from the ⋯ menu.
          </div>
        )}

        {/* Dynamic Main Content Container: Full-height centered canvas for study sessions, scrollable shelves for dashboard/editor */}
        {isStudyView ? (
          <main className="fixed inset-0 z-40 h-[100dvh] w-full overflow-hidden flex flex-col justify-between bg-[var(--bg-base)] md:relative md:inset-auto md:z-auto md:h-full md:flex-1 md:min-h-0">
            <AnimatePresence mode="wait">
              <motion.div
                key={viewKey}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.12 }}
                className="flex-1 flex flex-col h-full min-h-0 w-full overflow-hidden"
              >
                {activeDeck ? (
                  mode === 'review' ? (
                    <ReviewMode
                      deck={activeDeck}
                      sessionLimit={studySessionLimit}
                      tagFilter={studySessionTags}
                      scopedCardIds={studySessionCardIds}
                      onSwitchMode={(m) => handleSwitchStudyMode(m)}
                      onOpenCardInEditor={(cardId) => {
                        setFocusEditorCardId(cardId);
                        setFocusNonce((n) => n + 1);
                        setMode('browse');
                      }}
                    />
                  ) : mode === 'match' ? (
                    <MatchMode
                      deck={activeDeck}
                      onExit={goHome}
                      onSwitchMode={(m) => handleSwitchStudyMode(m)}
                    />
                  ) : mode === 'learn' ? (
                    <LearnMode
                      deck={activeDeck}
                      initialCardIds={learnSubsetCardIds}
                      onExit={goHome}
                      onSwitchMode={(m) => handleSwitchStudyMode(m)}
                      onSelectSource={(sourceId) => openDeck(sourceId, 'learn')}
                      onStartTest={() => {
                        setLearnSubsetCardIds(undefined);
                        setMode('test');
                      }}
                      onSyncSrs={undefined}
                      onToggleStar={(cardId, starred) =>
                        store.updateCard(activeDeck.id, cardId, { starred })
                      }
                    />
                  ) : mode === 'test' ? (
                    <TestMode
                      deck={activeDeck}
                      onExit={goHome}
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
                      onExit={goHome}
                      onSwitchMode={(m) => handleSwitchStudyMode(m)}
                      onSelectSource={(sourceId) => openDeck(sourceId, 'blocks')}
                      onSyncSrs={undefined}
                    />
                  ) : mode === 'roadster' ? (
                    <CrossyRoadMode
                      deck={activeDeck}
                      onExit={goHome}
                      onSwitchMode={(m) => handleSwitchStudyMode(m)}
                      onSelectSource={(sourceId) => openDeck(sourceId, 'roadster')}
                      onSyncSrs={undefined}
                    />
                  ) : mode === 'falling' ? (
                    <FallingMode
                      deck={activeDeck}
                      onExit={goHome}
                      onSwitchMode={(m) => handleSwitchStudyMode(m)}
                      onSelectSource={(sourceId) => openDeck(sourceId, 'falling')}
                      onSyncSrs={undefined}
                    />
                  ) : mode === 'quick-learn' ? (
                    <QuickLearnMode
                      deck={activeDeck}
                      onExit={goHome}
                      onStartDeepLearn={() => setMode('learn')}
                    />
                  ) : mode === 'typerush' ? (
                    <TypeRushMode
                      deck={activeDeck ?? store.decks[0]}
                      onExit={goHome}
                    />
                  ) : mode === 'oddoneout' ? (
                    <OddOneOutMode
                      decks={activeDeck ? [activeDeck] : store.decks}
                      onExit={goHome}
                    />
                  ) : (
                    <FlashcardMode
                      deck={activeDeck}
                      sessionLimit={studySessionLimit}
                      onSwitchMode={(m) => handleSwitchStudyMode(m)}
                      onOpenCardInEditor={(cardId) => {
                        setFocusEditorCardId(cardId);
                        setFocusNonce((n) => n + 1);
                        setMode('browse');
                      }}
                      initialCardId={focusEditorCardId}
                      focusNonce={focusNonce}
                    />
                  )
                ) : (
                  <GlobalReviewMode
                    decks={store.decks}
                    folders={store.folders}
                    activeFolderId={activeFolderId}
                    onExit={goHome}
                    initialCardFilter={globalReviewFilter}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </main>
        ) : (
          <main className={cx(
            "flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 pt-3 pb-24 sm:px-6 md:pt-5 md:pb-16 lg:px-8 scrollbar-thin bg-[var(--bg-app)]",
            !activeDeck && currentNavView === 'home' && "lg:py-4 lg:pb-12"
          )}>
            <AnimatePresence mode="wait">
              <motion.div
                key={viewKey}
                initial={false}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.15 }}
              >
                {activeDeck ? (
                  <DeckEditorView
                    deck={activeDeck}
                    folders={store.folders}
                    onDone={() => setMode('review')}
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
                    onNewFolder={() => {
                      setEditingFolder(null);
                      setFolderModalOpen(true);
                    }}
                    onImport={() => openImport()}
                    onSettings={setSettingsDeckId}
                    onOpenStudyOptions={(deck) => setStudyOptionsDeck(deck)}
                    onOpenWeakSpots={() => setWeakSpotsModalOpen(true)}
                    onCombineSets={(folderId) => handleOpenCombine(folderId ?? activeFolderId)}
                  />
                ) : currentNavView === 'stats' ? (
                  <div className="space-y-4 max-w-5xl mx-auto">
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
                    onAssignFolder={(deck) => setAssigningDeck(deck)}
                    onOpenStudyOptions={(deck) => setStudyOptionsDeck(deck)}
                    onOpenWeakSpots={() => setWeakSpotsModalOpen(true)}
                    onCombineSets={() => handleOpenCombine(activeFolderId)}
                    onOpenGames={(folderId) => {
                      setGamesHubFolderId(folderId ?? null);
                      setGamesHubDeckId(null);
                      setGamesHubOpen(true);
                    }}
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
            isGamesActive={Boolean(activeDeck && (mode === 'blocks' || mode === 'match' || mode === 'roadster' || mode === 'falling' || mode === 'typerush' || mode === 'oddoneout'))}
            isMatchActive={Boolean(activeDeck && mode === 'match')}
            onNavigate={(v) => {
              if (v === 'global-srs') {
                setActiveDeckId(null);
                setCurrentNavView('global-srs');
              } else if (v === 'library') {
                setActiveDeckId(null);
                setCurrentNavView('library');
              } else if (v === 'stats') {
                setActiveDeckId(null);
                setCurrentNavView('stats');
              } else {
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

      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        decks={store.decks}
        courses={store.folders}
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
          const nextMode = themeState.mode === 'dark' ? 'light' : 'dark';
          themeState.setMode(nextMode);
          toast.push(`Theme switched to ${nextMode === 'dark' ? 'Soft Charcoal dark' : 'Warm Paper light'}`);
        }}
        isDarkTheme={themeState.mode === 'dark'}
        onOpenWeakSpots={() => setWeakSpotsModalOpen(true)}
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
          onClose={() => setGamesHubOpen(false)}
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
