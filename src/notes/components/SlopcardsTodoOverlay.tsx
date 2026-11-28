import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import {
  CheckSquare,
  ChevronDown,
  FileText,
  Layers,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useNotes } from '../data/NotesContext';
import {
  SLOPCARDS_LABEL_COLOR_META,
  SLOPCARDS_TASK_TEMPLATES,
  getTodayIsoDate,
  isSlopcardsTaskOverdue,
  type SlopcardsLabelColorKey,
  type SlopcardsTaskPriority,
  type SlopcardsTodoTask,
} from '../sync/slopcardsTasks';
import { TodoAnimatedItem } from './todo/TodoAnimatedItem';
import { TodoGlassDatePopover, TodoGlassSelect } from './todo/TodoGlassControls';
import { TodoTaskComposer, type AddSlopcardsTaskInput } from './todo/TodoTaskComposer';

interface SlopcardsTodoOverlayProps {
  open: boolean;
  onClose: () => void;
  onOpenSettings?: () => void;
  onOpenNoteTags?: () => void;
}

type TaskView = 'all' | 'today' | 'unlabeled' | string;
type StatusFilter = 'open' | 'overdue' | 'done' | 'all';
type SortMode = 'manual' | 'due' | 'priority';

const PRIORITY_ORDER: Record<SlopcardsTaskPriority, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

const STATUS_OPTIONS: ReadonlyArray<{ value: StatusFilter; label: string }> = [
  { value: 'open', label: 'Open' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'done', label: 'Done' },
  { value: 'all', label: 'All' },
];

const SORT_OPTIONS: ReadonlyArray<{ value: SortMode; label: string }> = [
  { value: 'manual', label: 'Manual' },
  { value: 'due', label: 'Due' },
  { value: 'priority', label: 'Priority' },
];

const COLOR_KEYS: SlopcardsLabelColorKey[] = [
  'coral',
  'sky',
  'emerald',
  'amber',
  'violet',
  'rose',
  'teal',
  'slate',
];

