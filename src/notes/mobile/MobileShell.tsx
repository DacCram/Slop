import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowUpRight,
  BookOpen,
  CheckSquare,
  ChevronRight,
  Clock,
  Cloud,
  Search,
  Settings,
  WifiOff,
  X,
} from 'lucide-react';
import { NotesThemePicker } from '../components/NotesThemePicker';
import { PageThumbnail } from '../components/PageThumbnail';
import { getNotebookLastPageId, setNotebookLastPageId } from '../data/idbStore';
import { useNotes } from '../data/NotesContext';
import type { NoteNotebook } from '../data/types';
import { useNotesAppearance } from '../hooks/useNotesAppearance';
import { useNotesSearch } from '../hooks/useNotesSearch';
import { MobileReaderView } from './MobileReaderView';

type MobileTab = 'desk' | 'library' | 'search';

/** Horizontal padding that also clears the notch / Dynamic Island in landscape. */
const SAFE_X = 'pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))]';

/**
 * `history.state` key for the entry pushed when the reader opens. The Android back button and
 * the iOS edge swipe pop it, which closes the reader instead of leaving the app.
 */
export const READER_HISTORY_KEY = 'snMobileReader';

export function readerIdFromHistoryState(state: unknown): string | null {
  if (!state || typeof state !== 'object') return null;
  const id = (state as Record<string, unknown>)[READER_HISTORY_KEY];
  return typeof id === 'string' && id ? id : null;
}

function readHistoryState(): unknown {
  try {
    return window.history.state;
  } catch {
    return null;
  }
}

function historyStateWithout(state: unknown): Record<string, unknown> {
  if (!state || typeof state !== 'object') return {};
  const rest: Record<string, unknown> = { ...(state as Record<string, unknown>) };
  delete rest[READER_HISTORY_KEY];
  return rest;
}

function formatRelativeTime(ms: number): string {
  const diff = Math.max(0, Date.now() - ms);
  if (diff < 60_000) return 'Just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function formatNotebookBadge(nb: Pick<NoteNotebook, 'title' | 'courseCode'>): string {
  const explicit = nb.courseCode?.trim();
  if (explicit) return explicit.slice(0, 6).toUpperCase();
  const words = nb.title.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'NB';
  if (/^[A-Za-z]{2,4}\d{2,4}[A-Za-z]?$/.test(words[0])) {
    return words[0].toUpperCase();
  }
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return words[0].slice(0, 2).toUpperCase();
}

