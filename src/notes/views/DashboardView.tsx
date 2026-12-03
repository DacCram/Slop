import { visitFromOtherDevice } from '../data/notebookVisit';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  CalendarClock,
  Check,
  CheckSquare,
  Cloud,
  Ellipsis,
  FileText,
  FolderOpen,
  Globe,
  Grid,
  List,
  Pencil,
  Plus,
  Search,
  Settings,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { NotesThemePicker } from '../components/NotesThemePicker';
import { PageThumbnail } from '../components/PageThumbnail';
import { getNotebookLastPageId } from '../data/idbStore';
import { NOTEBOOK_COLOR_PALETTE, pickDistinctNotebookColor } from '../data/notebookColors';
import { useNotes } from '../data/NotesContext';
import type { NoteNotebook, NotePage } from '../data/types';
import { useNotesAppearance } from '../hooks/useNotesAppearance';
import { useOsShortcuts } from '../hooks/useOsShortcuts';
import { LiquidIndicator } from '../motion/LiquidIndicator';
import { InkTrail, InkUnderline } from '../components/DeskArt';

interface DashboardViewProps {
  onOpenPage: (pageId: string) => void;
  onOpenNotebook: (notebookId: string) => void;
  onQuickNote: () => void;
  onOpenLibrary: (tab?: 'all' | 'favourites' | 'templates' | 'trash') => void;
  /** Opens the global palette; `view` picks its starting view (defaults to search). */
  onOpenCommandPalette: (view?: 'search' | 'shortcuts') => void;
  onOpenImport: () => void;
  onOpenBackup: () => void;
  onOpenTodos?: () => void;
  onOpenFindTags: () => void;
  onOpenClipper: () => void;
  onOpenSettings: () => void;
}

function formatRelativeTime(ms: number): string {
  const diff = Math.max(0, Date.now() - ms);
  if (diff < 60_000) return 'Just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function greetingForHour(hour: number): string {
  if (hour < 5) return 'Working late';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  if (hour < 23) return 'Good evening';
  return 'Working late';
}

/** Page edges shown above a notebook preview: one more sheet each time the page count doubles. */
function pageEdgeCount(pages: number): number {
  if (pages <= 1) return 0;
  return Math.min(5, Math.ceil(Math.log2(pages)));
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

function getPageExcerpt(page: NotePage): string {
  const textSnippet = page.textBoxes
    .map((tb) => tb.text.trim())
    .filter(Boolean)
    .join(' · ');
  if (textSnippet) {
    return textSnippet.length > 110 ? `${textSnippet.slice(0, 109)}…` : textSnippet;
  }
  const ocrSnippet = page.ocrText.trim();
  if (ocrSnippet) {
    return ocrSnippet.length > 110 ? `${ocrSnippet.slice(0, 109)}…` : ocrSnippet;
  }
  const printout = page.printouts[page.printouts.length - 1];
  if (printout) {
    return `Annotated document: ${printout.fileName}`;
  }
  if (page.strokes.length > 0) {
    return `${page.strokes.length} handwritten ${page.strokes.length === 1 ? 'stroke' : 'strokes'} on ${page.paperTemplate} paper.`;
  }
  return `Blank ${page.paperTemplate} sheet ready for notes or printouts.`;
}

function buildActivityBars(stats: Record<string, number>) {
  const today = new Date();
  const days: Array<{ date: string; label: string; count: number; isToday: boolean }> = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const iso = d.toISOString().slice(0, 10);
    days.push({
      date: iso,
      label: d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }),
      count: stats[iso] ?? 0,
      isToday: i === 0,
    });
  }
  const max = Math.max(1, ...days.map((d) => d.count));
  const sevenDayTotal = days.slice(-7).reduce((acc, d) => acc + d.count, 0);
  return {
    bars: days.map((d) => ({
      ...d,
      ratio: d.count > 0 ? Math.max(0.22, d.count / max) : 0.1,
    })),
    sevenDayTotal,
  };
}

