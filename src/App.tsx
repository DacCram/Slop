import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle } from 'lucide-react';
import type { Deck, Folder, SRSCard, StudyMode } from './types';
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
import { DashboardHome } from './modes/DashboardHome';
import { LibraryView } from './modes/LibraryView';
import { GlobalReviewMode } from './modes/GlobalReviewMode';
import { ReviewMode } from './modes/ReviewMode';
import { FlashcardMode } from './modes/FlashcardMode';
import { MatchMode } from './modes/MatchMode';
import { DeckEditorView } from './modes/DeckEditorView';
import { ACTIVE_DECK_KEY, ACTIVE_FOLDER_KEY, downloadFile } from './lib/storage';
import { getRepository, readSetting, writeSetting } from './lib/repo';
import { getDeckCounts } from './lib/counts';
import { toDateStr } from './lib/date';
import { getSyncAdapter, setSyncSession } from './lib/sync/index';
import { repairFoldersAndDemoDeck } from './lib/repair';
import { setupGesturePiggybackedTokenRenewal } from './lib/backup/googleDriveAuth';
import { getBackupManager } from './lib/backup';
import { cx } from './lib/util';

const MAX_FILE_BYTES = 15 * 1024 * 1024;
const TEXT_EXT = /\.(csv|tsv|txt|tab)$/i;
const MODE_KEY = 'recall.mode';
const VIEW_KEY = 'recall.view';
const isMode = (m: string | null): m is StudyMode => m === 'review' || m === 'flashcards' || m === 'match' || m === 'browse';

