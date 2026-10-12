import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle } from 'lucide-react';
import type { AppData, Deck, Folder, StudyMode } from './types';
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
import { DashboardHome } from './modes/DashboardHome';
import { LibraryView } from './modes/LibraryView';
import { GlobalReviewMode } from './modes/GlobalReviewMode';
import { ReviewMode } from './modes/ReviewMode';
import { FlashcardMode } from './modes/FlashcardMode';
import { MatchMode } from './modes/MatchMode';
import { DeckEditorView } from './modes/DeckEditorView';
import { ACTIVE_DECK_KEY, ACTIVE_FOLDER_KEY, downloadFile, parseBackup } from './lib/storage';
import { readSetting, writeSetting } from './lib/repo';
import { getDeckCounts } from './lib/counts';
import { toDateStr } from './lib/date';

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
  const [focusEditorCardId, setFocusEditorCardId] = useState<string | null>(null);
  const [focusNonce, setFocusNonce] = useState(0);
  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false);

  useVisualViewport();
  const { canInstall, promptInstall } = usePwa();

  const activeDeck = store.getDeck(activeDeckId);

  const totalDue = useMemo(() => {
    return store.decks.reduce((acc, d) => acc + getDeckCounts(d).totalDue, 0);
  }, [store.decks]);

  const isStudyView = (!!activeDeck && (mode === 'review' || mode === 'flashcards')) || (!activeDeck && currentNavView === 'global-srs');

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
    (deckId: string, m: StudyMode, limit?: number) => {
      setStudySessionLimit(limit);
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

  const goHome = useCallback(() => {
    setActiveDeckId(null);
    setCurrentNavView('home');
  }, []);

  const importBackupText = useCallback(
    (text: string) => {
      let parsed;
      try {
        parsed = parseBackup(text);
      } catch {
        toast.push('That JSON file could not be read.', { kind: 'error' });
        return;
      }
      const decks = parsed.decks;
      if (!decks.length) {
        toast.push('No decks found in that backup.', { kind: 'error' });
        return;
      }
      const existing = new Set(store.decks.map((d) => d.id));
      const overlapping = decks.filter((d) => existing.has(d.id));
      if (overlapping.length) {
        const ok = window.confirm(
          `${overlapping.length} deck(s) in this backup already exist here.\n\nOK = replace them with the backup version (progress included)\nCancel = abort restore`,
        );
        if (!ok) return;
        const byId = new Map(decks.map((d) => [d.id, d]));
        const merged: AppData = {
          ...store.data,
          decks: [...store.data.decks.map((d) => byId.get(d.id) ?? d), ...decks.filter((d) => !existing.has(d.id))],
          folders: parsed.folders && parsed.folders.length ? parsed.folders : store.folders,
        };
        store.replaceAll(merged);
      } else {
        store.addDecks(decks);
        if (parsed.folders && parsed.folders.length) {
          store.replaceAll({ ...store.data, folders: parsed.folders });
        }
      }
      const cards = decks.reduce((n, d) => n + d.cards.length, 0);
      toast.push(`Restored ${decks.length} deck${decks.length === 1 ? '' : 's'} (${cards} cards)`);
    },
    [store, toast],
  );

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
        importBackupText(text);
        return;
      }
      setSeed({ text, fileName: file.name, size: file.size, nonce: Date.now() });
      setImportOpen(true);
    },
    [toast, importBackupText],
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
      className="flex h-screen w-screen overflow-hidden antialiased transition-colors duration-200"
      style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
    >
      {/* Mobile Drawer Backdrop */}
      {sidebarMobileOpen && (
        <div
          onClick={() => setSidebarMobileOpen(false)}
          className="fixed inset-0 z-40 bg-black/60 md:hidden backdrop-blur-xs transition-opacity"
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
      <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden relative">
        {/* Top Navigation Header */}
        <AppHeader
          decks={store.decks}
          folders={store.folders}
          activeDeck={activeDeck}
          mode={mode}
          themeMode={themeState.mode}
          themePreset={themeState.preset}
          canInstall={canInstall}
          onInstallApp={promptInstall}
          onSelectThemeMode={themeState.setMode}
          onSelectThemePreset={themeState.setPreset}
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
        />

        {store.saveError && (
          <div className="flex items-center justify-center gap-2 bg-amber-100 px-4 py-2 text-xs font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
            <AlertTriangle className="h-3.5 w-3.5" />
            Browser storage is full — changes may not persist. Export a backup from the ⋯ menu.
          </div>
        )}

        {/* Dynamic Main Content Container: Full-height centered canvas for study sessions, scrollable shelves for dashboard/editor */}
        {isStudyView ? (
          <main className="flex-1 flex flex-col h-[calc(100vh-4rem)] overflow-hidden bg-[var(--bg-app)]">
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
                      onSwitchMode={(m) => (m === 'library' ? goHome() : setMode(m))}
                      onOpenCardInEditor={(cardId) => {
                        setFocusEditorCardId(cardId);
                        setFocusNonce((n) => n + 1);
                        setMode('browse');
                      }}
                    />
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
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </main>
        ) : (
          <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-8 sm:py-8 pb-20 md:pb-8 scrollbar-thin bg-[var(--bg-app)]">
            <AnimatePresence mode="wait">
              <motion.div
                key={viewKey}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.15 }}
              >
                {activeDeck ? (
                  mode === 'match' ? (
                    <MatchMode deck={activeDeck} />
                  ) : (
                    <DeckEditorView
                      deck={activeDeck}
                      folders={store.folders}
                      onDone={() => setMode('review')}
                      initialFocusCardId={focusEditorCardId}
                      focusNonce={focusNonce}
                    />
                  )
                ) : currentNavView === 'library' ? (
                  <LibraryView
                    data={store.data}
                    activeFolderId={activeFolderId}
                    onOpen={openDeck}
                    onSelectFolder={setActiveFolderId}
                    onImport={() => openImport()}
                    onSettings={setSettingsDeckId}
                    onOpenStudyOptions={(deck) => setStudyOptionsDeck(deck)}
                  />
                ) : (
                  <DashboardHome
                    decks={store.decks}
                    folders={store.folders}
                    activeFolderId={activeFolderId}
                    statsDays={store.data.stats.days}
                    onOpenDeck={openDeck}
                    onOpenGlobalSRS={() => setCurrentNavView('global-srs')}
                    onSelectFolder={setActiveFolderId}
                    onNewFolder={() => {
                      setEditingFolder(null);
                      setFolderModalOpen(true);
                    }}
                    onImport={() => openImport()}
                    onDeckSettings={setSettingsDeckId}
                    onAssignFolder={(deck) => setAssigningDeck(deck)}
                    onOpenStudyOptions={(deck) => setStudyOptionsDeck(deck)}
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
            toast.push(`Created course folder “${folder.name}”`);
          }
        }}
        onDelete={(id) => {
          store.deleteFolder(id);
          if (activeFolderId === id) setActiveFolderId(null);
          toast.push('Course folder deleted');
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
            toast.push(`Created study set “${deck.name}” with ${cards.length} cards`);
            openDeck(deck.id, 'review');
          } else {
            toast.push(`Created study set “${deck.name}”`);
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
          toast.push('Assigned course folder');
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
    </div>
  );
}