export function DashboardView({
  onOpenPage,
  onOpenNotebook,
  onQuickNote,
  onOpenLibrary,
  onOpenCommandPalette,
  onOpenImport,
  onOpenBackup,
  onOpenTodos,
  onOpenFindTags,
  onOpenClipper,
  onOpenSettings,
}: DashboardViewProps) {
  const {
    activeNotebooks,
    activeSections,
    activePages,
    recentPages,
    deletedPages,
    deletedNotebooks,
    lastViewedMap,
    openTodos,
    folders,
    stats,
    syncStatus,
    isAuthenticated,
    updateNotebook,
    renameNotebook,
    deleteNotebook,
    createNotebookWithStarter,
    createPage,
    deletePage,
  } = useNotes();
  const { isDark } = useNotesAppearance();
  const recycleBinCount = deletedPages.length + deletedNotebooks.length;
  const { formatShortcut } = useOsShortcuts();

  const [folderFilter, setFolderFilter] = useState<'all' | 'favourites' | string>('all');
  const [sortBy, setSortBy] = useState<'recent' | 'name' | 'pages'>('recent');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const filterRowRef = useRef<HTMLDivElement | null>(null);
  const viewToggleRef = useRef<HTMLDivElement | null>(null);
  const [renamingNbId, setRenamingNbId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [utilitiesOpen, setUtilitiesOpen] = useState(false);
  const [newNbOpen, setNewNbOpen] = useState(false);
  const [newNbTitle, setNewNbTitle] = useState('');
  const [newNbCourseCode, setNewNbCourseCode] = useState('');
  const [newNbFolder, setNewNbFolder] = useState('');
  const [newNbColor, setNewNbColor] = useState<string>(NOTEBOOK_COLOR_PALETTE[0].hex);
  const [colorPickerNbId, setColorPickerNbId] = useState<string | null>(null);
  const [creatingNb, setCreatingNb] = useState(false);

  const utilitiesRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!utilitiesOpen && !colorPickerNbId) return;
    const onDown = (e: MouseEvent) => {
      if (utilitiesRef.current && !utilitiesRef.current.contains(e.target as Node)) {
        setUtilitiesOpen(false);
      }
      if (colorPickerNbId) {
        const target = e.target as HTMLElement;
        if (!target.closest('[data-color-popover]')) {
          setColorPickerNbId(null);
        }
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [utilitiesOpen, colorPickerNbId]);

  const { notebookLatestMs, sectionsByNotebookId, pagesByNotebookId } = useMemo(() => {
    const latestMap = new Map<string, number>();
    const secMap = new Map<string, typeof activeSections>();
    const pgMap = new Map<string, typeof activePages>();
    for (const sec of activeSections) {
      const list = secMap.get(sec.notebookId);
      if (list) list.push(sec);
      else secMap.set(sec.notebookId, [sec]);
    }
    for (const pg of activePages) {
      const cur = latestMap.get(pg.notebookId) ?? 0;
      if (pg.updatedWallMs > cur) latestMap.set(pg.notebookId, pg.updatedWallMs);
      const list = pgMap.get(pg.notebookId);
      if (list) list.push(pg);
      else pgMap.set(pg.notebookId, [pg]);
    }
    return { notebookLatestMs: latestMap, sectionsByNotebookId: secMap, pagesByNotebookId: pgMap };
  }, [activePages, activeSections]);

  const filteredNotebooks = useMemo(() => {
    let list =
      folderFilter === 'all'
        ? [...activeNotebooks]
        : folderFilter === 'favourites'
          ? activeNotebooks.filter((n) => n.isFavourite)
          : activeNotebooks.filter((n) => (n.folder ?? 'Uncategorized') === folderFilter);

    list.sort((a, b) => {
      if (sortBy === 'name') return a.title.localeCompare(b.title);
      if (sortBy === 'pages') {
        const countA = (pagesByNotebookId.get(a.id) ?? []).length;
        const countB = (pagesByNotebookId.get(b.id) ?? []).length;
        return countB - countA;
      }
      const timeA = notebookLatestMs.get(a.id) ?? a.createdAt;
      const timeB = notebookLatestMs.get(b.id) ?? b.createdAt;
      return timeB - timeA;
    });
    return list;
  }, [activeNotebooks, pagesByNotebookId, folderFilter, sortBy, notebookLatestMs]);

  const [visibleNotebookCount, setVisibleNotebookCount] = useState(12);
  const notebookSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setVisibleNotebookCount(12);
  }, [folderFilter, sortBy]);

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

  const spotlightPage = recentPages[0];
  const spotlightNb = spotlightPage
    ? activeNotebooks.find((n) => n.id === spotlightPage.notebookId)
    : undefined;
  // Last read on another device (and more recently than it was edited): say where.
  const spotlightAwayVisit = visitFromOtherDevice(spotlightNb?.lastVisit);
  const spotlightAway =
    spotlightAwayVisit &&
    spotlightPage &&
    spotlightAwayVisit.pageId === spotlightPage.id &&
    spotlightAwayVisit.at >= spotlightPage.updatedWallMs
      ? spotlightAwayVisit
      : undefined;
  const spotlightSec = spotlightPage
    ? activeSections.find((s) => s.id === spotlightPage.sectionId)
    : undefined;

  const { bars: activityBars, sevenDayTotal } = useMemo(
    () => buildActivityBars(stats),
    [stats],
  );

  const upcomingExam = useMemo(() => {
    const nowMs = Date.now();
    const candidates = activeNotebooks
      .filter((n) => n.examCountdown?.targetDate)
      .map((n) => {
        const targetMs = new Date(`${n.examCountdown!.targetDate}T09:00:00`).getTime();
        const daysLeft = Math.ceil((targetMs - nowMs) / 86_400_000);
        return {
          nbTitle: n.title,
          examName: n.examCountdown!.examName,
          daysLeft,
          color: n.coverColor,
        };
      })
      .filter((e) => Number.isFinite(e.daysLeft) && e.daysLeft >= 0)
      .sort((a, b) => a.daysLeft - b.daysLeft);
    return candidates[0] ?? null;
  }, [activeNotebooks]);

  const handleCreateNb = async () => {
    const clean = newNbTitle.trim();
    if (!clean || creatingNb) return;
    setCreatingNb(true);
    try {
      await createNotebookWithStarter(clean, {
        courseCode: newNbCourseCode.trim() || undefined,
        folder: newNbFolder.trim() || undefined,
        coverColor: newNbColor,
      });
      setNewNbTitle('');
      setNewNbCourseCode('');
      setNewNbFolder('');
      setNewNbOpen(false);
    } finally {
      setCreatingNb(false);
    }
  };

  const handleOpenSection = async (nbId: string, secId: string) => {
    const secPages = activePages
      .filter((p) => p.sectionId === secId)
      .sort((a, b) => b.updatedWallMs - a.updatedWallMs);
    if (secPages[0]) {
      onOpenPage(secPages[0].id);
      return;
    }
    const created = await createPage(nbId, secId, 'Page 1');
    onOpenPage(created.id);
  };

  const handleQuickCreateInNotebook = async (nb: NoteNotebook) => {
    const nbSecs = activeSections.filter((s) => s.notebookId === nb.id);
    const targetSec = nbSecs[0];
    if (!targetSec) {
      onOpenNotebook(nb.id);
      return;
    }
    const secPageCount = activePages.filter((p) => p.sectionId === targetSec.id).length;
    const pg = await createPage(nb.id, targetSec.id, `Page ${secPageCount + 1}`);
    onOpenPage(pg.id);
  };

  const syncDotColor =
    syncStatus.state === 'synced'
      ? '#2E8B57'
      : syncStatus.state === 'syncing'
        ? '#D97757'
        : syncStatus.state === 'error'
          ? '#C84B4B'
          : 'var(--sn-subtle)';

  // Wide screens put the recent strip on one row once every card still gets ~240px, and
  // never leave a lone orphan card on a second row:
  // - up to 4 pages: from xl the grid auto-fills ~240px tracks (always ≥4 at xl), so the cards
  //   keep a sensible size instead of ballooning to a quarter of a 2000px desk;
  // - 5 or 6 pages: 3 + 3 below 1600px, then all six in one row (≥240px each from 1600px);
  // - 7 or 8 pages: 4 + 4, then all eight in one row once the desk is 2240px wide.
  const recentGridCols =
    recentPages.length === 5 || recentPages.length === 6
      ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 min-[1600px]:grid-cols-6'
      : recentPages.length > 6
        ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 min-[2300px]:grid-cols-8'
        : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-[repeat(auto-fill,minmax(240px,1fr))]';

  const todayLabel = useMemo(
    () =>
      new Date().toLocaleDateString('en-GB', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }),
    [],
  );
  const greeting = useMemo(() => greetingForHour(new Date().getHours()), []);

  return (
    <div
      data-testid="dashboard-view"
      // overflow-x-clip: the desk lamp's glow and the folios' outer index tabs may poke past a
      // narrow viewport; clip (unlike hidden) adds no scroll container, so nothing else changes.
      className="lg-desk-bg flex min-h-[100dvh] w-full flex-col overflow-x-clip text-[var(--sn-ink)] sn-safe-bottom"
    >
      {/* Stationary Apple Liquid Glass Header Capsule */}
      {/* Top offset follows --sn-float-top (the editor pill's offset), floored at 16px: in the
          standalone iPad app it clears the status bar and its scrim instead of sitting under
          the clock. The safe-area utilities were overridden by the px/pt utilities here. */}
      <header className="relative z-30 mx-auto w-full max-w-[1600px] pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] pt-[max(1rem,var(--sn-float-top))] sm:px-8 lg:px-10 min-[1800px]:max-w-[1880px] min-[2300px]:max-w-[2240px]">
        {/* Below sm (narrow iPad windows such as Slide Over) the pill is two rows: brand and
            orbs, then a full-width search, like an iOS search bar under the title.
            From lg the pill is a 1fr | auto | 1fr grid: the two side columns are always equal,
            so the search segment sits on the true centre line whatever the side groups hold. */}
        <div className="lg-pill flex flex-wrap items-center justify-between gap-2 rounded-[26px] px-3 py-2 sm:flex-nowrap sm:rounded-full sm:px-4 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:gap-3">
          {/* Left: Circular Glass Orb Wordmark + Sync Status Pill */}
          <div className="flex shrink-0 items-center gap-2 pl-0.5 sm:gap-2.5 lg:justify-self-start">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--sn-accent-soft)] text-[var(--sn-accent)] ring-1 ring-[var(--sn-glass-border)]">
              <BookOpen className="h-3.5 w-3.5" />
            </span>
            {/* Under 400px (a 320-375px iPad window) the orbs need the room; the brand orb stays. */}
            <span
              data-testid="slopnotes-wordmark"
              className="sn-wordmark hidden text-xl tracking-tight text-[var(--sn-ink)] min-[400px]:inline"
            >
              SlopNotes
            </span>
            <button
              type="button"
              data-testid="sync-status-pill"
              onClick={onOpenSettings}
              title={
                isAuthenticated
                  ? `Sync status: ${syncStatus.state} — Click to manage sync & Drive backups`
                  : 'Sign in with Google to sync across devices & back up to Drive'
              }
              aria-label={`Sync status: ${syncStatus.state}`}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--sn-surface-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--sn-muted)] transition hover:bg-[var(--sn-surface-soft-hover)] hover:text-[var(--sn-ink)]"
            >
              <span
                className="h-2 w-2 rounded-full transition-colors"
                style={{ backgroundColor: syncDotColor }}
              />
              <span className="hidden capitalize md:inline">
                {!isAuthenticated
                  ? 'Sign in'
                  : syncStatus.state === 'reconnect-needed'
                    ? 'Reconnect'
                    : syncStatus.state}
              </span>
            </button>
          </div>

          {/* Center: search as a soft segment of the glass pill (not an input inset into it).
              Below sm it takes the whole second row; from lg its width is fixed per viewport
              so the grid can centre it exactly. */}
          <button
            type="button"
            data-testid="btn-dashboard-search"
            onClick={() => onOpenCommandPalette()}
            className="group order-last flex w-full min-w-0 items-center justify-between gap-3 rounded-full bg-[var(--sn-surface-soft)] px-4 py-2.5 text-sm text-[var(--sn-muted)] transition-colors duration-200 hover:bg-[var(--sn-surface-soft-hover)] hover:text-[var(--sn-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-accent)] sm:order-none sm:w-auto sm:min-w-[140px] sm:max-w-xl sm:flex-1 lg:w-[clamp(340px,38vw,640px)] lg:min-w-0 lg:max-w-none lg:flex-none lg:justify-self-center"
          >
            <span className="inline-flex min-w-0 items-center gap-2.5">
              <Search className="h-4 w-4 shrink-0 text-[var(--sn-subtle)] transition-colors duration-200 group-hover:text-[var(--sn-muted)]" />
              <span className="truncate">Search notebooks, pages…</span>
            </span>
            {/* From md only: on iPad-portrait widths the label needs the room more than the hint. */}
            <kbd className="hidden shrink-0 rounded-full border border-[var(--sn-glass-border)] bg-[var(--sn-glass-strong)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--sn-muted)] md:inline-block">
              {formatShortcut('K')}
            </kbd>
          </button>

          {/* Right: 4 Circular Liquid Glass Orbs */}
          <div className="relative flex shrink-0 items-center gap-1.5 lg:justify-self-end" ref={utilitiesRef}>
            <button
              type="button"
              data-testid="btn-open-library"
              onClick={() => onOpenLibrary('all')}
              title="Library & Archive"
              aria-label="Library"
              className="lg-orb h-9 w-9 text-[var(--sn-muted)] hover:text-[var(--sn-ink)] sm:h-10 sm:w-10"
            >
              <FolderOpen className="h-4 w-4" />
            </button>

            <button
              type="button"
              data-testid="btn-dashboard-utilities"
              onClick={() => setUtilitiesOpen((o) => !o)}
              title="Import, Backup, Tags & Clipper"
              aria-label="Utilities menu"
              className={`lg-orb h-9 w-9 sm:h-10 sm:w-10 ${
                utilitiesOpen ? 'lg-orb-active' : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
              }`}
            >
              <Ellipsis className="h-4 w-4" />
            </button>

            <NotesThemePicker />

            <button
              type="button"
              data-testid="btn-dashboard-settings"
              onClick={onOpenSettings}
              title="Settings & Shortcuts"
              aria-label="Settings"
              className="lg-orb h-9 w-9 text-[var(--sn-muted)] hover:text-[var(--sn-ink)] sm:h-10 sm:w-10"
            >
              <Settings className="h-4 w-4" />
            </button>

            {utilitiesOpen && (
              <div
                data-testid="dashboard-utilities-popover"
                className="lg-surface-strong absolute right-0 top-12 z-50 w-72 rounded-[30px] p-2.5 text-xs xl:w-80"
              >
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      {
                        id: 'btn-dashboard-import',
                        label: 'Import',
                        hint: 'OneNote, PDF, Office',
                        Icon: Upload,
                        accent: true,
                        run: onOpenImport,
                      },
                      {
                        id: 'btn-dashboard-backup',
                        label: 'Backup',
                        hint: 'Restore or export',
                        Icon: Cloud,
                        accent: false,
                        run: onOpenBackup,
                      },
                      {
                        id: 'btn-dashboard-find-tags',
                        label: 'Find tags',
                        hint: 'Across every page',
                        Icon: Tag,
                        accent: false,
                        run: onOpenFindTags,
                      },
                      {
                        id: 'btn-dashboard-clipper',
                        label: 'Web clipper',
                        hint: 'Save a page as PDF',
                        Icon: Globe,
                        accent: false,
                        run: onOpenClipper,
                      },
                    ] as const
                  ).map(({ id, label, hint, Icon, accent, run }) => (
                    <button
                      key={id}
                      type="button"
                      data-testid={id}
                      onClick={() => {
                        setUtilitiesOpen(false);
                        run();
                      }}
                      className="sn-tool-tile"
                    >
                      <span
                        className={`lg-orb h-9 w-9 ${
                          accent ? 'text-[var(--sn-accent)]' : 'text-[var(--sn-muted)]'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="leading-tight">
                        <span className="block text-[12px] font-semibold text-[var(--sn-ink)]">{label}</span>
                        <span className="block text-[10.5px] text-[var(--sn-subtle)]">{hint}</span>
                      </span>
                    </button>
                  ))}
                </div>
                <div className="my-2 h-px bg-[var(--sn-glass-border)]" />
                <button
                  type="button"
                  data-testid="btn-dashboard-recycle-bin"
                  onClick={() => {
                    setUtilitiesOpen(false);
                    onOpenLibrary('trash');
                  }}
                  className="flex w-full items-center justify-between gap-2.5 rounded-full px-3 py-2 text-left text-[var(--sn-muted)] transition sn-menu-row hover:text-[var(--sn-ink)]"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--sn-surface-soft)]">
                      <Trash2 className="h-3.5 w-3.5" />
                    </span>
                    <span>Recycle Bin</span>
                  </span>
                  {recycleBinCount > 0 && (
                    <span className="sn-tabular rounded-full bg-[var(--sn-accent-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--sn-accent)]">
                      {recycleBinCount}
                    </span>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-8 px-4 py-6 sm:px-8 sm:py-8 lg:px-10 min-[1800px]:max-w-[1880px] min-[2300px]:max-w-[2240px]">
        {/* Editorial Masthead + Pill Primary Actions */}
        <section className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-3">
            <p className="text-sm text-[var(--sn-muted)]">
              <span className="font-semibold text-[var(--sn-ink)]">{greeting}.</span> {todayLabel}
            </p>
            <h1 className="sn-serif relative inline-block pb-2 text-[44px] font-medium leading-none tracking-tight text-[var(--sn-ink)] sm:text-[56px]">
              Notebooks
              <InkUnderline className="absolute -bottom-1 left-[-2%] h-3.5 w-[104%]" />
            </h1>
            <p data-testid="dashboard-summary-line" className="sn-tabular text-xs text-[var(--sn-muted)]">
              {activeNotebooks.length} {activeNotebooks.length === 1 ? 'notebook' : 'notebooks'},{' '}
              {activePages.length} {activePages.length === 1 ? 'page' : 'pages'}
              {openTodos > 0 ? `, ${openTodos} open ${openTodos === 1 ? 'to-do' : 'to-dos'}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              data-testid="btn-new-notebook-open"
              onClick={() => {
                setNewNbColor(pickDistinctNotebookColor(activeNotebooks));
                setNewNbOpen(true);
              }}
              className="lg-pill inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-[var(--sn-ink)] transition hover:bg-[var(--sn-glass-bg-hover)] active:scale-[0.97]"
            >
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--sn-surface-soft)]">
                <Plus className="h-3.5 w-3.5" />
              </span>
              New Notebook
            </button>

            <button
              type="button"
              data-testid="btn-quick-note"
              onClick={onQuickNote}
              className="sn-btn-primary py-2 pl-2.5 pr-4 text-xs"
            >
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--sn-accent)] text-white">
                <Plus className="h-3.5 w-3.5" />
              </span>
              Quick Note
            </button>
          </div>
        </section>

        {/* Empty Studio State OR Asymmetric On-Your-Desk Spotlight + Studio Ledger */}
        {activeNotebooks.length === 0 ? (
          <section
            data-testid="dashboard-empty-studio"
            className="lg-surface flex flex-col items-center justify-center gap-6 rounded-[32px] px-6 py-16 text-center sm:py-24"
          >
            <div className="lg-orb h-14 w-14 text-[var(--sn-accent)]">
              <BookOpen className="h-6 w-6" />
            </div>
            <div className="max-w-md space-y-2">
              <h2 className="sn-serif text-3xl font-medium tracking-tight text-[var(--sn-ink)]">
                Your quiet studio awaits
              </h2>
              <p className="text-sm leading-relaxed text-[var(--sn-muted)]">
                Start with a structured notebook, sketch an instant quick note, or import your OneNote &amp; PDF decks.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                data-testid="btn-empty-create-notebook"
                onClick={() => {
                  setNewNbColor(pickDistinctNotebookColor(activeNotebooks));
                  setNewNbOpen(true);
                }}
                className="sn-btn-primary px-5 py-2.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" /> Create Notebook
              </button>
              <button
                type="button"
                data-testid="btn-empty-quick-note"
                onClick={onQuickNote}
                className="sn-btn-secondary px-5 py-2.5 text-xs"
              >
                <Pencil className="h-3.5 w-3.5 text-[var(--sn-accent)]" /> Quick Note
              </button>
              <button
                type="button"
                data-testid="btn-empty-import"
                onClick={onOpenImport}
                className="sn-btn-secondary px-5 py-2.5 text-xs"
              >
                <Upload className="h-3.5 w-3.5 text-[var(--sn-muted)]" /> Import OneNote / PDF
              </button>
            </div>
          </section>
        ) : (
          spotlightPage && (
            <section className="relative isolate grid grid-cols-1 gap-5 lg:grid-cols-12 min-[1800px]:grid-cols-[minmax(0,1fr)_480px]">
              {/* Desk lamp: light tinted by the notebook that is on the desk */}
              <div
                aria-hidden="true"
                className="sn-desk-lamp"
                style={{ '--sn-lamp': spotlightNb?.coverColor ?? 'var(--sn-accent)' } as CSSProperties}
              />
              {/* Left: the page on the desk */}
              <div className="sn-folio flex rounded-[32px] lg:col-span-7 xl:col-span-8 min-[1800px]:col-span-1">
                <div
                  className="sn-folio-spine my-4 ml-3.5 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: spotlightNb?.coverColor ?? 'var(--sn-accent)' }}
                />
                <div className="grid flex-1 grid-cols-1 sm:grid-cols-12">
                  <div className="p-3 sm:col-span-6">
                    <button
                      type="button"
                      data-testid="dashboard-desk-page"
                      onClick={() => onOpenPage(spotlightPage.id)}
                      aria-label={`Resume ${spotlightPage.title}`}
                      className="sn-mat sn-desk-stack group relative flex h-full w-full items-stretch rounded-[22px] p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-accent)]"
                    >
                      <span aria-hidden="true" className="sn-desk-sheet sn-desk-sheet-2" />
                      <span aria-hidden="true" className="sn-desk-sheet sn-desk-sheet-1" />
                      <span className="sn-desk-top relative block w-full">
                        <PageThumbnail
                          page={spotlightPage}
                          darkMode={isDark}
                          framed={false}
                          showPrintoutBadge={false}
                          className="h-44 w-full rounded-[16px] sm:h-full sm:min-h-[200px]"
                        />
                      </span>
                    </button>
                  </div>

                  <div className="flex flex-col justify-between gap-4 p-5 sm:col-span-6 sm:p-6">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs">
                          <span className="font-semibold text-[var(--sn-accent)]">On your desk</span>
                          {spotlightAway ? (
                            <span data-testid="dashboard-desk-away" className="text-[var(--sn-subtle)]">
                              {' '}
                              read on your {spotlightAway.deviceLabel}{' '}
                              {formatRelativeTime(spotlightAway.at).replace('Just now', 'just now')}
                            </span>
                          ) : (
                            <span className="text-[var(--sn-subtle)]">
                              {' '}
                              edited{' '}
                              {formatRelativeTime(spotlightPage.updatedWallMs).replace('Just now', 'just now')}
                            </span>
                          )}
                        </span>
                        {spotlightPage.printouts.length > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--sn-muted)]">
                            <FileText className="h-2.5 w-2.5 text-[var(--sn-accent)]" />
                            PDF
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 text-xs text-[var(--sn-muted)]">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full shadow-xs"
                          style={{ backgroundColor: spotlightNb?.coverColor ?? 'var(--sn-accent)' }}
                        />
                        <span className="truncate font-medium text-[var(--sn-ink)]">
                          {spotlightNb?.title ?? 'Notebook'}
                        </span>
                        <span className="text-[var(--sn-subtle)]">/</span>
                        <span className="truncate">{spotlightSec?.title ?? 'Section'}</span>
                      </div>

                      <h2 className="sn-serif line-clamp-2 text-2xl font-medium leading-tight text-[var(--sn-ink)] sm:text-[28px]">
                        {spotlightPage.title}
                      </h2>

                      <p className="line-clamp-2 text-xs leading-relaxed text-[var(--sn-muted)]">
                        {getPageExcerpt(spotlightPage)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 pt-2">
                      <button
                        type="button"
                        onClick={() => onOpenPage(spotlightPage.id)}
                        className="sn-btn-primary py-2 pl-4 pr-2.5 text-xs"
                      >
                        Resume Page
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--sn-accent)] text-white">
                          <ArrowUpRight className="h-3 w-3" />
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void createPage(
                            spotlightPage.notebookId,
                            spotlightPage.sectionId,
                            `Page ${activePages.filter((p) => p.sectionId === spotlightPage.sectionId).length + 1}`,
                          ).then((np) => onOpenPage(np.id));
                        }}
                        className="sn-btn-secondary px-4 py-2 text-xs"
                      >
                        <Plus className="h-3.5 w-3.5 text-[var(--sn-muted)]" />
                        New Page
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right: Liquid Glass Studio Ledger (Responsive 2-col on iPad Portrait) */}
              <aside className="sn-folio flex flex-col justify-between rounded-[32px] p-5 sm:p-6 lg:col-span-5 xl:col-span-4 min-[1800px]:col-span-1">
                <div className="space-y-2">
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="sn-serif text-xl font-medium tracking-tight text-[var(--sn-ink)]">
                      Your fortnight
                    </h2>
                    <span className="sn-tabular rounded-full bg-[var(--sn-accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--sn-accent)]">
                      {sevenDayTotal} {sevenDayTotal === 1 ? 'edit' : 'edits'} this week
                    </span>
                  </div>

                  {/* 14 days of writing, drawn as one ink trail */}
                  <InkTrail days={activityBars} />
                </div>

                {upcomingExam && (
                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--sn-glass-border)] pt-3 text-xs">
                    <span className="inline-flex min-w-0 items-center gap-2 text-[var(--sn-muted)]">
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]">
                        <CalendarClock className="h-3 w-3" />
                      </span>
                      <span className="truncate font-medium text-[var(--sn-ink)]">
                        {upcomingExam.examName}
                      </span>
                    </span>
                    <span className="sn-tabular shrink-0 rounded-full bg-[var(--sn-accent-soft)] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--sn-accent)]">
                      {upcomingExam.daysLeft === 0 ? 'Today' : `${upcomingExam.daysLeft}d`}
                    </span>
                  </div>
                )}

                <div className="mt-4 grid grid-cols-1 gap-x-4 border-t border-[var(--sn-glass-border)] pt-2 text-xs sm:grid-cols-2 lg:grid-cols-1">
                  <button
                    type="button"
                    data-testid="btn-open-todos"
                    onClick={() => (onOpenTodos ?? onOpenFindTags)()}
                    className="flex w-full items-center justify-between rounded-full px-2 py-2 text-left text-[var(--sn-muted)] transition sn-menu-row hover:text-[var(--sn-ink)]"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]">
                        <CheckSquare className="h-3.5 w-3.5" />
                      </span>
                      <span>Open To-dos</span>
                    </span>
                    <span className="sn-tabular rounded-full bg-[var(--sn-surface-soft)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--sn-ink)]">
                      {openTodos}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenImport}
                    className="flex w-full items-center justify-between rounded-full px-2 py-2 text-left text-[var(--sn-muted)] transition sn-menu-row hover:text-[var(--sn-ink)]"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--sn-surface-soft)] text-[var(--sn-muted)]">
                        <Upload className="h-3.5 w-3.5" />
                      </span>
                      <span>Import OneNote / PDF</span>
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-[var(--sn-subtle)]" />
                  </button>
                  <button
                    type="button"
                    onClick={onOpenClipper}
                    className="flex w-full items-center justify-between rounded-full px-2 py-2 text-left text-[var(--sn-muted)] transition sn-menu-row hover:text-[var(--sn-ink)]"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--sn-surface-soft)] text-[var(--sn-muted)]">
                        <Globe className="h-3.5 w-3.5" />
                      </span>
                      <span>Web Clipper</span>
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-[var(--sn-subtle)]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenLibrary('all')}
                    className="flex w-full items-center justify-between rounded-full px-2 py-2 text-left text-[var(--sn-muted)] transition sn-menu-row hover:text-[var(--sn-ink)]"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--sn-surface-soft)] text-[var(--sn-muted)]">
                        <FolderOpen className="h-3.5 w-3.5" />
                      </span>
                      <span>Browse Full Library</span>
                    </span>
                    <span className="sn-tabular rounded-full bg-[var(--sn-surface-soft)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--sn-subtle)]">
                      {activePages.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    data-testid="btn-ledger-recycle-bin"
                    onClick={() => onOpenLibrary('trash')}
                    className="flex w-full items-center justify-between rounded-full px-2 py-2 text-left text-[var(--sn-muted)] transition sn-menu-row hover:text-[var(--sn-ink)]"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--sn-surface-soft)] text-[var(--sn-muted)]">
                        <Trash2 className="h-3.5 w-3.5" />
                      </span>
                      <span>Recycle Bin</span>
                    </span>
                    <span className="sn-tabular rounded-full bg-[var(--sn-surface-soft)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--sn-subtle)]">
                      {recycleBinCount}
                    </span>
                  </button>
                </div>
              </aside>
            </section>
          )
        )}

        {/* Notebooks Shelf (Liquid Glass Bound Folios) */}
        {activeNotebooks.length > 0 && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Horizontally Scrollable Circular-Pill Filter Bar */}
              <div
                ref={filterRowRef}
                className="sn-liquid-group relative flex max-w-full items-center gap-2 overflow-x-auto pb-1 sn-scrollbar-thin"
              >
                <LiquidIndicator containerRef={filterRowRef} activeKey={folderFilter} />
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'favourites', label: 'Favourites' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={folderFilter === item.id}
                    data-seg-active={folderFilter === item.id ? 'true' : undefined}
                    onClick={() => setFolderFilter(item.id)}
                    className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-medium transition ${
                      folderFilter === item.id
                        ? 'lg-pill font-semibold'
                        : 'lg-pill text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
                {folders.map((f) => (
                  <button
                    key={f}
                    type="button"
                    role="tab"
                    aria-selected={folderFilter === f}
                    data-seg-active={folderFilter === f ? 'true' : undefined}
                    onClick={() => setFolderFilter(f)}
                    className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-medium transition ${
                      folderFilter === f
                        ? 'lg-pill font-semibold'
                        : 'lg-pill text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>

              {/* Capsule Sort & Circular View Mode Switcher */}
              <div className="flex items-center gap-2">
                <select
                  aria-label="Sort notebooks"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'recent' | 'name' | 'pages')}
                  className="lg-pill px-3.5 py-1.5 text-xs font-medium text-[var(--sn-ink)] outline-none"
                >
                  <option value="recent">Sort: Recent</option>
                  <option value="name">Sort: Name</option>
                  <option value="pages">Sort: Most Pages</option>
                </select>

                <div ref={viewToggleRef} className="sn-liquid-group lg-pill relative inline-flex items-center gap-0.5 p-1">
                  <LiquidIndicator containerRef={viewToggleRef} activeKey={viewMode} />
                  <button
                    type="button"
                    data-seg-active={viewMode === 'grid' ? 'true' : undefined}
                    onClick={() => setViewMode('grid')}
                    aria-label="Grid view"
                    title="Grid view"
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition ${
                      viewMode === 'grid'
                        ? 'lg-orb-active'
                        : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                    }`}
                  >
                    <Grid className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    data-seg-active={viewMode === 'list' ? 'true' : undefined}
                    onClick={() => setViewMode('list')}
                    aria-label="Index list view"
                    title="Index list view"
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition ${
                      viewMode === 'list'
                        ? 'lg-orb-active'
                        : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                    }`}
                  >
                    <List className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {filteredNotebooks.length === 0 ? (
              <div className="lg-surface flex flex-col items-center justify-center gap-3 rounded-[32px] px-6 py-14 text-center">
                <div className="lg-orb h-12 w-12 text-[var(--sn-accent)]">
                  <BookOpen className="h-5 w-5" />
                </div>
                <p className="sn-serif text-lg text-[var(--sn-ink)]">No notebooks in this view</p>
                <button
                  type="button"
                  onClick={() => {
                    setFolderFilter('all');
                    setNewNbOpen(true);
                  }}
                  className="sn-btn-primary px-5 py-2 text-xs"
                >
                  Create a Notebook
                </button>
              </div>
            ) : viewMode === 'list' ? (
              /* Liquid Glass Index List */
              <div className="lg-surface divide-y divide-[var(--sn-glass-border)] rounded-[30px] px-2 py-1">
                {visibleNotebooks.map((nb) => {
                  const nbSections = sectionsByNotebookId.get(nb.id) ?? [];
                  const nbPages = [...(pagesByNotebookId.get(nb.id) ?? [])].sort(
                    (a, b) => b.updatedWallMs - a.updatedWallMs,
                  );
                  const latestPage = nbPages[0];
                  return (
                    <div
                      key={nb.id}
                      data-testid={`notebook-card-${nb.id}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => onOpenNotebook(nb.id)}
                      onKeyDown={(e) => {
                        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          onOpenNotebook(nb.id);
                        }
                      }}
                      className="group flex cursor-pointer items-center justify-between gap-4 rounded-[22px] px-3.5 py-3 transition hover:bg-[var(--sn-surface-soft)]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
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
                        <span className="sn-serif truncate text-lg font-medium text-[var(--sn-ink)]">
                          {nb.title}
                        </span>
                        {nb.folder && (
                          <span className="hidden rounded-full bg-[var(--sn-surface-soft)] px-2.5 py-0.5 text-[10px] text-[var(--sn-muted)] sm:inline-block">
                            {nb.folder}
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-3 text-xs text-[var(--sn-muted)]">
                        <span className="hidden max-w-[180px] truncate text-[var(--sn-subtle)] md:inline">
                          {latestPage ? `Latest: ${latestPage.title}` : 'Empty notebook'}
                        </span>
                        <span className="sn-tabular font-mono text-[11px]">
                          {nbSections.length}s · {nbPages.length}p
                        </span>
                        <span className="hidden font-mono text-[11px] text-[var(--sn-subtle)] sm:inline">
                          {latestPage ? formatRelativeTime(latestPage.updatedWallMs) : ''}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void updateNotebook({ ...nb, isFavourite: !nb.isFavourite });
                          }}
                          aria-label="Toggle favourite"
                          className={`lg-orb h-8 w-8 ${
                            nb.isFavourite ? 'text-amber-500' : 'text-[var(--sn-subtle)]'
                          }`}
                        >
                          <Star className={`h-3.5 w-3.5 ${nb.isFavourite ? 'fill-amber-400' : ''}`} />
                        </button>
                        <span className="lg-orb h-8 w-8 text-[var(--sn-muted)] transition group-hover:bg-[var(--sn-active-bg)] group-hover:text-[var(--sn-active-ink)]">
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              /* Concentric Liquid Glass Bound Folio Grid */
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 min-[2300px]:grid-cols-6">
                {visibleNotebooks.map((nb) => {
                  const nbSections = sectionsByNotebookId.get(nb.id) ?? [];
                  const nbPages = [...(pagesByNotebookId.get(nb.id) ?? [])].sort((a, b) => {
                      const ta = Math.max(a.updatedWallMs, lastViewedMap[a.id] ?? 0);
                      const tb = Math.max(b.updatedWallMs, lastViewedMap[b.id] ?? 0);
                      return tb - ta;
                    });
                  const rememberedId = getNotebookLastPageId(nb.id);
                  const latestPage =
                    (rememberedId ? nbPages.find((p) => p.id === rememberedId) : undefined) ??
                    nbPages[0];
                  const isRenaming = renamingNbId === nb.id;
                  const badge = formatNotebookBadge(nb);

                  return (
                    <div
                      key={nb.id}
                      data-testid={`notebook-card-${nb.id}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => !isRenaming && onOpenNotebook(nb.id)}
                      onKeyDown={(e) => {
                        if (
                          !isRenaming &&
                          e.target === e.currentTarget &&
                          (e.key === 'Enter' || e.key === ' ')
                        ) {
                          e.preventDefault();
                          onOpenNotebook(nb.id);
                        }
                      }}
                      className="sn-folio group relative flex cursor-pointer rounded-[32px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-accent)]"
                    >
                      {/* Curved Inset Jewel Spine */}
                      <div
                        className="sn-folio-spine my-4 ml-3 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: nb.coverColor }}
                      />

                      {/* Index tabs: one per section, on the outer edge */}
                      {nbSections.length > 0 && (
                        <div className="sn-index-tabs" aria-label={`${nb.title} sections`}>
                          {nbSections.slice(0, 6).map((sec, i) => (
                            <button
                              key={sec.id}
                              type="button"
                              data-testid={`notebook-index-tab-${sec.id}`}
                              title={`Open ${sec.title}`}
                              aria-label={`Open section ${sec.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleOpenSection(nb.id, sec.id);
                              }}
                              className="sn-index-tab"
                              style={
                                {
                                  '--sn-tab': sec.color || nb.coverColor,
                                  '--sn-i': i,
                                } as CSSProperties
                              }
                            >
                              <span className="sn-index-tab-label">{sec.title}</span>
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="flex min-w-0 flex-1 flex-col p-4 pl-3">
                        {/* Top Header: Glossy Jewel Course Badge + Circular Action Orbs */}
                        <div className="relative mb-3 flex items-center justify-between gap-2">
                          <div className="relative flex min-w-0 items-center gap-2" data-color-popover>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setColorPickerNbId((cur) => (cur === nb.id ? null : nb.id));
                              }}
                              title="Change notebook colour"
                              aria-label="Change notebook colour"
                              className="sn-jewel inline-flex h-7 min-w-[32px] items-center justify-center px-2.5 font-mono text-[10px] font-semibold tracking-wider text-white transition hover:scale-105"
                              style={{ backgroundColor: nb.coverColor }}
                            >
                              {badge}
                            </button>

                            {nb.folder && (
                              <span className="truncate rounded-full bg-[var(--sn-surface-soft)] px-2.5 py-0.5 text-[10px] font-medium text-[var(--sn-muted)]">
                                {nb.folder}
                              </span>
                            )}

                            {colorPickerNbId === nb.id && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="lg-surface-strong absolute left-0 top-9 z-40 flex w-44 flex-wrap gap-1.5 rounded-[24px] p-2.5 shadow-xl"
                              >
                                {NOTEBOOK_COLOR_PALETTE.map((sw) => (
                                  <button
                                    key={sw.hex}
                                    type="button"
                                    title={sw.label}
                                    aria-label={`Set colour ${sw.label}`}
                                    onClick={() => {
                                      void updateNotebook({ ...nb, coverColor: sw.hex });
                                      setColorPickerNbId(null);
                                    }}
                                    className={`h-5 w-5 rounded-full border transition ${
                                      nb.coverColor.toLowerCase() === sw.hex.toLowerCase()
                                        ? 'scale-110 border-[var(--sn-ink)]'
                                        : 'border-white/50 hover:scale-110'
                                    }`}
                                    style={{ backgroundColor: sw.hex }}
                                  />
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setRenamingNbId(nb.id);
                                setRenameDraft(nb.title);
                              }}
                              aria-label="Rename notebook"
                              title="Rename notebook"
                              className="lg-orb sn-touch-visible h-8 w-8 text-[var(--sn-muted)] opacity-60 transition group-hover:opacity-100 group-focus-within:opacity-100 hover:text-[var(--sn-ink)]"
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
                              className={`lg-orb sn-touch-visible h-8 w-8 ${
                                nb.isFavourite
                                  ? 'opacity-100 text-amber-500'
                                  : 'text-[var(--sn-muted)] opacity-60 group-hover:opacity-100 group-focus-within:opacity-100 hover:text-amber-500'
                              }`}
                            >
                              <Star className={`h-3.5 w-3.5 ${nb.isFavourite ? 'fill-amber-400' : ''}`} />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void deleteNotebook(nb.id);
                              }}
                              aria-label="Archive notebook"
                              title="Move notebook to Trash"
                              className="lg-orb sn-touch-visible h-8 w-8 text-[var(--sn-subtle)] opacity-60 transition group-hover:opacity-100 group-focus-within:opacity-100 hover:text-rose-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Concentric Stacked Paper Preview Stage */}
                        <div className="sn-mat relative rounded-[22px] p-2.5 pt-3">
                          {/* Page edges: one more sheet each time the page count doubles */}
                          {Array.from({ length: pageEdgeCount(nbPages.length) }).map((_, i, all) => (
                            <div
                              key={i}
                              aria-hidden="true"
                              className="sn-page-edge"
                              style={
                                {
                                  marginLeft: `${12 + (all.length - 1 - i) * 5}px`,
                                  marginRight: `${12 + (all.length - 1 - i) * 5}px`,
                                  opacity: 0.55 + (i / Math.max(1, all.length)) * 0.4,
                                  '--sn-i': all.length - i,
                                } as CSSProperties
                              }
                            />
                          ))}
                          <PageThumbnail
                            page={latestPage}
                            darkMode={isDark}
                            showPrintoutBadge={false}
                            className="h-32 w-full rounded-[16px]"
                          />
                        </div>

                        {/* Title & Metadata */}
                        <div className="mt-3.5 min-w-0 flex-1 px-0.5">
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
                                    setRenamingNbId(null);
                                  } else if (e.key === 'Escape') {
                                    setRenamingNbId(null);
                                  }
                                }}
                                autoFocus
                                className="lg-input w-full rounded-full px-3 py-1 text-sm"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  void renameNotebook(nb.id, renameDraft);
                                  setRenamingNbId(null);
                                }}
                                aria-label="Save notebook name"
                                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--sn-accent)] text-white"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="sn-serif truncate text-xl font-medium leading-snug text-[var(--sn-ink)]">
                              {nb.title}
                            </div>
                          )}

                          <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-[var(--sn-muted)]">
                            <span className="sn-tabular">
                              {nbSections.length} {nbSections.length === 1 ? 'section' : 'sections'} ·{' '}
                              {nbPages.length} {nbPages.length === 1 ? 'page' : 'pages'}
                            </span>
                            {latestPage && (
                              <span className="shrink-0 font-mono text-[10px] text-[var(--sn-subtle)]">
                                {formatRelativeTime(latestPage.updatedWallMs)}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Direct Section Jump Pills */}
                        <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--sn-glass-border)] pt-2.5">
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            {nbSections.slice(0, 3).map((sec) => (
                              <button
                                key={sec.id}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleOpenSection(nb.id, sec.id);
                                }}
                                title={`Open ${sec.title}`}
                                className="inline-flex min-h-[28px] max-w-[110px] items-center gap-1.5 truncate rounded-full border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] pl-2 pr-2.5 text-[10px] font-medium text-[var(--sn-muted)] transition hover:border-[var(--sn-glass-border-strong)] hover:text-[var(--sn-ink)]"
                              >
                                <span
                                  aria-hidden="true"
                                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                                  style={{ backgroundColor: sec.color || nb.coverColor }}
                                />
                                <span className="truncate">{sec.title}</span>
                              </button>
                            ))}
                            {nbSections.length > 3 && (
                              <span className="px-1 font-mono text-[10px] text-[var(--sn-subtle)]">
                                +{nbSections.length - 3}
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleQuickCreateInNotebook(nb);
                            }}
                            title="New page in this notebook"
                            className="inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-full bg-[var(--sn-accent-soft)] px-2.5 font-mono text-[10px] font-semibold text-[var(--sn-accent)] transition hover:opacity-85"
                          >
                            <Plus className="h-3 w-3" />
                            Page
                          </button>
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

        {/* Recent Pages Liquid Glass Gallery */}
        {recentPages.length > 0 && (
          <section className="space-y-4 pt-1">
            <div className="flex items-center justify-between">
              <h2 className="sn-serif text-2xl font-medium tracking-tight text-[var(--sn-ink)]">
                Recently opened
              </h2>
              <button
                type="button"
                onClick={() => onOpenLibrary('all')}
                className="sn-btn-ghost px-3 py-1 text-xs font-medium"
              >
                All Notebooks <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className={`grid gap-4 ${recentGridCols}`}>
              {recentPages.map((pg) => {
                const nb = activeNotebooks.find((n) => n.id === pg.notebookId);
                const sec = activeSections.find((s) => s.id === pg.sectionId);
                return (
                  <div
                    key={pg.id}
                    data-testid={`recent-page-card-${pg.id}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenPage(pg.id)}
                    onKeyDown={(e) => {
                      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        onOpenPage(pg.id);
                      }
                    }}
                    className="sn-folio group relative flex cursor-pointer flex-col rounded-[28px] p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-accent)]"
                  >
                    <div className="sn-mat relative rounded-[20px] p-2">
                      <PageThumbnail
                        page={pg}
                        darkMode={isDark}
                        framed={false}
                        showPrintoutBadge={false}
                        className="h-28 w-full rounded-[14px]"
                      />
                      <button
                        type="button"
                        data-testid={`recent-delete-page-${pg.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void deletePage(pg.id);
                        }}
                        aria-label="Move page to Recycle Bin"
                        title="Move page to Recycle Bin"
                        className="lg-orb sn-touch-visible absolute right-3.5 top-3.5 z-10 h-7 w-7 text-[var(--sn-muted)] opacity-60 transition group-hover:opacity-100 group-focus-within:opacity-100 hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-1 flex-col justify-between gap-2 px-1.5 pt-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="line-clamp-1 text-sm font-semibold text-[var(--sn-ink)]">
                          {pg.title}
                        </div>
                        {pg.printouts.length > 0 ? (
                          <span className="shrink-0 rounded-full bg-[var(--sn-accent-soft)] px-2 py-0.5 font-mono text-[9px] font-semibold text-[var(--sn-accent)]">
                            PDF
                          </span>
                        ) : pg.strokes.length > 0 ? (
                          <span className="sn-tabular shrink-0 rounded-full bg-[var(--sn-surface-soft)] px-2 py-0.5 font-mono text-[9px] text-[var(--sn-subtle)]">
                            {pg.strokes.length}s
                          </span>
                        ) : null}
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--sn-muted)]">
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: nb?.coverColor ?? 'var(--sn-accent)' }}
                          />
                          <span className="truncate">
                            {nb?.title ?? 'Notebook'}
                            {sec ? ` · ${sec.title}` : ''}
                          </span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-[var(--sn-subtle)]">
                          {formatRelativeTime(pg.updatedWallMs)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </main>

      {/* New Notebook Liquid Glass Sheet Modal */}
      {newNbOpen && (
        <div
          data-modal-backdrop="true"
          onClick={() => setNewNbOpen(false)}
          className="sn-sheet-host fixed inset-0 z-50 flex items-center justify-center bg-[var(--sn-backdrop)] p-4 backdrop-blur-md"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="sn-sheet lg-surface-strong w-full max-w-md rounded-[32px] p-6 text-[var(--sn-ink)]"
          >
            <div className="flex items-center justify-between pb-4">
              <h2 className="sn-serif text-2xl font-medium">New Notebook</h2>
              <button
                type="button"
                onClick={() => setNewNbOpen(false)}
                aria-label="Close"
                className="lg-orb h-9 w-9 text-[var(--sn-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Live Liquid Glass Bound Folio Preview */}
            <div className="lg-surface mb-5 flex rounded-[24px] p-1">
              <div
                className="sn-folio-spine my-2.5 ml-2.5 w-2 shrink-0 rounded-full transition-colors"
                style={{ backgroundColor: newNbColor }}
              />
              <div className="flex min-w-0 flex-1 items-center justify-between gap-3 px-3.5 py-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className="sn-jewel px-2.5 py-0.5 font-mono text-[10px] font-semibold text-white transition-colors"
                      style={{ backgroundColor: newNbColor }}
                    >
                      {formatNotebookBadge({
                        title: newNbTitle || 'Notebook',
                        courseCode: newNbCourseCode || undefined,
                      })}
                    </span>
                    {newNbFolder.trim() && (
                      <span className="truncate rounded-full bg-[var(--sn-surface-soft)] px-2.5 py-0.5 text-[10px] text-[var(--sn-muted)]">
                        {newNbFolder.trim()}
                      </span>
                    )}
                  </div>
                  <div className="sn-serif mt-1 truncate text-lg font-medium text-[var(--sn-ink)]">
                    {newNbTitle.trim() || 'Untitled Notebook'}
                  </div>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-[var(--sn-subtle)]">
                  1 sec · 1 page
                </span>
              </div>
            </div>

            <div className="space-y-4 text-xs">
              <div className="space-y-1.5">
                <label className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                  Title
                </label>
                <input
                  value={newNbTitle}
                  onChange={(e) => setNewNbTitle(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void handleCreateNb()}
                  placeholder="e.g. Architecture Studio, Thermodynamics..."
                  autoFocus
                  className="lg-input w-full rounded-full px-4 py-2.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                    Code (optional)
                  </label>
                  <input
                    value={newNbCourseCode}
                    onChange={(e) => setNewNbCourseCode(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && void handleCreateNb()}
                    placeholder="e.g. AC113"
                    maxLength={8}
                    className="lg-input w-full rounded-full px-3.5 py-2 font-mono text-sm uppercase"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                    Folder (optional)
                  </label>
                  <input
                    value={newNbFolder}
                    onChange={(e) => setNewNbFolder(e.target.value)}
                    list="dashboard-folder-options"
                    placeholder="e.g. University"
                    className="lg-input w-full rounded-full px-3.5 py-2 text-sm"
                  />
                  <datalist id="dashboard-folder-options">
                    {folders.map((f) => (
                      <option key={f} value={f} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="space-y-2">
                <span className="block font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                  Cover Jewel
                </span>
                <div className="flex flex-wrap items-center gap-2.5">
                  {NOTEBOOK_COLOR_PALETTE.map((sw) => (
                    <button
                      key={sw.hex}
                      type="button"
                      onClick={() => setNewNbColor(sw.hex)}
                      title={sw.label}
                      aria-label={sw.label}
                      className={`h-8 w-8 rounded-full border-2 transition ${
                        newNbColor === sw.hex
                          ? 'scale-110 border-[var(--sn-ink)] ring-2 ring-[var(--sn-accent)]/40'
                          : 'border-white/50 opacity-85 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: sw.hex }}
                    />
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setNewNbOpen(false)}
                  className="lg-pill px-4 py-2 text-xs font-medium text-[var(--sn-muted)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={creatingNb || !newNbTitle.trim()}
                  onClick={() => void handleCreateNb()}
                  className="sn-btn-primary px-5 py-2 text-xs disabled:opacity-45"
                >
                  {creatingNb ? 'Creating...' : 'Create Notebook'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
