import { useMemo, useState } from 'react';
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
} from 'lucide-react';
import { NotesThemePicker } from '../components/NotesThemePicker';
import { PageThumbnail } from '../components/PageThumbnail';
import { setNotebookLastPageId } from '../data/idbStore';
import { useNotes } from '../data/NotesContext';
import type { NoteNotebook } from '../data/types';
import { searchAllNotes } from '../features/ocrAndSearch';
import { useNotesAppearance } from '../hooks/useNotesAppearance';
import { MobileReaderView } from './MobileReaderView';

type MobileTab = 'desk' | 'library' | 'search';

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
    activeSections,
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
  const [openPageId, setOpenPageId] = useState<string | null>(null);
  const openMobilePage = (pageId: string) => {
    markPageViewed(pageId);
    const pg = activePages.find((p) => p.id === pageId);
    if (pg) setNotebookLastPageId(pg.notebookId, pg.id);
    setOpenPageId(pageId);
  };
  const [expandedNbId, setExpandedNbId] = useState<string | null>(
    () => activeNotebooks[0]?.id ?? null,
  );
  const [selectedFolder, setSelectedFolder] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    return searchAllNotes(searchQuery, activeNotebooks, activeSections, activePages).slice(0, 20);
  }, [searchQuery, activeNotebooks, activeSections, activePages]);

  const filteredNotebooks = useMemo(() => {
    if (selectedFolder === 'all') return activeNotebooks;
    return activeNotebooks.filter((n) => (n.folder ?? 'Uncategorized') === selectedFolder);
  }, [activeNotebooks, selectedFolder]);

  const latestPage = recentPages[0];
  const latestNb = latestPage
    ? activeNotebooks.find((n) => n.id === latestPage.notebookId)
    : undefined;

  if (openPageId) {
    return <MobileReaderView pageId={openPageId} onBack={() => setOpenPageId(null)} />;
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
      className="lg-desk-bg flex min-h-[100dvh] w-full flex-col overflow-x-hidden text-[var(--sn-ink)]"
    >
      {/* Stationary Liquid Glass Header Capsule */}
      <header className="relative z-30 px-4 pt-3 sn-safe-top">
        <div className="lg-pill flex items-center justify-between px-3 py-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]">
              <BookOpen className="h-3.5 w-3.5" />
            </span>
            <span className="sn-wordmark text-lg text-[var(--sn-ink)]">SlopNotes</span>
            <button
              type="button"
              onClick={onOpenSettings}
              title={`Sync: ${syncStatus.state}`}
              aria-label={`Sync status: ${syncStatus.state}`}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--sn-surface-soft)] px-2.5 py-1 text-[10px] font-medium text-[var(--sn-muted)] transition hover:bg-[var(--sn-surface-soft-hover)]"
            >
              {syncStatus.state === 'offline' && !isAuthenticated ? (
                <WifiOff className="h-3 w-3" />
              ) : (
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: syncDotColor }} />
              )}
              <span>{isAuthenticated ? syncStatus.state : 'Sign in'}</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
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

      {/* Main Scroll Area */}
      <main className="flex-1 space-y-5 px-4 pb-28 pt-5">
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
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sn-scrollbar-thin">
                <button
                  type="button"
                  onClick={() => setSelectedFolder('all')}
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
                          className={`lg-orb h-8 w-8 shrink-0 text-[var(--sn-muted)] transition-transform ${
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

            <div className="grid grid-cols-1 gap-3.5">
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

            <div className="lg-pill flex items-center px-4 py-1">
              <Search className="mr-2.5 h-4 w-4 text-[var(--sn-subtle)]" />
              <input
                data-testid="mobile-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search titles, notebooks, printout text…"
                className="min-h-[42px] w-full bg-transparent text-sm text-[var(--sn-ink)] placeholder:text-[var(--sn-subtle)] outline-none"
              />
            </div>

            {searchQuery.trim() && searchResults.length === 0 ? (
              <p className="py-10 text-center text-xs text-[var(--sn-muted)]">No matching pages.</p>
            ) : (
              <div className="space-y-2.5">
                {searchResults.map((r) => (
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
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Floating Liquid Glass Bottom Tab Capsule */}
      <div className="pointer-events-none fixed inset-x-0 bottom-3 z-30 flex justify-center px-4 sn-safe-bottom">
        <nav
          data-testid="mobile-bottom-nav"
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
              onClick={() => setTab(id)}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full text-[11px] transition ${
                tab === id
                  ? 'bg-[var(--sn-active-bg)] font-semibold text-[var(--sn-active-ink)]'
                  : 'text-[var(--sn-muted)]'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </button>
          ))}
          <button
            type="button"
            data-testid="mobile-nav-todos"
            onClick={() => onOpenTodos?.()}
            className="relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full text-[11px] text-[var(--sn-muted)] transition hover:text-[var(--sn-ink)]"
          >
            <CheckSquare className="h-4 w-4" />
            <span>To-Do</span>
            {openTodos > 0 && (
              <span className="absolute right-2.5 top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--sn-accent)] px-1 font-mono text-[9px] font-bold text-white">
                {openTodos > 99 ? '99+' : openTodos}
              </span>
            )}
          </button>
        </nav>
      </div>
    </div>
  );
}
