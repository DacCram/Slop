import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Folder,
  FolderPlus,
  Grid,
  List,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import { PageThumbnail } from '../components/PageThumbnail';
import { getNotebookLastPageId } from '../data/idbStore';
import { useNotes } from '../data/NotesContext';
import type { NoteNotebook } from '../data/types';
import { useNotesAppearance } from '../hooks/useNotesAppearance';
import { LiquidIndicator } from '../motion/LiquidIndicator';

interface LibraryViewProps {
  initialTab?: 'all' | 'favourites' | 'templates' | 'trash';
  onBack: () => void;
  onOpenPage: (pageId: string) => void;
  onOpenNotebook: (notebookId: string) => void;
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

export function LibraryView({
  initialTab = 'all',
  onBack,
  onOpenPage,
  onOpenNotebook,
}: LibraryViewProps) {
  const {
    activeNotebooks,
    activeSections,
    activePages,
    deletedPages,
    deletedNotebooks,
    lastViewedMap,
    folders,
    createFolder,
    templates,
    createNotebookWithStarter,
    renameNotebook,
    updateNotebook,
    restoreNotebook,
    permanentlyDeleteNotebook,
    createPage,
    restorePage,
    permanentlyDeletePage,
    emptyRecycleBin,
  } = useNotes();
  const { isDark } = useNotesAppearance();

  const [tab, setTab] = useState<'all' | 'favourites' | 'templates' | 'trash'>(initialTab);
  const tabRowRef = useRef<HTMLDivElement | null>(null);
  const [selectedFolder, setSelectedFolder] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'date' | 'name'>('date');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [search, setSearch] = useState('');
  const [newNbTitle, setNewNbTitle] = useState('');
  const [newNbFolder, setNewNbFolder] = useState('');
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingNb, setCreatingNb] = useState(false);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const { sectionsByNotebookId, pagesByNotebookId } = useMemo(() => {
    const secMap = new Map<string, typeof activeSections>();
    const pgMap = new Map<string, typeof activePages>();
    for (const s of activeSections) {
      const list = secMap.get(s.notebookId);
      if (list) list.push(s);
      else secMap.set(s.notebookId, [s]);
    }
    for (const p of activePages) {
      const list = pgMap.get(p.notebookId);
      if (list) list.push(p);
      else pgMap.set(p.notebookId, [p]);
    }
    return { sectionsByNotebookId: secMap, pagesByNotebookId: pgMap };
  }, [activeSections, activePages]);

  const filteredNotebooks = useMemo(() => {
    if (tab === 'templates' || tab === 'trash') return [];
    const q = search.trim().toLowerCase();
    let list = [...activeNotebooks];
    if (tab === 'favourites') list = list.filter((n) => n.isFavourite);
    if (selectedFolder !== 'all') {
      list = list.filter((n) => (n.folder ?? 'Uncategorized') === selectedFolder);
    }
    if (q) {
      list = list.filter((n) => {
        const nbPages = pagesByNotebookId.get(n.id) ?? [];
        const hasMatchingPage = nbPages.some(
          (p) =>
            p.title.toLowerCase().includes(q) ||
            p.ocrText.toLowerCase().includes(q) ||
            p.printouts.some((pr) => (pr.extractedText ?? '').toLowerCase().includes(q)),
        );
        return (
          n.title.toLowerCase().includes(q) ||
          (n.courseCode ?? '').toLowerCase().includes(q) ||
          (n.folder ?? '').toLowerCase().includes(q) ||
          hasMatchingPage
        );
      });
    }
    list.sort((a, b) => {
      if (sortBy === 'name') return a.title.localeCompare(b.title);
      return b.createdAt - a.createdAt;
    });
    return list;
  }, [activeNotebooks, pagesByNotebookId, tab, selectedFolder, search, sortBy]);

