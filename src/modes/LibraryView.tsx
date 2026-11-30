import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookOpen,
  Brain,
  Check,
  ChevronDown,
  ClipboardCheck,
  Edit3,
  ExternalLink,
  FileUp,
  FolderOpen,
  Grid2X2,
  Layers,
  MoreHorizontal,
  Plus,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { AppData, Deck, Folder, SRSCard, StudyMode } from '../types';
import { useStore } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import { getDeckCounts, getFolderCounts, type CountsBreakdown } from '../lib/counts';
import { getCourseColor } from '../lib/courseColors';
import { isFeatureEnabled } from '../lib/features/featureSettings';
import { EditCardModal } from '../components/EditCardModal';
import { CombineDecksModal } from '../components/CombineDecksModal';
import { DuplicateCleanupModal } from '../components/DuplicateCleanupModal';
import { RecycleBinModal } from '../components/RecycleBinModal';
import { loadRecycleBin } from '../lib/backup/recycleBin';
import { findDuplicateDeckGroups, isTemporarySetForDedupe, safeDeduplicateDecks } from '../lib/deckDeduplication';
import { calculateFolderExamMetrics, loadFolderExamConfig } from '../lib/examCountdown';
import { ExamCountdownModal } from '../components/ExamCountdownModal';
import { Modal } from '../components/Modal';
import { cx } from '../lib/util';
import { readSetting, writeSetting } from '../lib/repo';
import { AnimatedMenuIcon } from '../components/AnimatedMenuIcon';
import { DECK_ORDER_CHANGED_EVENT, resolveEffectiveDeckOrder, sortDecksWithCustomOrder } from '../lib/deckOrder';

export interface LibraryViewProps {
  data: AppData;
  /** Optional course to highlight/expand when arriving from elsewhere. */
  activeFolderId?: string | null;
  onOpen: (deckId: string, mode: StudyMode, cardId?: string) => void;
  /** Kept for compatibility: selecting a course filter. The library now expands courses inline. */
  onSelectFolder?: (folderId: string | null) => void;
  /** Opens the full course page (Home course view). */
  onOpenCourse?: (folderId: string) => void;
  onNewFolder?: () => void;
  onImport: () => void;
  onSettings: (deckId: string) => void;
  onOpenStudyOptions?: (deck: Deck) => void;
  onOpenWeakSpots?: () => void;
  onCombineSets?: (folderId?: string | null) => void;
  onStartExamSpeedrun?: (folderId: string) => void;
}

type SetFilter = 'all' | 'due' | 'new';

const EXPANDED_KEY = 'slopcards.library.expandedCourses';
const UNFILED_ID = '__unfiled__';

interface SetRowData {
  deck: Deck;
  counts: CountsBreakdown;
}

interface CourseGroup {
  id: string;
  folder: Folder | null;
  name: string;
  description?: string;
  accent: string;
  sets: SetRowData[];
  allSetsCount: number;
  totalCards: number;
  totalDue: number;
  newCount: number;
  masteryPct: number;
  examDays: number | null;
}

/* -------------------------------------------------------------------------------------------- */
/* Small building blocks                                                                         */
/* -------------------------------------------------------------------------------------------- */

function ProgressRing({
  pct,
  size,
  stroke,
  color,
  children,
  className,
}: {
  pct: number;
  size: number;
  stroke: number;
  color: string;
  children?: ReactNode;
  className?: string;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <span
      className={cx('relative inline-flex shrink-0 items-center justify-center rounded-full', className)}
      style={{ width: size, height: size }}
    >
      <svg viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="color-mix(in srgb, var(--text-primary) 12%, transparent)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - clamped / 100)}
          style={{ transition: 'stroke-dashoffset 500ms cubic-bezier(0.22,1,0.36,1)' }}
        />
      </svg>
      <span className="relative inline-flex items-center justify-center">{children}</span>
    </span>
  );
}

const glassCircle =
  'menu-item-interactive inline-flex shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)]/80 text-[var(--text-secondary)] backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]';

/** Lifts a course colour towards white so rings and tints glow on dark surfaces. */
function bright(accent: string, amount = 38): string {
  return `color-mix(in srgb, ${accent}, white ${amount}%)`;
}

function initialsFor(name: string): string {
  const compact = name.replace(/[^A-Za-z0-9 ]/g, ' ').trim();
  if (!compact) return '?';
  const code = compact.match(/^[A-Za-z]{2,4}\d{2,4}/);
  if (code) return code[0].replace(/\d+/, (d) => d.slice(0, 3)).slice(0, 5).toUpperCase();
  const words = compact.split(/\s+/);
  return (words.length > 1 ? words[0][0] + words[1][0] : compact.slice(0, 2)).toUpperCase();
}

/* -------------------------------------------------------------------------------------------- */
/* Set action sheet: every study mode as a circle                                                */
/* -------------------------------------------------------------------------------------------- */

interface SheetAction {
  key: string;
  label: string;
  icon: ReactNode;
  tone: string;
  onSelect: () => void;
}

