import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutGroup, motion } from 'framer-motion';
import { ChevronDown, Sparkles, X } from 'lucide-react';
import type { Deck, Folder, StudyMode } from '../types';
import { useToast } from '../store/ToastContext';
import { addDays, srsToday } from '../lib/date';
import { useHotkeys } from '../hooks/useHotkeys';
import { readSetting, writeSetting } from '../lib/repo';
import { cx } from '../lib/util';
import {
  getTaskNotificationPermission,
  hasPromptedTaskNotifications,
  requestTaskNotificationPermission,
} from '../lib/tasks/notifications';
import { isTaskOverdue } from '../lib/tasks/recurrence';
import {
  addLabel,
  addSubtask,
  addTask,
  clearCompletedTasks,
  deleteLabel,
  deleteShift,
  deleteSubtask,
  deleteTask,
  insertPrebuiltTask,
  logTaskFocusMinutes,
  reorderTasks,
  restoreTaskSnapshot,
  toggleSubtask,
  toggleTaskDone,
  updateLabel,
  updateSubtask,
  updateTask,
  upsertShift,
  useTasks,
  type AddTaskInput,
} from '../lib/tasks/taskStore';
import {
  LABEL_COLOR_META,
  PRIORITY_ORDER,
  type TaskSpace,
  type TaskView,
  type TodoTask,
} from '../lib/tasks/types';
import { AnimatedMenuIcon } from '../components/AnimatedMenuIcon';
import { AnimatedTaskItem } from '../components/tasks/AnimatedTaskItem';
import { GlassSelect } from '../components/tasks/GlassSelect';
import { LabelManagerModal } from '../components/tasks/LabelManagerModal';
import { TaskComposer } from '../components/tasks/TaskComposer';
import { TaskTimedSessionModal } from '../components/tasks/TaskTimedSessionModal';
import { TemplatePickerModal } from '../components/tasks/TemplatePickerModal';
import { ShiftsModal, TodayShiftStrip } from '../components/tasks/TodayScheduleTimeline';
import { WeeklyReviewModal } from '../components/tasks/WeeklyReviewModal';
import { openQuickTodo } from '../components/tasks/QuickTodoPanel';

export interface TodoModeProps {
  decks: Deck[];
  folders?: Folder[];
  onOpenDeck: (deckId: string, mode?: StudyMode) => void;
  onOpenSearch?: () => void;
}

type StatusFilter = 'open' | 'overdue' | 'done' | 'all';
type SortMode = 'manual' | 'due' | 'priority';
type GroupMode = 'label' | 'date';

const GROUP_SETTING_KEY = 'slopcards.todo.groupBy';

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

const GROUP_OPTIONS: ReadonlyArray<{ value: GroupMode; label: string }> = [
  { value: 'label', label: 'Group by label' },
  { value: 'date', label: 'Group by date' },
];

/** Small Apple-style activity ring showing today's completion. */
function TodayRing({ done, total }: { done: number; total: number }) {
  const r = 13;
  const c = 2 * Math.PI * r;
  const pct = total > 0 ? Math.min(1, done / total) : 0;
  const complete = total > 0 && done >= total;
  return (
    <div
      data-testid="todo-today-ring"
      title={total > 0 ? `${done} of ${total} done today` : 'Nothing due today'}
      className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)]/70 py-1 pl-1 pr-3 backdrop-blur-md"
    >
      <svg viewBox="0 0 32 32" className="h-7 w-7 -rotate-90" aria-hidden>
        <circle cx="16" cy="16" r={r} fill="none" stroke="var(--border-subtle)" strokeWidth="3.5" />
        <circle
          cx="16"
          cy="16"
          r={r}
          fill="none"
          stroke={complete ? 'rgb(16 185 129)' : 'var(--accent)'}
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          style={{ transition: 'stroke-dashoffset 400ms cubic-bezier(0.22,1,0.36,1)' }}
        />
      </svg>
      <span className="font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
        <span className="font-semibold text-[var(--text-primary)]">{done}</span>/{total}
        <span className="hidden sm:inline"> today</span>
      </span>
    </div>
  );
}

