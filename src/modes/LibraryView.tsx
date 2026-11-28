import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookOpen,
  Brain,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Edit3,
  ExternalLink,
  FileUp,
  GraduationCap,
  Grid2X2,
  GripVertical,
  Layers,
  LayoutGrid,
  MoreHorizontal,
  Plus,
  Search,
  Settings2,
  Sparkles,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import type { AppData, Deck, Folder, SRSCard, StudyMode } from '../types';
import { useStore } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import { getDeckCounts, getFolderCounts } from '../lib/counts';
import { getCourseColor } from '../lib/courseColors';
import { isFeatureEnabled } from '../lib/features/featureSettings';
import { EditCardModal } from '../components/EditCardModal';
import { CombineDecksModal } from '../components/CombineDecksModal';
import { DuplicateCleanupModal } from '../components/DuplicateCleanupModal';
import { RecycleBinModal } from '../components/RecycleBinModal';
import { loadRecycleBin } from '../lib/backup/recycleBin';
import { findDuplicateDeckGroups, isTemporarySetForDedupe, safeDeduplicateDecks } from '../lib/deckDeduplication';
import {
  loadFolderExamConfig,
  calculateFolderExamMetrics,
} from '../lib/examCountdown';
import { ExamCountdownModal } from '../components/ExamCountdownModal';
import { Modal } from '../components/Modal';
import { cx } from '../lib/util';
import { useScrollAffordance } from '../lib/useScrollAffordance';
import { AnimatedMenuIcon, AnimatedFolderIcon, AnimatedCountBadge } from '../components/AnimatedMenuIcon';
import { useWidgetDragReorder } from '../hooks/useWidgetDragReorder';
import {
  DECK_ORDER_CHANGED_EVENT,
  getDeckOrderScopeKey,
  resolveEffectiveDeckOrder,
  saveDeckOrder,
  sortDecksWithCustomOrder,
} from '../lib/deckOrder';

export interface LibraryViewProps {
  data: AppData;
  activeFolderId?: string | null;
  onOpen: (deckId: string, mode: StudyMode, cardId?: string) => void;
  onSelectFolder?: (folderId: string | null) => void;
  onNewFolder?: () => void;
  onImport: () => void;
  onSettings: (deckId: string) => void;
  onOpenStudyOptions?: (deck: Deck) => void;
  onOpenWeakSpots?: () => void;
  onCombineSets?: (folderId?: string | null) => void;
  onStartExamSpeedrun?: (folderId: string) => void;
}