export function SlopcardsTodoOverlay({
  open,
  onClose,
  onOpenSettings,
  onOpenNoteTags,
}: SlopcardsTodoOverlayProps) {
  const {
    isAuthenticated,
    slopcardsTasks,
    slopcardsLabels,
    slopcardsTasksStatus,
    slopcardsTasksError,
    syncSlopcardsTasksNow,
    addSlopcardsTodo,
    updateSlopcardsTodo,
    toggleSlopcardsTodo,
    deleteSlopcardsTodo,
    clearCompletedSlopcardsTodos,
    reorderSlopcardsTodos,
    restoreSlopcardsTodos,
    insertPrebuiltSlopcardsTodo,
    addSlopcardsSubtask,
    toggleSlopcardsSubtask,
    updateSlopcardsSubtask,
    deleteSlopcardsSubtask,
    addSlopcardsLabel,
    updateSlopcardsLabel,
    deleteSlopcardsLabel,
  } = useNotes();

  const [view, setView] = useState<TaskView>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('open');
  const [sortBy, setSortBy] = useState<SortMode>('manual');
  const [completedOpen, setCompletedOpen] = useState(false);

  const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
  const [labelNameDraft, setLabelNameDraft] = useState('');
  const [labelsModalOpen, setLabelsModalOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);

  // Label manager state
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState<SlopcardsLabelColorKey>('violet');

  // Template picker state
  const [tplId, setTplId] = useState<(typeof SLOPCARDS_TASK_TEMPLATES)[number]['id']>('exam-prep');
  const [tplTitle, setTplTitle] = useState('');
  const [tplDueDate, setTplDueDate] = useState('');

  // Undo toast banner
  const [undoBanner, setUndoBanner] = useState<{
    message: string;
    snapshot: SlopcardsTodoTask[];
  } | null>(null);

  // Parked completed IDs so check/strike/flick animation finishes before moving to Completed
  const [parkedIds, setParkedIds] = useState<string[]>(() =>
    slopcardsTasks.filter((t) => t.done).map((t) => t.id),
  );
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverTaskId, setDragOverTaskId] = useState<string | null>(null);
  const [dragOverPosition, setDragOverPosition] = useState<'before' | 'after' | null>(null);

  useEffect(() => {
    const doneSet = new Set(slopcardsTasks.filter((t) => t.done).map((t) => t.id));
    setParkedIds((prev) => prev.filter((id) => doneSet.has(id)));
  }, [slopcardsTasks]);

  useEffect(() => {
    if (!undoBanner) return;
    const t = window.setTimeout(() => setUndoBanner(null), 5000);
    return () => window.clearTimeout(t);
  }, [undoBanner]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const prevOpenRef = useRef(false);

  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = open;
    if (open && !wasOpen && isAuthenticated) {
      void syncSlopcardsTasksNow();
    }
  }, [open, isAuthenticated, syncSlopcardsTasksNow]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (labelsModalOpen) setLabelsModalOpen(false);
        else if (templatesOpen) setTemplatesOpen(false);
        else onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, labelsModalOpen, templatesOpen]);

  useEffect(() => {
    if (view !== 'today' && view !== 'all' && view !== 'unlabeled') {
      if (!slopcardsLabels.some((l) => l.id === view)) {
        setView('all');
      }
    }
  }, [view, slopcardsLabels]);

  const todayStr = getTodayIsoDate();
  const defaultComposerSpace =
    view !== 'today' && view !== 'all' && view !== 'unlabeled' ? view : '';

  const counts = useMemo(() => {
    const openList = slopcardsTasks.filter((t) => !t.done);
    const byLabel: Record<string, number> = {};
    for (const l of slopcardsLabels) byLabel[l.id] = 0;
    let unlabeled = 0;
    for (const t of openList) {
      if (!t.space) unlabeled++;
      else byLabel[t.space] = (byLabel[t.space] ?? 0) + 1;
    }
    return {
      today: openList.filter((t) => !t.dueDate || t.dueDate <= todayStr).length,
      all: openList.length,
      unlabeled,
      byLabel,
    };
  }, [slopcardsTasks, slopcardsLabels, todayStr]);

  const { activeTasks, completedTasks } = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const viewFiltered = slopcardsTasks.filter((t) => {
      if (view === 'unlabeled') {
        if (t.space !== '') return false;
      } else if (view !== 'today' && view !== 'all') {
        if (t.space !== view) return false;
      } else if (view === 'today') {
        const dueTodayOrDateless = !t.dueDate || t.dueDate <= todayStr;
        const completedToday = t.done && t.completedDay === todayStr;
        if (!dueTodayOrDateless && !completedToday) return false;
      }
      if (q) {
        const inTitle = t.title.toLowerCase().includes(q);
        const inDetails = (t.details ?? '').toLowerCase().includes(q);
        const inSub = (t.subtasks ?? []).some((s) => s.title.toLowerCase().includes(q));
        if (!inTitle && !inDetails && !inSub) return false;
      }
      return true;
    });

    const sorted = [...viewFiltered].sort((a, b) => {
      if (sortBy === 'due') {
        const da = a.dueDate ? `${a.dueDate}T${a.dueTime ?? '23:59'}` : '9999-99-99';
        const db = b.dueDate ? `${b.dueDate}T${b.dueTime ?? '23:59'}` : '9999-99-99';
        if (da !== db) return da.localeCompare(db);
      } else if (sortBy === 'priority') {
        const diff = PRIORITY_ORDER[b.priority] - PRIORITY_ORDER[a.priority];
        if (diff !== 0) return diff;
      }
      return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
    });

    const parkedSet = new Set(parkedIds);

    if (statusFilter === 'overdue') {
      return {
        activeTasks: sorted.filter((t) => isSlopcardsTaskOverdue(t, todayStr)),
        completedTasks: [] as SlopcardsTodoTask[],
      };
    }
    if (statusFilter === 'done') {
      return {
        activeTasks: [] as SlopcardsTodoTask[],
        completedTasks: sorted.filter((t) => t.done),
      };
    }

    return {
      activeTasks: sorted.filter((t) => !(t.done && parkedSet.has(t.id))),
      completedTasks: sorted.filter((t) => t.done && parkedSet.has(t.id)),
    };
  }, [slopcardsTasks, view, todayStr, searchQuery, statusFilter, sortBy, parkedIds]);

  const handleAddTask = async (input: AddSlopcardsTaskInput) => {
    const created = await addSlopcardsTodo(input);
    if (view === 'today' && created.dueDate && created.dueDate > todayStr) {
      setView('all');
    } else if (view === 'unlabeled' && created.space !== '') {
      setView(created.space);
    } else if (
      view !== 'all' &&
      view !== 'today' &&
      view !== 'unlabeled' &&
      created.space !== view
    ) {
      setView(created.space || 'all');
    }
    if (statusFilter === 'done' || statusFilter === 'overdue') {
      setStatusFilter('open');
    }
  };

  const handleToggleDone = (task: SlopcardsTodoTask) => {
    const prevSnapshot = slopcardsTasks;
    const willBeDone = !task.done && !task.recurrence;
    void toggleSlopcardsTodo(task.id);
    if (willBeDone) {
      setUndoBanner({ message: `Done: "${task.title}"`, snapshot: prevSnapshot });
    }
  };

  const handleClearCompleted = () => {
    const prevSnapshot = slopcardsTasks;
    const spaceFilter =
      view === 'unlabeled'
        ? ''
        : view !== 'today' && view !== 'all'
          ? view
          : undefined;
    void clearCompletedSlopcardsTodos(spaceFilter);
    setUndoBanner({ message: 'Cleared completed tasks', snapshot: prevSnapshot });
  };

  const clearDragState = () => {
    setDraggedTaskId(null);
    setDragOverTaskId(null);
    setDragOverPosition(null);
  };

  const handleDragOverTask = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    if (!draggedTaskId || draggedTaskId === targetId) {
      setDragOverTaskId(null);
      setDragOverPosition(null);
      return;
    }
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const pos: 'before' | 'after' = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    setDragOverTaskId(targetId);
    setDragOverPosition(pos);
  };

  const handleDropOnTask = (targetId: string) => {
    if (!draggedTaskId || draggedTaskId === targetId) {
      clearDragState();
      return;
    }
    const ids = activeTasks.map((t) => t.id);
    const fromIdx = ids.indexOf(draggedTaskId);
    let toIdx = ids.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) {
      clearDragState();
      return;
    }
    ids.splice(fromIdx, 1);
    toIdx = ids.indexOf(targetId);
    const insertIdx = dragOverPosition === 'after' ? toIdx + 1 : toIdx;
    ids.splice(insertIdx, 0, draggedTaskId);
    void reorderSlopcardsTodos(ids);
    clearDragState();
  };

  const handleSettled = useCallback((id: string) => {
    setParkedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  const handleReverted = useCallback((id: string) => {
    setParkedIds((prev) => prev.filter((x) => x !== id));
  }, []);

  const groupedView = view === 'all' || view === 'today';

  const groupedOverdue = useMemo(
    () =>
      groupedView
        ? activeTasks.filter((t) => isSlopcardsTaskOverdue(t.done ? { ...t, done: false } : t, todayStr))
        : [],
    [groupedView, activeTasks, todayStr],
  );

  const groupedSections = useMemo(() => {
    if (!groupedView) return null;
    const overdueSet = new Set(groupedOverdue.map((t) => t.id));
    const rest = activeTasks.filter((t) => !overdueSet.has(t.id));
    const unlabeled = rest.filter((t) => !t.space);
    const labelGroups = slopcardsLabels
      .map((lbl) => ({
        label: lbl,
        tasks: rest.filter((t) => t.space === lbl.id),
      }))
      .filter((g) => g.tasks.length > 0);
    const knownIds = new Set(slopcardsLabels.map((l) => l.id));
    const orphan = rest.filter((t) => t.space && !knownIds.has(t.space));
    return { unlabeled: [...unlabeled, ...orphan], labelGroups };
  }, [groupedView, activeTasks, groupedOverdue, slopcardsLabels]);

  const commitLabelRename = (labelId: string, originalName: string) => {
    const trimmed = labelNameDraft.trim();
    if (trimmed && trimmed !== originalName) {
      void updateSlopcardsLabel(labelId, { name: trimmed });
    }
    setEditingLabelId(null);
  };

  const canDragTasks =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: fine)').matches
      : true;

  const renderTaskRow = (task: SlopcardsTodoTask, showSpaceBadge: boolean) => (
    <motion.div
      key={task.id}
      layout
      transition={{ type: 'spring', stiffness: 420, damping: 34, mass: 0.8 }}
    >
      <TodoAnimatedItem
        task={task}
        labels={slopcardsLabels}
        showSpaceBadge={showSpaceBadge}
        onToggleDone={handleToggleDone}
        onSettled={handleSettled}
        onReverted={handleReverted}
        onUpdate={(id, patch) => void updateSlopcardsTodo(id, patch)}
        onDelete={(id) => {
          const prev = slopcardsTasks;
          void deleteSlopcardsTodo(id);
          setUndoBanner({ message: 'Deleted', snapshot: prev });
        }}
        onAddSubtask={(id, title) => void addSlopcardsSubtask(id, title)}
        onUpdateSubtask={(id, subId, title) => void updateSlopcardsSubtask(id, subId, title)}
        onToggleSubtask={(id, subId) => void toggleSlopcardsSubtask(id, subId)}
        onDeleteSubtask={(id, subId) => void deleteSlopcardsSubtask(id, subId)}
        draggableProps={
          canDragTasks && sortBy === 'manual' && !task.done
            ? {
                draggable: true,
                onDragStart: () => setDraggedTaskId(task.id),
                onDragOver: (e) => handleDragOverTask(e, task.id),
                onDrop: (e) => {
                  e.preventDefault();
                  handleDropOnTask(task.id);
                },
                onDragEnd: clearDragState,
              }
            : undefined
        }
        isDragging={draggedTaskId === task.id}
        dropIndicator={dragOverTaskId === task.id ? dragOverPosition : null}
      />
    </motion.div>
  );

  const selectedTemplate =
    SLOPCARDS_TASK_TEMPLATES.find((t) => t.id === tplId) ?? SLOPCARDS_TASK_TEMPLATES[0];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          data-testid="slopcards-todo-overlay"
          data-modal-backdrop="true"
          data-popover-root="true"
          data-no-canvas-touch="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          onPointerDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--sn-backdrop)] p-0 backdrop-blur-md sm:p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 10 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="lg-surface-strong relative flex h-[100dvh] w-full flex-col gap-3 rounded-none p-4 text-[var(--sn-ink)] sn-safe-top sn-safe-bottom sm:h-[min(88dvh,820px)] sm:w-[min(96vw,1160px)] sm:rounded-[32px] sm:p-6"
          >
            {/* Row 1: Header */}
            <header className="flex shrink-0 items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <h2 className="sn-serif text-2xl font-semibold tracking-tight sm:text-[28px]">
                  To-Do List
                </h2>
                {!isAuthenticated && onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="rounded-full bg-[var(--sn-accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--sn-accent)]"
                  >
                    Sign in to sync
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSearchOpen((v) => !v)}
                  aria-label="Search tasks"
                  title="Search tasks"
                  className={`lg-orb h-8 w-8 ${searchOpen ? 'lg-orb-accent' : 'text-[var(--sn-muted)]'}`}
                >
                  <Search className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setFilterOpen((v) => !v)}
                  aria-label="Toggle filters"
                  title="Filters & sort"
                  className={`lg-orb h-8 w-8 ${
                    filterOpen || statusFilter !== 'open' || sortBy !== 'manual'
                      ? 'lg-orb-accent'
                      : 'text-[var(--sn-muted)]'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  data-testid="btn-sync-slopcards-todos"
                  onClick={() => void syncSlopcardsTasksNow({ force: true })}
                  aria-label="Sync To-Do List"
                  title="Sync with SlopCards"
                  className="lg-orb h-8 w-8 text-[var(--sn-muted)]"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${slopcardsTasksStatus === 'syncing' ? 'animate-spin' : ''}`}
                  />
                </button>
                {onOpenNoteTags && (
                  <button
                    type="button"
                    onClick={onOpenNoteTags}
                    className="lg-pill hidden h-8 items-center gap-1 px-2.5 text-[11px] font-medium text-[var(--sn-muted)] hover:text-[var(--sn-ink)] sm:inline-flex"
                  >
                    <Tag className="h-3 w-3" />
                    Note Tags
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close To-Do List"
                  className="lg-orb h-8 w-8 text-[var(--sn-muted)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </header>

            {/* Row 2: Uniform Label Pills */}
            <div
              role="tablist"
              aria-label="Task views"
              className="flex shrink-0 items-center gap-1.5 overflow-x-auto py-0.5 sn-scrollbar-thin"
            >
              <button
                type="button"
                role="tab"
                aria-selected={view === 'all'}
                onClick={() => setView('all')}
                className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition sm:px-3 ${
                  view === 'all'
                    ? 'border-[var(--sn-accent)] bg-[var(--sn-accent)] text-[var(--sn-accent-fg)]'
                    : 'border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                }`}
              >
                <span>All</span>
                {counts.all > 0 && <span className="font-mono text-[10px] opacity-75">{counts.all}</span>}
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={view === 'today'}
                onClick={() => setView('today')}
                className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition sm:px-3 ${
                  view === 'today'
                    ? 'border-[var(--sn-accent)] bg-[var(--sn-accent)] text-[var(--sn-accent-fg)]'
                    : 'border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                }`}
              >
                <span>Today</span>
                {counts.today > 0 && (
                  <span className="font-mono text-[10px] opacity-75">{counts.today}</span>
                )}
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={view === 'unlabeled'}
                aria-label="Unlabeled notes"
                title="Unlabeled notes"
                onClick={() => setView('unlabeled')}
                className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition ${
                  view === 'unlabeled'
                    ? 'border-[var(--sn-accent)] bg-[var(--sn-accent)] text-[var(--sn-accent-fg)]'
                    : 'border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                {counts.unlabeled > 0 && (
                  <span className="font-mono text-[10px] opacity-75">{counts.unlabeled}</span>
                )}
              </button>

              {slopcardsLabels.map((lbl) => {
                const active = view === lbl.id;
                const colorMeta =
                  SLOPCARDS_LABEL_COLOR_META[lbl.color] ?? SLOPCARDS_LABEL_COLOR_META.slate;
                const count = counts.byLabel[lbl.id] ?? 0;
                return (
                  <button
                    key={lbl.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setView(lbl.id)}
                    className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition sm:px-3 ${
                      active
                        ? 'border-[var(--sn-accent)] bg-[var(--sn-accent)] text-[var(--sn-accent-fg)]'
                        : 'border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${colorMeta.dotClass}`} />
                    <span>{lbl.name}</span>
                    {count > 0 && <span className="font-mono text-[10px] opacity-75">{count}</span>}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setLabelsModalOpen(true)}
                title="Manage labels"
                aria-label="Manage labels"
                className="lg-orb h-8 w-8 shrink-0 text-[var(--sn-muted)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Collapsible Search & Filter Strip */}
            {(searchOpen || filterOpen) && (
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                {searchOpen && (
                  <input
                    type="text"
                    autoFocus
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter tasks..."
                    className="lg-input h-8 min-w-[180px] flex-1 rounded-full px-3.5 text-xs"
                  />
                )}
                {filterOpen && (
                  <>
                    <TodoGlassSelect
                      value={statusFilter}
                      onChange={setStatusFilter}
                      options={STATUS_OPTIONS}
                      ariaLabel="Status"
                    />
                    <TodoGlassSelect
                      value={sortBy}
                      onChange={setSortBy}
                      options={SORT_OPTIONS}
                      ariaLabel="Sort"
                    />
                  </>
                )}
              </div>
            )}

            {slopcardsTasksError && isAuthenticated && (
              <div className="shrink-0 rounded-2xl bg-rose-500/10 px-3 py-1.5 text-xs text-rose-500">
                {slopcardsTasksError}
              </div>
            )}

            {/* Main 2-Column Workspace (Desktop/iPad) + Single-Column Mobile */}
            <div className="flex min-h-0 flex-1 flex-col gap-3 lg:grid lg:grid-cols-[minmax(0,1fr)_350px] lg:gap-6">
              {/* Mobile Bar Composer (< lg) */}
              <div className="shrink-0 space-y-2 lg:hidden">
                <TodoTaskComposer
                  defaultSpace={defaultComposerSpace}
                  labels={slopcardsLabels}
                  layout="bar"
                  onAddTask={(input) => void handleAddTask(input)}
                  onOpenTemplates={() => setTemplatesOpen(true)}
                />
              </div>

              {/* Left / Primary Scrollable Task List */}
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-0.5 sn-scrollbar-thin">
                <LayoutGroup>
                  {activeTasks.length === 0 && completedTasks.length === 0 ? (
                    <div className="py-12 text-center font-mono text-xs text-[var(--sn-subtle)]">
                      No tasks
                    </div>
                  ) : (
                    <>
                      {activeTasks.length > 0 &&
                        (groupedView && groupedSections ? (
                          <div className="space-y-3">
                            {groupedOverdue.length > 0 && (
                              <section className="space-y-1.5">
                                <div className="px-1 font-mono text-[10px] uppercase tracking-wider text-rose-500">
                                  Overdue
                                </div>
                                <div className="space-y-1.5">
                                  {groupedOverdue.map((t) => renderTaskRow(t, true))}
                                </div>
                              </section>
                            )}

                            {groupedSections.unlabeled.length > 0 && (
                              <section className="space-y-1.5">
                                {groupedSections.unlabeled.map((t) => renderTaskRow(t, false))}
                              </section>
                            )}

                            {groupedSections.labelGroups.map(({ label, tasks: groupTasks }) => {
                              const colorMeta =
                                SLOPCARDS_LABEL_COLOR_META[label.color] ??
                                SLOPCARDS_LABEL_COLOR_META.slate;
                              const isEditing = editingLabelId === label.id;
                              return (
                                <section key={label.id} className="space-y-1.5">
                                  <div className="flex items-center gap-1.5 px-1">
                                    <span className={`h-1.5 w-1.5 rounded-full ${colorMeta.dotClass}`} />
                                    {isEditing ? (
                                      <input
                                        type="text"
                                        autoFocus
                                        value={labelNameDraft}
                                        onChange={(e) => setLabelNameDraft(e.target.value)}
                                        onBlur={() => commitLabelRename(label.id, label.name)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') {
                                            e.preventDefault();
                                            commitLabelRename(label.id, label.name);
                                          } else if (e.key === 'Escape') {
                                            setEditingLabelId(null);
                                          }
                                        }}
                                        aria-label={`Rename ${label.name} label`}
                                        className="lg-input rounded-md border-[var(--sn-accent)] px-1.5 py-0.5 font-mono text-[11px] uppercase tracking-wider outline-none"
                                      />
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingLabelId(label.id);
                                          setLabelNameDraft(label.name);
                                        }}
                                        title="Click to rename label"
                                        className="cursor-text font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)] transition hover:text-[var(--sn-ink)]"
                                      >
                                        {label.name}
                                      </button>
                                    )}
                                  </div>
                                  <div className="space-y-1.5">
                                    {groupTasks.map((t) => renderTaskRow(t, false))}
                                  </div>
                                </section>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            {activeTasks.map((t) => renderTaskRow(t, false))}
                          </div>
                        ))}

                      {completedTasks.length > 0 && (
                        <div className="pt-2">
                          <div className="flex items-center justify-between px-1 pb-1.5">
                            <button
                              type="button"
                              onClick={() => setCompletedOpen((v) => !v)}
                              className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-[var(--sn-subtle)] hover:text-[var(--sn-ink)]"
                            >
                              <ChevronDown
                                className={`h-3.5 w-3.5 transition-transform ${
                                  completedOpen || statusFilter === 'done'
                                    ? 'rotate-0'
                                    : '-rotate-90'
                                }`}
                              />
                              <span>Completed ({completedTasks.length})</span>
                            </button>
                            <button
                              type="button"
                              onClick={handleClearCompleted}
                              className="text-[11px] font-medium text-[var(--sn-subtle)] hover:text-rose-500"
                            >
                              Clear completed
                            </button>
                          </div>
                          {(completedOpen || statusFilter === 'done') && (
                            <div className="space-y-1.5">
                              {completedTasks.map((t) => renderTaskRow(t, true))}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </LayoutGroup>
              </div>

              {/* Desktop/iPad Right Rail Composer (lg+) */}
              <aside className="hidden lg:block">
                <TodoTaskComposer
                  defaultSpace={defaultComposerSpace}
                  labels={slopcardsLabels}
                  layout="rail"
                  onAddTask={(input) => void handleAddTask(input)}
                  onOpenTemplates={() => setTemplatesOpen(true)}
                />
              </aside>
            </div>

            {/* Undo Toast Pill */}
            <AnimatePresence>
              {undoBanner && (
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 12 }}
                  className="lg-pill pointer-events-auto absolute bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 px-4 py-2 text-xs shadow-lg"
                >
                  <span>{undoBanner.message}</span>
                  <button
                    type="button"
                    onClick={() => {
                      const snap = undoBanner.snapshot;
                      setUndoBanner(null);
                      void restoreSlopcardsTodos(snap);
                    }}
                    className="font-semibold text-[var(--sn-accent)] hover:underline"
                  >
                    Undo
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Label Manager Modal */}
            <AnimatePresence>
              {labelsModalOpen && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setLabelsModalOpen(false)}
                  className="absolute inset-0 z-20 flex items-center justify-center rounded-[inherit] bg-black/45 p-4 backdrop-blur-sm"
                >
                  <motion.div
                    initial={{ opacity: 0, scale: 0.96, y: 8 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: 8 }}
                    onClick={(e) => e.stopPropagation()}
                    className="lg-surface-strong w-full max-w-md space-y-4 rounded-3xl p-5"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Tag className="h-4 w-4 text-[var(--sn-accent)]" />
                        <h3 className="sn-serif text-lg font-semibold">Labels</h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setLabelsModalOpen(false)}
                        aria-label="Close labels"
                        className="lg-orb h-8 w-8 text-[var(--sn-muted)]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const clean = newLabelName.trim();
                        if (!clean) return;
                        setNewLabelName('');
                        void addSlopcardsLabel(clean, newLabelColor);
                      }}
                      className="space-y-2.5"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={newLabelName}
                          onChange={(e) => setNewLabelName(e.target.value)}
                          placeholder="New label name..."
                          className="lg-input flex-1 rounded-xl px-3 py-2 text-xs"
                        />
                        <button
                          type="submit"
                          disabled={!newLabelName.trim()}
                          className="inline-flex h-9 items-center gap-1 rounded-xl bg-[var(--sn-accent)] px-3 text-xs font-semibold text-white disabled:opacity-40"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {COLOR_KEYS.map((ck) => (
                          <button
                            key={ck}
                            type="button"
                            aria-label={`Color ${ck}`}
                            onClick={() => setNewLabelColor(ck)}
                            className={`h-5 w-5 cursor-pointer rounded-full transition ${
                              SLOPCARDS_LABEL_COLOR_META[ck].dotClass
                            } ${
                              newLabelColor === ck
                                ? 'ring-2 ring-[var(--sn-ink)] ring-offset-2'
                                : ''
                            }`}
                          />
                        ))}
                      </div>
                    </form>

                    <div className="max-h-56 space-y-2 overflow-y-auto border-t border-[var(--sn-glass-border)] pt-2 sn-scrollbar-thin">
                      {slopcardsLabels.length === 0 ? (
                        <div className="py-4 text-center text-xs text-[var(--sn-subtle)]">
                          No labels yet
                        </div>
                      ) : (
                        slopcardsLabels.map((lbl) => (
                          <div
                            key={lbl.id}
                            className="flex items-center gap-2 rounded-2xl border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] px-3 py-2"
                          >
                            <button
                              type="button"
                              title="Cycle color"
                              onClick={() => {
                                const idx = COLOR_KEYS.indexOf(lbl.color);
                                const nextColor = COLOR_KEYS[(idx + 1) % COLOR_KEYS.length];
                                void updateSlopcardsLabel(lbl.id, { color: nextColor });
                              }}
                              className={`h-3.5 w-3.5 shrink-0 cursor-pointer rounded-full transition-transform hover:scale-110 ${
                                (SLOPCARDS_LABEL_COLOR_META[lbl.color] ??
                                  SLOPCARDS_LABEL_COLOR_META.slate).dotClass
                              }`}
                            />
                            <input
                              type="text"
                              defaultValue={lbl.name}
                              onBlur={(e) => {
                                const nextName = e.target.value.trim();
                                if (nextName && nextName !== lbl.name) {
                                  void updateSlopcardsLabel(lbl.id, { name: nextName });
                                } else {
                                  e.target.value = lbl.name;
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                              }}
                              className="min-w-0 flex-1 bg-transparent text-xs font-medium text-[var(--sn-ink)] outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => void deleteSlopcardsLabel(lbl.id)}
                              aria-label={`Delete label ${lbl.name}`}
                              className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--sn-subtle)] hover:bg-rose-500/10 hover:text-rose-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Task Templates Modal */}
            <AnimatePresence>
              {templatesOpen && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setTemplatesOpen(false)}
                  className="absolute inset-0 z-20 flex items-center justify-center rounded-[inherit] bg-black/45 p-4 backdrop-blur-sm"
                >
                  <motion.div
                    initial={{ opacity: 0, scale: 0.96, y: 8 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: 8 }}
                    onClick={(e) => e.stopPropagation()}
                    className="lg-surface-strong w-full max-w-lg space-y-4 rounded-3xl p-6"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Layers className="h-5 w-5 text-[var(--sn-accent)]" />
                        <h3 className="sn-serif text-lg font-semibold">Task Templates</h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setTemplatesOpen(false)}
                        aria-label="Close templates"
                        className="lg-orb h-8 w-8 text-[var(--sn-muted)]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {SLOPCARDS_TASK_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => setTplId(tpl.id)}
                          className={`cursor-pointer rounded-xl border p-2.5 text-left transition ${
                            tplId === tpl.id
                              ? 'border-[var(--sn-accent)] bg-[var(--sn-accent-soft)] text-[var(--sn-ink)]'
                              : 'border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] text-[var(--sn-muted)] hover:border-[var(--sn-glass-border-strong)]'
                          }`}
                        >
                          <div className="text-xs font-semibold">{tpl.name}</div>
                          <div className="mt-0.5 font-mono text-[10px] text-[var(--sn-subtle)]">
                            {tpl.subtasks.length} steps
                          </div>
                        </button>
                      ))}
                    </div>

                    <p className="text-xs text-[var(--sn-muted)]">{selectedTemplate.description}</p>

                    <div className="space-y-1 rounded-xl border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] p-3">
                      <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                        Included Subtasks
                      </div>
                      {selectedTemplate.subtasks.map((s, idx) => (
                        <div key={idx} className="flex items-center gap-2 text-xs">
                          <CheckSquare className="h-3.5 w-3.5 shrink-0 text-[var(--sn-accent)]" />
                          <span>{s}</span>
                        </div>
                      ))}
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const now = Date.now();
                        void insertPrebuiltSlopcardsTodo({
                          id: `tsk_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
                          title: tplTitle.trim() || selectedTemplate.defaultTitle,
                          space: defaultComposerSpace,
                          done: false,
                          dueDate: tplDueDate || undefined,
                          recurrence: null,
                          priority: selectedTemplate.priority,
                          effort: 'deep',
                          estimatedMinutes: 45,
                          subtasks: selectedTemplate.subtasks.map((st, idx) => ({
                            id: `sub_${now.toString(36)}_${idx}`,
                            title: st,
                            done: false,
                          })),
                          linkedDeckId: null,
                          source: 'template',
                          sourceId: null,
                          sortOrder: -1,
                          focusedMinutes: 0,
                          createdAt: now,
                          updatedAt: now,
                          deletedAt: null,
                        });
                        setTplTitle('');
                        setTplDueDate('');
                        setTemplatesOpen(false);
                      }}
                      className="space-y-3"
                    >
                      <input
                        type="text"
                        value={tplTitle}
                        onChange={(e) => setTplTitle(e.target.value)}
                        placeholder={`Title (default: ${selectedTemplate.defaultTitle})`}
                        className="lg-input w-full rounded-xl px-3.5 py-2 text-xs"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <TodoGlassDatePopover
                          dueDate={tplDueDate || undefined}
                          onChange={(next) => setTplDueDate(next.dueDate ?? '')}
                          ariaLabel="Template due date"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setTemplatesOpen(false)}
                            className="rounded-full px-3 py-1.5 text-xs text-[var(--sn-muted)] hover:text-[var(--sn-ink)]"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            className="rounded-full bg-[var(--sn-active-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--sn-active-ink)]"
                          >
                            Create from Template
                          </button>
                        </div>
                      </div>
                    </form>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
