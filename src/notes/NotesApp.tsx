import { resolveVisitPage } from './data/notebookVisit';
import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { NotesProvider, useNotes } from './data/NotesContext';
import {
  getNotebookLastPageId,
  readNotesSetting,
  setNotebookLastPageId,
  writeNotesSetting,
} from './data/idbStore';
import { AppearanceProvider } from './hooks/useNotesAppearance';
import { useDeviceShell, useKeyboardInsetCssVar } from './hooks/useNotesViewport';
import { DashboardView } from './views/DashboardView';
import { PairingApprovalModal } from './components/PairingApprovalModal';

const EditorView = lazy(() =>
  import('./views/EditorView').then((m) => ({ default: m.EditorView })),
);
const LibraryView = lazy(() =>
  import('./views/LibraryView').then((m) => ({ default: m.LibraryView })),
);
const MobileShell = lazy(() =>
  import('./mobile/MobileShell').then((m) => ({ default: m.MobileShell })),
);
const BackupRestoreModal = lazy(() =>
  import('./components/BackupRestoreModal').then((m) => ({ default: m.BackupRestoreModal })),
);
type PaletteModule = {
  default: typeof import('./components/NotesCommandPalette').NotesCommandPalette;
};
let paletteModule: PaletteModule | null = null;
let palettePromise: Promise<PaletteModule> | null = null;

/** Loads the command palette chunk once; called at idle so the first open is instant. */
function preloadCommandPalette(): Promise<PaletteModule> {
  if (!palettePromise) {
    palettePromise = import('./components/NotesCommandPalette').then((m) => {
      paletteModule = { default: m.NotesCommandPalette };
      return paletteModule;
    });
    palettePromise.catch(() => {
      palettePromise = null;
    });
  }
  return palettePromise;
}

const NotesCommandPalette = lazy((): Promise<PaletteModule> => {
  const ready = paletteModule;
  if (ready) {
    // React.lazy checks for a synchronous resolution right after calling .then(), so once the
    // chunk is prefetched the palette renders in the same pass. That lets a flushSync open
    // from a tap mount (and focus) the input inside the gesture, which iOS needs before it
    // will raise the keyboard.
    const thenable = {
      then: (onFulfilled: (m: PaletteModule) => unknown) => onFulfilled(ready),
    };
    return thenable as unknown as Promise<PaletteModule>;
  }
  return preloadCommandPalette();
});

type PaletteView = 'search' | 'shortcuts';

/** Fired on Ctrl/Cmd+F in the editor. The editor's search field calls preventDefault() and
 *  focuses itself; if nobody claims it, the command palette opens instead. */
const EDITOR_SEARCH_EVENT = 'slopnotes:editor-search';
const OneNoteImportModal = lazy(() =>
  import('./components/OneNoteImportModal').then((m) => ({ default: m.OneNoteImportModal })),
);
const SlopcardsTodoOverlay = lazy(() =>
  import('./components/SlopcardsTodoOverlay').then((m) => ({ default: m.SlopcardsTodoOverlay })),
);
const FindTagsModal = lazy(() =>
  import('./components/SecondaryModals').then((m) => ({ default: m.FindTagsModal })),
);
const SettingsAndSyncModal = lazy(() =>
  import('./components/SecondaryModals').then((m) => ({ default: m.SettingsAndSyncModal })),
);
const WebClipperModal = lazy(() =>
  import('./components/SecondaryModals').then((m) => ({ default: m.WebClipperModal })),
);

function ViewLoadingFallback() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-[#FAF9F5] font-mono text-xs text-stone-500">
      Loading workspace…
    </div>
  );
}

type ActiveRoute =
  | { view: 'dashboard' }
  | { view: 'library'; tab?: 'all' | 'favourites' | 'templates' | 'trash' }
  | { view: 'editor'; pageId: string };

const SETTING_LAST_ROUTE = 'slopnotes.lastRoute';

const QUICK_NOTES_TITLE = 'Quick Notes';
const SETTING_QUICK_NOTES_NOTEBOOK = 'slopnotes.quickNotes.notebookId';

function findQuickNotesNotebook<T extends { id: string; title: string; deleted?: boolean }>(
  notebooks: readonly T[],
): T | undefined {
  const live = notebooks.filter((n) => !n.deleted);
  const savedId = readNotesSetting(SETTING_QUICK_NOTES_NOTEBOOK);
  return (
    (savedId ? live.find((n) => n.id === savedId) : undefined) ??
    live.find((n) => n.title.trim().toLowerCase() === QUICK_NOTES_TITLE.toLowerCase())
  );
}