export function MobileShell({
  onOpenSettings,
  onOpenBackup,
  onOpenTodos,
}: {
  onOpenSettings?: () => void;
  onOpenBackup?: () => void;
  onOpenTodos?: () => void;
}) {
  const {
    activeNotebooks,
    activePages,
    recentPages,
    openTodos,
    markPageViewed,
    folders,
    syncStatus,
    isAuthenticated,
  } = useNotes();
  const { isDark } = useNotesAppearance();

  const [tab, setTab] = useState<MobileTab>('desk');
  // A reload keeps history.state, so a reader that was open comes back open.
  const [openPageId, setOpenPageId] = useState<string | null>(() => {
    const id = readerIdFromHistoryState(readHistoryState());
    return id && activePages.some((p) => p.id === id) ? id : null;
  });
  const [expandedNbId, setExpandedNbId] = useState<string | null>(
    () => activeNotebooks[0]?.id ?? null,
  );
  const [selectedFolder, setSelectedFolder] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const activePagesRef = useRef(activePages);
  activePagesRef.current = activePages;
  // Mirrors openPageId synchronously, so two taps in the same frame push one history entry.
  const openPageIdRef = useRef<string | null>(openPageId);
  // True while the reader's history entry was pushed by this document, so history.back()
  // lands on the shell's own entry rather than leaving (or reloading) the app.
  const ownsReaderEntryRef = useRef(false);
  // Window scroll of the shell when the reader opened, restored when it closes.
  const shellScrollYRef = useRef(0);

  const showReader = useCallback((pageId: string) => {
    if (!openPageIdRef.current) shellScrollYRef.current = window.scrollY;
    openPageIdRef.current = pageId;
    setOpenPageId(pageId);
  }, []);

  const hideReader = useCallback(() => {
    openPageIdRef.current = null;
    ownsReaderEntryRef.current = false;
    setOpenPageId(null);
  }, []);

  const openMobilePage = useCallback(
    (pageId: string) => {
      if (openPageIdRef.current === pageId) return;
      markPageViewed(pageId);
      const pg = activePagesRef.current.find((p) => p.id === pageId);
      if (pg) setNotebookLastPageId(pg.notebookId, pg.id);
      try {
        const current = readHistoryState();
        const next = { ...historyStateWithout(current), [READER_HISTORY_KEY]: pageId };
        if (openPageIdRef.current || readerIdFromHistoryState(current)) {
          window.history.replaceState(next, '');
        } else {
          window.history.pushState(next, '');
          ownsReaderEntryRef.current = true;
        }
      } catch {
        // History can be unavailable in sandboxed frames; the in-app back button still works.
      }
      showReader(pageId);
    },
    [markPageViewed, showReader],
  );

  // Back / forward through the reader's history entry.
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const id = readerIdFromHistoryState(e.state);
      if (id && activePagesRef.current.some((p) => p.id === id)) {
        ownsReaderEntryRef.current = true;
        showReader(id);
      } else if (openPageIdRef.current) {
        hideReader();
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [showReader, hideReader]);

  // A reader marker whose page is gone (deleted since the reload) is dropped.
  useEffect(() => {
    const state = readHistoryState();
    if (openPageIdRef.current || !readerIdFromHistoryState(state)) return;
    try {
      window.history.replaceState(historyStateWithout(state), '');
    } catch {
      /* ignore */
    }
  }, []);

  const closeReader = useCallback(() => {
    const state = readHistoryState();
    if (ownsReaderEntryRef.current && readerIdFromHistoryState(state)) {
      // popstate closes the reader; this keeps the in-app button, the Android back button
      // and the iOS edge swipe on the same history entry.
      window.history.back();
      return;
    }
    if (readerIdFromHistoryState(state)) {
      try {
        window.history.replaceState(historyStateWithout(state), '');
      } catch {
        /* ignore */
      }
    }
    hideReader();
  }, [hideReader]);

  // Back on the shell: return to where the list was when the reader opened.
  const readerWasOpenRef = useRef(false);
  useLayoutEffect(() => {
    if (openPageId) {
      readerWasOpenRef.current = true;
      return;
    }
    if (!readerWasOpenRef.current) return;
    readerWasOpenRef.current = false;
    window.scrollTo(0, shellScrollYRef.current);
  }, [openPageId]);

  // A new tab starts at the top, like a native tab bar.
  const tabMountedRef = useRef(false);
  useLayoutEffect(() => {
    if (!tabMountedRef.current) {
      tabMountedRef.current = true;
      return;
    }
    window.scrollTo(0, 0);
  }, [tab]);

  const selectTab = useCallback(
    (id: MobileTab) => {
      if (id === tab) {
        // Tapping the current tab scrolls it back to the top.
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      setTab(id);
    },
    [tab],
  );

  const deferredQuery = useDeferredValue(searchQuery);
  const hasQuery = deferredQuery.trim().length > 0;
  const search = useNotesSearch(deferredQuery);
  const notebookHits = hasQuery ? search.notebooks.slice(0, 8) : [];
  const pageHits = hasQuery ? search.pages.slice(0, 20) : [];

  const openNotebookFromSearch = useCallback(
    (nbId: string) => {
      const nbPages = activePagesRef.current
        .filter((p) => p.notebookId === nbId)
        .sort((a, b) => b.updatedWallMs - a.updatedWallMs);
      const lastId = getNotebookLastPageId(nbId);
      const target = (lastId ? nbPages.find((p) => p.id === lastId) : undefined) ?? nbPages[0];
      if (target) {
        openMobilePage(target.id);
        return;
      }
      setSelectedFolder('all');
      setExpandedNbId(nbId);
      setTab('desk');
    },
    [openMobilePage],
  );

  const filteredNotebooks = useMemo(() => {
    if (selectedFolder === 'all') return activeNotebooks;
    return activeNotebooks.filter((n) => (n.folder ?? 'Uncategorized') === selectedFolder);
  }, [activeNotebooks, selectedFolder]);

  const latestPage = recentPages[0];
  const latestNb = latestPage
    ? activeNotebooks.find((n) => n.id === latestPage.notebookId)
    : undefined;

  if (openPageId) {
    return <MobileReaderView key={openPageId} pageId={openPageId} onBack={closeReader} />;
  }

  const syncDotColor =
    syncStatus.state === 'synced'
      ? '#2E8B57'
      : syncStatus.state === 'syncing'
        ? '#D97757'
        : 'var(--sn-subtle)';

  return (
    <div
      data-testid="mobile-shell"
      className="lg-desk-bg flex min-h-[100dvh] w-full flex-col overflow-x-clip text-[var(--sn-ink)]"
    >
      {/* Sticky Liquid Glass header. The root clips (not hides) overflow-x, so sticky works. */}
      <header
        data-testid="mobile-shell-header"
        className={`sticky top-0 z-30 pb-2 pt-[max(0.75rem,calc(env(safe-area-inset-top,0px)+0.5rem))] ${SAFE_X} bg-[linear-gradient(to_bottom,var(--sn-bg)_35%,transparent)]`}
      >
        <div className="lg-pill flex items-center justify-between gap-2 px-2.5 py-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]">
              <BookOpen className="h-3.5 w-3.5" />
            </span>
            <span className="sn-wordmark truncate text-lg text-[var(--sn-ink)]">SlopNotes</span>
            <button
              type="button"
              onClick={onOpenSettings}
              title={`Sync: ${syncStatus.state}`}
              aria-label={`Sync status: ${syncStatus.state}`}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--sn-surface-soft)] px-2.5 py-1 text-[10px] font-medium text-[var(--sn-muted)] transition-colors duration-150 ease-out hover:bg-[var(--sn-surface-soft-hover)]"
            >
              {syncStatus.state === 'offline' && !isAuthenticated ? (
                <WifiOff className="h-3 w-3" />
              ) : (
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: syncDotColor }} />
              )}
              <span>{isAuthenticated ? syncStatus.state : 'Sign in'}</span>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {onOpenBackup && (
              <button
                type="button"
                onClick={onOpenBackup}
                aria-label="Google Drive Backups"
                className="lg-orb h-10 w-10 text-[var(--sn-muted)]"
              >
                <Cloud className="h-4 w-4" />
              </button>
            )}
            <NotesThemePicker buttonClassName="lg-orb h-10 w-10" />
            {onOpenSettings && (
              <button
                type="button"
                data-testid="mobile-btn-settings"
                onClick={onOpenSettings}
                aria-label="Sync & Settings"
                className="lg-orb h-10 w-10 text-[var(--sn-muted)]"
              >
                <Settings className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main scroll area: the bottom padding clears the tab capsule and the home indicator */}
      <main
        className={`flex-1 space-y-5 pb-[calc(7rem+env(safe-area-inset-bottom,0px))] pt-3 ${SAFE_X}`}
      >
        {tab === 'desk' && (
          <>
            <div className="flex items-end justify-between">
              <div>
                <h1 className="sn-serif text-3xl font-medium tracking-tight">Notebooks</h1>
                <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--sn-muted)]">
                  {activeNotebooks.length} notebooks · Read-only companion
                </p>
              </div>
            </div>

            {/* Continue Reading Liquid Glass Spotlight Card */}
            {latestPage && (
              <button
                type="button"
                data-testid="mobile-continue-reading"
                onClick={() => openMobilePage(latestPage.id)}
                className="sn-folio flex w-full items-center gap-3 rounded-[28px] p-3 text-left"
              >
                <div
                  className="sn-folio-spine h-14 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: latestNb?.coverColor ?? 'var(--sn-accent)' }}
                />
                <div className="sn-mat shrink-0 rounded-[16px] p-1">
                  <PageThumbnail
                    page={latestPage}
                    darkMode={isDark}
                    framed={false}
                    showPrintoutBadge={false}
                    className="h-14 w-20 rounded-[12px]"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--sn-accent)]">
                    Continue · {formatRelativeTime(latestPage.updatedWallMs)}
                  </div>
                  <div className="sn-serif truncate text-base font-medium text-[var(--sn-ink)]">
                    {latestPage.title}
                  </div>
                  <div className="truncate text-[11px] text-[var(--sn-muted)]">
                    {latestNb?.title ?? 'Notebook'}
                  </div>
                </div>
                <span className="lg-orb h-9 w-9 shrink-0 text-[var(--sn-muted)]">
                  <ArrowUpRight className="h-4 w-4" />
                </span>
              </button>
            )}

            {folders.length > 0 && (
              <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-1 sn-scrollbar-thin">
                <button
                  type="button"
                  onClick={() => setSelectedFolder('all')}
                  aria-pressed={selectedFolder === 'all'}
                  className={`min-h-[40px] shrink-0 rounded-full px-4 text-xs font-medium transition ${
                    selectedFolder === 'all'
                      ? 'lg-orb-active'
                      : 'lg-pill text-[var(--sn-muted)]'
                  }`}
                >
                  All
                </button>
                {folders.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setSelectedFolder(f)}
                    aria-pressed={selectedFolder === f}
                    className={`min-h-[40px] shrink-0 rounded-full px-4 text-xs font-medium transition ${
                      selectedFolder === f
                        ? 'lg-orb-active'
                        : 'lg-pill text-[var(--sn-muted)]'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            )}

            <section className="space-y-3.5">
              {!isAuthenticated && activeNotebooks.length === 0 && onOpenSettings && (
                <div className="lg-surface space-y-3 rounded-[28px] p-5 text-center">
                  <p className="sn-serif text-lg font-medium text-[var(--sn-ink)]">
                    Sync your notebooks
                  </p>
                  <p className="text-xs leading-relaxed text-[var(--sn-muted)]">
                    Sign in with Google or your PWA Setup Token to pull notebooks from your iPad &amp; PC.
                  </p>
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="sn-btn-primary min-h-[44px] w-full px-5 py-2.5 text-xs"
                  >
                    Sign in &amp; Sync
                  </button>
                </div>
              )}
              {filteredNotebooks.map((nb) => {
                const nbPages = activePages
                  .filter((p) => p.notebookId === nb.id)
                  .sort((a, b) => b.updatedWallMs - a.updatedWallMs);
                const isExpanded = expandedNbId === nb.id;
                return (
                  <div key={nb.id} className="sn-folio flex rounded-[28px] p-3.5 pl-2.5">
                    <div
                      className="sn-folio-spine my-1.5 mr-3 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: nb.coverColor }}
                    />
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => setExpandedNbId(isExpanded ? null : nb.id)}
                        aria-expanded={isExpanded}
                        className="flex min-h-[44px] w-full items-center justify-between gap-3 text-left"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className="sn-jewel flex h-8 shrink-0 items-center justify-center px-2.5 font-mono text-[10px] font-semibold text-white"
                            style={{ backgroundColor: nb.coverColor }}
                          >
                            {formatNotebookBadge(nb)}
                          </span>
                          <div className="min-w-0">
                            <div className="sn-serif truncate text-lg font-medium">{nb.title}</div>
                            <div className="text-xs text-[var(--sn-muted)]">
                              {nbPages.length} {nbPages.length === 1 ? 'page' : 'pages'}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`lg-orb h-8 w-8 shrink-0 text-[var(--sn-muted)] transition-transform duration-200 ease-out ${
                            isExpanded ? 'rotate-90' : ''
                          }`}
                        >
                          <ChevronRight className="h-4 w-4" />
                        </span>
                      </button>

                      {isExpanded && nbPages.length > 0 && (
                        <div className="mt-3 space-y-2 border-t border-[var(--sn-glass-border)] pt-3">
                          {nbPages.map((pg) => (
                            <button
                              key={pg.id}
                              type="button"
                              onClick={() => openMobilePage(pg.id)}
                              className="flex min-h-[52px] w-full items-center gap-3 rounded-[18px] bg-[var(--sn-surface-soft)] p-2 text-left transition active:scale-[0.99]"
                            >
                              <PageThumbnail
                                page={pg}
                                darkMode={isDark}
                                framed={false}
                                showPrintoutBadge={false}
                                className="h-10 w-14 shrink-0 rounded-[10px]"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-sm font-medium">{pg.title}</div>
                                <div className="font-mono text-[10px] text-[var(--sn-muted)]">
                                  {formatRelativeTime(pg.updatedWallMs)}
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </section>
          </>
        )}

        {tab === 'library' && (
          <>
            <div>
              <h1 className="sn-serif text-3xl font-medium tracking-tight">Recent Pages</h1>
              <p className="text-xs text-[var(--sn-muted)]">Tap any page to read</p>
            </div>

            <div className="grid grid-cols-1 gap-3.5 min-[560px]:grid-cols-2">
              {recentPages.map((pg) => {
                const nb = activeNotebooks.find((n) => n.id === pg.notebookId);
                return (
                  <button
                    key={pg.id}
                    type="button"
                    onClick={() => openMobilePage(pg.id)}
                    className="sn-folio flex flex-col rounded-[28px] p-3 text-left"
                  >
                    <div className="sn-mat rounded-[20px] p-1.5">
                      <PageThumbnail
                        page={pg}
                        darkMode={isDark}
                        framed={false}
                        showPrintoutBadge={false}
                        className="h-32 w-full rounded-[14px]"
                      />
                    </div>
                    <div className="px-1.5 pt-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="truncate text-sm font-semibold">{pg.title}</div>
                        {pg.printouts.length > 0 && (
                          <span className="shrink-0 rounded-full bg-[var(--sn-accent-soft)] px-2 py-0.5 font-mono text-[9px] font-semibold text-[var(--sn-accent)]">
                            PDF
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex items-center justify-between text-xs text-[var(--sn-muted)]">
                        <span className="inline-flex items-center gap-1.5 truncate">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: nb?.coverColor ?? 'var(--sn-accent)' }}
                          />
                          {nb?.title ?? 'Notebook'}
                        </span>
                        <span className="font-mono text-[10px] text-[var(--sn-subtle)]">
                          {formatRelativeTime(pg.updatedWallMs)}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {tab === 'search' && (
          <div className="space-y-4">
            <h1 className="sn-serif text-3xl font-medium tracking-tight">Search</h1>

            <form
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                // Enter / the keyboard's Search key dismisses the keyboard to show the results.
                const input = e.currentTarget.querySelector('input');
                input?.blur();
              }}
              className="lg-pill flex items-center gap-2 py-1 pl-4 pr-1.5"
            >
              <Search className="h-4 w-4 shrink-0 text-[var(--sn-subtle)]" aria-hidden />
              <input
                data-testid="mobile-search-input"
                type="search"
                inputMode="search"
                enterKeyHint="search"
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                aria-label="Search notes"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search titles, notebooks, printout text…"
                className="min-h-[42px] w-full min-w-0 appearance-none bg-transparent text-base text-[var(--sn-ink)] placeholder:text-[var(--sn-subtle)] outline-none [&::-webkit-search-cancel-button]:hidden"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--sn-muted)] transition-colors duration-150 ease-out hover:bg-[var(--sn-surface-soft)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </form>

            {!hasQuery ? (
              <p className="py-10 text-center text-xs text-[var(--sn-muted)]">
                Search page titles, typed notes, handwriting and printout text.
              </p>
            ) : notebookHits.length === 0 && pageHits.length === 0 ? (
              <p className="py-10 text-center text-xs text-[var(--sn-muted)]">No matching pages.</p>
            ) : (
              <div className="space-y-4">
                {notebookHits.length > 0 && (
                  <section className="space-y-2">
                    <h2 className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--sn-muted)]">
                      Notebooks
                    </h2>
                    <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 sn-scrollbar-thin">
                      {notebookHits.map((nb) => (
                        <button
                          key={nb.id}
                          type="button"
                          data-testid={`mobile-search-notebook-${nb.id}`}
                          onClick={() => openNotebookFromSearch(nb.id)}
                          className="lg-pill inline-flex min-h-[40px] max-w-[70vw] shrink-0 items-center gap-2 px-3.5 text-xs font-medium"
                        >
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: nb.coverColor }}
                          />
                          <span className="truncate">{nb.title}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {pageHits.length > 0 && (
                  <section className="space-y-2">
                    <h2 className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--sn-muted)]">
                      Pages
                    </h2>
                    <div className="space-y-2.5">
                      {pageHits.map((r) => (
                        <button
                          key={r.pageId}
                          type="button"
                          data-testid={`mobile-search-result-${r.pageId}`}
                          onClick={() => openMobilePage(r.pageId)}
                          className="lg-surface flex min-h-[52px] w-full flex-col justify-center rounded-[22px] px-4 py-2.5 text-left"
                        >
                          <div className="truncate text-sm font-semibold">{r.pageTitle}</div>
                          <div className="truncate text-xs text-[var(--sn-muted)]">
                            {r.notebookTitle} / {r.sectionTitle}
                          </div>
                          {r.snippet && r.snippet !== r.pageTitle && (
                            <div className="mt-0.5 line-clamp-2 text-xs text-[var(--sn-subtle)]">
                              {r.snippet}
                            </div>
                          )}
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Floating Liquid Glass Bottom Tab Capsule */}
      <div
        className={`pointer-events-none fixed inset-x-0 bottom-3 z-30 flex justify-center sn-safe-bottom ${SAFE_X}`}
      >
        <nav
          data-testid="mobile-bottom-nav"
          aria-label="Sections"
          className="lg-surface-strong pointer-events-auto grid w-full max-w-sm grid-cols-4 gap-1 rounded-full p-1.5"
        >
          {(
            [
              { id: 'desk', label: 'Notebooks', Icon: BookOpen },
              { id: 'library', label: 'Recent', Icon: Clock },
              { id: 'search', label: 'Search', Icon: Search },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              data-testid={`mobile-nav-${id}`}
              aria-current={tab === id ? 'page' : undefined}
              onClick={() => selectTab(id)}
              className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-full text-[11px] transition-colors duration-150 ease-out ${
                tab === id
                  ? 'bg-[var(--sn-active-bg)] font-semibold text-[var(--sn-active-ink)]'
                  : 'text-[var(--sn-muted)]'
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden />
              <span>{label}</span>
            </button>
          ))}
          <button
            type="button"
            data-testid="mobile-nav-todos"
            onClick={() => onOpenTodos?.()}
            aria-label={openTodos > 0 ? `To-Do, ${openTodos} open` : 'To-Do'}
            className="relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-full text-[11px] text-[var(--sn-muted)] transition-colors duration-150 ease-out hover:text-[var(--sn-ink)]"
          >
            <CheckSquare className="h-5 w-5" aria-hidden />
            <span>To-Do</span>
            {openTodos > 0 && (
              <span className="absolute right-2.5 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--sn-accent)] px-1 font-mono text-[9px] font-bold text-white">
                {openTodos > 99 ? '99+' : openTodos}
              </span>
            )}
          </button>
        </nav>
      </div>
    </div>
  );
}