export function LibraryView({
  data,
  activeFolderId,
  onOpen,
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

  // Search, Filter, Sort, View Mode & Drag State
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'due' | 'new' | 'mastered'>('all');
  const [sortBy, setSortBy] = useState<'custom' | 'oldest' | 'newest' | 'due' | 'mastery' | 'cards' | 'name'>('custom');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);
  const [deckOrderNonce, setDeckOrderNonce] = useState(0);
  const [combineModalOpen, setCombineModalOpen] = useState(false);
  const [duplicateCleanupOpen, setDuplicateCleanupOpen] = useState(false);
  const [recycleBinOpen, setRecycleBinOpen] = useState(false);
  const [activeMenuDeckId, setActiveMenuDeckId] = useState<string | null>(null);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [collapsedCourses, setCollapsedCourses] = useState<Record<string, boolean>>({});
  const mobileToolsRef = useRef<HTMLDivElement>(null);
  const trashedCount = useMemo(() => loadRecycleBin().length, [data, recycleBinOpen]);
  const {
    containerRef: mobilePillsRef,
    canScrollRight: mobilePillsCanScrollRight,
  } = useScrollAffordance<HTMLDivElement>(activeFolderId);
  const {
    containerRef: tableScrollRef,
    canScrollLeft: tableCanScrollLeft,
    canScrollRight: tableCanScrollRight,
  } = useScrollAffordance<HTMLDivElement>(viewMode);

  useEffect(() => {
    setActiveMenuDeckId(null);
    setMobileToolsOpen(false);
  }, [activeFolderId]);

  useEffect(() => {
    if (!mobileToolsOpen) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (mobileToolsRef.current && !mobileToolsRef.current.contains(e.target as Node)) {
        setMobileToolsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileToolsOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileToolsOpen]);

  useEffect(() => {
    const handleClose = () => setActiveMenuDeckId(null);
    const handleOrderChange = () => setDeckOrderNonce((n) => n + 1);
    window.addEventListener('popstate', handleClose);
    window.addEventListener(DECK_ORDER_CHANGED_EVENT, handleOrderChange);
    return () => {
      window.removeEventListener('popstate', handleClose);
      window.removeEventListener(DECK_ORDER_CHANGED_EVENT, handleOrderChange);
    };
  }, []);

  // Edit Card Modal state for deep card search results
  const [editingCard, setEditingCard] = useState<{
    card: SRSCard;
    deckId: string;
    deckName: string;
  } | null>(null);

  // Deck deduplication state
  const [isDeduplicating, setIsDeduplicating] = useState(false);
  const [dedupeConfirmOpen, setDedupeConfirmOpen] = useState(false);
  const duplicateGroups = useMemo(() => findDuplicateDeckGroups(allDecks, folders), [allDecks, folders]);

  const dedupePreview = useMemo(() => {
    return duplicateGroups.map((group) => {
      const sorted = [...group.decks].sort((a, b) => {
        if (b.cards.length !== a.cards.length) return b.cards.length - a.cards.length;
        return (a.createdAt ?? 0) - (b.createdAt ?? 0);
      });
      return {
        group,
        primary: sorted[0],
        duplicatesToDelete: sorted.slice(1),
      };
    });
  }, [duplicateGroups]);

  const handleConfirmDeduplicate = async () => {
    setIsDeduplicating(true);
    try {
      const res = await safeDeduplicateDecks();
      setDedupeConfirmOpen(false);
      if (res.success && res.summary.decksRemoved > 0) {
        toast.push(
          `Deduplicated sets: removed ${res.summary.decksRemoved} duplicate sets. Snapshot saved.`,
          { kind: 'success' },
        );
      } else {
        toast.push('No duplicate sets found to merge', { kind: 'info' });
      }
    } catch {
      toast.push('Failed to deduplicate sets', { kind: 'error' });
    } finally {
      setIsDeduplicating(false);
    }
  };

  const activeFolder = useMemo(() => {
    return activeFolderId ? folders.find((f) => f.id === activeFolderId) : null;
  }, [folders, activeFolderId]);

  const scopedDecks = useMemo(
    () => (activeFolderId ? allDecks.filter((d) => d.folderId === activeFolderId) : allDecks),
    [allDecks, activeFolderId],
  );
  const scopeTitle = activeFolder ? activeFolder.name : 'All Decks';

  const [examModalFolder, setExamModalFolder] = useState<Folder | null>(null);
  const [examNonce, setExamNonce] = useState(0);

  const selectedFolderExamConfig = useMemo(() => {
    if (!activeFolder) return null;
    return loadFolderExamConfig(activeFolder.id, activeFolder);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFolder, examNonce]);

  const selectedFolderExamMetrics = useMemo(() => {
    if (!selectedFolderExamConfig) return null;
    return calculateFolderExamMetrics(selectedFolderExamConfig, allDecks);
  }, [selectedFolderExamConfig, allDecks]);

  // Deck rows with individual counts
  const deckRows = useMemo(
    () =>
      allDecks.map((d) => {
        const parentFolder = folders.find((f) => f.id === d.folderId);
        return {
          deck: d,
          parentFolder,
          counts: getDeckCounts(d, { folder: parentFolder, allDecksInFolder: allDecks, now }),
        };
      }),
    [allDecks, folders, now],
  );

  // Precompute course folder metrics for the Bento Shelf Strip
  const courseFolderMetrics = useMemo(() => {
    return folders.map((folder) => {
      const folderDecks = allDecks.filter((d) => d.folderId === folder.id);
      const folderCounts = getFolderCounts(folder, folderDecks, now);
      const courseColor = getCourseColor(folder.color);
      const dueCount = folderCounts.review;
      const newCount = folderCounts.new;
      return {
        folder,
        decksCount: folderDecks.length,
        totalCards: folderCounts.total,
        totalDue: folderCounts.totalDue,
        dueCount,
        newCount,
        masteryPct: folderCounts.masteryPct,
        courseColor,
      };
    });
  }, [folders, allDecks, now]);

  // Filter decks by active course & search query (before status triage)
  const baseFilteredRows = useMemo(() => {
    return deckRows.filter(({ deck }) => {
      if (activeFolderId && deck.folderId !== activeFolderId) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchName = deck.name.toLowerCase().includes(q);
        const matchDesc = deck.description?.toLowerCase().includes(q);
        const matchCards = deck.cards.some(
          (c) =>
            c.front.toLowerCase().includes(q) ||
            c.back.toLowerCase().includes(q) ||
            c.tags?.some((t) => t.toLowerCase().includes(q)),
        );
        return matchName || matchDesc || matchCards;
      }
      return true;
    });
  }, [deckRows, activeFolderId, searchQuery]);

  const triageCounts = useMemo(() => {
    let due = 0;
    let newDecks = 0;
    let mastered = 0;
    for (const { counts } of baseFilteredRows) {
      if (counts.totalDue > 0) due++;
      if (counts.new > 0 || (counts.started === 0 && counts.total > 0)) newDecks++;
      if (counts.total > 0 && counts.masteryPct >= 80) mastered++;
    }
    return { all: baseFilteredRows.length, due, newDecks, mastered };
  }, [baseFilteredRows]);

  const filteredRows = useMemo(() => {
    if (statusFilter === 'all') return baseFilteredRows;
    return baseFilteredRows.filter(({ counts }) => {
      if (statusFilter === 'due') return counts.totalDue > 0;
      if (statusFilter === 'new') return counts.new > 0 || (counts.started === 0 && counts.total > 0);
      if (statusFilter === 'mastered') return counts.total > 0 && counts.masteryPct >= 80;
      return true;
    });
  }, [baseFilteredRows, statusFilter]);

  // Sort deck rows
  const sortedRows = useMemo(() => {
    const list = [...filteredRows];
    if (statusFilter === 'due' && sortBy === 'custom') {
      return list.sort((a, b) => b.counts.totalDue - a.counts.totalDue);
    }
    switch (sortBy) {
      case 'custom': {
        const customOrder = resolveEffectiveDeckOrder(activeFolder);
        const byId = new Map(list.map((r) => [r.deck.id, r]));
        const orderedDecks = sortDecksWithCustomOrder(
          list.map((r) => r.deck),
          customOrder,
          (a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0),
        );
        return orderedDecks.map((d) => byId.get(d.id)!).filter(Boolean);
      }
      case 'oldest':
        return list.sort((a, b) => {
          const tA = a.deck.createdAt ?? 0;
          const tB = b.deck.createdAt ?? 0;
          if (tA !== tB) return tA - tB;
          return 0;
        });
      case 'newest':
        return list.sort((a, b) => {
          const tA = a.deck.createdAt ?? 0;
          const tB = b.deck.createdAt ?? 0;
          if (tA !== tB) return tB - tA;
          return 0;
        });
      case 'due':
        return list.sort((a, b) => b.counts.totalDue - a.counts.totalDue);
      case 'mastery':
        return list.sort((a, b) => {
          const pctA = a.counts.total > 0 ? a.counts.learned / a.counts.total : 0;
          const pctB = b.counts.total > 0 ? b.counts.learned / b.counts.total : 0;
          return pctB - pctA;
        });
      case 'cards':
        return list.sort((a, b) => b.counts.total - a.counts.total);
      case 'name':
        return list.sort((a, b) => a.deck.name.localeCompare(b.deck.name, undefined, { numeric: true }));
      default:
        return list;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredRows, sortBy, activeFolder, deckOrderNonce, statusFilter]);

  // Deep Card Search Results (matches inside flashcards)
  const matchingCards = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const q = searchQuery.toLowerCase().trim();
    const results: Array<{ card: SRSCard; deck: Deck; folder?: Folder }> = [];
    const targetDecks = activeFolderId
      ? allDecks.filter((d) => d.folderId === activeFolderId)
      : allDecks;

    for (const deck of targetDecks) {
      const folder = folders.find((f) => f.id === deck.folderId);
      for (const card of deck.cards) {
        const matchFront = card.front.toLowerCase().includes(q);
        const matchBack = card.back.toLowerCase().includes(q);
        const matchTags = card.tags?.some((t) => t.toLowerCase().includes(q));
        if (matchFront || matchBack || matchTags) {
          results.push({ card, deck, folder });
        }
      }
    }
    return results;
  }, [allDecks, folders, activeFolderId, searchQuery]);

  // Compute header summary
  const displayedDecksCount = activeFolderId
    ? allDecks.filter((d) => d.folderId === activeFolderId).length
    : allDecks.length;
  const displayedCardsCount = useMemo(() => {
    const targetDecks = activeFolderId
      ? allDecks.filter((d) => d.folderId === activeFolderId)
      : allDecks;
    return targetDecks.reduce((sum, d) => sum + d.cards.length, 0);
  }, [allDecks, activeFolderId]);
  const displayedDueCount = useMemo(() => {
    return filteredRows.reduce((sum, r) => sum + r.counts.review, 0);
  }, [filteredRows]);
  const displayedNewCount = useMemo(() => {
    return filteredRows.reduce((sum, r) => sum + r.counts.new, 0);
  }, [filteredRows]);

  const findFolderDropTargetAtPoint = (clientX: number, clientY: number): string | null => {
    if (typeof document.elementsFromPoint !== 'function') return null;
    const els = document.elementsFromPoint(clientX, clientY);
    for (const el of els) {
      const folderAttr = (el as HTMLElement).getAttribute?.('data-folder-drop-id');
      if (folderAttr) return folderAttr;
    }
    return null;
  };

  const orderedGridIds = useMemo(() => sortedRows.map((r) => r.deck.id), [sortedRows]);
  const canDragReorder = viewMode === 'grid' && !searchQuery.trim() && sortedRows.length > 1;

  const deckReorder = useWidgetDragReorder({
    orderedIds: orderedGridIds,
    enabled: viewMode === 'grid' && !searchQuery.trim(),
    onHoverOutside: (dragId, clientX, clientY) => {
      if (!dragId) {
        setDragOverFolderId(null);
        return;
      }
      const targetFolder = findFolderDropTargetAtPoint(clientX, clientY);
      setDragOverFolderId(targetFolder);
    },
    onDropOutside: (dragId, clientX, clientY) => {
      const targetAttr = findFolderDropTargetAtPoint(clientX, clientY);
      if (!targetAttr) return false;
      const targetDeck = allDecks.find((d) => d.id === dragId);
      if (!targetDeck) return false;
      const folderId = targetAttr === 'all' ? undefined : targetAttr;
      store.assignDeckToFolder(dragId, folderId);
      const folderName = folderId ? folders.find((f) => f.id === folderId)?.name : 'Standalone';
      toast.push(`Moved "${targetDeck.name}" to ${folderName}`, { kind: 'success' });
      setDragOverFolderId(null);
      return true;
    },
    onCommitOrder: (nextIds) => {
      const scopeKey = getDeckOrderScopeKey(activeFolderId);
      saveDeckOrder(scopeKey, nextIds);
      if (activeFolderId && activeFolder) {
        store.updateFolder(activeFolder.id, {
          settings: { ...activeFolder.settings, deckOrder: nextIds },
        });
      }
      if (sortBy !== 'custom') setSortBy('custom');
      setDeckOrderNonce((n) => n + 1);
    },
  });

  const {
    arrangeMode,
    enterArrangeMode,
    exitArrangeMode,
    getItemProps,
    draggingId: draggingDeckId,
    dragOverlay,
    liveOrderIds,
    registerCardRef,
    handleCardPointerDown,
    shouldSuppressClick,
  } = deckReorder;

  useEffect(() => {
    exitArrangeMode();
  }, [activeFolderId, exitArrangeMode]);

  const renderedGridRows = useMemo(() => {
    if (!liveOrderIds) return sortedRows;
    const byId = new Map(sortedRows.map((r) => [r.deck.id, r]));
    return liveOrderIds.map((id) => byId.get(id)).filter((r): r is (typeof sortedRows)[number] => Boolean(r));
  }, [sortedRows, liveOrderIds]);

  const isGroupedByCourse =
    !activeFolderId &&
    statusFilter === 'all' &&
    sortBy === 'custom' &&
    !searchQuery.trim() &&
    !arrangeMode &&
    folders.length > 0;

  const groupedDeckSections = useMemo(() => {
    if (!isGroupedByCourse) return null;
    const sections: Array<{
      id: string;
      folder: Folder | null;
      courseColor: ReturnType<typeof getCourseColor> | null;
      rows: typeof renderedGridRows;
      totalDue: number;
      masteryPct: number;
    }> = [];

    for (const folder of folders) {
      const rows = renderedGridRows.filter((r) => r.deck.folderId === folder.id);
      if (rows.length === 0) continue;
      const totalDue = rows.reduce((s, r) => s + r.counts.totalDue, 0);
      const totalCards = rows.reduce((s, r) => s + r.counts.total, 0);
      const totalLearned = rows.reduce((s, r) => s + r.counts.learned, 0);
      const masteryPct = totalCards > 0 ? Math.round((totalLearned / totalCards) * 100) : 0;
      sections.push({
        id: folder.id,
        folder,
        courseColor: getCourseColor(folder.color),
        rows,
        totalDue,
        masteryPct,
      });
    }

    const standaloneRows = renderedGridRows.filter(
      (r) => !r.deck.folderId || !folders.some((f) => f.id === r.deck.folderId),
    );
    if (standaloneRows.length > 0) {
      const totalDue = standaloneRows.reduce((s, r) => s + r.counts.totalDue, 0);
      const totalCards = standaloneRows.reduce((s, r) => s + r.counts.total, 0);
      const totalLearned = standaloneRows.reduce((s, r) => s + r.counts.learned, 0);
      const masteryPct = totalCards > 0 ? Math.round((totalLearned / totalCards) * 100) : 0;
      sections.push({
        id: '__standalone__',
        folder: null,
        courseColor: null,
        rows: standaloneRows,
        totalDue,
        masteryPct,
      });
    }
    return sections;
  }, [isGroupedByCourse, folders, renderedGridRows]);

  const draggedRow = useMemo(
    () => (dragOverlay ? renderedGridRows.find((r) => r.deck.id === dragOverlay.id) ?? null : null),
    [dragOverlay, renderedGridRows],
  );

  // Card update handler for deep search modal
  const handleSaveCard = (patch: { front: string; back: string; tags: string[] }) => {
    if (!editingCard) return;
    store.updateCard(editingCard.deckId, editingCard.card.id, patch);
    toast.push('Card updated', { kind: 'success' });
    setEditingCard(null);
  };

  const handleDeleteCard = () => {
    if (!editingCard) return;
    store.deleteCards(editingCard.deckId, [editingCard.card.id]);
    toast.push('Card deleted', { kind: 'info' });
    setEditingCard(null);
  };

  const renderDeckCard = (
    { deck, parentFolder, counts }: (typeof renderedGridRows)[number],
    i: number,
    inCourseGroup: boolean = false,
  ) => {
    const due = counts.totalDue;
    const courseColor = parentFolder ? getCourseColor(parentFolder.color) : null;
    const isDraggingThis = draggingDeckId === deck.id;
    const isMenuOpen = activeMenuDeckId === deck.id;
    const itemProps = getItemProps(deck.id);

    const learnedBarPct = counts.total > 0 ? (counts.learned / counts.total) * 100 : 0;
    const learningBarPct = counts.total > 0 ? (counts.learning / counts.total) * 100 : 0;

    return (
      <motion.div
        key={deck.id}
        ref={registerCardRef(deck.id)}
        layout="position"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: isDraggingThis ? 0.3 : 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.2, ease: [0.32, 0.72, 0, 1] } }}
        whileHover={arrangeMode || isDraggingThis ? undefined : { y: -2 }}
        transition={{
          opacity: { delay: Math.min(i * 0.025, 0.25), duration: 0.35, ease: [0.32, 0.72, 0, 1] },
          layout: { type: 'spring', stiffness: 450, damping: 32, mass: 0.8 },
          y: { type: 'spring', stiffness: 420, damping: 34, mass: 0.8 },
        }}
        data-deck-card-id={deck.id}
        onPointerDown={(e) => handleCardPointerDown(deck.id, e)}
        onClick={(e) => {
          const target = e.target as HTMLElement | null;
          if (target?.closest('[data-stop-card-open="true"]')) return;
          if (shouldSuppressClick() || arrangeMode) return;
          if (deck.isTemporaryExamSet) {
            onOpen(deck.id, 'flashcards');
          } else if (onOpenStudyOptions) {
            onOpenStudyOptions(deck);
          } else {
            onOpen(deck.id, 'review');
          }
        }}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            if (deck.isTemporaryExamSet) {
              onOpen(deck.id, 'flashcards');
            } else if (onOpenStudyOptions) {
              onOpenStudyOptions(deck);
            } else {
              onOpen(deck.id, 'review');
            }
          }
        }}
        style={itemProps.style}
        className={cx(
          'menu-item-interactive group relative flex flex-col justify-between overflow-hidden rounded-2xl sm:rounded-xl border bg-[var(--surface-card)] p-2.5 sm:p-4 transition-[border-color,box-shadow] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] select-none',
          isDraggingThis
            ? 'border-dashed border-[var(--accent)]/70 ring-2 ring-[var(--accent)]/60 cursor-grabbing'
            : arrangeMode
            ? 'widget-jiggle border-[var(--accent)]/40 cursor-grab hover:border-[var(--accent)]'
            : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)] cursor-grab active:cursor-grabbing',
          isMenuOpen && 'border-[var(--border-strong)] z-10',
        )}
      >
        {/* Floating control pill in Apple widget jiggle mode */}
        {deckReorder.arrangeMode && (
          <div
            data-stop-card-open="true"
            data-testid={`library-deck-jiggle-controls-${deck.id}`}
            onClick={(e) => e.stopPropagation()}
            className="absolute top-2.5 right-2.5 z-20 inline-flex items-center gap-0.5 rounded-md border border-stone-300 dark:border-stone-700 bg-[var(--surface-elevated)]/95 backdrop-blur-md px-1 py-0.5 shadow-sm"
          >
            <button
              type="button"
              data-stop-card-open="true"
              data-testid={`library-deck-move-prev-${deck.id}`}
              disabled={i === 0}
              onClick={(e) => {
                e.stopPropagation();
                deckReorder.moveItemByOffset(deck.id, -1);
              }}
              className="inline-flex h-7 w-7 items-center justify-center rounded text-xs font-mono font-bold text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent)] disabled:opacity-35 disabled:pointer-events-none transition cursor-pointer"
              title="Move set earlier"
              aria-label={`Move ${deck.name} earlier`}
            >
              ↑
            </button>
            <button
              type="button"
              data-stop-card-open="true"
              data-testid={`library-deck-move-next-${deck.id}`}
              disabled={i === renderedGridRows.length - 1}
              onClick={(e) => {
                e.stopPropagation();
                deckReorder.moveItemByOffset(deck.id, 1);
              }}
              className="inline-flex h-7 w-7 items-center justify-center rounded text-xs font-mono font-bold text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent)] disabled:opacity-35 disabled:pointer-events-none transition cursor-pointer"
              title="Move set later"
              aria-label={`Move ${deck.name} later`}
            >
              ↓
            </button>
            <span
              data-stop-card-open="true"
              style={{ touchAction: 'none' }}
              className="widget-drag-handle inline-flex h-7 w-6 items-center justify-center rounded text-[var(--accent)] cursor-grab active:cursor-grabbing"
              title="Drag to reorder set"
              aria-label={`Drag ${deck.name} to reorder`}
            >
              <GripVertical className="h-3.5 w-3.5" />
            </span>
          </div>
        )}

        {/* Desktop Top Meta Bar */}
        <div className="hidden sm:flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            {parentFolder && courseColor ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectFolder?.(parentFolder.id);
                }}
                className={cx(
                  'menu-item-interactive inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider transition hover:opacity-85 border cursor-pointer leading-tight',
                  courseColor.text,
                  courseColor.border,
                  courseColor.bgSubtle,
                )}
              >
                <AnimatedFolderIcon className="h-2.5 w-2.5 shrink-0" />
                <span>{parentFolder.name}</span>
              </button>
            ) : (
              <span className="rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)] border border-[var(--border-subtle)]">
                Standalone
              </span>
            )}
            {deck.isTemporaryExamSet && (
              <span
                data-testid="temp-exam-set-badge"
                className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300 border border-amber-500/30"
                title={deck.expiresAfterDate ? `Temporary exam set · Auto-deletes the day after ${deck.expiresAfterDate}` : 'Temporary exam set · Not tracked in review schedule'}
              >
                TEMP{deck.expiresAfterDate ? ` · Until ${deck.expiresAfterDate}` : ''}
              </span>
            )}
          </div>

          <div className={cx('flex items-center gap-1.5', deckReorder.arrangeMode && 'invisible')}>
            <span className="text-[11px] font-mono text-[var(--text-secondary)] tabular-nums">
              {counts.total} {counts.total === 1 ? 'card' : 'cards'} · {counts.masteryPct}%
            </span>
            {canDragReorder && (
              <span
                data-stop-card-open="true"
                style={{ touchAction: 'none' }}
                onClick={(e) => e.stopPropagation()}
                className="widget-drag-handle min-h-[28px] min-w-[26px] inline-flex items-center justify-center p-1 rounded-md text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition cursor-grab active:cursor-grabbing"
                title="Drag to reorder set"
                aria-label={`Drag ${deck.name} to reorder`}
              >
                <GripVertical className="h-3.5 w-3.5" />
              </span>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSettings(deck.id);
              }}
              className="menu-item-interactive inline-flex items-center justify-center p-1 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition cursor-pointer"
              title="Deck Settings"
              aria-label="Deck settings"
            >
              <AnimatedMenuIcon icon={Settings2} type="settings" className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Main Content + Mobile Inline Actions */}
        <div className="flex items-center justify-between gap-2.5 sm:block">
          <div className="flex items-stretch gap-2.5 min-w-0 flex-1 sm:block">
            <span
              className="sm:hidden w-1 rounded-full shrink-0 self-stretch"
              style={{ backgroundColor: courseColor ? courseColor.accent : 'var(--border-strong)' }}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <h3 className="font-sans text-[14px] sm:text-base font-bold text-left line-clamp-1 sm:line-clamp-2 leading-snug group-hover:text-[var(--accent)] transition text-[var(--text-primary)] sm:min-h-[2.5rem]">
                {deck.name}
              </h3>

              {/* Mobile compact 1-line metadata */}
              <div className="sm:hidden mt-0.5 flex items-center gap-1.5 text-[11px] font-mono text-[var(--text-secondary)] truncate tabular-nums">
                {!inCourseGroup && parentFolder && (
                  <span className={cx('font-semibold', courseColor?.text)}>{parentFolder.name} ·</span>
                )}
                <span>{counts.total}c · {counts.masteryPct}%</span>
                {counts.review > 0 && (
                  <span className="text-emerald-500 font-semibold">· {counts.review} due</span>
                )}
                {counts.new > 0 && (
                  <span className="text-sky-400 font-semibold">· {counts.new} new</span>
                )}
              </div>

              {/* Desktop 1-line subtitle */}
              <p className="mt-0.5 text-xs text-[var(--text-secondary)] line-clamp-1 truncate min-h-[20px] hidden sm:block">
                {deck.description?.trim()
                  ? deck.description
                  : `${parentFolder ? `${parentFolder.name} · ` : ''}${counts.total} ${counts.total === 1 ? 'Spaced Repetition Card' : 'Spaced Repetition Cards'}`}
              </p>
            </div>
          </div>

          {/* Desktop Progress Bar & Inset Glass Well (>= 640px) */}
          <div className="hidden sm:block">
            <div className="mt-2.5 space-y-1">
              <div className="h-1.5 w-full rounded-full bg-[var(--surface-inset)] border border-[var(--border-subtle)] overflow-hidden flex">
                {learnedBarPct > 0 && (
                  <div
                    className="h-full bg-emerald-500 transition-all duration-300"
                    style={{ width: `${learnedBarPct}%` }}
                    title={`Learned: ${counts.learned}`}
                  />
                )}
                {learningBarPct > 0 && (
                  <div
                    className="h-full bg-amber-500 transition-all duration-300"
                    style={{ width: `${learningBarPct}%` }}
                    title={`Learning: ${counts.learning}`}
                  />
                )}
              </div>
            </div>

            <div className="mt-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2">
              <div className="grid grid-cols-3 gap-1 text-center font-mono">
                <div className="flex flex-col items-center" title={counts.newTotal > counts.new ? `${counts.new} ready today · ${counts.newTotal} total new in deck` : `${counts.new} new cards`}>
                  <span className="text-[9px] uppercase tracking-wider text-[var(--text-tertiary)] font-bold">
                    NEW
                  </span>
                  <span className="text-sm font-bold tabular-nums text-sky-500 dark:text-sky-400 mt-0.5">
                    {counts.newTotal > counts.new ? `${counts.new} / ${counts.newTotal}` : counts.new}
                  </span>
                </div>
                <div className="flex flex-col items-center border-x border-[var(--border-subtle)]" title={counts.learningTotal > 0 ? `${counts.learning} due now · ${counts.learningTotal} total in learning` : 'No cards in learning'}>
                  <span className="text-[9px] uppercase tracking-wider text-[var(--text-tertiary)] font-bold">
                    LEARN
                  </span>
                  <span className="text-sm font-bold tabular-nums text-amber-500 dark:text-amber-400 mt-0.5">
                    {counts.learningTotal > counts.learning ? (counts.learning > 0 ? `${counts.learning} / ${counts.learningTotal}` : counts.learningTotal) : counts.learning}
                  </span>
                </div>
                <div className="flex flex-col items-center" title={counts.reviewDueTotal > counts.review ? `${counts.review} due today under limit · ${counts.reviewDueTotal} total due in deck` : `${counts.review} due for review`}>
                  <span className="text-[9px] uppercase tracking-wider text-[var(--text-tertiary)] font-bold">
                    DUE
                  </span>
                  <span className="text-sm font-bold tabular-nums text-emerald-500 dark:text-emerald-400 mt-0.5">
                    {counts.reviewDueTotal > counts.review ? `${counts.review} / ${counts.reviewDueTotal}` : counts.review}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Primary Study + Modes Toggle */}
          <div className="flex items-center gap-1.5 shrink-0 sm:mt-3 sm:pt-2.5 sm:border-t sm:border-[var(--border-subtle)]">
            <button
              type="button"
              data-testid={`deck-study-btn-${deck.id}`}
              onClick={(e) => {
                e.stopPropagation();
                if (onOpenStudyOptions) onOpenStudyOptions(deck);
                else onOpen(deck.id, 'review');
              }}
              className="menu-item-interactive sm:flex-1 min-w-0 overflow-hidden h-8 sm:h-9 px-3 sm:px-2.5 rounded-full sm:rounded-lg text-xs font-bold transition-all duration-150 btn-primary flex items-center justify-center gap-1.5 focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer whitespace-nowrap"
            >
              <AnimatedMenuIcon icon={Brain} type="brain" className="h-3.5 w-3.5 shrink-0" />
              <span className="inline-flex items-center gap-1 truncate">{due > 0 ? <>Study · <AnimatedCountBadge count={due} /></> : 'Study'}</span>
            </button>

            <button
              type="button"
              data-testid={`deck-menu-btn-${deck.id}`}
              onClick={(e) => {
                e.stopPropagation();
                setActiveMenuDeckId((curr) => (curr === deck.id ? null : deck.id));
              }}
              className="menu-item-interactive h-8 w-8 sm:h-9 sm:w-auto sm:px-2.5 rounded-full sm:rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition flex items-center justify-center gap-1 text-xs font-semibold cursor-pointer"
              title="More study modes and actions"
              aria-label="More options"
              aria-expanded={isMenuOpen}
            >
              <AnimatedMenuIcon
                icon={MoreHorizontal}
                type="dots"
                className={cx('h-4 w-4 transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]', isMenuOpen && 'rotate-90')}
              />
              <span className="hidden sm:inline">Modes</span>
            </button>
          </div>
        </div>

        {/* Collapsible secondary actions */}
        <div className="deck-modes-collapse" data-open={isMenuOpen ? 'true' : 'false'}>
          <div
            className="deck-modes-collapse-inner grid grid-cols-3 sm:grid-cols-6 gap-1 text-[11px]"
            {...({ inert: isMenuOpen ? undefined : '' } as Record<string, string | undefined>)}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpen(deck.id, 'learn');
              }}
              className="menu-item-interactive h-9 sm:h-8 px-1 rounded-full sm:rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] hover:border-indigo-500/30 text-[var(--text-secondary)] hover:text-indigo-400 transition flex items-center justify-center gap-1 cursor-pointer font-medium"
              title="Quizlet-style Learn Mode"
              aria-label="Learn Mode"
            >
              <AnimatedMenuIcon icon={GraduationCap} type="learn" className="h-3 w-3 text-indigo-400 shrink-0" />
              <span className="truncate">Learn</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpen(deck.id, 'test');
              }}
              className="menu-item-interactive h-9 sm:h-8 px-1 rounded-full sm:rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] hover:border-emerald-500/30 text-[var(--text-secondary)] hover:text-emerald-400 transition flex items-center justify-center gap-1 cursor-pointer font-medium"
              title="Practice Test"
              aria-label="Practice Test"
            >
              <AnimatedMenuIcon icon={ClipboardCheck} type="test" className="h-3 w-3 text-emerald-400 shrink-0" />
              <span className="truncate">Test</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpen(deck.id, 'blocks');
              }}
              className="menu-item-interactive h-9 sm:h-8 px-1 rounded-full sm:rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] hover:border-fuchsia-500/30 text-[var(--text-secondary)] hover:text-fuchsia-400 transition flex items-center justify-center gap-1 cursor-pointer font-medium"
              title="Blocks Puzzle Game"
              aria-label="Blocks Game"
            >
              <AnimatedMenuIcon icon={Grid2X2} type="gamepad" className="h-3 w-3 text-fuchsia-400 shrink-0" />
              <span className="truncate">Blocks</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpen(deck.id, 'flashcards');
              }}
              className="menu-item-interactive h-9 sm:h-8 px-1 rounded-full sm:rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition flex items-center justify-center gap-1 cursor-pointer font-medium"
              title="Casual Flashcards (Space to flip)"
              aria-label="Casual Flashcards"
            >
              <AnimatedMenuIcon icon={BookOpen} type="cards" className="h-3 w-3 shrink-0" />
              <span className="truncate">Cards</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpen(deck.id, 'match');
              }}
              className="menu-item-interactive h-9 sm:h-8 px-1 rounded-full sm:rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition flex items-center justify-center gap-1 cursor-pointer font-medium"
              title="Match Game"
              aria-label="Match Game"
            >
              <AnimatedMenuIcon icon={LayoutGrid} type="gamepad" className="h-3 w-3 shrink-0" />
              <span className="truncate">Match</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpen(deck.id, 'browse');
              }}
              className="menu-item-interactive h-9 sm:h-8 px-1 rounded-full sm:rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition flex items-center justify-center gap-1 cursor-pointer font-medium"
              title="Edit"
              aria-label="Edit"
            >
              <AnimatedMenuIcon icon={Table2} type="edit" className="h-3 w-3 shrink-0" />
              <span className="truncate">Edit</span>
            </button>
          </div>
          <div className="sm:hidden mt-1.5 flex items-center justify-end">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSettings(deck.id);
              }}
              className="inline-flex items-center gap-1 text-[11px] font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2 py-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)] cursor-pointer"
            >
              <Settings2 className="h-3 w-3" />
              <span>Deck Settings</span>
            </button>
          </div>
        </div>

        {/* Mobile 2px hairline progress bar */}
        <div className="sm:hidden mt-2 h-0.5 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden flex">
          {learnedBarPct > 0 && (
            <div className="h-full bg-emerald-500" style={{ width: `${learnedBarPct}%` }} />
          )}
          {learningBarPct > 0 && (
            <div className="h-full bg-amber-500" style={{ width: `${learningBarPct}%` }} />
          )}
        </div>
      </motion.div>
    );
  };

  return (
    <div className="w-full max-w-none space-y-4 pb-6 md:pb-10">
      {/* -------------------------------------------------------------------------------------- */}
      {/* 1. UNIFIED LIBRARY COMMAND HEADER                                                       */}
      {/* -------------------------------------------------------------------------------------- */}
      <div className="space-y-2 sm:space-y-3">
        {/* Top line: title & right-aligned tools */}
        <div className="flex items-center justify-between gap-2 px-0.5 mb-1 sm:mb-4">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2 min-w-0">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--accent)] font-semibold hidden sm:inline">
                Study Library /
              </span>
              <h1 className="font-serif text-xl sm:text-2xl font-semibold tracking-tight text-[var(--text-primary)] truncate">
                {activeFolder ? activeFolder.name : 'All Decks'}
              </h1>
              <span className="text-xs font-mono text-[var(--text-secondary)] shrink-0 tabular-nums">
                ({displayedDecksCount})
              </span>
            </div>
            <div className="sm:hidden text-[11px] font-mono text-[var(--text-secondary)] mt-0.5 tabular-nums">
              {displayedDueCount > 0 ? (
                <span className="font-semibold text-[var(--state-review)]">{displayedDueCount} due</span>
              ) : (
                <span className="text-emerald-500 font-semibold">Caught up</span>
              )}
              {' · '}
              {displayedCardsCount} {displayedCardsCount === 1 ? 'card' : 'cards'}
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span className="hidden md:inline text-xs font-mono text-[var(--text-secondary)]">
              <span className="tabular-nums font-semibold text-[var(--text-primary)]">
                {displayedDecksCount}
              </span>{' '}
              {displayedDecksCount === 1 ? 'set' : 'sets'} ·{' '}
              <span className="tabular-nums font-semibold text-[var(--text-primary)]">
                {displayedCardsCount}
              </span>{' '}
              {displayedCardsCount === 1 ? 'card' : 'cards'} ·{' '}
              {displayedDueCount > 0 ? (
                <>
                  <span className="tabular-nums font-semibold text-[var(--state-review)]">
                    {displayedDueCount}
                  </span>{' '}
                  due
                  {displayedNewCount > 0 && (
                    <>
                      {' · '}
                      <span className="tabular-nums font-semibold text-sky-400">
                        {displayedNewCount}
                      </span>{' '}
                      new
                    </>
                  )}
                </>
              ) : displayedNewCount > 0 ? (
                <>
                  <span className="tabular-nums font-semibold text-sky-400">
                    {displayedNewCount}
                  </span>{' '}
                  new
                </>
              ) : (
                <span className="text-emerald-400 font-semibold">All caught up</span>
              )}
            </span>

            {duplicateGroups.length > 0 && (
              <button
                type="button"
                onClick={() => setDedupeConfirmOpen(true)}
                disabled={isDeduplicating}
                data-testid="library-deduplicate-sets-btn"
                className="menu-item-interactive hidden sm:inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 px-3.5 text-xs font-bold text-amber-300 transition shrink-0 cursor-pointer disabled:opacity-50"
                title={`Review & merge ${duplicateGroups.length} duplicate set groups`}
                aria-label="Clean and Merge Duplicate Sets"
              >
                <AnimatedMenuIcon type="dedupe" className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                <span>{isDeduplicating ? 'Deduplicating...' : `Deduplicate Sets (${duplicateGroups.length})`}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (onCombineSets) onCombineSets(activeFolderId);
                else setCombineModalOpen(true);
              }}
              data-testid="library-combine-sets-btn"
              className="hidden sm:inline-flex menu-item-interactive h-9 w-9 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] hover:border-[var(--border-strong)] text-[var(--text-primary)] shadow-2xs transition shrink-0 cursor-pointer"
              title="Combine multiple sets into a new study set"
              aria-label="Combine Sets"
            >
              <AnimatedMenuIcon icon={Layers} type="layers" className="h-4 w-4 text-[var(--accent)]" />
              <span className="sr-only">Combine Sets</span>
            </button>

            <button
              type="button"
              onClick={() => setDuplicateCleanupOpen(true)}
              data-testid="library-smart-duplicates-btn"
              className="hidden sm:inline-flex menu-item-interactive h-9 items-center justify-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] hover:border-[var(--border-strong)] px-3.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition duration-150 shrink-0 cursor-pointer"
              title="Find and clean duplicate or near-duplicate cards"
              aria-label="Clean Duplicates"
            >
              <AnimatedMenuIcon type="dedupe" className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
              <span>Clean Duplicates</span>
            </button>

            <button
              type="button"
              onClick={() => setRecycleBinOpen(true)}
              data-testid="library-recycle-bin-btn"
              className="hidden sm:inline-flex menu-item-interactive h-9 items-center justify-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] hover:border-[var(--border-strong)] px-3.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition duration-150 shrink-0 cursor-pointer"
              title="Open 30-day Recycle Bin"
              aria-label="Recycle Bin"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" />
              <span>Trash</span>
              {trashedCount > 0 && (
                <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-stone-200 dark:bg-stone-800 px-1.5 font-mono text-[10px] leading-none tabular-nums text-[var(--text-primary)]">
                  {trashedCount}
                </span>
              )}
            </button>

            {/* Mobile Tools Dropdown */}
            <div ref={mobileToolsRef} className="relative sm:hidden">
              <button
                type="button"
                onClick={() => setMobileToolsOpen((open) => !open)}
                aria-expanded={mobileToolsOpen}
                aria-haspopup="menu"
                aria-label="Library tools"
                className={cx(
                  'menu-item-interactive inline-flex h-9 w-9 items-center justify-center rounded-full border transition cursor-pointer',
                  mobileToolsOpen
                    ? 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)]',
                )}
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>

              {mobileToolsOpen && (
                <div
                  role="menu"
                  aria-label="Library tools menu"
                  className="absolute right-0 top-full mt-1.5 w-52 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-elevated z-30 py-1.5 overflow-hidden"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMobileToolsOpen(false);
                      if (onCombineSets) onCombineSets(activeFolderId);
                      else setCombineModalOpen(true);
                    }}
                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition cursor-pointer"
                  >
                    <Layers className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                    <span>Combine Sets</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMobileToolsOpen(false);
                      setDuplicateCleanupOpen(true);
                    }}
                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition cursor-pointer"
                  >
                    <AnimatedMenuIcon type="dedupe" className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                    <span>Clean Duplicates</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMobileToolsOpen(false);
                      setRecycleBinOpen(true);
                    }}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <Trash2 className="h-3.5 w-3.5 text-[var(--text-secondary)] shrink-0" />
                      <span>Recycle Bin</span>
                    </span>
                    {trashedCount > 0 && (
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-[var(--surface-subtle)] text-[var(--text-secondary)]">
                        {trashedCount}
                      </span>
                    )}
                  </button>
                  {canDragReorder && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMobileToolsOpen(false);
                        if (arrangeMode) exitArrangeMode();
                        else enterArrangeMode();
                      }}
                      className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition cursor-pointer"
                    >
                      <GripVertical className="h-3.5 w-3.5 text-[var(--text-secondary)] shrink-0" />
                      <span>{arrangeMode ? 'Done Reordering' : 'Reorder Sets'}</span>
                    </button>
                  )}
                  {onNewFolder && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMobileToolsOpen(false);
                        onNewFolder();
                      }}
                      className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition cursor-pointer border-t border-[var(--border-subtle)]"
                    >
                      <Plus className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                      <span>New Course</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            <button
              onClick={onImport}
              className="menu-item-interactive inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/15 hover:bg-[var(--accent)]/25 px-3 sm:px-3.5 text-xs font-bold text-[var(--accent)] transition shrink-0 cursor-pointer"
              title="Import cards from CSV or NotebookLM"
            >
              <AnimatedMenuIcon icon={FileUp} type="upload" className="h-3.5 w-3.5 shrink-0" />
              <span className="sm:hidden">+ Import</span>
              <span className="hidden sm:inline">+ Import CSV</span>
            </button>
          </div>
        </div>

        {/* Duplicate Sets Alert Banner */}
        {duplicateGroups.length > 0 && (
          <div
            data-testid="duplicate-sets-banner"
            className="p-4 rounded-[24px] border border-amber-500/30 bg-amber-500/10 backdrop-blur-md flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-800 dark:text-amber-200"
          >
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-full bg-amber-500/20 border border-amber-500/30 flex items-center justify-center shrink-0 text-amber-700 dark:text-amber-400">
                <AnimatedMenuIcon type="dedupe" className="h-4 w-4" />
              </div>
              <div>
                <div className="text-xs font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2 flex-wrap">
                  <span>Duplicate Study Sets Detected</span>
                  <span className="inline-flex items-center rounded-full text-[10px] font-mono px-2.5 py-0.5 bg-amber-500/20 text-amber-700 dark:text-amber-300">
                    {duplicateGroups.reduce((acc, g) => acc + g.decks.length, 0)} sets across {duplicateGroups.length} {duplicateGroups.length === 1 ? 'group' : 'groups'}
                  </span>
                </div>
                <p className="text-[11px] text-amber-800/90 dark:text-amber-200/80">
                  Review which sets are duplicates and verify before merging or deleting. Automatic backup taken first.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setDedupeConfirmOpen(true)}
              disabled={isDeduplicating}
              className="menu-item-interactive min-h-[44px] h-11 sm:min-h-0 sm:h-9 px-4 rounded-full bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs shadow-md transition flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
              aria-label="Deduplicate Sets Now"
            >
              <AnimatedMenuIcon type="dedupe" className="h-3.5 w-3.5 text-black shrink-0" />
              <span>{isDeduplicating ? 'Deduplicating...' : 'Review & Deduplicate'}</span>
            </button>
          </div>
        )}

        {/* Course Bento Shelf Strip (Desktop Unified Course Selector Grid) */}
        {folders.length > 0 && (
          <div className="hidden sm:grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
            {/* All Courses / All Sets Bento Card */}
            <button
              type="button"
              data-folder-drop-id="all"
              onClick={() => onSelectFolder?.(null)}
              className={cx(
                'menu-item-interactive group relative flex flex-col justify-between rounded-2xl border p-3.5 transition-all text-left cursor-pointer w-full',
                activeFolderId === null || activeFolderId === undefined
                  ? 'border-[var(--accent)] bg-[var(--surface-elevated)] ring-1 ring-[var(--accent)] shadow-md'
                  : 'border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-elevated)]',
                dragOverFolderId === 'all' && '!border-[var(--accent)] !bg-[var(--accent-subtle)] ring-2 ring-[var(--accent)]',
              )}
            >
              {/* Top row: Colored dot + bold Course Name + mastery indicator */}
              <div className="flex items-center justify-between gap-2 w-full">
                <div className="flex items-center gap-1.5 min-w-0">
                  <AnimatedFolderIcon className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                  <span className="text-sm font-bold text-[var(--text-primary)] truncate font-sans">
                    All Courses
                  </span>
                </div>
                <span className="rounded-full px-2 py-0.5 text-[10px] font-bold font-mono bg-[var(--surface-subtle)] text-[var(--accent)] border border-[var(--border-subtle)] shrink-0">
                  All
                </span>
              </div>

              {/* Middle row: Clean 1-line subtitle */}
              <div className="w-full mt-1 min-h-[18px]">
                <span className="text-xs text-[var(--text-secondary)] truncate block">
                  All Sets
                </span>
              </div>

              {/* Bottom row: X decks · Y cards and due pill */}
              <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-white/[0.06] whitespace-nowrap w-full">
                <span className="text-[11px] font-mono text-[var(--text-secondary)] whitespace-nowrap tabular-nums">
                  {(() => {
                    const totalAllCards = allDecks.reduce((s, d) => s + d.cards.length, 0);
                    return `${allDecks.length} ${allDecks.length === 1 ? 'deck' : 'decks'} · ${totalAllCards} ${totalAllCards === 1 ? 'card' : 'cards'}`;
                  })()}
                </span>
                {displayedDueCount > 0 ? (
                  <span className="rounded-full px-2 py-0.5 text-[10px] font-bold font-mono bg-[var(--state-review)]/15 text-[var(--state-review)] border border-[var(--state-review)]/30 shrink-0 whitespace-nowrap">
                    {displayedDueCount} due
                  </span>
                ) : displayedNewCount > 0 ? (
                  <span className="rounded-full px-2 py-0.5 text-[10px] font-bold font-mono bg-sky-500/15 text-sky-400 border border-sky-500/30 shrink-0 whitespace-nowrap">
                    {displayedNewCount} new
                  </span>
                ) : (
                  <span className="rounded-full px-2 py-0.5 text-[10px] font-bold font-mono bg-[var(--surface-subtle)] text-[var(--text-tertiary)] shrink-0 whitespace-nowrap">
                    0 due
                  </span>
                )}
              </div>
            </button>

            {/* Individual Course Bento Cards */}
            {courseFolderMetrics.map(({ folder, decksCount, totalCards, dueCount, newCount, masteryPct, courseColor }) => {
              const isSelected = activeFolderId === folder.id;
              const isDropTarget = dragOverFolderId === folder.id;
              const radius = 12;
              const circumference = 2 * Math.PI * radius;
              const strokeDashoffset = circumference * (1 - masteryPct / 100);

              return (
                <button
                  key={folder.id}
                  type="button"
                  data-folder-drop-id={folder.id}
                  onClick={() => onSelectFolder?.(isSelected ? null : folder.id)}
                  className={cx(
                    'menu-item-interactive group relative flex flex-col justify-between rounded-2xl border p-3.5 transition-all text-left cursor-pointer w-full',
                    isSelected
                      ? 'border-[var(--accent)] bg-[var(--surface-elevated)] ring-1 ring-[var(--accent)] shadow-md'
                      : 'border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-elevated)]',
                    isDropTarget && '!border-[var(--accent)] !bg-[var(--accent-subtle)] ring-2 ring-[var(--accent)]',
                  )}
                >
                  {/* Top row: Colored dot + bold Course Name + circular SVG mastery % */}
                  <div className="flex items-center justify-between gap-2 w-full">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <AnimatedFolderIcon
                        className="h-4 w-4 shrink-0"
                        style={{ color: courseColor.accent }}
                      />
                      <span
                        className="text-sm font-bold text-[var(--text-primary)] truncate font-sans"
                        title={folder.name}
                      >
                        {folder.name}
                      </span>
                    </div>

                    <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[var(--surface-inset)] border border-[var(--border-subtle)] shrink-0">
                      {totalCards === 0 ? (
                        <span
                          className="font-mono text-[10px] text-[var(--text-tertiary)]"
                          title="Empty course · No cards added yet (0% mastery)"
                        >
                          0% (empty)
                        </span>
                      ) : (
                        <>
                          {/* Circular SVG Mastery Progress Ring */}
                          <div className="relative flex items-center justify-center">
                            <svg className="w-5 h-5 -rotate-90 shrink-0" viewBox="0 0 32 32">
                              <circle
                                cx="16"
                                cy="16"
                                r={radius}
                                className="stroke-[var(--surface-subtle)]"
                                strokeWidth="3.5"
                                fill="none"
                              />
                              <circle
                                cx="16"
                                cy="16"
                                r={radius}
                                className="transition-all duration-500"
                                stroke={masteryPct > 0 ? courseColor.accent : 'transparent'}
                                strokeWidth="3.5"
                                strokeDasharray={circumference}
                                strokeDashoffset={strokeDashoffset}
                                strokeLinecap="round"
                                fill="none"
                              />
                            </svg>
                          </div>
                          <span className="font-mono text-[10px] font-bold text-[var(--text-primary)] tabular-nums">
                            {masteryPct}%
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Middle row: Clean 1-line subtitle */}
                  <div className="w-full mt-1 min-h-[18px]">
                    <span
                      className="text-xs text-[var(--text-secondary)] truncate block"
                      title={folder.description || folder.name}
                    >
                      {folder.description || folder.name}
                    </span>
                  </div>

                  {/* Bottom row: X decks · Y cards and due/new pill */}
                  <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-white/[0.06] whitespace-nowrap w-full">
                    <span className="text-[11px] font-mono text-[var(--text-secondary)] whitespace-nowrap tabular-nums">
                      {decksCount} {decksCount === 1 ? 'deck' : 'decks'} · {totalCards} {totalCards === 1 ? 'card' : 'cards'}
                    </span>
                    {dueCount > 0 ? (
                      <span className="rounded-full px-2 py-0.5 text-[10px] font-bold font-mono bg-[var(--state-review)]/15 text-[var(--state-review)] border border-[var(--state-review)]/30 shrink-0 whitespace-nowrap">
                        {dueCount} due
                      </span>
                    ) : newCount > 0 ? (
                      <span className="rounded-full px-2 py-0.5 text-[10px] font-bold font-mono bg-[var(--state-new-subtle)] text-[var(--state-new)] border border-[var(--state-new)]/30 shrink-0 whitespace-nowrap">
                        {newCount} new
                      </span>
                    ) : (
                      <span className="rounded-full px-2 py-0.5 text-[10px] font-bold font-mono bg-[var(--surface-subtle)] text-[var(--text-tertiary)] shrink-0 whitespace-nowrap">
                        0 due
                      </span>
                    )}
                  </div>
                </button>
              );
            })}

            {/* + New Course button at end of shelf */}
            {onNewFolder && (
              <button
                type="button"
                onClick={onNewFolder}
                className="menu-item-interactive group relative flex flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] hover:border-[var(--accent)] p-3.5 transition-all text-center cursor-pointer min-h-[92px] w-full"
                title="Create a new course folder"
              >
                <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-[var(--surface-card)] text-[var(--text-secondary)] group-hover:scale-110 group-hover:bg-[var(--accent)] group-hover:text-[var(--accent-foreground)] transition shadow-xs">
                  <AnimatedMenuIcon icon={Plus} type="plus" className="h-4 w-4" />
                </div>
                <span className="text-xs font-bold text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]">
                  New Course
                </span>
              </button>
            )}
          </div>
        )}

        {/* Mobile 2-Row Search + Quick Triage & Course Strip (< 640px) */}
        <div className="flex sm:hidden flex-col gap-1.5">
          {/* Row 1: Search bar + Weak Spots + Grid/Table toggle */}
          <div className="flex items-center gap-1.5">
            <div className="menu-item-interactive relative flex-1 min-w-0">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 flex items-center justify-center">
                <AnimatedMenuIcon icon={Search} type="search" className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search decks & cards..."
                className="w-full h-9 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] pl-9 pr-8 text-xs text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                aria-label="Search study sets or cards"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-0.5 top-1/2 -translate-y-1/2 h-8 w-8 inline-flex items-center justify-center rounded-full text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {onOpenWeakSpots && isFeatureEnabled('weakSpots') && (
              <button
                type="button"
                data-testid="library-weak-spots-mobile-btn"
                onClick={onOpenWeakSpots}
                className="menu-item-interactive fire-button-lightup h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-full bg-[var(--surface-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-amber-500 hover:border-amber-500/35 hover:bg-amber-500/10 transition cursor-pointer"
                title="View memory leeches and hardest cards"
                aria-label="Weak spots"
              >
                <AnimatedMenuIcon type="weakspot" className="h-4 w-4 text-amber-500 shrink-0" />
                <span className="sr-only">Weak spots</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setViewMode((v) => (v === 'grid' ? 'table' : 'grid'))}
              className="menu-item-interactive h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
              title={viewMode === 'grid' ? 'Switch to table view' : 'Switch to grid view'}
              aria-label={viewMode === 'grid' ? 'Compact Table View' : 'Grid View'}
            >
              {viewMode === 'grid' ? (
                <AnimatedMenuIcon icon={Table2} type="document" className="h-3.5 w-3.5" />
              ) : (
                <AnimatedMenuIcon icon={LayoutGrid} type="gamepad" className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {/* Row 2: Single horizontal triage + course pill rail */}
          <div className="relative flex items-center gap-1">
            <div
              ref={mobilePillsRef}
              style={{ WebkitOverflowScrolling: 'touch' }}
              className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar touch-pan-x overscroll-x-contain py-0.5 pr-1"
            >
              <button
                type="button"
                onClick={() => setStatusFilter((f) => (f === 'due' ? 'all' : 'due'))}
                className={cx(
                  'menu-item-interactive h-8 px-2.5 rounded-full text-xs shrink-0 flex items-center gap-1 transition whitespace-nowrap cursor-pointer border',
                  statusFilter === 'due'
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)] font-semibold'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] font-medium',
                )}
              >
                <span className={cx('h-1.5 w-1.5 rounded-full', statusFilter === 'due' ? 'bg-current' : 'bg-emerald-500')} />
                <span>Due Now</span>
                <span className="text-[11px] font-mono opacity-80">({triageCounts.due})</span>
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter((f) => (f === 'new' ? 'all' : 'new'))}
                className={cx(
                  'menu-item-interactive h-8 px-2.5 rounded-full text-xs shrink-0 flex items-center gap-1 transition whitespace-nowrap cursor-pointer border',
                  statusFilter === 'new'
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)] font-semibold'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] font-medium',
                )}
              >
                <span className={cx('h-1.5 w-1.5 rounded-full', statusFilter === 'new' ? 'bg-current' : 'bg-sky-400')} />
                <span>New</span>
                <span className="text-[11px] font-mono opacity-80">({triageCounts.newDecks})</span>
              </button>

              {folders.length > 0 && (
                <div className="w-px h-4 bg-[var(--border-subtle)] shrink-0 mx-0.5" aria-hidden="true" />
              )}

              {folders.length > 0 && (
                <button
                  type="button"
                  data-active={activeFolderId === null || activeFolderId === undefined ? 'true' : undefined}
                  onClick={() => onSelectFolder?.(null)}
                  className={cx(
                    'menu-item-interactive h-8 px-3 rounded-full text-xs shrink-0 flex items-center gap-1.5 transition whitespace-nowrap cursor-pointer',
                    activeFolderId === null || activeFolderId === undefined
                      ? 'bg-[var(--accent)] text-[var(--accent-foreground)] font-semibold shadow-xs'
                      : 'bg-[var(--surface-card)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium hover:text-[var(--text-primary)]',
                  )}
                >
                  <span>All Courses</span>
                  <span className="text-[11px] font-mono opacity-80">({allDecks.length})</span>
                </button>
              )}

              {courseFolderMetrics.map(({ folder, decksCount, dueCount, courseColor }) => {
                const isSelected = activeFolderId === folder.id;
                return (
                  <button
                    key={`mobile-pill-${folder.id}`}
                    type="button"
                    data-active={isSelected ? 'true' : undefined}
                    onClick={() => onSelectFolder?.(isSelected ? null : folder.id)}
                    className={cx(
                      'menu-item-interactive h-8 px-3 rounded-full text-xs shrink-0 flex items-center gap-1.5 transition whitespace-nowrap cursor-pointer',
                      isSelected
                        ? 'bg-[var(--accent)] text-[var(--accent-foreground)] font-semibold shadow-xs'
                        : 'bg-[var(--surface-card)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium hover:text-[var(--text-primary)]',
                    )}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: isSelected ? 'currentColor' : courseColor.accent }}
                    />
                    <span>{folder.name}</span>
                    <span className="text-[11px] font-mono opacity-80">({decksCount})</span>
                    {dueCount > 0 && (
                      <span className={cx('text-[11px] font-mono font-bold', isSelected ? 'text-[var(--accent-foreground)]/90' : 'text-amber-400')}>
                        · {dueCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {mobilePillsCanScrollRight && (
              <button
                type="button"
                onClick={() => mobilePillsRef.current?.scrollBy({ left: 140, behavior: 'smooth' })}
                aria-label="Scroll courses right"
                className="shrink-0 h-8 w-8 flex items-center justify-center rounded-full text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Desktop Unified Glass Control Bar (>= 640px) */}
        <div className="hidden sm:flex glass-panel relative overflow-hidden rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 shadow-card items-center justify-between gap-3">
          {/* Liquid glass top specular line */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 dark:via-white/10 to-transparent" />

          {/* Search Input */}
          <div className="menu-item-interactive relative flex-1 w-full sm:max-w-xs lg:max-w-sm min-w-0">
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 flex items-center justify-center">
              <AnimatedMenuIcon icon={Search} type="search" className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search decks & cards..."
              className="w-full h-9 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-inset)] py-1.5 pl-9 pr-8 text-xs text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              aria-label="Search study sets or cards"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 h-6 w-6 inline-flex items-center justify-center rounded-full text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                aria-label="Clear search"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Controls: Sort, View Toggle, Weak Spots, Exam Target */}
          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap justify-end shrink-0">
            {/* Sort Selector */}
            <div className="flex items-center gap-1 shrink-0">
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="h-9 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-inset)] py-1.5 px-3.5 text-xs font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none cursor-pointer"
                aria-label="Sort study sets by"
              >
                <option value="custom">Custom Order (Drag)</option>
                <option value="oldest">Date Created (Oldest to Newest)</option>
                <option value="newest">Date Created (Newest to Oldest)</option>
                <option value="due">Most Due</option>
                <option value="mastery">Mastery %</option>
                <option value="cards">Total Cards</option>
                <option value="name">Alphabetical</option>
              </select>
            </div>

            {/* View Mode Toggle: Grid vs Table */}
            <div className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={cx(
                  'menu-item-interactive h-8 w-8 inline-flex items-center justify-center rounded-full transition cursor-pointer',
                  viewMode === 'grid'
                    ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]',
                )}
                title="Grid View"
                aria-label="Grid View"
              >
                <AnimatedMenuIcon icon={LayoutGrid} type="gamepad" className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={cx(
                  'menu-item-interactive h-8 w-8 inline-flex items-center justify-center rounded-full transition cursor-pointer',
                  viewMode === 'table'
                    ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]',
                )}
                title="Compact Table View"
                aria-label="Compact Table View"
              >
                <AnimatedMenuIcon icon={Table2} type="document" className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Weak spots pill */}
            {onOpenWeakSpots && isFeatureEnabled('weakSpots') && (
              <button
                type="button"
                data-testid="library-weak-spots-btn"
                onClick={onOpenWeakSpots}
                className="menu-item-interactive fire-button-lightup inline-flex h-9 w-9 items-center justify-center rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 transition shrink-0 cursor-pointer"
                title="View memory leeches and hardest cards"
                aria-label="Weak spots"
              >
                <AnimatedMenuIcon type="weakspot" className="h-4 w-4 text-amber-400" />
                <span className="sr-only">Weak spots</span>
              </button>
            )}

            {/* Exam Target pill */}
            {activeFolder && (
              <button
                type="button"
                onClick={() => setExamModalFolder(activeFolder)}
                className="menu-item-interactive inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-3.5 py-1 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 transition shrink-0 cursor-pointer"
                title="Configure Course Exam Target"
              >
                <AnimatedMenuIcon icon={Calendar} type="calendar" className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                <span>{selectedFolderExamMetrics ? `${selectedFolderExamMetrics.daysRemaining}d to Exam` : 'Set Exam'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Desktop Quick Status Triage Pills (>= 640px) */}
        <div className="hidden sm:flex items-center gap-1.5 flex-wrap">
          {(
            [
              { id: 'all', label: 'All Sets', count: triageCounts.all },
              { id: 'due', label: 'Due Now', count: triageCounts.due },
              { id: 'new', label: 'New', count: triageCounts.newDecks },
              { id: 'mastered', label: 'Mastered', count: triageCounts.mastered },
            ] as const
          ).map((pill) => {
            const active = statusFilter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                data-testid={`library-filter-${pill.id}`}
                onClick={() => setStatusFilter(pill.id)}
                className={cx(
                  'menu-item-interactive inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition cursor-pointer',
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)] font-semibold'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]',
                )}
              >
                <span>{pill.label}</span>
                <span className="font-mono text-[10px] opacity-80 tabular-nums">{pill.count}</span>
              </button>
            );
          })}
        </div>

        {/* Selected Course Exam Countdown & Pacing Banner */}
        {activeFolder && selectedFolderExamMetrics && (
          <div className="relative mt-2 overflow-hidden rounded-2xl border border-white/[0.08] bg-[rgba(10,12,16,0.6)] backdrop-blur-md p-3.5 sm:p-4 shadow-card">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 to-transparent" />
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Calendar className="h-4 w-4 text-[var(--accent)]" />
                  <h4 className="font-bold text-sm text-[var(--text-primary)]">
                    {selectedFolderExamMetrics.config.examName}
                  </h4>
                  <span
                    className={cx(
                      'px-2 py-0.5 rounded-full text-[10px] font-mono font-bold',
                      selectedFolderExamMetrics.examStatus === 'urgent' && 'bg-rose-500/20 text-rose-300 border border-rose-500/40 animate-pulse',
                      selectedFolderExamMetrics.examStatus === 'approaching' && 'bg-amber-500/20 text-amber-300 border border-amber-500/40',
                      selectedFolderExamMetrics.examStatus === 'complete' && 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40',
                      selectedFolderExamMetrics.examStatus === 'on-track' && 'bg-sky-500/20 text-sky-300 border border-sky-500/40',
                    )}
                  >
                    {selectedFolderExamMetrics.isPast ? 'Exam Past' : `${selectedFolderExamMetrics.daysRemaining} Days Left`}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)] font-mono">
                  Target: {selectedFolderExamMetrics.config.targetDate} · Pace req: ~{selectedFolderExamMetrics.requiredDailyPace} new/day ({selectedFolderExamMetrics.coveragePercent}% mastered)
                </p>
              </div>
              <div className="flex items-center gap-2">
                {sortedRows.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onOpen(sortedRows[0].deck.id, 'review')}
                    className="btn-primary min-h-[44px] h-11 sm:min-h-[32px] sm:h-8 px-3 text-xs font-bold"
                  >
                    Study for Exam
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setExamModalFolder(activeFolder)}
                  className="btn-secondary min-h-[44px] h-11 sm:min-h-[32px] sm:h-8 px-3 text-xs font-medium cursor-pointer"
                >
                  Edit Target
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* -------------------------------------------------------------------------------------- */}
      {/* 2. DECKS: GRID VIEW OR COMPACT TABLE VIEW                                              */}
      {/* -------------------------------------------------------------------------------------- */}
      {sortedRows.length === 0 && matchingCards.length === 0 ? (
        <div className="relative overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-12 text-center shadow-card space-y-3">
          <Layers className="mx-auto h-10 w-10 text-[var(--text-tertiary)]" />
          <h3 className="font-sans text-base font-bold text-[var(--text-primary)]">
            {searchQuery ? `No decks or flashcards match "${searchQuery}"` : 'Your library is quiet'}
          </h3>
          <p className="text-xs text-[var(--text-secondary)] max-w-sm mx-auto">
            {searchQuery
              ? 'Try searching for different keywords or clear the filter.'
              : 'Create a deck or paste CSV questions from NotebookLM to begin spaced repetition.'}
          </p>
          {searchQuery ? (
            <button
              onClick={() => setSearchQuery('')}
              className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition cursor-pointer"
            >
              Clear search
            </button>
          ) : (
            <button
              onClick={onImport}
              className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-xl border border-[var(--accent)] bg-[var(--accent)] px-3.5 py-1.5 text-xs font-bold text-[var(--accent-foreground)] transition cursor-pointer"
            >
              <FileUp className="h-3.5 w-3.5" />
              <span>Import deck</span>
            </button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        /* GRID VIEW */
        <section className="space-y-2.5">
          {canDragReorder && (
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div className="flex items-center gap-2">
                <h2 className="font-sans text-xs sm:text-sm font-bold text-[var(--text-primary)] font-mono">
                  {activeFolder ? `${activeFolder.name} Decks` : 'Decks'}
                </h2>
                <span className="text-xs text-[var(--text-secondary)] font-mono tabular-nums">
                  ({renderedGridRows.length})
                </span>
                {deckReorder.arrangeMode && (
                  <span className="hidden sm:inline text-[11px] font-mono text-[var(--accent)]">
                    · Drag or tap ↑↓ to reorder
                  </span>
                )}
              </div>
              <button
                type="button"
                data-testid="library-reorder-decks-btn"
                onClick={() => (arrangeMode ? exitArrangeMode() : enterArrangeMode())}
                aria-pressed={arrangeMode}
                className={cx(
                  'menu-item-interactive min-h-[36px] sm:min-h-0 px-3.5 py-1.5 inline-flex items-center justify-center gap-1.5 rounded-full border text-xs font-semibold transition duration-150 cursor-pointer',
                  arrangeMode
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-[var(--accent)] shadow-xs'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
                title={arrangeMode ? 'Finish reordering sets' : 'Reorder sets like widgets'}
              >
                {arrangeMode ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Done</span>
                  </>
                ) : (
                  <>
                    <GripVertical className="h-3.5 w-3.5" />
                    <span>Reorder</span>
                  </>
                )}
              </button>
            </div>
          )}

          {isGroupedByCourse && groupedDeckSections ? (
            <div className="space-y-5">
              {groupedDeckSections.map((section) => {
                const isCollapsed = Boolean(collapsedCourses[section.id]);
                return (
                  <div key={section.id} className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-1.5 px-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedCourses((prev) => ({ ...prev, [section.id]: !prev[section.id] }))
                        }
                        aria-expanded={!isCollapsed}
                        className="flex items-center gap-2 min-w-0 text-left cursor-pointer group"
                      >
                        <ChevronDown
                          className={cx(
                            'h-3.5 w-3.5 text-[var(--text-tertiary)] transition-transform duration-150 shrink-0',
                            isCollapsed && '-rotate-90',
                          )}
                        />
                        {section.courseColor ? (
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: section.courseColor.accent }}
                          />
                        ) : (
                          <Layers className="h-3.5 w-3.5 text-[var(--text-tertiary)] shrink-0" />
                        )}
                        <span className="font-sans text-xs sm:text-sm font-bold text-[var(--text-primary)] truncate group-hover:text-[var(--accent)] transition-colors">
                          {section.folder ? section.folder.name : 'Standalone'}
                        </span>
                        <span className="text-[11px] font-mono text-[var(--text-tertiary)] tabular-nums shrink-0">
                          {section.rows.length} {section.rows.length === 1 ? 'set' : 'sets'} · {section.masteryPct}%
                        </span>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        {section.totalDue > 0 && (
                          <span className="rounded-full px-2 py-0.5 text-[10px] font-bold font-mono bg-[var(--state-review)]/15 text-[var(--state-review)] border border-[var(--state-review)]/30 tabular-nums">
                            {section.totalDue} due
                          </span>
                        )}
                        {section.folder && (
                          <button
                            type="button"
                            onClick={() => onSelectFolder?.(section.folder!.id)}
                            className="text-[11px] font-mono font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                          >
                            Open
                          </button>
                        )}
                      </div>
                    </div>

                    {!isCollapsed && (
                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 sm:gap-4 items-start">
                        <AnimatePresence initial={false}>
                          {section.rows.map((row, idx) => renderDeckCard(row, idx, true))}
                        </AnimatePresence>
                      </div>
                    )}
                  </div>
                );
              })}

              {/* "+ Drop CSV to Add Deck" Card */}
              <button
                onClick={onImport}
                className="menu-item-interactive group w-full flex flex-row sm:flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-4 py-3 sm:p-6 sm:min-h-[160px] text-left sm:text-center transition hover:border-[var(--accent)] hover:bg-[var(--accent-subtle)] focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
              >
                <div className="flex h-9 w-9 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-card)] text-[var(--text-secondary)] transition group-hover:scale-110 group-hover:bg-[var(--accent)] group-hover:text-[var(--accent-foreground)] shadow-xs">
                  <AnimatedMenuIcon icon={FileUp} type="upload" className="h-4 w-4 sm:h-5 sm:w-5" />
                </div>
                <div className="min-w-0 flex-1 sm:flex-initial">
                  <p className="font-sans font-bold text-xs sm:text-sm text-[var(--text-primary)]">
                    + Drop CSV to Add Deck
                  </p>
                  <p className="mt-0.5 sm:mt-1 text-[11px] sm:text-xs text-[var(--text-secondary)]">
                    Gemini Notebook 2-column format
                  </p>
                </div>
                <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-[var(--accent-subtle)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent)]">
                  <AnimatedMenuIcon icon={Sparkles} type="sparkles" className="h-3 w-3" /> One-drop import
                </span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 sm:gap-4 items-start">
              <AnimatePresence initial={false}>
                {renderedGridRows.map((row, i) => renderDeckCard(row, i, false))}
              </AnimatePresence>

              {/* "+ Drop CSV to Add Deck" Card */}
              <button
                onClick={onImport}
                className="menu-item-interactive group flex flex-row sm:flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-4 py-3 sm:p-6 sm:min-h-[180px] text-left sm:text-center transition hover:border-[var(--accent)] hover:bg-[var(--accent-subtle)] focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
              >
                <div className="flex h-9 w-9 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-card)] text-[var(--text-secondary)] transition group-hover:scale-110 group-hover:bg-[var(--accent)] group-hover:text-[var(--accent-foreground)] shadow-xs">
                  <AnimatedMenuIcon icon={FileUp} type="upload" className="h-4 w-4 sm:h-5 sm:w-5" />
                </div>
                <div className="min-w-0 flex-1 sm:flex-initial">
                  <p className="font-sans font-bold text-xs sm:text-sm text-[var(--text-primary)]">
                    + Drop CSV to Add Deck
                  </p>
                  <p className="mt-0.5 sm:mt-1 text-[11px] sm:text-xs text-[var(--text-secondary)]">
                    Gemini Notebook 2-column format
                  </p>
                </div>
                <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-[var(--accent-subtle)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent)]">
                  <AnimatedMenuIcon icon={Sparkles} type="sparkles" className="h-3 w-3" /> One-drop import
                </span>
              </button>
            </div>
          )}

          {dragOverlay && draggedRow && (
            <div
              data-testid="library-widget-drag-overlay"
              style={{
                position: 'fixed',
                left: dragOverlay.x - dragOverlay.offsetX,
                top: dragOverlay.y - dragOverlay.offsetY,
                width: dragOverlay.width,
                height: dragOverlay.height,
                zIndex: 60,
                pointerEvents: 'none',
                transform: 'scale(1.03) rotate(0.75deg)',
              }}
              className="liquid-glass-deck-card rounded-2xl border border-[var(--accent)] bg-[var(--surface-card)]/95 backdrop-blur-xl p-3 sm:p-5 shadow-2xl flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)] border border-[var(--border-subtle)]">
                    {draggedRow.parentFolder?.name ?? 'Standalone'}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[var(--accent)]">
                    <GripVertical className="h-3.5 w-3.5" />
                    Moving
                  </span>
                </div>
                <h3 className="font-sans text-base sm:text-lg font-bold text-left line-clamp-2 leading-snug text-[var(--text-primary)]">
                  {draggedRow.deck.name}
                </h3>
              </div>
              <div className="text-[11px] font-mono text-[var(--text-muted)]">
                Drop onto any slot or course card
              </div>
            </div>
          )}

          {/* Floating Apple-widget "Done" Bar when in Arrange/Jiggle Mode */}
          {deckReorder.arrangeMode && (
            <div
              data-testid="library-arrange-done-bar"
              className="fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 rounded-md border border-stone-300 dark:border-stone-700 bg-[var(--surface-elevated)]/95 backdrop-blur-md px-3.5 py-2 shadow-lg"
            >
              <span className="text-xs font-mono text-[var(--text-primary)] whitespace-nowrap">
                Reordering sets · Drag or tap ↑↓
              </span>
              <button
                type="button"
                data-testid="library-arrange-done-btn"
                onClick={() => deckReorder.exitArrangeMode()}
                className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-3 py-1 text-xs font-bold text-[var(--accent-foreground)] shadow-xs transition hover:opacity-90 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Done</span>
              </button>
            </div>
          )}
        </section>
      ) : (
        /* COMPACT TABLE VIEW */
        <div className="relative overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-card">
          {(tableCanScrollLeft || tableCanScrollRight) && (
            <div className="sm:hidden flex items-center justify-between px-3 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[11px] font-mono text-[var(--text-secondary)]">
              <span>Table columns scrollable</span>
              {tableCanScrollRight && (
                <span className="inline-flex items-center gap-1 text-[var(--accent)] font-semibold">
                  Swipe <ChevronRight className="h-3 w-3" />
                </span>
              )}
            </div>
          )}
          <div ref={tableScrollRef} className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)] select-none">
                  <th className="py-3 px-4 font-semibold">Deck Name</th>
                  <th className="py-3 px-3 font-semibold">Course</th>
                  <th className="py-3 px-2.5 font-semibold text-center">New</th>
                  <th className="py-3 px-2.5 font-semibold text-center">Learn</th>
                  <th className="py-3 px-2.5 font-semibold text-center">Due</th>
                  <th className="py-3 px-4 font-semibold min-w-[120px]">Mastery</th>
                  <th className="py-3 px-4 font-semibold text-right min-w-[200px]">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {sortedRows.map(({ deck, parentFolder, counts }) => {
                  const due = counts.totalDue;
                  const courseColor = parentFolder ? getCourseColor(parentFolder.color) : null;
                  const masteryPct = counts.masteryPct;

                  return (
                    <tr
                      key={deck.id}
                      onClick={() =>
                        onOpenStudyOptions ? onOpenStudyOptions(deck) : onOpen(deck.id, 'review')
                      }
                      className="group hover:bg-[var(--surface-subtle)] transition cursor-pointer"
                    >
                      {/* Deck Name & Description */}
                      <td className="py-3 px-4 max-w-xs">
                        <div className="font-sans font-bold text-sm text-[var(--text-primary)] group-hover:text-[var(--accent)] transition truncate">
                          {deck.name}
                        </div>
                        {deck.description && (
                          <div className="text-[11px] text-[var(--text-secondary)] truncate">
                            {deck.description}
                          </div>
                        )}
                      </td>

                      {/* Course Badge */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        {parentFolder && courseColor ? (
                          <span
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectFolder?.(parentFolder.id);
                            }}
                            className={cx(
                              'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider border cursor-pointer',
                              courseColor.text,
                              courseColor.border,
                              courseColor.bgSubtle,
                            )}
                          >
                            {parentFolder.name}
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono text-[var(--text-tertiary)] uppercase">
                            Standalone
                          </span>
                        )}
                      </td>

                      {/* New Count */}
                      <td className="py-3 px-2.5 text-center font-mono font-semibold tabular-nums text-sky-500 dark:text-sky-400">
                        {counts.new}
                      </td>

                      {/* Learn Count */}
                      <td className="py-3 px-2.5 text-center font-mono font-semibold tabular-nums text-amber-500 dark:text-amber-400">
                        {counts.learning}
                      </td>

                      {/* Due Count */}
                      <td className="py-3 px-2.5 text-center font-mono font-bold tabular-nums text-emerald-500 dark:text-emerald-400">
                        {counts.review}
                      </td>

                      {/* Mastery Progress Bar */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-20 rounded-full bg-[var(--surface-inset)] border border-[var(--border-subtle)] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                              style={{ width: `${masteryPct}%` }}
                            />
                          </div>
                          <span className="font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                            {masteryPct}%
                          </span>
                        </div>
                      </td>

                      {/* 1-Click Launch Buttons */}
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onOpenStudyOptions) onOpenStudyOptions(deck);
                              else onOpen(deck.id, 'review');
                            }}
                            className="menu-item-interactive btn-primary min-h-[44px] h-11 sm:!min-h-[30px] sm:h-auto !py-1 !px-2.5 text-xs font-semibold cursor-pointer"
                          >
                            <AnimatedMenuIcon icon={Brain} type="brain" className="h-3 w-3" />
                            <span>{due > 0 ? <>Study <AnimatedCountBadge count={due} /></> : 'Study'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpen(deck.id, 'learn');
                            }}
                            className="menu-item-interactive min-h-[44px] min-w-[44px] h-11 w-11 sm:min-h-0 sm:min-w-0 sm:h-auto sm:w-auto inline-flex items-center justify-center sm:p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-indigo-400 hover:text-indigo-300 transition cursor-pointer"
                            title="Learn Mode (Adaptive mastery)"
                            aria-label="Learn Mode"
                          >
                            <AnimatedMenuIcon icon={GraduationCap} type="learn" className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpen(deck.id, 'test');
                            }}
                            className="menu-item-interactive min-h-[44px] min-w-[44px] h-11 w-11 sm:min-h-0 sm:min-w-0 sm:h-auto sm:w-auto inline-flex items-center justify-center sm:p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-emerald-400 hover:text-emerald-300 transition cursor-pointer"
                            title="Practice Test"
                            aria-label="Practice Test"
                          >
                            <AnimatedMenuIcon icon={ClipboardCheck} type="test" className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpen(deck.id, 'blocks');
                            }}
                            className="menu-item-interactive min-h-[44px] min-w-[44px] h-11 w-11 sm:min-h-0 sm:min-w-0 sm:h-auto sm:w-auto inline-flex items-center justify-center sm:p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-fuchsia-400 hover:text-fuchsia-300 transition cursor-pointer"
                            title="Blocks Puzzle Game"
                            aria-label="Blocks Game"
                          >
                            <AnimatedMenuIcon icon={Grid2X2} type="gamepad" className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpen(deck.id, 'flashcards');
                            }}
                            className="menu-item-interactive min-h-[44px] min-w-[44px] h-11 w-11 sm:min-h-0 sm:min-w-0 sm:h-auto sm:w-auto inline-flex items-center justify-center sm:p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                            title="Casual Flashcards"
                            aria-label="Casual Flashcards"
                          >
                            <AnimatedMenuIcon icon={BookOpen} type="cards" className="h-3 w-3" />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpen(deck.id, 'match');
                            }}
                            className="menu-item-interactive min-h-[44px] min-w-[44px] h-11 w-11 sm:min-h-0 sm:min-w-0 sm:h-auto sm:w-auto inline-flex items-center justify-center sm:p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                            title="Match Game"
                            aria-label="Match Game"
                          >
                            <AnimatedMenuIcon icon={LayoutGrid} type="gamepad" className="h-3 w-3" />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpen(deck.id, 'browse');
                            }}
                            className="menu-item-interactive min-h-[44px] min-w-[44px] h-11 w-11 sm:min-h-0 sm:min-w-0 sm:h-auto sm:w-auto inline-flex items-center justify-center sm:p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                            title="Cards"
                            aria-label="Cards"
                          >
                            <AnimatedMenuIcon icon={Table2} type="document" className="h-3 w-3" />
                            <span className="sr-only">Cards</span>
                            <span className="sr-only">Edit</span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSettings(deck.id);
                            }}
                            className="menu-item-interactive min-h-[44px] min-w-[44px] h-11 w-11 sm:min-h-0 sm:min-w-0 sm:h-auto sm:w-auto inline-flex items-center justify-center sm:p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition cursor-pointer"
                            title="Deck Settings"
                            aria-label="Deck Settings"
                          >
                            <AnimatedMenuIcon icon={Settings2} type="settings" className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* -------------------------------------------------------------------------------------- */}
      {/* 3. DEEP CARD SEARCH RESULTS (Matches inside flashcards)                                */}
      {/* -------------------------------------------------------------------------------------- */}
      {matchingCards.length > 0 && (
        <section className="space-y-3 pt-6 border-t border-[var(--border-subtle)]">
          <div className="flex items-center justify-between px-0.5">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--accent)] font-semibold">
                Flashcard Matches
              </span>
              <h2 className="font-sans text-sm sm:text-base font-bold text-[var(--text-primary)]">
                Matching Flashcards ({matchingCards.length})
              </h2>
            </div>
            {matchingCards.length > 50 && (
              <span className="text-xs font-mono text-[var(--text-tertiary)]">
                Showing top 50 of {matchingCards.length}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {matchingCards.slice(0, 50).map(({ card, deck, folder }) => {
              const courseColor = folder ? getCourseColor(folder.color) : null;

              return (
                <div
                  key={`${deck.id}-${card.id}`}
                  className="group relative flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3.5 sm:p-4 shadow-card hover:border-[var(--accent)]/40 transition space-y-2.5"
                >
                  {/* Top card metadata: Course/Deck tag & State */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {folder && courseColor ? (
                        <span
                          className={cx(
                            'rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider border truncate',
                            courseColor.text,
                            courseColor.border,
                            courseColor.bgSubtle,
                          )}
                        >
                          {folder.name}
                        </span>
                      ) : null}
                      <span className="text-[11px] font-mono text-[var(--text-secondary)] truncate">
                        {deck.name}
                      </span>
                    </div>

                    <div className="text-[10px] font-mono text-[var(--text-tertiary)] tabular-nums shrink-0">
                      {`Reps: ${card.reps} · Interval: ${card.interval}d`}
                    </div>
                  </div>

                  {/* Question & Answer Preview */}
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-[var(--text-primary)] line-clamp-2 leading-snug">
                      <span className="font-mono text-[10px] text-[var(--text-tertiary)] uppercase mr-1">
                        Q:
                      </span>
                      {card.front}
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] line-clamp-2 leading-snug pl-2 border-l border-[var(--border-subtle)]">
                      <span className="font-mono text-[10px] text-[var(--text-tertiary)] uppercase mr-1">
                        A:
                      </span>
                      {card.back}
                    </div>
                  </div>

                  {/* Actions: Edit card & Open in Browse */}
                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingCard({
                          card,
                          deckId: deck.id,
                          deckName: deck.name,
                        })
                      }
                      className="menu-item-interactive min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                      title="Edit this card directly"
                    >
                      <AnimatedMenuIcon icon={Edit3} type="document" className="h-3 w-3" />
                      <span>Edit card</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpen(deck.id, 'browse', card.id)}
                      className="menu-item-interactive min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                      title="Open in deck card browser"
                    >
                      <AnimatedMenuIcon icon={ExternalLink} type="default" className="h-3 w-3" />
                      <span>Open in Cards</span>
                      <span className="sr-only">Open in Browse</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* -------------------------------------------------------------------------------------- */}
      {/* 4. EDIT CARD MODAL FOR DIRECT EDITING                                                   */}
      {/* -------------------------------------------------------------------------------------- */}
      {editingCard && (
        <EditCardModal
          open={!!editingCard}
          card={editingCard.card}
          deckName={editingCard.deckName}
          onClose={() => setEditingCard(null)}
          onSave={handleSaveCard}
          onDelete={handleDeleteCard}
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
        initialFolderId={activeFolderId}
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
          onSaved={() => {
            setExamNonce((n) => n + 1);
          }}
          onLaunchSpeedrun={onStartExamSpeedrun}
        />
      )}
      <RecycleBinModal
        open={recycleBinOpen}
        onClose={() => setRecycleBinOpen(false)}
      />
      <DuplicateCleanupModal
        open={duplicateCleanupOpen}
        onClose={() => setDuplicateCleanupOpen(false)}
        decks={scopedDecks.filter((d) => !isTemporarySetForDedupe(d))}
        scopeTitle={scopeTitle}
        allowCrossDeck
      />

      {/* Deduplicate Sets Verification Modal */}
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
            The following duplicate study sets were detected. Merging keeps the primary set with all unique cards and highest SRS progress, saves an automatic backup snapshot, and deletes the listed duplicate set(s).
          </p>
          <div className="space-y-3 max-h-[50vh] overflow-y-auto pr-1">
            {dedupePreview.map(({ group, primary, duplicatesToDelete }) => (
              <div
                key={group.id}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    {group.folderName ? `${group.folderName} · ` : ''}{group.canonicalName}
                  </span>
                  <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 text-[10px] font-mono font-semibold text-amber-300">
                    {group.uniqueCardCount} unique cards after merge
                  </span>
                </div>
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5">
                    <span className="font-semibold text-emerald-300">Keep (Primary): {primary.name}</span>
                    <span className="font-mono text-[11px] text-emerald-200/80 tabular-nums">
                      {primary.cards.length} {primary.cards.length === 1 ? 'card' : 'cards'}
                    </span>
                  </div>
                  {duplicatesToDelete.map((dup) => (
                    <div
                      key={dup.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-1.5"
                    >
                      <span className="font-semibold text-rose-300">Delete Duplicate: {dup.name}</span>
                      <span className="font-mono text-[11px] text-rose-200/80 tabular-nums">
                        {dup.cards.length} {dup.cards.length === 1 ? 'card' : 'cards'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}