function NotesShell() {
  const {
    loaded,
    notebooks,
    sections,
    pages,
    markPageViewed,
    createNotebookWithStarter,
    createSection,
    createPage,
    renamePage,
  } = useNotes();
  const { deviceClass, isPhoneShell } = useDeviceShell();
  useKeyboardInsetCssVar();
  const [route, setRoute] = useState<ActiveRoute>({ view: 'dashboard' });
  const restoreStageRef = useRef<'pending' | 'restoring' | 'done'>('pending');
  const pendingRestorePageIdRef = useRef<string | null>(null);

  // CSS hooks for phone/tablet-only rules (16px inputs on phones, bottom sheets).
  useLayoutEffect(() => {
    document.documentElement.dataset.device = deviceClass;
  }, [deviceClass]);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteView, setPaletteView] = useState<PaletteView | undefined>(undefined);
  const [importOpen, setImportOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [findTagsOpen, setFindTagsOpen] = useState(false);
  const [findTagsTab, setFindTagsTab] = useState<'todos' | 'tags'>('tags');
  const [todoOverlayOpen, setTodoOverlayOpen] = useState(false);
  const [clipperOpen, setClipperOpen] = useState(false);

  const closePalette = useCallback(() => setPaletteOpen(false), []);
  const closeImport = useCallback(() => setImportOpen(false), []);
  const closeBackup = useCallback(() => setBackupOpen(false), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const closeFindTags = useCallback(() => setFindTagsOpen(false), []);
  const closeTodoOverlay = useCallback(() => setTodoOverlayOpen(false), []);
  const closeClipper = useCallback(() => setClipperOpen(false), []);

  // Restore last opened route once IDB is loaded (without overwriting saved route during transition)
  useEffect(() => {
    if (!loaded || restoreStageRef.current !== 'pending') return;
    const raw = readNotesSetting(SETTING_LAST_ROUTE);
    if (!raw) {
      restoreStageRef.current = 'done';
      return;
    }
    try {
      const parsed = JSON.parse(raw) as Partial<ActiveRoute>;
      if (parsed.view === 'editor' && typeof parsed.pageId === 'string') {
        const exists = pages.some((p) => p.id === parsed.pageId && !p.deleted && !p.purged);
        if (exists) {
          restoreStageRef.current = 'restoring';
          setRoute({ view: 'editor', pageId: parsed.pageId });
          return;
        }
        // Page might arrive shortly from cloud pull; hold pending restore for up to 8s
        pendingRestorePageIdRef.current = parsed.pageId;
        restoreStageRef.current = 'done';
        return;
      } else if (parsed.view === 'library') {
        restoreStageRef.current = 'restoring';
        setRoute({ view: 'library', tab: parsed.tab });
        return;
      }
    } catch {
      // ignore invalid saved route
    }
    restoreStageRef.current = 'done';
  }, [loaded, pages]);

  // If a pending cloud-synced route page arrives within 8s of startup, open it automatically
  useEffect(() => {
    const targetId = pendingRestorePageIdRef.current;
    if (!loaded || !targetId) return;
    const timer = window.setTimeout(() => {
      if (pendingRestorePageIdRef.current === targetId) {
        pendingRestorePageIdRef.current = null;
      }
    }, 8000);
    const exists = pages.some((p) => p.id === targetId && !p.deleted && !p.purged);
    if (exists) {
      pendingRestorePageIdRef.current = null;
      setRoute({ view: 'editor', pageId: targetId });
    }
    return () => window.clearTimeout(timer);
  }, [loaded, pages]);

  // Persist last route, per-notebook last opened page, and last viewed ONLY on route changes (never per-stroke)
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const activeEditorPageId = route.view === 'editor' ? route.pageId : null;
  const activeRouteKey =
    route.view === 'editor'
      ? `editor:${route.pageId}`
      : route.view === 'library'
        ? `library:${route.tab ?? 'all'}`
        : 'dashboard';

  useEffect(() => {
    if (!loaded) return;
    if (restoreStageRef.current === 'pending') return;
    if (restoreStageRef.current === 'restoring') {
      if (route.view === 'dashboard') return;
      restoreStageRef.current = 'done';
    }
    if (!pendingRestorePageIdRef.current) {
      writeNotesSetting(SETTING_LAST_ROUTE, JSON.stringify(route));
    }
    if (route.view === 'editor') {
      const pg = pagesRef.current.find((p) => p.id === route.pageId && !p.deleted && !p.purged);
      if (pg) {
        setNotebookLastPageId(pg.notebookId, pg.id);
        markPageViewed(pg.id);
      } else {
        setRoute({ view: 'dashboard' });
      }
    }
  }, [loaded, activeRouteKey, markPageViewed]);

  // Lightweight guard: if the currently open editor page is deleted/purged, return to dashboard
  useEffect(() => {
    if (!loaded || !activeEditorPageId || restoreStageRef.current !== 'done') return;
    const exists = pages.some((p) => p.id === activeEditorPageId && !p.deleted && !p.purged);
    if (!exists) {
      setRoute({ view: 'dashboard' });
    }
  }, [loaded, activeEditorPageId, pages]);

  // Quick notes never land in a course notebook: they go to a dedicated "Quick Notes" inbox
  // notebook (created on first use) and can be moved into a notebook later from the editor.
  const quickNoteBusyRef = useRef(false);
  const handleQuickNote = useCallback(async () => {
    if (quickNoteBusyRef.current) return;
    quickNoteBusyRef.current = true;
    try {
      const title = `Quick Note ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
      const nb = findQuickNotesNotebook(notebooks);
      if (!nb) {
        const { notebook, page } = await createNotebookWithStarter(QUICK_NOTES_TITLE, {
          coverColor: '#D97757',
        });
        writeNotesSetting(SETTING_QUICK_NOTES_NOTEBOOK, notebook.id);
        await renamePage(page.id, title);
        setRoute({ view: 'editor', pageId: page.id });
        return;
      }
      let sec = sections.find((s) => s.notebookId === nb.id && !s.deleted);
      if (!sec) {
        sec = await createSection(nb.id, 'Inbox', nb.coverColor);
      }
      const pg = await createPage(nb.id, sec.id, title);
      setRoute({ view: 'editor', pageId: pg.id });
    } finally {
      quickNoteBusyRef.current = false;
    }
  }, [notebooks, sections, createNotebookWithStarter, createSection, createPage, renamePage]);

  const handleOpenNotebook = useCallback(
    async (notebookId: string) => {
      const nbPages = pages
        .filter((p) => p.notebookId === notebookId && !p.deleted)
        .sort((a, b) => b.updatedWallMs - a.updatedWallMs);
      // The synced last visit (any device) wins; this device's own memory is the fallback.
      const visited = resolveVisitPage(notebooks.find((n) => n.id === notebookId), nbPages);
      const lastPageId = getNotebookLastPageId(notebookId);
      const remembered = visited ?? (lastPageId ? nbPages.find((p) => p.id === lastPageId) : undefined);
      if (remembered) {
        setRoute({ view: 'editor', pageId: remembered.id });
        return;
      }
      if (nbPages[0]) {
        setRoute({ view: 'editor', pageId: nbPages[0].id });
        return;
      }
      let sec = sections.find((s) => s.notebookId === notebookId && !s.deleted);
      if (!sec) {
        const nb = notebooks.find((n) => n.id === notebookId);
        sec = await createSection(notebookId, 'General', nb?.coverColor ?? '#D97757');
      }
      const pg = await createPage(notebookId, sec.id, 'Page 1');
      setRoute({ view: 'editor', pageId: pg.id });
    },
    [pages, sections, notebooks, createSection, createPage],
  );

  // Opens the palette synchronously. Called from taps (dashboard search capsule, editor search
  // orb), so with the chunk prefetched the input mounts and takes focus inside the gesture.
  // DashboardView wires this straight to onClick, so `view` can arrive as a click event.
  const openPalette = useCallback((view?: PaletteView) => {
    const nextView: PaletteView | undefined =
      view === 'search' || view === 'shortcuts' ? view : undefined;
    flushSync(() => {
      setPaletteView(nextView);
      setPaletteOpen(true);
    });
    const input = document.querySelector<HTMLInputElement>(
      '[data-testid="command-palette-input"]',
    );
    input?.focus({ preventScroll: true });
  }, []);

  // Prefetch the palette chunk once the app is idle (Safari has no requestIdleCallback).
  useEffect(() => {
    if (!loaded || isPhoneShell) return;
    const run = () => {
      void preloadCommandPalette().catch(() => {});
    };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(run, { timeout: 4000 });
      return () => window.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(run, 1500);
    return () => window.clearTimeout(timer);
  }, [loaded, isPhoneShell]);

  // Ctrl/Cmd+K toggles the command palette. Ctrl/Cmd+F in the editor first offers the event
  // to the editor's search field (Shift widens it to all notes); the palette only opens if the
  // field does not claim it. Elsewhere Ctrl/Cmd+F toggles the palette as before.
  const routeViewRef = useRef(route.view);
  routeViewRef.current = route.view;
  const isPhoneShellRef = useRef(isPhoneShell);
  isPhoneShellRef.current = isPhoneShell;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key !== 'k' && key !== 'f') return;
      e.preventDefault();
      if (e.repeat) return;
      if (key === 'f' && routeViewRef.current === 'editor' && !isPhoneShellRef.current) {
        const ev = new CustomEvent(EDITOR_SEARCH_EVENT, {
          cancelable: true,
          detail: { scope: e.shiftKey ? 'all' : 'page' },
        });
        window.dispatchEvent(ev);
        if (ev.defaultPrevented) {
          setPaletteOpen(false);
          return;
        }
      }
      setPaletteView(undefined);
      setPaletteOpen((o) => !o);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!loaded) {
    return (
      <div className="lg-desk-bg flex h-[100dvh] flex-col items-center justify-center gap-3">
        <div className="lg-orb h-12 w-12 animate-pulse">
          <span className="h-3 w-3 rounded-full bg-[var(--sn-accent)]" />
        </div>
        <span className="sn-wordmark text-lg text-[var(--sn-muted)]">SlopNotes</span>
      </div>
    );
  }

  const activeEditorPage =
    route.view === 'editor' ? pages.find((p) => p.id === route.pageId && !p.deleted) : undefined;
  const defaultNb = notebooks.find((n) => !n.deleted);
  const defaultSec = sections.find((s) => s.notebookId === defaultNb?.id && !s.deleted);

  return (
    <>
      <div className="sn-statusbar-scrim" aria-hidden />
      {isPhoneShell ? (
        <Suspense fallback={<ViewLoadingFallback />}>
          <MobileShell
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenBackup={() => setBackupOpen(true)}
            onOpenTodos={() => setTodoOverlayOpen(true)}
          />
        </Suspense>
      ) : (
        <>
          {route.view === 'dashboard' && (
            <DashboardView
              onOpenPage={(pageId) => setRoute({ view: 'editor', pageId })}
              onOpenNotebook={(nbId) => void handleOpenNotebook(nbId)}
              onQuickNote={() => void handleQuickNote()}
              onOpenLibrary={(tab) => setRoute({ view: 'library', tab })}
              onOpenCommandPalette={openPalette}
              onOpenImport={() => setImportOpen(true)}
              onOpenBackup={() => setBackupOpen(true)}
              onOpenTodos={() => setTodoOverlayOpen(true)}
              onOpenFindTags={() => {
                setFindTagsTab('tags');
                setFindTagsOpen(true);
              }}
              onOpenClipper={() => setClipperOpen(true)}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          )}

          {route.view === 'library' && (
            <Suspense fallback={<ViewLoadingFallback />}>
              <LibraryView
                initialTab={route.tab}
                onBack={() => setRoute({ view: 'dashboard' })}
                onOpenPage={(pageId) => setRoute({ view: 'editor', pageId })}
                onOpenNotebook={(nbId) => void handleOpenNotebook(nbId)}
              />
            </Suspense>
          )}

          {route.view === 'editor' && (
            <Suspense fallback={<ViewLoadingFallback />}>
              <EditorView
                pageId={route.pageId}
                onSelectPage={(pageId) => setRoute({ view: 'editor', pageId })}
                onOpenNotebook={(nbId) => void handleOpenNotebook(nbId)}
                onBackDashboard={() => setRoute({ view: 'dashboard' })}
                onOpenCommandPalette={openPalette}
                onOpenSettings={() => setSettingsOpen(true)}
                onOpenFindTags={() => {
                  setFindTagsTab('tags');
                  setFindTagsOpen(true);
                }}
                onOpenTodos={() => setTodoOverlayOpen(true)}
                onOpenClipper={() => setClipperOpen(true)}
              />
            </Suspense>
          )}

          {paletteOpen && (
            <Suspense fallback={null}>
              <NotesCommandPalette
                open={paletteOpen}
                initialView={paletteView}
                onClose={closePalette}
                onOpenPage={(pageId) => setRoute({ view: 'editor', pageId })}
                onOpenNotebook={(nbId) => void handleOpenNotebook(nbId)}
                onQuickNote={() => void handleQuickNote()}
                onOpenImport={() => setImportOpen(true)}
                onOpenLibrary={() => setRoute({ view: 'library' })}
                onOpenSettings={() => setSettingsOpen(true)}
              />
            </Suspense>
          )}

          {importOpen && (
            <Suspense fallback={null}>
              <OneNoteImportModal
                open={importOpen}
                onClose={closeImport}
                onOpenImportedPage={(pageId) => setRoute({ view: 'editor', pageId })}
              />
            </Suspense>
          )}

          {findTagsOpen && (
            <Suspense fallback={null}>
              <FindTagsModal
                open={findTagsOpen}
                initialTab={findTagsTab}
                onClose={closeFindTags}
                onOpenPage={(pageId) => setRoute({ view: 'editor', pageId })}
                onOpenSettings={() => {
                  setFindTagsOpen(false);
                  setSettingsOpen(true);
                }}
              />
            </Suspense>
          )}
          {clipperOpen && (
            <Suspense fallback={null}>
              <WebClipperModal
                open={clipperOpen}
                notebookId={activeEditorPage?.notebookId ?? defaultNb?.id}
                sectionId={activeEditorPage?.sectionId ?? defaultSec?.id}
                onClose={closeClipper}
                onCreatedPage={(pageId) => setRoute({ view: 'editor', pageId })}
              />
            </Suspense>
          )}
        </>
      )}

      {backupOpen && (
        <Suspense fallback={null}>
          <BackupRestoreModal open={backupOpen} onClose={closeBackup} />
        </Suspense>
      )}
      {todoOverlayOpen && (
        <Suspense fallback={null}>
          <SlopcardsTodoOverlay
            open={todoOverlayOpen}
            onClose={closeTodoOverlay}
            onOpenSettings={() => {
              setTodoOverlayOpen(false);
              setSettingsOpen(true);
            }}
            onOpenNoteTags={() => {
              setTodoOverlayOpen(false);
              setFindTagsTab('tags');
              setFindTagsOpen(true);
            }}
          />
        </Suspense>
      )}
      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsAndSyncModal
            open={settingsOpen}
            onClose={closeSettings}
            onOpenBackup={() => {
              setSettingsOpen(false);
              setBackupOpen(true);
            }}
          />
        </Suspense>
      )}
      <PairingApprovalModal />
    </>
  );
}

class NotesErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[SlopNotes] Unhandled UI error:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#FAF9F5] p-6 text-[#141413]">
          <div className="w-full max-w-md rounded-md border border-stone-200 bg-white p-8">
            <p className="font-mono text-xs uppercase tracking-wider text-stone-500">
              Recovery Mode
            </p>
            <h1 className="mt-2 font-serif text-2xl font-medium tracking-tight">
              SlopNotes hit an unexpected error
            </h1>
            <p className="mt-3 text-sm text-stone-600">
              Your notes are preserved locally in IndexedDB. Reload or return to the dashboard to continue.
            </p>
            <p className="mt-3 rounded-md border border-stone-200 bg-[#FAF9F5] px-3 py-2 font-mono text-xs text-stone-600">
              {this.state.error.message || 'Unknown error'}
            </p>
            <div className="mt-6 flex items-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-md bg-[#141413] px-4 py-2 text-xs font-semibold text-[#FAF9F5] transition hover:opacity-90"
              >
                Reload SlopNotes
              </button>
              <button
                type="button"
                onClick={() => {
                  writeNotesSetting(SETTING_LAST_ROUTE, JSON.stringify({ view: 'dashboard' }));
                  this.setState({ error: null });
                }}
                className="rounded-md border border-stone-300 px-4 py-2 text-xs font-medium text-[#141413] transition hover:bg-stone-100"
              >
                Back to Dashboard
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function NotesApp() {
  return (
    <NotesErrorBoundary>
      <AppearanceProvider>
        <NotesProvider>
          <NotesShell />
        </NotesProvider>
      </AppearanceProvider>
    </NotesErrorBoundary>
  );
}