export function TodoMode({ decks, onOpenDeck, onOpenSearch }: TodoModeProps) {
  const toast = useToast();
  const { tasks, shifts, labels, syncNow } = useTasks();

  const [view, setView] = useState<TaskView>('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('open');
  const [sortBy, setSortBy] = useState<SortMode>('manual');
  const [completedOpen, setCompletedOpen] = useState(false);
  const [groupBy, setGroupByState] = useState<GroupMode>(() =>
    readSetting(GROUP_SETTING_KEY) === 'date' ? 'date' : 'label',
  );
  const setGroupBy = (next: GroupMode) => {
    setGroupByState(next);
    writeSetting(GROUP_SETTING_KEY, next);
  };
  const [composerFocusSignal, setComposerFocusSignal] = useState(0);
  const stickyRef = useRef<HTMLDivElement>(null);
  const [stickyHeight, setStickyHeight] = useState(112);

  useEffect(() => {
    const el = stickyRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setStickyHeight(el.offsetHeight));
    ro.observe(el);
    setStickyHeight(el.offsetHeight);
    return () => ro.disconnect();
  }, []);

  useHotkeys((e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'n' || e.key === 'N' || e.key === '/') {
      e.preventDefault();
      setComposerFocusSignal((n) => n + 1);
    }
  });

  // Inline label header rename
  const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
  const [labelNameDraft, setLabelNameDraft] = useState('');

  // Overlays & menus
  const [menuOpen, setMenuOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [weeklyReviewOpen, setWeeklyReviewOpen] = useState(false);
  const [shiftsOpen, setShiftsOpen] = useState(false);
  const [labelsModalOpen, setLabelsModalOpen] = useState(false);
  const [timerTask, setTimerTask] = useState<TodoTask | null>(null);
  const [deckReviewPrompt, setDeckReviewPrompt] = useState<{
    taskTitle: string;
    deck: Deck;
  } | null>(null);

  const [showNotifBell, setShowNotifBell] = useState<boolean>(() => {
    return getTaskNotificationPermission() === 'default' && !hasPromptedTaskNotifications();
  });

  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  const [parkedIds, setParkedIds] = useState<string[]>(() =>
    tasks.filter((t) => t.done).map((t) => t.id),
  );
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverTaskId, setDragOverTaskId] = useState<string | null>(null);
  const [dragOverPosition, setDragOverPosition] = useState<'before' | 'after' | null>(null);

  useEffect(() => {
    const doneSet = new Set(tasks.filter((t) => t.done).map((t) => t.id));
    setParkedIds((prev) => prev.filter((id) => doneSet.has(id)));
  }, [tasks]);

  // Reset to All if active custom label was deleted
  useEffect(() => {
    if (view !== 'today' && view !== 'all' && view !== 'unlabeled') {
      if (!labels.some((l) => l.id === view)) {
        setView('all');
      }
    }
  }, [view, labels]);

  const todayStr = srsToday();
  const defaultComposerSpace: TaskSpace =
    view !== 'today' && view !== 'all' && view !== 'unlabeled' ? view : '';

  const hasDatedReminderTask = useMemo(
    () => tasks.some((t) => !t.done && Boolean(t.dueDate) && t.reminderMinutesBefore != null),
    [tasks],
  );

  const counts = useMemo(() => {
    const open = tasks.filter((t) => !t.done);
    const byLabel: Record<string, number> = {};
    for (const l of labels) byLabel[l.id] = 0;
    let unlabeled = 0;
    for (const t of open) {
      if (!t.space) unlabeled++;
      else byLabel[t.space] = (byLabel[t.space] ?? 0) + 1;
    }
    const doneToday = tasks.filter((t) => t.done && t.completedDay === todayStr).length;
    const dueTodayOpen = open.filter((t) => Boolean(t.dueDate) && (t.dueDate as string) <= todayStr).length;
    return {
      doneToday,
      todayTotal: doneToday + dueTodayOpen,
      today: open.filter((t) => !t.dueDate || t.dueDate <= todayStr).length,
      all: open.length,
      unlabeled,
      byLabel,
    };
  }, [tasks, labels, todayStr]);

  const { activeTasks, completedTasks } = useMemo(() => {
    const viewFiltered = tasks.filter((t) => {
      if (view === 'unlabeled') {
        if (t.space !== '') return false;
      } else if (view !== 'today' && view !== 'all') {
        if (t.space !== view) return false;
      } else if (view === 'today') {
        const dueTodayOrDateless = !t.dueDate || t.dueDate <= todayStr;
        const completedToday = t.done && t.completedDay === todayStr;
        if (!dueTodayOrDateless && !completedToday) return false;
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
        activeTasks: sorted.filter((t) => isTaskOverdue(t)),
        completedTasks: [] as TodoTask[],
      };
    }

    if (statusFilter === 'done') {
      return {
        activeTasks: [] as TodoTask[],
        completedTasks: sorted.filter((t) => t.done),
      };
    }

    return {
      activeTasks: sorted.filter((t) => !(t.done && parkedSet.has(t.id))),
      completedTasks: sorted.filter((t) => t.done && parkedSet.has(t.id)),
    };
  }, [tasks, view, todayStr, statusFilter, sortBy, parkedIds]);

  const handleAddTask = (input: AddTaskInput) => {
    const created = addTask(input);

    // Ensure a newly created task is immediately visible even if the user had another tab selected
    if (view === 'today' && created.dueDate && created.dueDate > todayStr) {
      setView('all');
    } else if (view === 'unlabeled' && created.space !== '') {
      setView(created.space);
    } else if (view !== 'all' && view !== 'today' && view !== 'unlabeled' && created.space !== view) {
      setView(created.space || 'all');
    }

    if (statusFilter === 'done' || statusFilter === 'overdue') {
      setStatusFilter('open');
    }
  };

  const handleToggleDone = (task: TodoTask) => {
    const res = toggleTaskDone(task.id);
    if (!res) return;

    if (res.task.done) {
      if (res.task.linkedDeckId) {
        const deck = decks.find((d) => d.id === res.task.linkedDeckId);
        if (deck) {
          setDeckReviewPrompt({ taskTitle: res.task.title, deck });
        }
      }
      toast.push(`Done: "${res.task.title}"`, {
        kind: 'success',
        duration: 5000,
        action: {
          label: 'Undo',
          onClick: () => restoreTaskSnapshot(res.previousSnapshot),
        },
      });
    }
  };

  const handleClearCompleted = () => {
    const spaceFilter: TaskSpace | undefined =
      view === 'unlabeled'
        ? ''
        : view !== 'today' && view !== 'all'
          ? view
          : undefined;
    const prev = clearCompletedTasks(spaceFilter);
    toast.push('Cleared completed tasks', {
      kind: 'info',
      action: {
        label: 'Undo',
        onClick: () => restoreTaskSnapshot(prev),
      },
    });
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
    reorderTasks(ids);
    clearDragState();
  };

  const handleEnableNotifications = async () => {
    const perm = await requestTaskNotificationPermission();
    setShowNotifBell(false);
    if (perm === 'granted') {
      toast.push('Reminders enabled');
    }
  };

  const handleManualSync = async () => {
    setMenuOpen(false);
    const res = await syncNow();
    if (res.ok) {
      toast.push('Tasks synced with Cloud', { kind: 'success' });
    } else if (res.status === 'unauthenticated') {
      toast.push(res.error || 'Connect Cloud Sync in Settings to sync tasks', { kind: 'info' });
    } else {
      toast.push(res.error || 'Sync failed', { kind: 'error' });
    }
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
        ? activeTasks.filter((t) => isTaskOverdue(t.done ? { ...t, done: false } : t))
        : [],
    [groupedView, activeTasks],
  );

  const groupedSections = useMemo(() => {
    if (!groupedView) return null;
    const overdueSet = new Set(groupedOverdue.map((t) => t.id));
    const rest = activeTasks.filter((t) => !overdueSet.has(t.id));
    const unlabeled = rest.filter((t) => !t.space);
    const labelGroups = labels
      .map((lbl) => ({
        label: lbl,
        tasks: rest.filter((t) => t.space === lbl.id),
      }))
      .filter((g) => g.tasks.length > 0);
    const knownIds = new Set(labels.map((l) => l.id));
    const orphan = rest.filter((t) => t.space && !knownIds.has(t.space));
    return { unlabeled: [...unlabeled, ...orphan], labelGroups };
  }, [groupedView, activeTasks, groupedOverdue, labels]);

  const dateSections = useMemo(() => {
    if (!groupedView || groupBy !== 'date') return null;
    const tomorrow = addDays(todayStr, 1);
    const weekEnd = addDays(todayStr, 7);
    const buckets: Array<{ id: string; title: string; tone?: string; tasks: TodoTask[] }> = [
      { id: 'overdue', title: 'Overdue', tone: 'text-rose-500', tasks: [] },
      { id: 'today', title: 'Today', tone: 'text-[var(--accent)]', tasks: [] },
      { id: 'tomorrow', title: 'Tomorrow', tasks: [] },
      { id: 'week', title: 'Next 7 days', tasks: [] },
      { id: 'later', title: 'Later', tasks: [] },
      { id: 'someday', title: 'No date', tasks: [] },
    ];
    const byId = Object.fromEntries(buckets.map((b) => [b.id, b]));
    for (const t of activeTasks) {
      if (!t.done && isTaskOverdue(t)) byId.overdue.tasks.push(t);
      else if (!t.dueDate) byId.someday.tasks.push(t);
      else if (t.dueDate <= todayStr) byId.today.tasks.push(t);
      else if (t.dueDate === tomorrow) byId.tomorrow.tasks.push(t);
      else if (t.dueDate <= weekEnd) byId.week.tasks.push(t);
      else byId.later.tasks.push(t);
    }
    return buckets.filter((b) => b.tasks.length > 0);
  }, [groupedView, groupBy, activeTasks, todayStr]);

  const commitLabelRename = (labelId: string, originalName: string) => {
    const trimmed = labelNameDraft.trim();
    if (trimmed && trimmed !== originalName) {
      updateLabel(labelId, { name: trimmed });
    }
    setEditingLabelId(null);
  };

  const canDragTasks =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: fine)').matches
      : true;

  const renderTaskRow = (task: TodoTask, showSpaceBadge: boolean) => (
    <motion.div
      key={task.id}
      layout
      transition={{ type: 'spring', stiffness: 420, damping: 34, mass: 0.8 }}
    >
      <AnimatedTaskItem
        task={task}
        labels={labels}
        decks={decks}
        showSpaceBadge={showSpaceBadge}
        onToggleDone={handleToggleDone}
        onSettled={handleSettled}
        onReverted={handleReverted}
        onUpdate={(id, patch) => updateTask(id, patch)}
        onDelete={(id) => {
          const prev = tasks;
          deleteTask(id);
          toast.push('Deleted', {
            kind: 'info',
            action: {
              label: 'Undo',
              onClick: () => restoreTaskSnapshot(prev),
            },
          });
        }}
        onAddSubtask={(id, title) => addSubtask(id, title)}
        onUpdateSubtask={(id, subId, title) => updateSubtask(id, subId, title)}
        onToggleSubtask={(id, subId) => toggleSubtask(id, subId)}
        onDeleteSubtask={(id, subId) => deleteSubtask(id, subId)}
        onOpenDeck={(deckId) => onOpenDeck(deckId, 'review')}
        onStartTimer={(t) => setTimerTask(t)}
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

  return (
    <div
      data-testid="todo-mode-view"
      className="mx-auto w-full max-w-[1440px] flex flex-col gap-3"
      style={{ ['--todo-sticky-h' as string]: `${stickyHeight}px` }}
    >
      {/* Sticky header block: stays pinned while the whole page scrolls, so the wheel works anywhere on screen */}
      <div
        ref={stickyRef}
        data-testid="todo-sticky-header"
        className="sticky top-0 z-30 -mx-4 px-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 pt-3 md:pt-5 pb-2 space-y-2.5 backdrop-blur-xl"
        style={{ background: 'color-mix(in srgb, var(--bg-app) 94%, transparent)' }}
      >
      {/* Row 1: Clean Header (To-Do List + Search (Ctrl+K) + Filters + Menu) */}
      <header className="flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="font-serif text-2xl sm:text-[28px] font-semibold tracking-tight text-[var(--text-primary)] truncate">
            To-Do List
          </h1>
          <TodayRing done={counts.doneToday} total={counts.todayTotal} />
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => openQuickTodo('open')}
            title="Quick To-Do (Alt / Option + Q)"
            aria-label="Open quick to-do"
            className="menu-item-interactive h-8 w-8 inline-flex items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)]/70 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
          >
            <AnimatedMenuIcon type="note" className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onOpenSearch?.()}
            title="Search (Ctrl+K)"
            aria-label="Open search"
            className="menu-item-interactive h-8 w-8 inline-flex items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)]/70 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
          >
            <AnimatedMenuIcon type="search" className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setFilterOpen((v) => !v)}
            aria-label="Toggle filters"
            className={cx(
              'menu-item-interactive h-8 w-8 inline-flex items-center justify-center rounded-full border transition cursor-pointer',
              filterOpen || statusFilter !== 'open' || sortBy !== 'manual'
                ? 'border-[var(--accent)]/50 bg-[var(--accent-subtle)] text-[var(--accent)]'
                : 'border-[var(--border-subtle)] bg-[var(--surface-card)]/70 text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
            )}
          >
            <AnimatedMenuIcon type="sliders" className="h-3.5 w-3.5" />
          </button>

          {showNotifBell && hasDatedReminderTask && (
            <button
              type="button"
              onClick={() => void handleEnableNotifications()}
              title="Enable reminders"
              aria-label="Enable notifications"
              className="menu-item-interactive h-8 w-8 inline-flex items-center justify-center rounded-full border border-[var(--accent)]/35 bg-[var(--accent-subtle)] text-[var(--accent)] hover:opacity-85 transition cursor-pointer"
            >
              <AnimatedMenuIcon type="bell" className="h-3.5 w-3.5" />
            </button>
          )}

          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="More options"
              aria-expanded={menuOpen}
              className="menu-item-interactive h-8 w-8 inline-flex items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
            >
              <AnimatedMenuIcon type="dots" className="h-4 w-4" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 top-full mt-1.5 z-40 w-44 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] p-1.5 shadow-[0_16px_40px_rgba(0,0,0,0.32)] backdrop-blur-xl">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setLabelsModalOpen(true);
                  }}
                  className="menu-item-interactive flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] cursor-pointer"
                >
                  <AnimatedMenuIcon type="tag" className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Labels
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setTemplatesOpen(true);
                  }}
                  className="menu-item-interactive flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] cursor-pointer"
                >
                  <AnimatedMenuIcon type="layers" className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Templates
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setWeeklyReviewOpen(true);
                  }}
                  className="menu-item-interactive flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] cursor-pointer"
                >
                  <AnimatedMenuIcon type="document" className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                  Roundup
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setShiftsOpen(true);
                  }}
                  className="menu-item-interactive flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] cursor-pointer"
                >
                  <AnimatedMenuIcon type="calendar" className="h-3.5 w-3.5 text-amber-500" />
                  Shifts
                </button>
                <button
                  type="button"
                  onClick={() => void handleManualSync()}
                  className="menu-item-interactive flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] cursor-pointer"
                >
                  <AnimatedMenuIcon type="sync" className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                  Sync
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Row 2: Uniform Label Pills (All first, Today, Unlabeled Notes, Custom Labels, +) */}
      <div
        role="tablist"
        aria-label="Task views"
        style={{ WebkitOverflowScrolling: 'touch' }}
        className="edge-fade-x -mx-1.5 px-1.5 flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar touch-pan-x overscroll-x-contain shrink-0 py-0.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={view === 'all'}
          onClick={() => setView('all')}
          className={cx(
            'inline-flex h-8 items-center gap-1 rounded-full border px-2.5 sm:px-3 text-xs font-medium transition cursor-pointer shrink-0',
            view === 'all'
              ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]'
              : 'border-[var(--border-subtle)] bg-[var(--surface-card)]/70 text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
          )}
        >
          <span>All</span>
          {counts.all > 0 && (
            <span className="font-mono text-[10px] opacity-75">{counts.all}</span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={view === 'today'}
          onClick={() => setView('today')}
          className={cx(
            'inline-flex h-8 items-center gap-1 rounded-full border px-2.5 sm:px-3 text-xs font-medium transition cursor-pointer shrink-0',
            view === 'today'
              ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]'
              : 'border-[var(--border-subtle)] bg-[var(--surface-card)]/70 text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
          )}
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
          className={cx(
            'menu-item-interactive inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition cursor-pointer shrink-0',
            view === 'unlabeled'
              ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]'
              : 'border-[var(--border-subtle)] bg-[var(--surface-card)]/70 text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
          )}
        >
          <AnimatedMenuIcon type="note" className="h-3.5 w-3.5" />
          {counts.unlabeled > 0 && (
            <span className="font-mono text-[10px] opacity-75">{counts.unlabeled}</span>
          )}
        </button>

        {labels.map((lbl) => {
          const active = view === lbl.id;
          const colorMeta = LABEL_COLOR_META[lbl.color] ?? LABEL_COLOR_META.slate;
          const count = counts.byLabel[lbl.id] ?? 0;
          return (
            <button
              key={lbl.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setView(lbl.id)}
              className={cx(
                'inline-flex h-8 items-center gap-1 rounded-full border px-2.5 sm:px-3 text-xs font-medium transition cursor-pointer shrink-0',
                active
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]'
                  : 'border-[var(--border-subtle)] bg-[var(--surface-card)]/70 text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              <span className={cx('h-1.5 w-1.5 rounded-full', colorMeta.dotClass)} />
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
          className="menu-item-interactive inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)]/70 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition cursor-pointer shrink-0"
        >
          <AnimatedMenuIcon type="plus" className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Collapsible Filter Strip */}
      {filterOpen && (
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <GlassSelect
            value={statusFilter}
            onChange={setStatusFilter}
            options={STATUS_OPTIONS}
            ariaLabel="Status"
          />
          <GlassSelect
            value={sortBy}
            onChange={setSortBy}
            options={SORT_OPTIONS}
            ariaLabel="Sort"
          />
          {groupedView && (
            <GlassSelect
              value={groupBy}
              onChange={setGroupBy}
              options={GROUP_OPTIONS}
              ariaLabel="Group"
            />
          )}
        </div>
      )}
      </div>

      {/* Main Responsive Workspace: Spacious 2-Column on Desktop (lg+), Single Column on Mobile */}
      <div className="flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_350px] xl:grid-cols-[minmax(0,1fr)_400px] 2xl:grid-cols-[minmax(0,1fr)_440px] gap-3 lg:gap-6 lg:items-start">
        {/* Mobile Composer + Banners */}
        <div className="lg:hidden shrink-0 space-y-2">
          <TaskComposer
            defaultSpace={defaultComposerSpace}
            labels={labels}
            decks={decks}
            layout="bar"
            focusSignal={composerFocusSignal}
            onAddTask={handleAddTask}
            onOpenTemplates={() => setTemplatesOpen(true)}
          />
          {view === 'today' && (
            <TodayShiftStrip
              tasks={tasks}
              shifts={shifts}
              onManageShifts={() => setShiftsOpen(true)}
            />
          )}
        </div>

        {/* Left / Primary Task List (scrolls with the page) */}
        <div className="min-w-0 flex flex-col gap-2.5">
          {deckReviewPrompt && (
            <div
              data-testid="deck-review-offer"
              className="w-full shrink-0 rounded-2xl border border-[var(--accent)]/35 bg-[var(--surface-card)]/95 px-3.5 py-2.5 shadow-sm backdrop-blur-md flex flex-wrap items-center justify-between gap-2.5 text-xs"
            >
              <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)] min-w-0">
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                <span className="truncate">
                  Review <strong>{deckReviewPrompt.deck.name}</strong>?
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const deckId = deckReviewPrompt.deck.id;
                    setDeckReviewPrompt(null);
                    onOpenDeck(deckId, 'review');
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-xl bg-[var(--accent)] px-3 text-xs font-bold text-[var(--accent-foreground)] transition hover:opacity-95 cursor-pointer"
                >
                  <AnimatedMenuIcon type="book" className="h-3 w-3" />
                  Review
                </button>
                <button
                  type="button"
                  onClick={() => setDeckReviewPrompt(null)}
                  aria-label="Dismiss"
                  className="p-1 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          <div className="space-y-3">
            <LayoutGroup>
              {activeTasks.length === 0 && completedTasks.length === 0 ? (
                <div className="py-12 text-center text-xs font-mono text-[var(--text-tertiary)]">
                  No tasks
                </div>
              ) : (
                <>
                  {activeTasks.length > 0 &&
                    (dateSections ? (
                      <div className="space-y-4" data-testid="todo-date-groups">
                        {dateSections.map((section) => (
                          <section key={section.id} className="space-y-1.5">
                            <div className={cx('flex items-center justify-between px-1 text-[10px] font-mono uppercase tracking-wider', section.tone ?? 'text-[var(--text-tertiary)]')}>
                              <span>{section.title}</span>
                              <span className="tabular-nums opacity-70">{section.tasks.length}</span>
                            </div>
                            <div className="space-y-1.5">
                              {section.tasks.map((t) => renderTaskRow(t, true))}
                            </div>
                          </section>
                        ))}
                      </div>
                    ) : groupedView && groupedSections ? (
                      <div className="space-y-3">
                        {groupedOverdue.length > 0 && (
                          <section className="space-y-1.5">
                            <div className="text-[10px] font-mono uppercase tracking-wider text-rose-500 px-1">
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
                          const colorMeta = LABEL_COLOR_META[label.color] ?? LABEL_COLOR_META.slate;
                          const isEditing = editingLabelId === label.id;
                          return (
                            <section key={label.id} className="space-y-1.5">
                              <div className="flex items-center gap-1.5 px-1">
                                <span className={cx('h-1.5 w-1.5 rounded-full', colorMeta.dotClass)} />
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
                                    className="rounded-md border border-[var(--accent)] bg-[var(--surface-inset)] px-1.5 py-0.5 text-[11px] font-mono uppercase tracking-wider text-[var(--text-primary)] outline-none"
                                  />
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingLabelId(label.id);
                                      setLabelNameDraft(label.name);
                                    }}
                                    title="Click to rename label"
                                    className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition cursor-text"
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
                    <section data-testid="completed-tasks-section" className="pt-1 space-y-1.5">
                      <div className="flex items-center justify-between px-1">
                        <button
                          type="button"
                          onClick={() => setCompletedOpen((v) => !v)}
                          aria-expanded={completedOpen}
                          className="menu-item-interactive inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                        >
                          <ChevronDown
                            className={cx(
                              'h-3.5 w-3.5 transition-transform duration-150',
                              !completedOpen && '-rotate-90',
                            )}
                          />
                          <span>Completed ({completedTasks.length})</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleClearCompleted}
                          className="menu-item-interactive inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-mono text-[var(--text-tertiary)] hover:text-rose-500 hover:bg-rose-500/10 transition cursor-pointer"
                        >
                          <AnimatedMenuIcon type="trash" className="h-3 w-3" />
                          Clear
                        </button>
                      </div>

                      {completedOpen && (
                        <div className="space-y-1.5">
                          {completedTasks.map((t) => renderTaskRow(t, groupedView))}
                        </div>
                      )}
                    </section>
                  )}
                </>
              )}
            </LayoutGroup>
          </div>
        </div>

        {/* Right Desktop Rail: Always-Open Liquid Glass Task Composer + Shifts */}
        <aside
          className="hidden lg:flex lg:flex-col lg:gap-3 lg:sticky lg:overflow-y-auto scrollbar-thin pb-2"
          style={{
            top: 'calc(var(--todo-sticky-h, 112px) + 0.25rem)',
            maxHeight: 'calc(100dvh - var(--todo-sticky-h, 112px) - 6rem)',
          }}
        >
          <TaskComposer
            defaultSpace={defaultComposerSpace}
            labels={labels}
            decks={decks}
            layout="rail"
            focusSignal={composerFocusSignal}
            onAddTask={handleAddTask}
            onOpenTemplates={() => setTemplatesOpen(true)}
          />

          <TodayShiftStrip
            tasks={tasks}
            shifts={shifts}
            onManageShifts={() => setShiftsOpen(true)}
          />
        </aside>
      </div>

      {/* Modals */}
      <LabelManagerModal
        open={labelsModalOpen}
        labels={labels}
        onClose={() => setLabelsModalOpen(false)}
        onAddLabel={(input) => {
          const created = addLabel(input);
          setView(created.id);
          toast.push(`Added "${created.name}"`);
        }}
        onUpdateLabel={(id, patch) => updateLabel(id, patch)}
        onDeleteLabel={(id) => deleteLabel(id)}
      />

      <TemplatePickerModal
        open={templatesOpen}
        decks={decks}
        onClose={() => setTemplatesOpen(false)}
        onCreateTask={(t) => {
          insertPrebuiltTask(t);
          toast.push(`Added "${t.title}"`);
        }}
      />

      <WeeklyReviewModal
        open={weeklyReviewOpen}
        tasks={tasks}
        shifts={shifts}
        onClose={() => setWeeklyReviewOpen(false)}
      />

      <ShiftsModal
        open={shiftsOpen}
        shifts={shifts}
        onClose={() => setShiftsOpen(false)}
        onUpsertShift={(s) => {
          upsertShift(s);
          toast.push('Shift saved');
        }}
        onDeleteShift={(id) => {
          deleteShift(id);
          toast.push('Shift removed', { kind: 'info' });
        }}
      />

      <TaskTimedSessionModal
        task={timerTask}
        linkedDeck={
          timerTask?.linkedDeckId
            ? decks.find((d) => d.id === timerTask.linkedDeckId)
            : undefined
        }
        onClose={() => setTimerTask(null)}
        onLogMinutes={(id, mins) => {
          logTaskFocusMinutes(id, mins);
        }}
        onCompleteTask={handleToggleDone}
        onOpenDeck={(deckId) => onOpenDeck(deckId, 'review')}
      />
    </div>
  );
}