function SetActionSheet({
  deck,
  subtitle,
  actions,
  onClose,
}: {
  deck: Deck;
  subtitle: string;
  actions: SheetAction[];
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return createPortal(
    <motion.div
      data-modal
      data-testid="library-set-sheet"
      className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center p-0 sm:p-6"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
    >
      <div className="absolute inset-0 bg-black/55 backdrop-blur-sm" onClick={onClose} />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={`${deck.name} actions`}
        className="relative w-full sm:max-w-md rounded-t-[28px] sm:rounded-[28px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)]/95 backdrop-blur-2xl shadow-[0_-12px_48px_rgba(0,0,0,0.35)] px-5 pt-3 sm:pt-5"
        style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 1.25rem)' }}
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 30, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 36 }}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--border-strong)] sm:hidden" />
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-serif text-lg font-semibold leading-snug text-[var(--text-primary)] break-words">
              {deck.name}
            </h3>
            <p className="mt-0.5 text-[11px] font-mono text-[var(--text-tertiary)]">{subtitle}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className={cx(glassCircle, 'h-9 w-9')}>
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-5 grid grid-cols-4 gap-x-2 gap-y-4">
          {actions.map((a) => (
            <button
              key={a.key}
              type="button"
              data-testid={`library-sheet-${a.key}`}
              onClick={() => {
                onClose();
                a.onSelect();
              }}
              className="group flex flex-col items-center gap-1.5 cursor-pointer outline-none"
            >
              <span
                className={cx(
                  'inline-flex h-14 w-14 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_6px_18px_rgba(0,0,0,0.18)] transition group-hover:scale-105 group-active:scale-95 group-focus-visible:ring-2 group-focus-visible:ring-[var(--accent)]',
                  a.tone,
                )}
              >
                {a.icon}
              </span>
              <span className="text-[11px] font-medium text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] text-center leading-tight">
                {a.label}
              </span>
            </button>
          ))}
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}

/* -------------------------------------------------------------------------------------------- */
/* Library                                                                                       */
/* -------------------------------------------------------------------------------------------- */