export default function App() {
  const store = useStore();
  const toast = useToast();
  const [, , themeState] = useTheme();

  const [activeDeckId, setActiveDeckId] = useState<string | null>(() => readSetting(ACTIVE_DECK_KEY));
  const [activeFolderId, setActiveFolderId] = useState<string | null>(() => readSetting(ACTIVE_FOLDER_KEY));
  const [currentNavView, setCurrentNavView] = useState<'home' | 'library' | 'global-srs'>(() => {
    const v = readSetting(VIEW_KEY);
    return v === 'library' || v === 'global-srs' ? v : 'home';
  });
  const [mode, setMode] = useState<StudyMode>(() => {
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
  const [focusEditorCardId, setFocusEditorCardId] = useState<string | null>(null);
  const [focusNonce, setFocusNonce] = useState(0);
  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false);
  const [restoreModalOpen, setRestoreModalOpen] = useState(false);
  const [restoreSnapshotText, setRestoreSnapshotText] = useState<string | undefined>(undefined);
  const [globalReviewFilter, setGlobalReviewFilter] = useState<'all' | 'learned' | 'new'>('all');
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [weakSpotsModalOpen, setWeakSpotsModalOpen] = useState(false);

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

  const activeDeck = store.getDeck(activeDeckId);

  const totalDue = useMemo(() => {
    return store.decks.reduce((acc, d) => acc + getDeckCounts(d).totalDue, 0);
  }, [store.decks]);

  const isStudyView =
    (!!activeDeck && (mode === 'review' || mode === 'flashcards' || mode === 'match')) ||
    (!activeDeck && currentNavView === 'global-srs');

  useEffect(() => writeSetting(ACTIVE_DECK_KEY, activeDeck ? activeDeck.id : null), [activeDeck]);
  useEffect(() => writeSetting(ACTIVE_FOLDER_KEY, activeFolderId), [activeFolderId]);
  useEffect(() => writeSetting(VIEW_KEY, currentNavView), [currentNavView]);
  useEffect(() => writeSetting(MODE_KEY, mode), [mode]);

  useEffect(() => {
    if (activeDeck) {
      document.title = `${activeDeck.name} · Recall`;
    } else if (activeFolderId) {
      const folder = store.getFolder(activeFolderId);
      document.title = folder ? `${folder.name} · Recall` : 'Recall';
    } else {
      document.title = 'Recall · Spaced Repetition & Study Sets';
    }
  }, [activeDeck, activeFolderId, store]);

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

    // 2. Gesture-piggybacked silent token renewal for Google Drive
    setupGesturePiggybackedTokenRenewal(() => {
      const manager = getBackupManager();
      manager.runBackup().catch(() => {});
    });

    // 3. Auto-sync with cloud worker on app startup if authenticated
    const adapter = getSyncAdapter();
    if (adapter.getAuthToken()) {
      adapter.syncNow().catch(() => {});
    }
  }, []);

  const openDeck = useCallback((id: string, m?: StudyMode, cardId?: string) => {
    setActiveDeckId(id);
    if (m) setMode(m);
    setStudyOptionsDeck(null);
    setFocusEditorCardId(cardId ?? null);
    if (cardId !== undefined) {
      setFocusNonce((n) => n + 1);
    }
  }, []);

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
      openDeck(deckId, 'review');
      toast.push(`Studying ${cards.length} weak spots`);
    },
    [openDeck, toast],
  );

  const goHome = useCallback(() => {
    setActiveDeckId(null);
    setCurrentNavView('home');
  }, []);


  const handleFile = useCallback(
    async (file: File) => {
      if (file.size > MAX_FILE_BYTES) {
        toast.push('File is too large (max 15 MB).', { kind: 'error' });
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
    : `home:${activeFolderId ?? 'all'}`;

  return (
    <div
      className="app-shell flex h-screen h-[100dvh] w-screen overflow-hidden antialiased transition-colors duration-200"
      style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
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
        statsDays={store.data.stats.days}
        mobileOpen={sidebarMobileOpen}
        onCloseMobile={() => setSidebarMobileOpen(false)}
      />

      {/* -------------------------------------------------------------------------------------- */}
      {/* Main Viewport Column */}
      {/* -------------------------------------------------------------------------------------- */}
      <div className="flex-1 flex flex-col h-full min-h-0 min-w-0 overflow-hidden relative">
        {/* Top Navigation Header (hidden on mobile in study view so study screen gets 100% of viewport) */}
        <div className={cx(isStudyView && 'hidden md:block', 'shrink-0')}>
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
            onModeChange={setMode}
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
          <div className="flex items-center justify-center gap-2 bg-amber-100 px-4 py-2 text-xs font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
            <AlertTriangle className="h-3.5 w-3.5" />
            Browser storage is full - changes may not persist. Export a backup from the ⋯ menu.
          </div>
        )}

        {/* Dynamic Main Content Container: Full-height centered canvas for study sessions, scrollable shelves for dashboard/editor */}
        {isStudyView ? (
          <main className="flex-1 flex flex-col h-full min-h-0 overflow-hidden bg-[var(--bg-app)]">
            <AnimatePresence mode="wait">
              <motion.div
                key={viewKey}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.12 }}
                className="flex-1 flex flex-col h-full w-full overflow-hidden"
              >
                {activeDeck ? (
                  mode === 'review' ? (
                    <ReviewMode
                      deck={activeDeck}
                      sessionLimit={studySessionLimit}
                      tagFilter={studySessionTags}
                      onSwitchMode={(m) => (m === 'library' ? goHome() : setMode(m))}
                      onOpenCardInEditor={(cardId) => {
                        setFocusEditorCardId(cardId);
                        setFocusNonce((n) => n + 1);
                        setMode('browse');
                      }}
                    />
                  ) : mode === 'match' ? (
                    <MatchMode deck={activeDeck} />
                  ) : (
                    <FlashcardMode
                      deck={activeDeck}
                      sessionLimit={studySessionLimit}
                      onSwitchMode={(m) => (m === 'library' ? goHome() : setMode(m))}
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
          <main className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 lg:px-8 lg:py-4 pb-20 md:pb-8 scrollbar-thin bg-[var(--bg-app)]">
            <AnimatePresence mode="wait">
              <motion.div
                key={viewKey}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.15 }}
              >
                {activeDeck ? (
                  <DeckEditorView
                    deck={activeDeck}
                    folders={store.folders}
                    onDone={() => setMode('review')}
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
                  />
                ) : (
                  <DashboardHome
                    decks={store.decks}
                    folders={store.folders}
                    activeFolderId={activeFolderId}
                    statsDays={store.data.stats.days}
                    onOpenDeck={openDeck}
                    onOpenGlobalSRS={(filter: 'all' | 'learned' | 'new' = 'all') => {
                      setGlobalReviewFilter(filter);
                      setCurrentNavView('global-srs');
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
            onNavigate={(v) => {
              if (v === 'global-srs') {
                setActiveDeckId(null);
                setCurrentNavView('global-srs');
              } else if (v === 'library') {
                setActiveDeckId(null);
                setCurrentNavView('library');
              } else {
                goHome();
              }
            }}
            onQuickImport={() => openImport()}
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
          store.deleteFolder(id);
          if (activeFolderId === id) setActiveFolderId(null);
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
    </div>
  );
}