  const [visibleNotebookCount, setVisibleNotebookCount] = useState(12);
  const notebookSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setVisibleNotebookCount(12);
  }, [tab, selectedFolder, search, sortBy]);

  useEffect(() => {
    const el = notebookSentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    if (visibleNotebookCount >= filteredNotebooks.length) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleNotebookCount((c) => Math.min(filteredNotebooks.length, c + 12));
        }
      },
      { rootMargin: '200px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visibleNotebookCount, filteredNotebooks.length]);

  const visibleNotebooks = useMemo(
    () =>
      typeof IntersectionObserver === 'undefined'
        ? filteredNotebooks
        : filteredNotebooks.slice(0, visibleNotebookCount),
    [filteredNotebooks, visibleNotebookCount],
  );

  const trashPages = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deletedPages.filter((p) => !q || p.title.toLowerCase().includes(q));
  }, [deletedPages, search]);

  const trashNotebooks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deletedNotebooks.filter((n) => !q || n.title.toLowerCase().includes(q));
  }, [deletedNotebooks, search]);

  const recycleBinCount = deletedPages.length + deletedNotebooks.length;

  const handleCreateFolder = () => {
    const clean = newFolderName.trim();
    if (!clean) return;
    createFolder(clean);
    setSelectedFolder(clean);
    setNewNbFolder(clean);
    setNewFolderName('');
  };

  const handleCreateNotebook = async () => {
    const clean = newNbTitle.trim();
    if (!clean || creatingNb) return;
    const chosenFolder =
      newNbFolder.trim() ||
      (selectedFolder !== 'all' && selectedFolder !== 'Uncategorized' ? selectedFolder : undefined);
    setCreatingNb(true);
    setNewNbTitle('');
    try {
      if (chosenFolder) createFolder(chosenFolder);
      await createNotebookWithStarter(clean, { folder: chosenFolder });
      setNewNbFolder('');
      if (selectedFolder !== 'all' && selectedFolder !== chosenFolder) {
        setSelectedFolder('all');
      }
    } finally {
      setCreatingNb(false);
    }
  };

  const handleUseTemplate = async (tplId: string) => {
    const tpl = templates.find((t) => t.id === tplId);
    const nb = activeNotebooks[0];
    const sec = activeSections.find((s) => s.notebookId === nb?.id);
    if (!tpl || !nb || !sec) return;
    const pg = await createPage(nb.id, sec.id, `${tpl.name} Copy`, {
      paperTemplate: tpl.paperTemplate,
      paperSize: tpl.paperSize,
      paperOrientation: tpl.paperOrientation,
      paperColor: tpl.paperColor,
      lineColor: tpl.lineColor,
      strokes: tpl.strokes,
      textBoxes: tpl.textBoxes,
      tables: tpl.tables,
    });
    onOpenPage(pg.id);
  };

  const allFolderOptions = useMemo(() => {
    const hasUncat = activeNotebooks.some((n) => !n.folder?.trim());
    return hasUncat ? [...folders, 'Uncategorized'] : folders;
  }, [folders, activeNotebooks]);

  // Rendered in one of two header slots (only one is ever displayed): beside the title on
  // narrow windows, after the sort menu from sm up.
  const viewToggle = (
    <div className="lg-pill inline-flex items-center gap-0.5 p-1">
      <button
        type="button"
        onClick={() => setViewMode('grid')}
        className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition ${
          viewMode === 'grid' ? 'lg-orb-active' : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
        }`}
        aria-label="Grid view"
        aria-pressed={viewMode === 'grid'}
        title="Grid view"
      >
        <Grid className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => setViewMode('list')}
        className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition ${
          viewMode === 'list' ? 'lg-orb-active' : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
        }`}
        aria-label="List view"
        aria-pressed={viewMode === 'list'}
        title="List view"
      >
        <List className="h-3.5 w-3.5" />
      </button>
    </div>
  );

  return (
    <div
      data-testid="library-view"
      className="lg-desk-bg flex min-h-[100dvh] w-full flex-col text-[var(--sn-ink)] sn-safe-bottom"
    >
      {/* Floating Liquid Glass Header Capsule */}
      {/* Same top offset as the dashboard pill: clears the standalone status bar and scrim. */}
      <header className="sticky top-0 z-30 mx-auto w-full max-w-[1600px] pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] pt-[max(1rem,var(--sn-float-top))] sm:px-8 lg:px-10 min-[1800px]:max-w-[1880px] min-[2300px]:max-w-[2240px]">
        {/* Below sm (narrow iPad windows) the pill is two rows: title and view toggle, then
            the filter field and sort. From sm it is one row and the field gives way first. */}
        <div className="lg-pill flex flex-wrap items-center justify-between gap-2 rounded-[26px] px-3 py-2 sm:flex-nowrap sm:rounded-full sm:px-4">
          <div className="flex shrink-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to Notebooks"
              className="lg-orb h-9 w-9 text-[var(--sn-ink)]"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <h1 className="sn-serif text-2xl font-medium tracking-tight">Library</h1>
          </div>

          <div className="sm:hidden">{viewToggle}</div>

          <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:justify-end">
            <div className="lg-input flex min-w-0 flex-1 items-center rounded-full px-3.5 py-1.5 text-xs focus-within:border-[var(--sn-accent)] sm:flex-initial">
              <Search className="mr-1.5 h-3.5 w-3.5 shrink-0 text-[var(--sn-subtle)]" />
              {/* 16px on touch screens: iOS zooms into smaller fields on focus. */}
              <input
                data-testid="library-search-input"
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter notebooks or folders…"
                className="w-32 min-w-0 flex-1 bg-transparent text-[13px] text-[var(--sn-ink)] placeholder:text-[var(--sn-subtle)] outline-none sm:w-52 sm:flex-initial lg:w-72 [&::-webkit-search-cancel-button]:hidden [@media(pointer:coarse)]:text-[16px]"
              />
            </div>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'date' | 'name')}
              aria-label="Sort notebooks"
              className="lg-pill shrink-0 px-3.5 py-1.5 text-xs font-medium text-[var(--sn-ink)] outline-none"
            >
              <option value="date">Sort: Recent</option>
              <option value="name">Sort: Name</option>
            </select>

            <div className="hidden shrink-0 sm:block">{viewToggle}</div>
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-6 px-4 py-6 sm:px-8 lg:px-10 min-[1800px]:max-w-[1880px] min-[2300px]:max-w-[2240px]">
        {/* Segmented Liquid Glass Tabs + Notebook Creation Pill */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Tighter tabs in narrow windows keep all four on one line down to 320px. Not a
              sideways scroller: the liquid indicator is inset against the visible box. */}
          <div ref={tabRowRef} role="tablist" className="sn-liquid-group lg-pill relative inline-flex max-w-full flex-wrap gap-1 p-1 text-xs">
            <LiquidIndicator containerRef={tabRowRef} activeKey={tab} />
            {(['all', 'favourites', 'templates', 'trash'] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                data-seg-active={tab === t ? 'true' : undefined}
                data-testid={`library-tab-${t}`}
                onClick={() => setTab(t)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1.5 capitalize transition min-[400px]:px-3 sm:px-4 ${
                  tab === t
                    ? 'bg-[var(--sn-active-bg)] font-semibold text-[var(--sn-active-ink)]'
                    : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                }`}
              >
                <span>{t === 'trash' ? 'Recycle Bin' : t}</span>
                {t === 'trash' && recycleBinCount > 0 && (
                  <span className="sn-tabular rounded-full bg-[var(--sn-accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--sn-accent)]">
                    {recycleBinCount}
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* Narrow windows: name on its own line, then folder + button, in a soft-cornered
              card rather than a stretched capsule. One capsule row from sm up. */}
          <div className="lg-pill flex w-full flex-wrap items-center gap-1.5 rounded-[22px] p-1.5 text-xs sm:w-auto sm:flex-nowrap sm:rounded-full">
            <input
              data-testid="input-new-notebook-title"
              value={newNbTitle}
              onChange={(e) => setNewNbTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void handleCreateNotebook()}
              placeholder="New notebook name…"
              className="min-w-0 basis-full rounded-full bg-transparent px-3 py-1.5 text-[13px] text-[var(--sn-ink)] placeholder:text-[var(--sn-subtle)] outline-none sm:w-44 sm:basis-auto"
            />
            <input
              data-testid="input-new-notebook-folder"
              value={newNbFolder}
              onChange={(e) => setNewNbFolder(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void handleCreateNotebook()}
              list="slopnotes-folder-options"
              placeholder="Folder (optional)"
              className="lg-input min-w-0 flex-1 rounded-full px-3 py-1.5 text-[13px] text-[var(--sn-ink)] placeholder:text-[var(--sn-subtle)] sm:w-36 sm:flex-none"
            />
            <datalist id="slopnotes-folder-options">
              {folders.map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
            <button
              type="button"
              data-testid="btn-create-notebook"
              disabled={creatingNb || !newNbTitle.trim()}
              onClick={() => void handleCreateNotebook()}
              className="sn-btn-primary px-4 py-1.5 text-xs disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" /> {creatingNb ? 'Adding...' : 'Notebook'}
            </button>
          </div>
        </div>

        {/* Folders Filter & Creation Pill Bar */}
        {tab !== 'templates' && tab !== 'trash' && (
          <div className="lg-surface flex flex-wrap items-center justify-between gap-3 rounded-[28px] px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedFolder('all')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 transition ${
                  selectedFolder === 'all'
                    ? 'bg-[var(--sn-active-bg)] font-semibold text-[var(--sn-active-ink)]'
                    : 'bg-[var(--sn-surface-soft)] text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                }`}
              >
                <Folder className="h-3.5 w-3.5" /> All ({activeNotebooks.length})
              </button>
              {allFolderOptions.map((f) => (
                <button
                  key={f}
                  type="button"
                  data-testid={`folder-pill-${f}`}
                  onClick={() => setSelectedFolder(f)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 transition ${
                    selectedFolder === f
                      ? 'bg-[var(--sn-active-bg)] font-semibold text-[var(--sn-active-ink)]'
                      : 'bg-[var(--sn-surface-soft)] text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                  }`}
                >
                  <Folder className="h-3.5 w-3.5 text-[var(--sn-accent)]" /> {f}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <input
                data-testid="input-new-folder"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleCreateFolder()}
                placeholder="New folder…"
                className="lg-input w-32 rounded-full px-3 py-1.5 text-[13px] sm:w-36"
              />
              <button
                type="button"
                data-testid="btn-create-folder"
                disabled={!newFolderName.trim()}
                onClick={handleCreateFolder}
                className="lg-pill inline-flex items-center gap-1 px-3 py-1.5 font-medium text-[var(--sn-ink)] disabled:opacity-45"
              >
                <FolderPlus className="h-3.5 w-3.5" /> Folder
              </button>
            </div>
          </div>
        )}

        {tab === 'templates' ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 min-[2300px]:grid-cols-6">
            {templates.length === 0 ? (
              <div className="lg-surface col-span-full rounded-[32px] py-12 text-center text-xs text-[var(--sn-muted)]">
                No custom templates saved yet. Use Page Studio &gt; Save Template inside any page.
              </div>
            ) : (
              templates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => void handleUseTemplate(tpl.id)}
                  className="sn-folio rounded-[28px] p-5 text-left"
                >
                  <div className="sn-serif text-lg font-medium">{tpl.name}</div>
                  <div className="mt-1 font-mono text-[11px] uppercase text-[var(--sn-muted)]">
                    {tpl.paperTemplate} · {tpl.paperSize}
                  </div>
                </button>
              ))
            )}
          </div>
        ) : tab === 'trash' ? (
          <div data-testid="recycle-bin-view" className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--sn-subtle)]">
                Recycle Bin ({trashNotebooks.length} notebooks · {trashPages.length} pages)
              </h2>
              {(trashNotebooks.length > 0 || trashPages.length > 0) && (
                <button
                  type="button"
                  data-testid="btn-empty-recycle-bin"
                  onClick={() => void emptyRecycleBin()}
                  className="lg-pill inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-rose-500 transition hover:bg-rose-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Empty Recycle Bin
                </button>
              )}
            </div>

            {trashNotebooks.length === 0 && trashPages.length === 0 ? (
              <div className="lg-surface rounded-[32px] px-4 py-12 text-center text-xs text-[var(--sn-muted)]">
                Recycle Bin is empty. Deleted pages and notebooks appear here so you can restore them anytime.
              </div>
            ) : (
              <div className="space-y-4">
                {trashNotebooks.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                      Deleted Notebooks ({trashNotebooks.length})
                    </div>
                    <div className="lg-surface divide-y divide-[var(--sn-glass-border)] rounded-[28px] px-2 py-1">
                      {trashNotebooks.map((nb) => (
                        <div
                          key={nb.id}
                          data-testid={`recycle-notebook-${nb.id}`}
                          className="flex items-center justify-between gap-3 px-3.5 py-3"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className="h-3 w-3 shrink-0 rounded-full"
                              style={{ backgroundColor: nb.coverColor }}
                            />
                            <span className="truncate text-sm font-medium">{nb.title}</span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void restoreNotebook(nb.id)}
                              className="lg-orb h-8 w-8 text-[var(--sn-ink)]"
                              title="Restore notebook"
                              aria-label="Restore notebook"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void permanentlyDeleteNotebook(nb.id)}
                              className="lg-orb h-8 w-8 text-rose-500"
                              title="Delete permanently"
                              aria-label="Delete notebook permanently"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {trashPages.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                      Deleted Pages ({trashPages.length})
                    </div>
                    <div className="lg-surface divide-y divide-[var(--sn-glass-border)] rounded-[28px] px-2 py-1">
                      {trashPages.map((pg) => (
                        <div
                          key={pg.id}
                          data-testid={`recycle-page-${pg.id}`}
                          className="flex items-center justify-between gap-3 px-3.5 py-3"
                        >
                          <div className="min-w-0">
                            <span className="block truncate text-sm font-medium">{pg.title}</span>
                            {pg.deletedAt && (
                              <span className="font-mono text-[10px] text-[var(--sn-subtle)]">
                                Deleted {new Date(pg.deletedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                              </span>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              data-testid={`recycle-restore-page-${pg.id}`}
                              onClick={() => void restorePage(pg.id)}
                              className="lg-orb h-8 w-8 text-[var(--sn-ink)]"
                              title="Restore page"
                              aria-label="Restore page"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              data-testid={`recycle-purge-page-${pg.id}`}
                              onClick={() => void permanentlyDeletePage(pg.id)}
                              className="lg-orb h-8 w-8 text-rose-500"
                              title="Delete permanently"
                              aria-label="Delete page permanently"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <section className="space-y-3">
            <h2 className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--sn-subtle)]">
              Notebooks ({filteredNotebooks.length})
            </h2>
            {filteredNotebooks.length === 0 ? (
              <div className="lg-surface flex flex-col items-center justify-center gap-3 rounded-[32px] px-6 py-16 text-center">
                <div className="lg-orb h-12 w-12 text-[var(--sn-accent)]">
                  <Folder className="h-5 w-5" />
                </div>
                <p className="sn-serif text-lg text-[var(--sn-ink)]">
                  {activeNotebooks.length === 0
                    ? 'Your library is empty'
                    : 'No notebooks match your filter'}
                </p>
                <p className="max-w-sm text-xs text-[var(--sn-muted)]">
                  {activeNotebooks.length === 0
                    ? 'Create your first notebook above to organize sections, handwritten pages, and PDFs.'
                    : 'Try clearing the search query or switching back to All folders.'}
                </p>
              </div>
            ) : viewMode === 'list' ? (
              <div className="lg-surface divide-y divide-[var(--sn-glass-border)] rounded-[30px] px-2 py-1">
                {visibleNotebooks.map((nb) => {
                  const nbPages = [...(pagesByNotebookId.get(nb.id) ?? [])].sort((a, b) => {
                      const ta = Math.max(a.updatedWallMs, lastViewedMap[a.id] ?? 0);
                      const tb = Math.max(b.updatedWallMs, lastViewedMap[b.id] ?? 0);
                      return tb - ta;
                    });
                  const secCount = (sectionsByNotebookId.get(nb.id) ?? []).length;
                  const isRenaming = renamingId === nb.id;
                  return (
                    <div
                      key={nb.id}
                      data-testid={`library-notebook-${nb.id}`}
                      onClick={() => !isRenaming && onOpenNotebook(nb.id)}
                      className="group flex cursor-pointer items-center justify-between gap-3 rounded-[22px] px-3.5 py-3 transition hover:bg-[var(--sn-surface-soft)]"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <span
                          className="h-5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: nb.coverColor }}
                        />
                        <span
                          className="sn-jewel shrink-0 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-white"
                          style={{ backgroundColor: nb.coverColor }}
                        >
                          {formatNotebookBadge(nb)}
                        </span>
                        {isRenaming ? (
                          <div
                            className="flex items-center gap-1.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  void renameNotebook(nb.id, renameDraft);
                                  setRenamingId(null);
                                } else if (e.key === 'Escape') {
                                  setRenamingId(null);
                                }
                              }}
                              autoFocus
                              className="lg-input w-48 rounded-full px-3 py-1 text-sm"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                void renameNotebook(nb.id, renameDraft);
                                setRenamingId(null);
                              }}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--sn-accent)] text-white"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <span className="sn-serif truncate text-lg font-medium">{nb.title}</span>
                            {nb.folder && (
                              <span className="shrink-0 rounded-full bg-[var(--sn-surface-soft)] px-2.5 py-0.5 text-[10px] text-[var(--sn-muted)]">
                                {nb.folder}
                              </span>
                            )}
                          </>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5 text-xs text-[var(--sn-muted)]">
                        <span className="sn-tabular font-mono text-[11px]">
                          {secCount}s · {nbPages.length}p
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setRenamingId(nb.id);
                            setRenameDraft(nb.title);
                          }}
                          aria-label="Rename notebook"
                          className="lg-orb sn-touch-visible h-8 w-8 text-[var(--sn-muted)] opacity-60 group-hover:opacity-100"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void updateNotebook({ ...nb, isFavourite: !nb.isFavourite });
                          }}
                          aria-label="Toggle favourite"
                          className="lg-orb h-8 w-8 text-[var(--sn-muted)] hover:text-amber-500"
                        >
                          <Star
                            className={`h-3.5 w-3.5 ${nb.isFavourite ? 'fill-amber-400 text-amber-500' : ''}`}
                          />
                        </button>
                        <span className="lg-orb h-8 w-8 text-[var(--sn-muted)] group-hover:bg-[var(--sn-active-bg)] group-hover:text-[var(--sn-active-ink)]">
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 min-[2300px]:grid-cols-6">
                {visibleNotebooks.map((nb) => {
                  const nbPages = [...(pagesByNotebookId.get(nb.id) ?? [])].sort((a, b) => {
                      const ta = Math.max(a.updatedWallMs, lastViewedMap[a.id] ?? 0);
                      const tb = Math.max(b.updatedWallMs, lastViewedMap[b.id] ?? 0);
                      return tb - ta;
                    });
                  const rememberedId = getNotebookLastPageId(nb.id);
                  const previewPage =
                    (rememberedId ? nbPages.find((p) => p.id === rememberedId) : undefined) ??
                    nbPages[0];
                  const secCount = (sectionsByNotebookId.get(nb.id) ?? []).length;
                  const isRenaming = renamingId === nb.id;
                  return (
                    <div
                      key={nb.id}
                      data-testid={`library-notebook-${nb.id}`}
                      onClick={() => !isRenaming && onOpenNotebook(nb.id)}
                      className="sn-folio group flex cursor-pointer rounded-[32px]"
                    >
                      <div
                        className="sn-folio-spine my-4 ml-3 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: nb.coverColor }}
                      />
                      <div className="flex min-w-0 flex-1 flex-col p-4 pl-3">
                        <div className="mb-2.5 flex items-center justify-between gap-2">
                          <span
                            className="sn-jewel inline-flex h-7 min-w-[32px] items-center justify-center px-2.5 font-mono text-[10px] font-semibold text-white"
                            style={{ backgroundColor: nb.coverColor }}
                          >
                            {formatNotebookBadge(nb)}
                          </span>
                          {nb.folder && (
                            <span className="truncate rounded-full bg-[var(--sn-surface-soft)] px-2.5 py-0.5 text-[10px] text-[var(--sn-muted)]">
                              {nb.folder}
                            </span>
                          )}
                        </div>

                        <div className="sn-mat mb-3 rounded-[22px] p-2.5 pt-3">
                          {nbPages.length > 1 && (
                            <div
                              aria-hidden="true"
                              className="mx-3 h-1.5 rounded-t-[14px] border border-b-0 border-[var(--sn-glass-border)] bg-[var(--sn-glass-strong)] opacity-80"
                            />
                          )}
                          <PageThumbnail
                            page={previewPage}
                            darkMode={isDark}
                            showPrintoutBadge={false}
                            className="h-28 w-full rounded-[16px]"
                          />
                        </div>

                        <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            {isRenaming ? (
                              <div
                                className="flex items-center gap-1.5"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  value={renameDraft}
                                  onChange={(e) => setRenameDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      void renameNotebook(nb.id, renameDraft);
                                      setRenamingId(null);
                                    } else if (e.key === 'Escape') {
                                      setRenamingId(null);
                                    }
                                  }}
                                  autoFocus
                                  className="lg-input w-full rounded-full px-3 py-1 text-sm"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    void renameNotebook(nb.id, renameDraft);
                                    setRenamingId(null);
                                  }}
                                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--sn-accent)] text-white"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ) : (
                              <span className="sn-serif block truncate text-lg font-medium">
                                {nb.title}
                              </span>
                            )}
                            <div className="mt-0.5 text-xs text-[var(--sn-muted)]">
                              {secCount} sections · {nbPages.length} pages
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setRenamingId(nb.id);
                                setRenameDraft(nb.title);
                              }}
                              aria-label="Rename notebook"
                              title="Rename notebook"
                              className="lg-orb sn-touch-visible h-8 w-8 text-[var(--sn-muted)] opacity-60 group-hover:opacity-100"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void updateNotebook({ ...nb, isFavourite: !nb.isFavourite });
                              }}
                              aria-label="Toggle favourite"
                              title="Favourite notebook"
                              className="lg-orb h-8 w-8 text-[var(--sn-muted)] hover:text-amber-500"
                            >
                              <Star
                                className={`h-3.5 w-3.5 ${nb.isFavourite ? 'fill-amber-400 text-amber-500' : ''}`}
                              />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {visibleNotebookCount < filteredNotebooks.length && (
              <div ref={notebookSentinelRef} className="h-4 w-full" aria-hidden="true" />
            )}
          </section>
        )}
      </div>
    </div>
  );
}