export function LibraryView({
  data,
  activeFolderId,
  onOpen,
  onOpenCourse,
  onSelectFolder,
  onNewFolder,
  onImport,
  onSettings,
  onOpenStudyOptions,
  onOpenWeakSpots,
  onCombineSets,
  onStartExamSpeedrun,
}: LibraryViewProps) {
  const store = useStore();
  const toast = useToast();
  const now = Date.now();
  const folders = data.folders ?? [];
  const allDecks = data.decks;

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SetFilter>('all');
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheetDeckId, setSheetDeckId] = useState<string | null>(null);
  const [combineModalOpen, setCombineModalOpen] = useState(false);
  const [duplicateCleanupOpen, setDuplicateCleanupOpen] = useState(false);
  const [recycleBinOpen, setRecycleBinOpen] = useState(false);
  const [dedupeConfirmOpen, setDedupeConfirmOpen] = useState(false);
  const [isDeduplicating, setIsDeduplicating] = useState(false);
  const [examModalFolder, setExamModalFolder] = useState<Folder | null>(null);
  const [examNonce, setExamNonce] = useState(0);
  const [orderNonce, setOrderNonce] = useState(0);
  const [editingCard, setEditingCard] = useState<{ card: SRSCard; deckId: string; deckName: string } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  const [expanded, setExpanded] = useState<Record<string, boolean> | null>(() => {
    try {
      const raw = readSetting(EXPANDED_KEY);
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : null;
    } catch {
      return null;
    }
  });

  const trashedCount = useMemo(() => loadRecycleBin().length, [data, recycleBinOpen]);
  const duplicateGroups = useMemo(() => findDuplicateDeckGroups(allDecks, folders), [allDecks, folders]);
  const dedupePreview = useMemo(
    () =>
      duplicateGroups.map((group) => {
        const sorted = [...group.decks].sort((a, b) => {
          if (b.cards.length !== a.cards.length) return b.cards.length - a.cards.length;
          return (a.createdAt ?? 0) - (b.createdAt ?? 0);
        });
        return { group, primary: sorted[0], duplicatesToDelete: sorted.slice(1) };
      }),
    [duplicateGroups],
  );

  useEffect(() => {
    const onOrder = () => setOrderNonce((n) => n + 1);
    window.addEventListener(DECK_ORDER_CHANGED_EVENT, onOrder);
    return () => window.removeEventListener(DECK_ORDER_CHANGED_EVENT, onOrder);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const q = query.trim().toLowerCase();

  /* ---------- Build course groups ---------- */
  const groups: CourseGroup[] = useMemo(() => {
    void orderNonce;
    void examNonce;
    const matchesQuery = (d: Deck) =>
      !q || d.name.toLowerCase().includes(q) || (d.description ?? '').toLowerCase().includes(q);
    const matchesFilter = (c: CountsBreakdown) =>
      filter === 'all' ? true : filter === 'due' ? c.totalDue > 0 : c.newTotal > 0;

    const build = (folder: Folder | null, decks: Deck[]): CourseGroup => {
      const ordered = folder
        ? sortDecksWithCustomOrder(decks, resolveEffectiveDeckOrder(folder), (a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
        : [...decks].sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
      const rows = ordered.map((deck) => ({
        deck,
        counts: getDeckCounts(deck, { folder: folder ?? undefined, allDecksInFolder: decks, now }),
      }));
      const folderCounts = folder ? getFolderCounts(folder, decks, now) : null;
      const totalCards = rows.reduce((s, r) => s + r.counts.total, 0);
      const learned = rows.reduce((s, r) => s + r.counts.learned, 0);
      let examDays: number | null = null;
      if (folder && isFeatureEnabled('examMode')) {
        const cfg = loadFolderExamConfig(folder.id, folder);
        if (cfg) {
          const m = calculateFolderExamMetrics(cfg, decks);
          if (!m.isPast) examDays = m.daysRemaining;
        }
      }
      return {
        id: folder?.id ?? UNFILED_ID,
        folder,
        name: folder?.name ?? 'Sets without a course',
        description: folder?.description,
        accent: folder ? getCourseColor(folder.color).accent : '#78716c',
        sets: rows.filter((r) => matchesQuery(r.deck) && matchesFilter(r.counts)),
        allSetsCount: rows.length,
        totalCards,
        totalDue: folderCounts ? folderCounts.totalDue : rows.reduce((s, r) => s + r.counts.totalDue, 0),
        newCount: rows.reduce((s, r) => s + r.counts.newTotal, 0),
        masteryPct: folderCounts ? folderCounts.masteryPct : totalCards > 0 ? Math.round((learned / totalCards) * 100) : 0,
        examDays,
      };
    };

    const out = folders.map((f) => build(f, allDecks.filter((d) => d.folderId === f.id)));
    const knownFolderIds = new Set(folders.map((f) => f.id));
    const unfiled = allDecks.filter((d) => !d.folderId || !knownFolderIds.has(d.folderId));
    if (unfiled.length > 0) out.push(build(null, unfiled));
    return out;
  }, [folders, allDecks, now, q, filter, orderNonce, examNonce]);

  const visibleGroups = groups.filter((g) => g.sets.length > 0 || (!q && filter === 'all' && g.folder));
  const dueGroups = groups.filter((g) => g.folder && g.totalDue > 0).sort((a, b) => b.totalDue - a.totalDue);

  const totals = useMemo(() => {
    let cards = 0;
    let due = 0;
    for (const g of groups) {
      cards += g.totalCards;
      due += g.totalDue;
    }
    return { courses: folders.length, sets: allDecks.length, cards, due };
  }, [groups, folders.length, allDecks.length]);

  const filterCounts = useMemo(() => {
    let due = 0;
    let fresh = 0;
    for (const d of allDecks) {
      const c = getDeckCounts(d, { now });
      if (c.totalDue > 0) due++;
      if (c.newTotal > 0) fresh++;
    }
    return { all: allDecks.length, due, new: fresh };
  }, [allDecks, now]);

  const isExpanded = (g: CourseGroup): boolean => {
    if (q || filter !== 'all') return true;
    if (activeFolderId && g.id === activeFolderId) return true;
    if (expanded && g.id in expanded) return Boolean(expanded[g.id]);
    // Sensible default: open courses that have something due, or everything when the library is small
    return groups.length <= 2 || g.totalDue > 0;
  };

  const toggleCourse = (g: CourseGroup) => {
    const next = { ...(expanded ?? {}), [g.id]: !isExpanded(g) };
    setExpanded(next);
    writeSetting(EXPANDED_KEY, JSON.stringify(next));
  };

  useEffect(() => {
    if (!activeFolderId) return;
    const el = sectionRefs.current[activeFolderId];
    el?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, [activeFolderId]);

  /* ---------- Deep card search ---------- */
  const matchingCards = useMemo(() => {
    if (q.length < 2) return [];
    const results: Array<{ card: SRSCard; deck: Deck; folder?: Folder }> = [];
    for (const deck of allDecks) {
      const folder = folders.find((f) => f.id === deck.folderId);
      for (const card of deck.cards) {
        if (
          card.front.toLowerCase().includes(q) ||
          card.back.toLowerCase().includes(q) ||
          card.tags?.some((t) => t.toLowerCase().includes(q))
        ) {
          results.push({ card, deck, folder });
        }
      }
    }
    return results;
  }, [allDecks, folders, q]);

  /* ---------- Actions ---------- */
  const study = (deck: Deck) => {
    if (onOpenStudyOptions) onOpenStudyOptions(deck);
    else onOpen(deck.id, 'review');
  };

  const sheetDeck = sheetDeckId ? allDecks.find((d) => d.id === sheetDeckId) ?? null : null;
  const sheetCounts = sheetDeck ? getDeckCounts(sheetDeck, { now }) : null;
  const sheetActions: SheetAction[] = sheetDeck
    ? [
        { key: 'study', label: 'Study', icon: <Brain className="h-5 w-5" />, tone: 'text-[var(--accent)]', onSelect: () => study(sheetDeck) },
        { key: 'learn', label: 'Learn', icon: <Sparkles className="h-5 w-5" />, tone: 'text-indigo-400', onSelect: () => onOpen(sheetDeck.id, 'learn') },
        { key: 'test', label: 'Test', icon: <ClipboardCheck className="h-5 w-5" />, tone: 'text-emerald-400', onSelect: () => onOpen(sheetDeck.id, 'test') },
        { key: 'flashcards', label: 'Flashcards', icon: <BookOpen className="h-5 w-5" />, tone: 'text-sky-400', onSelect: () => onOpen(sheetDeck.id, 'flashcards') },
        { key: 'match', label: 'Match', icon: <Layers className="h-5 w-5" />, tone: 'text-amber-400', onSelect: () => onOpen(sheetDeck.id, 'match') },
        { key: 'blocks', label: 'Blocks', icon: <Grid2X2 className="h-5 w-5" />, tone: 'text-fuchsia-400', onSelect: () => onOpen(sheetDeck.id, 'blocks') },
        { key: 'edit', label: 'Edit cards', icon: <Edit3 className="h-5 w-5" />, tone: 'text-[var(--text-primary)]', onSelect: () => onOpen(sheetDeck.id, 'browse') },
        { key: 'settings', label: 'Settings', icon: <Settings2 className="h-5 w-5" />, tone: 'text-[var(--text-secondary)]', onSelect: () => onSettings(sheetDeck.id) },
      ]
    : [];

  const handleConfirmDeduplicate = async () => {
    setIsDeduplicating(true);
    try {
      const res = await safeDeduplicateDecks();
      setDedupeConfirmOpen(false);
      if (res.success && res.summary.decksRemoved > 0) {
        toast.push(`Removed ${res.summary.decksRemoved} duplicate sets. Snapshot saved.`, { kind: 'success' });
      } else {
        toast.push('No duplicate sets found to merge', { kind: 'info' });
      }
    } catch {
      toast.push('Failed to deduplicate sets', { kind: 'error' });
    } finally {
      setIsDeduplicating(false);
    }
  };

  const menuItems: Array<{ key: string; label: string; icon: ReactNode; onSelect: () => void; hidden?: boolean; badge?: number }> = [
    { key: 'new-course', label: 'New course', icon: <Plus className="h-4 w-4" />, onSelect: () => onNewFolder?.(), hidden: !onNewFolder },
    { key: 'import', label: 'Import CSV', icon: <FileUp className="h-4 w-4" />, onSelect: onImport },
    {
      key: 'combine',
      label: 'Combine sets',
      icon: <Layers className="h-4 w-4" />,
      onSelect: () => (onCombineSets ? onCombineSets(null) : setCombineModalOpen(true)),
    },
    { key: 'clean', label: 'Clean duplicate cards', icon: <AnimatedMenuIcon type="dedupe" className="h-4 w-4" />, onSelect: () => setDuplicateCleanupOpen(true) },
    { key: 'trash', label: 'Trash', icon: <AnimatedMenuIcon type="trash" className="h-4 w-4" />, onSelect: () => setRecycleBinOpen(true), badge: trashedCount },
  ];

  const weakSpotsOn = isFeatureEnabled('weakSpots') && Boolean(onOpenWeakSpots);

  /* ---------- Render ---------- */
  return (
    <div data-testid="library-view" className="relative isolate mx-auto w-full max-w-[1440px] space-y-5 pb-6">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -left-24 -right-24 -z-10 h-80"
        style={{
          background:
            'radial-gradient(520px 220px at 12% 20%, color-mix(in srgb, var(--accent) 14%, transparent), transparent 70%), radial-gradient(420px 200px at 85% 0%, color-mix(in srgb, var(--state-review) 10%, transparent), transparent 70%)',
        }}
      />
      {/* Header */}
      <header className="!mt-0 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="text-[10px] font-mono uppercase tracking-[0.18em] text-[var(--text-tertiary)]">Library</span>
          <h1 className="font-serif text-[28px] sm:text-[34px] font-semibold leading-tight tracking-tight text-[var(--text-primary)]">
            Your courses
          </h1>
        </div>

        <div className="flex items-center gap-2 pt-3">
          {weakSpotsOn && (
            <button
              type="button"
              data-testid="library-weak-spots-mobile-btn"
              onClick={onOpenWeakSpots}
              title="Weak spots"
              className={cx(glassCircle, 'fire-button-lightup h-10 w-10 text-orange-400')}
            >
              <AnimatedMenuIcon type="flame" className="h-4 w-4" />
              <span className="sr-only">Weak spots</span>
            </button>
          )}
          <button
            type="button"
            data-testid="library-import-btn"
            onClick={onImport}
            title="Import CSV"
            aria-label="Import CSV"
            className={cx(glassCircle, 'h-10 w-10')}
          >
            <FileUp className="h-4 w-4" />
          </button>
          <div ref={menuRef} className="relative">
            <button
              type="button"
              data-testid="library-more-btn"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="More library actions"
              aria-expanded={menuOpen}
              className={cx(glassCircle, 'h-10 w-10', menuOpen && 'text-[var(--text-primary)] border-[var(--border-strong)]')}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
            <AnimatePresence>
              {menuOpen && (
                <motion.div
                  role="menu"
                  initial={{ opacity: 0, y: -4, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.98 }}
                  transition={{ duration: 0.12 }}
                  className="absolute right-0 top-full z-40 mt-2 w-56 origin-top-right rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)]/95 p-1.5 shadow-[0_18px_48px_rgba(0,0,0,0.35)] backdrop-blur-2xl"
                >
                  {menuItems
                    .filter((m) => !m.hidden)
                    .map((m) => (
                      <button
                        key={m.key}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          m.onSelect();
                        }}
                        className="flex w-full items-center gap-3 rounded-2xl px-2 py-1.5 text-left text-sm text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] cursor-pointer"
                      >
                        <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--surface-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                          {m.icon}
                        </span>
                        <span className="flex-1">{m.label}</span>
                        {m.badge ? (
                          <span className="rounded-full bg-[var(--surface-subtle)] px-1.5 text-[10px] font-mono text-[var(--text-tertiary)]">
                            {m.badge}
                          </span>
                        ) : null}
                      </button>
                    ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </header>
      <p data-testid="library-summary" className="-mt-3 text-[11px] font-mono text-[var(--text-tertiary)]">
        {totals.courses} {totals.courses === 1 ? 'course' : 'courses'} · {totals.sets} {totals.sets === 1 ? 'set' : 'sets'} · {totals.cards} cards
        {totals.due > 0 ? (
          <span className="text-emerald-500"> · {totals.due} due</span>
        ) : (
          <span className="text-emerald-500"> · caught up</span>
        )}
      </p>

      {/* Search + filter */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
        <label className="relative flex-1 min-w-0">
          <Search className="pointer-events-none absolute left-4 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]" />
          <input
            type="text"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search sets and cards"
            aria-label="Search sets and cards"
            data-testid="library-search"
            style={{ background: 'color-mix(in srgb, var(--surface-card) 75%, transparent)' }}
            className="h-11 w-full appearance-none rounded-full border border-[var(--border-subtle)] pl-10 pr-10 text-base sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] backdrop-blur-xl outline-none focus:border-[var(--accent)]/60 transition"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </label>
        <div
          role="tablist"
          aria-label="Filter sets"
          className="inline-flex shrink-0 self-start sm:self-auto items-center gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)]/70 p-1 backdrop-blur-xl"
        >
          {(['all', 'due', 'new'] as SetFilter[]).map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={filter === f}
              data-testid={`library-filter-${f}`}
              onClick={() => setFilter(f)}
              className={cx(
                'inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition cursor-pointer',
                filter === f
                  ? 'bg-[var(--text-primary)] text-[var(--surface-base)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              {f === 'all' ? 'All' : f === 'due' ? 'Due' : 'New'}
              <span className="font-mono text-[10px] opacity-70">{filterCounts[f]}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Duplicate sets notice */}
      {duplicateGroups.length > 0 && !q && (
        <div
          data-testid="library-duplicates-banner"
          className="flex items-center justify-between gap-3 rounded-full border border-amber-500/30 bg-amber-500/10 py-1.5 pl-4 pr-1.5 text-xs"
        >
          <span className="min-w-0 truncate text-amber-600 dark:text-amber-300">
            {duplicateGroups.reduce((s, g) => s + g.decks.length, 0)} sets look duplicated
          </span>
          <button
            type="button"
            onClick={() => setDedupeConfirmOpen(true)}
            className="shrink-0 rounded-full bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-black hover:bg-amber-400 transition cursor-pointer"
          >
            Review
          </button>
        </div>
      )}

      {/* Up next: courses with cards due, as circles */}
      {!q && filter === 'all' && dueGroups.length > 0 && (
        <section aria-label="Courses with cards due" className="-mx-4 px-4 sm:mx-0 sm:px-0">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase tracking-[0.18em] text-[var(--text-tertiary)]">Due today</span>
          </div>
          <div className="flex gap-4 overflow-x-auto no-scrollbar pb-1" style={{ WebkitOverflowScrolling: 'touch' }}>
            {dueGroups.map((g) => (
              <button
                key={g.id}
                type="button"
                data-testid={`library-due-bubble-${g.id}`}
                onClick={() => onOpen(`folder:${g.id}`, 'review')}
                title={`Study ${g.name} (${g.totalDue} due)`}
                className="group flex w-[76px] shrink-0 flex-col items-center gap-1.5 cursor-pointer outline-none"
              >
                <ProgressRing pct={g.masteryPct} size={68} stroke={4} color={bright(g.accent)} className="transition group-hover:scale-105 group-active:scale-95">
                  <span
                    className="inline-flex h-[54px] w-[54px] flex-col items-center justify-center rounded-full border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
                    style={{
                      background: `radial-gradient(circle at 50% 30%, color-mix(in srgb, ${g.accent} 38%, var(--surface-card)), var(--surface-card) 75%)`,
                      boxShadow: `0 0 22px color-mix(in srgb, ${g.accent} 35%, transparent)`,
                    }}
                  >
                    <span className="font-mono text-base font-bold leading-none tabular-nums text-[var(--text-primary)]">{g.totalDue}</span>
                    <span className="mt-0.5 text-[8px] font-mono uppercase tracking-wider text-[var(--text-tertiary)]">due</span>
                  </span>
                </ProgressRing>
                <span className="w-full truncate text-center text-[11px] font-medium text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]">
                  {g.name}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Course shelves */}
      <div className="space-y-3">
        {visibleGroups.length === 0 && (
          <div className="rounded-3xl border border-dashed border-[var(--border-subtle)] px-6 py-12 text-center">
            <p className="text-sm text-[var(--text-secondary)]">
              {q ? `No sets match "${query.trim()}"` : filter === 'due' ? 'Nothing due. Nice work.' : filter === 'new' ? 'No unseen cards left.' : 'No sets yet.'}
            </p>
            {!q && filter === 'all' && (
              <button
                type="button"
                onClick={onImport}
                className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-foreground)] cursor-pointer"
              >
                <FileUp className="h-4 w-4" /> Import a CSV
              </button>
            )}
          </div>
        )}

        {visibleGroups.map((g) => {
          const open = isExpanded(g);
          return (
            <section
              key={g.id}
              ref={(el) => {
                sectionRefs.current[g.id] = el;
              }}
              data-testid={`library-course-${g.id}`}
              className={cx(
                'relative overflow-hidden rounded-[26px] border backdrop-blur-xl transition-colors shadow-[0_12px_40px_rgba(0,0,0,0.25)]',
                activeFolderId === g.id ? 'border-[var(--accent)]/45' : 'border-[var(--border-subtle)]',
              )}
              style={{
                background: `linear-gradient(180deg, color-mix(in srgb, ${g.accent} 16%, var(--surface-card)) 0%, var(--surface-card) 160px)`,
                ...(activeFolderId === g.id ? {} : { borderColor: `color-mix(in srgb, ${bright(g.accent)} 30%, var(--border-subtle))` }),
              }}
            >
              <span
                aria-hidden
                className="pointer-events-none absolute inset-x-6 top-0 h-px"
                style={{ background: `linear-gradient(90deg, transparent, ${bright(g.accent, 45)}, transparent)`, opacity: 0.7 }}
              />
              {/* Course header */}
              <div className="flex items-center gap-3 p-3 sm:p-4">
                <button
                  type="button"
                  onClick={() => toggleCourse(g)}
                  aria-expanded={open}
                  data-testid={`library-course-toggle-${g.id}`}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer outline-none rounded-2xl focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <ProgressRing pct={g.masteryPct} size={48} stroke={3.5} color={bright(g.accent)}>
                    <span
                      className="font-mono text-[10px] font-bold tracking-tight"
                      style={{ color: bright(g.accent, 45) }}
                    >
                      {g.folder ? initialsFor(g.name) : <Layers className="h-4 w-4" />}
                    </span>
                  </ProgressRing>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="line-clamp-2 break-words font-serif text-lg font-semibold leading-tight text-[var(--text-primary)]">{g.name}</span>
                      {g.examDays !== null && (
                        <span className="shrink-0 rounded-full border border-rose-500/30 bg-rose-500/10 px-1.5 py-px text-[10px] font-mono text-rose-500">
                          exam {g.examDays}d
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] font-mono text-[var(--text-secondary)]">
                      {g.allSetsCount} {g.allSetsCount === 1 ? 'set' : 'sets'} · {g.totalCards} cards
                      <span className="hidden sm:inline"> · {g.masteryPct}% mastered</span>
                    </span>
                  </span>
                  <ChevronDown
                    className={cx('h-4 w-4 shrink-0 text-[var(--text-tertiary)] transition-transform duration-200', !open && '-rotate-90')}
                  />
                </button>

                {g.folder && g.totalDue > 0 && (
                  <button
                    type="button"
                    data-testid={`library-course-study-${g.id}`}
                    onClick={() => onOpen(`folder:${g.id}`, 'review')}
                    title={`Study all due in ${g.name}`}
                    className="menu-item-interactive inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] pl-2 pr-3.5 text-xs font-bold text-[var(--accent-foreground)] shadow-sm transition hover:opacity-90 active:scale-95 cursor-pointer"
                  >
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-white/20">
                      <Brain className="h-3.5 w-3.5" />
                    </span>
                    {g.totalDue}
                  </button>
                )}
              </div>

              <AnimatePresence initial={false}>
                {open && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  >
                    {/* Course quick actions (circles) */}
                    {g.folder && (
                      <div className="grid grid-cols-5 gap-1 px-2 pb-3 sm:flex sm:gap-3 sm:px-4">
                        {[
                          onOpenCourse
                            ? { key: 'open', label: 'Open', icon: <FolderOpen className="h-4 w-4" />, tone: 'text-[var(--text-primary)]', run: () => onOpenCourse(g.id) }
                            : null,
                          { key: 'learn', label: 'Learn', icon: <Sparkles className="h-4 w-4" />, tone: 'text-indigo-400', run: () => onOpen(`folder:${g.id}`, 'learn') },
                          { key: 'test', label: 'Test', icon: <ClipboardCheck className="h-4 w-4" />, tone: 'text-emerald-400', run: () => onOpen(`folder:${g.id}`, 'test') },
                          isFeatureEnabled('examMode')
                            ? { key: 'exam', label: 'Exam', icon: <AnimatedMenuIcon type="calendar" className="h-4 w-4" />, tone: 'text-rose-400', run: () => setExamModalFolder(g.folder) }
                            : null,
                          {
                            key: 'combine',
                            label: 'Combine',
                            icon: <Layers className="h-4 w-4" />,
                            tone: 'text-[var(--text-secondary)]',
                            run: () => (onCombineSets ? onCombineSets(g.id) : setCombineModalOpen(true)),
                          },
                        ]
                          .filter((a): a is { key: string; label: string; icon: JSX.Element; tone: string; run: () => void } => Boolean(a))
                          .map((a) => (
                            <button
                              key={a.key}
                              type="button"
                              data-testid={a.key === 'exam' ? `library-exam-btn-${g.id}` : `library-course-${a.key}-${g.id}`}
                              onClick={a.run}
                              className="group flex flex-col items-center gap-1 cursor-pointer outline-none"
                            >
                              <span
                                className={cx(
                                  glassCircle,
                                  'h-10 w-10 group-hover:scale-105 group-focus-visible:ring-2 group-focus-visible:ring-[var(--accent)]',
                                  a.tone,
                                )}
                              >
                                {a.icon}
                              </span>
                              <span className="text-[10px] font-medium text-[var(--text-tertiary)] group-hover:text-[var(--text-primary)]">
                                {a.label}
                              </span>
                            </button>
                          ))}
                      </div>
                    )}

                    {g.sets.length === 0 ? (
                      <div className="border-t border-[var(--border-subtle)] px-4 py-5 text-center text-xs text-[var(--text-tertiary)]">
                        No sets in this course yet.{' '}
                        <button type="button" onClick={onImport} className="text-[var(--accent)] hover:underline cursor-pointer">
                          Import one
                        </button>
                      </div>
                    ) : (
                      <ul className="border-t border-[var(--border-subtle)] sm:grid sm:grid-cols-2 2xl:grid-cols-3 sm:gap-px sm:bg-[var(--border-subtle)]">
                        {g.sets.map(({ deck, counts }) => {
                          const mastery = counts.total > 0 ? Math.round((counts.learned / counts.total) * 100) : 0;
                          return (
                            <li
                              key={deck.id}
                              data-testid={`library-set-${deck.id}`}
                              className="group relative flex items-center gap-3 border-b border-[var(--border-subtle)] last:border-b-0 sm:border-b-0 px-3 py-2.5 sm:px-4 transition-colors [background:color-mix(in_srgb,var(--surface-card),white_4%)] hover:[background:color-mix(in_srgb,var(--surface-card),white_9%)]"
                            >
                              <button
                                type="button"
                                onClick={() => study(deck)}
                                className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer outline-none rounded-xl focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                                aria-label={`Study ${deck.name}`}
                              >
                                <ProgressRing pct={mastery} size={40} stroke={3} color={bright(g.accent)}>
                                  {counts.totalDue > 0 ? (
                                    <span className="font-mono text-[11px] font-bold tabular-nums text-[var(--text-primary)]">
                                      {counts.totalDue > 99 ? '99+' : counts.totalDue}
                                    </span>
                                  ) : counts.total > 0 ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                                  ) : (
                                    <span className="text-[10px] font-mono text-[var(--text-tertiary)]">0</span>
                                  )}
                                </ProgressRing>
                                <span className="min-w-0 flex-1">
                                  <span className="block text-sm font-semibold leading-snug text-[var(--text-primary)] line-clamp-2 break-words">
                                    {deck.name}
                                  </span>
                                  <span className="mt-0.5 block text-[11px] font-mono text-[var(--text-secondary)]">
                                    {counts.total} cards
                                    {counts.newTotal > 0 && <span className="text-sky-500"> · {counts.newTotal} new</span>}
                                    {counts.reviewDueTotal + counts.learning > 0 && (
                                      <span className="text-emerald-500"> · {counts.reviewDueTotal + counts.learning} due</span>
                                    )}
                                  </span>
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => study(deck)}
                                aria-label={`Start studying ${deck.name}`}
                                title="Study"
                                className="menu-item-interactive hidden sm:inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-foreground)] shadow-sm opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition cursor-pointer"
                              >
                                <Brain className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                data-testid={`library-set-more-${deck.id}`}
                                onClick={() => setSheetDeckId(deck.id)}
                                aria-label={`More ways to study ${deck.name}`}
                                className={cx(glassCircle, 'h-9 w-9')}
                              >
                                <SlidersHorizontal className="h-4 w-4" />
                              </button>
                            </li>
                          );
                        })}
                        {/* Fillers so the last row of the 2- or 3-column grid stays a clean surface */}
                        {[0, 1].map((i) => {
                          const f2 = g.sets.length % 2;
                          const f3 = (3 - (g.sets.length % 3)) % 3;
                          if (i >= Math.max(f2, f3)) return null;
                          return (
                            <li
                              key={`filler-${i}`}
                              aria-hidden
                              className={cx('hidden [background:color-mix(in_srgb,var(--surface-card),white_4%)]', i < f2 ? 'sm:block' : 'sm:hidden', i < f3 ? '2xl:block' : '2xl:hidden')}
                            />
                          );
                        })}
                      </ul>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </section>
          );
        })}
      </div>

      {/* Card matches from search */}
      {matchingCards.length > 0 && (
        <section data-testid="library-card-matches" className="space-y-2.5 pt-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-[10px] font-mono uppercase tracking-[0.18em] text-[var(--text-tertiary)]">
              Matching cards ({matchingCards.length})
            </span>
            {matchingCards.length > 40 && (
              <span className="text-[10px] font-mono text-[var(--text-tertiary)]">showing 40</span>
            )}
          </div>
          <ul className="overflow-hidden rounded-[22px] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] bg-[var(--surface-card)]/70">
            {matchingCards.slice(0, 40).map(({ card, deck, folder }) => (
              <li key={`${deck.id}-${card.id}`} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-[10px] font-mono text-[var(--text-tertiary)] truncate">
                    {folder ? `${folder.name} · ` : ''}
                    {deck.name}
                  </p>
                  <p className="text-sm font-medium leading-snug text-[var(--text-primary)] line-clamp-2">{card.front}</p>
                  <p className="text-xs leading-snug text-[var(--text-secondary)] line-clamp-2">{card.back}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditingCard({ card, deckId: deck.id, deckName: deck.name })}
                    aria-label="Edit card"
                    title="Edit card"
                    className={cx(glassCircle, 'h-9 w-9')}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpen(deck.id, 'browse', card.id)}
                    aria-label="Open in set"
                    title="Open in set"
                    className={cx(glassCircle, 'h-9 w-9')}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Overlays */}
      <AnimatePresence>
        {sheetDeck && sheetCounts && (
          <SetActionSheet
            key={sheetDeck.id}
            deck={sheetDeck}
            subtitle={`${sheetCounts.total} cards · ${sheetCounts.totalDue} due · ${sheetCounts.newTotal} new`}
            actions={sheetActions}
            onClose={() => setSheetDeckId(null)}
          />
        )}
      </AnimatePresence>

      {editingCard && (
        <EditCardModal
          open={!!editingCard}
          card={editingCard.card}
          deckName={editingCard.deckName}
          onClose={() => setEditingCard(null)}
          onSave={(patch) => {
            store.updateCard(editingCard.deckId, editingCard.card.id, patch);
            setEditingCard(null);
            toast.push('Card saved', { kind: 'success' });
          }}
          onDelete={() => {
            store.deleteCards(editingCard.deckId, [editingCard.card.id]);
            setEditingCard(null);
            toast.push('Card deleted', { kind: 'info' });
          }}
          onOpenEditor={() => {
            const { deckId, card } = editingCard;
            setEditingCard(null);
            onOpen(deckId, 'browse', card.id);
          }}
        />
      )}

      <CombineDecksModal
        open={combineModalOpen}
        onClose={() => setCombineModalOpen(false)}
        initialFolderId={activeFolderId ?? null}
        onCreated={(newDeckId) => {
          setCombineModalOpen(false);
          onOpen(newDeckId, 'browse');
        }}
      />

      {examModalFolder && (
        <ExamCountdownModal
          open={Boolean(examModalFolder)}
          folder={examModalFolder}
          decks={allDecks}
          initialConfig={loadFolderExamConfig(examModalFolder.id, examModalFolder)}
          onClose={() => setExamModalFolder(null)}
          onSaved={() => setExamNonce((n) => n + 1)}
          onLaunchSpeedrun={onStartExamSpeedrun}
        />
      )}

      <RecycleBinModal open={recycleBinOpen} onClose={() => setRecycleBinOpen(false)} />

      <DuplicateCleanupModal
        open={duplicateCleanupOpen}
        onClose={() => setDuplicateCleanupOpen(false)}
        decks={allDecks.filter((d) => !isTemporarySetForDedupe(d))}
        scopeTitle="All sets"
        allowCrossDeck
      />

      <Modal
        open={dedupeConfirmOpen}
        onClose={() => !isDeduplicating && setDedupeConfirmOpen(false)}
        size="lg"
        icon={<AnimatedMenuIcon type="dedupe" className="h-5 w-5 text-amber-400" />}
        title="Verify Duplicate Study Sets"
        subtitle="Review which sets are duplicates before merging and deleting"
        footer={
          <div className="flex w-full items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setDedupeConfirmOpen(false)}
              disabled={isDeduplicating}
              className="menu-item-interactive rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="dedupe-verify-confirm-btn"
              onClick={handleConfirmDeduplicate}
              disabled={isDeduplicating || dedupePreview.length === 0}
              className="menu-item-interactive rounded-full bg-amber-500 hover:bg-amber-400 px-4 py-2 text-xs font-bold text-black shadow-sm transition cursor-pointer disabled:opacity-50"
            >
              {isDeduplicating ? 'Merging...' : 'Verify & Merge Duplicates'}
            </button>
          </div>
        }
      >
        <div className="space-y-4" data-testid="deduplicate-confirm-modal">
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Merging keeps the primary set with all unique cards and the most SRS progress, saves an automatic backup snapshot, and deletes the listed duplicate sets.
          </p>
          <div className="space-y-3">
            {dedupePreview.map(({ group, primary, duplicatesToDelete }) => (
              <div key={group.id} className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    {group.folderName ? `${group.folderName} · ` : ''}
                    {group.canonicalName}
                  </span>
                  <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 text-[10px] font-mono font-semibold text-amber-600 dark:text-amber-300">
                    {group.uniqueCardCount} unique cards after merge
                  </span>
                </div>
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5">
                    <span className="font-semibold text-emerald-600 dark:text-emerald-300 min-w-0 break-words">Keep: {primary.name}</span>
                    <span className="font-mono text-[11px] tabular-nums shrink-0 text-emerald-600/80 dark:text-emerald-200/80">{primary.cards.length} cards</span>
                  </div>
                  {duplicatesToDelete.map((dup) => (
                    <div key={dup.id} className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-1.5">
                      <span className="font-semibold text-rose-600 dark:text-rose-300 min-w-0 break-words">Delete: {dup.name}</span>
                      <span className="font-mono text-[11px] tabular-nums shrink-0 text-rose-600/80 dark:text-rose-200/80">{dup.cards.length} cards</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </Modal>

      {/* Hidden compatibility hook: lets callers clear a course filter */}
      {onSelectFolder && activeFolderId ? (
        <button type="button" className="sr-only" onClick={() => onSelectFolder(null)}>
          Show all courses
        </button>
      ) : null}
    </div>
  );
}
