import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { motion, useMotionValue, useReducedMotion, useTransform, type PanInfo, type Transition } from 'framer-motion';
import { Check, GripVertical, Trash2, X } from 'lucide-react';
import type { Deck } from '../../types';
import { cx } from '../../lib/util';
import {
  computeNextDueDate,
  formatDueLabel,
  formatRecurrenceLabel,
  isTaskOverdue,
} from '../../lib/tasks/recurrence';
import {
  getLabelVisual,
  PRIORITY_META,
  type TaskLabel,
  type TaskPriority,
  type TodoTask,
} from '../../lib/tasks/types';
import { AnimatedMenuIcon } from '../AnimatedMenuIcon';
import { GlassDatePopover } from './GlassDatePopover';
import { GlassRepeatPopover } from './GlassRepeatPopover';
import { GlassSelect } from './GlassSelect';

const EASE_OUT = [0.22, 1, 0.36, 1] as const;
const EASE_IN_OUT = [0.65, 0, 0.35, 1] as const;

const POP_SCALE = [1, 1.08, 1];
const FLICK = [0, 8, -2, 0];
const FLICK_TIMES = [0, 0.35, 0.7, 1];

const FILL: Transition = { duration: 0.24, ease: EASE_OUT };
const POP: Transition = { duration: 0.34, ease: EASE_OUT, times: [0, 0.4, 1] };
const TICK: Transition = { duration: 0.22, ease: EASE_OUT, delay: 0.06 };
const STRIKE: Transition = { duration: 0.38, ease: EASE_IN_OUT };
const NUDGE: Transition = { duration: 0.3, ease: EASE_OUT, times: FLICK_TIMES };
const INSTANT: Transition = { duration: 0 };

const RING_R = 11;
const RING_DASH = `1 ${(2 * Math.PI * RING_R) / 13 - 1}`;

const STRIKE_STYLE: CSSProperties = {
  backgroundImage: 'linear-gradient(currentColor, currentColor)',
  backgroundRepeat: 'no-repeat',
  backgroundPosition: '0 52%',
  boxDecorationBreak: 'clone',
  WebkitBoxDecorationBreak: 'clone',
};

const STAGE = {
  idle: 'idle',
  tick: 'tick',
  strike: 'strike',
  nudge: 'nudge',
  settled: 'settled',
  unstrike: 'unstrike',
  untick: 'untick',
} as const;
type Stage = (typeof STAGE)[keyof typeof STAGE];

const FILLED: Stage[] = ['tick', 'strike', 'nudge', 'settled', 'unstrike'];
const STRUCK: Stage[] = ['strike', 'nudge', 'settled'];
const ACCENT_VAR = '--task-accent';

const PRIORITY_OPTIONS: ReadonlyArray<{ value: TaskPriority; label: string }> = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
];

const REMINDER_OPTIONS = [
  { value: '', label: 'No alert' },
  { value: '0', label: 'At time' },
  { value: '15', label: '15m' },
  { value: '60', label: '1h' },
  { value: '1440', label: '1d' },
] as const;

const SWIPE_COMMIT_PX = 96;

function useCoarsePointer(): boolean {
  const [coarse] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false,
  );
  return coarse;
}

function useTiming() {
  const reduced = useReducedMotion() ?? false;
  return (transition: Transition) => (reduced ? INSTANT : transition);
}

function TaskCheck({
  filled,
  onDrawn,
}: {
  filled: boolean;
  onDrawn: () => void;
}) {
  const timing = useTiming();

  return (
    <motion.svg
      viewBox="0 0 24 24"
      aria-hidden
      className="h-5 w-5 shrink-0 text-[var(--text-tertiary)]"
      initial={false}
      animate={{ scale: filled ? POP_SCALE : 1 }}
      transition={filled ? timing(POP) : INSTANT}
    >
      <motion.circle
        cx="12"
        cy="12"
        r={RING_R}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={RING_DASH}
        initial={false}
        animate={{ opacity: filled ? 0 : 1 }}
        transition={timing(FILL)}
      />
      <motion.circle
        cx="12"
        cy="12"
        r="12"
        fill={`var(${ACCENT_VAR})`}
        style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        initial={false}
        animate={{ scale: filled ? 1 : 0 }}
        transition={timing(FILL)}
      />
      <motion.path
        d="M7.4 12.4 10.6 15.5 16.6 8.9"
        fill="none"
        stroke="var(--accent-foreground, white)"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={false}
        animate={{ pathLength: filled ? 1 : 0, opacity: filled ? 1 : 0 }}
        transition={timing(TICK)}
        onAnimationComplete={onDrawn}
      />
    </motion.svg>
  );
}

function TaskLabel({
  label,
  struck,
  onStruck,
  onClick,
}: {
  label: string;
  struck: boolean;
  onStruck: () => void;
  onClick?: () => void;
}) {
  const timing = useTiming();

  return (
    <span
      onClick={onClick}
      className="min-w-0 flex-1 cursor-text"
      title="Click to rename"
    >
      <motion.span
        style={STRIKE_STYLE}
        className={cx(
          'text-sm leading-5 font-medium tracking-[-0.01em] transition-colors duration-300',
          struck ? 'text-[var(--text-tertiary)]' : 'text-[var(--text-primary)]',
        )}
        initial={false}
        animate={{ backgroundSize: `${struck ? 100 : 0}% 1.5px` }}
        transition={timing(STRIKE)}
        onAnimationComplete={onStruck}
      >
        {label}
      </motion.span>
    </span>
  );
}

export interface AnimatedTaskItemProps {
  task: TodoTask;
  labels: TaskLabel[];
  decks: Deck[];
  showSpaceBadge?: boolean;
  onToggleDone: (task: TodoTask) => void;
  onSettled?: (taskId: string) => void;
  onReverted?: (taskId: string) => void;
  onUpdate: (taskId: string, patch: Partial<TodoTask>) => void;
  onDelete: (taskId: string) => void;
  onAddSubtask: (taskId: string, title: string) => void;
  onUpdateSubtask: (taskId: string, subtaskId: string, title: string) => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
  onDeleteSubtask: (taskId: string, subtaskId: string) => void;
  onOpenDeck?: (deckId: string) => void;
  onStartTimer?: (task: TodoTask) => void;
  draggableProps?: {
    draggable: boolean;
    onDragStart: () => void;
    onDragOver: (e: React.DragEvent) => void;
    onDrop: (e: React.DragEvent) => void;
    onDragEnd: () => void;
  };
  isDragging?: boolean;
  dropIndicator?: 'before' | 'after' | null;
}

export function AnimatedTaskItem({
  task,
  labels,
  decks,
  showSpaceBadge = false,
  onToggleDone,
  onSettled,
  onReverted,
  onUpdate,
  onDelete,
  onAddSubtask,
  onUpdateSubtask,
  onToggleSubtask,
  onDeleteSubtask,
  onOpenDeck,
  onStartTimer,
  draggableProps,
  isDragging = false,
  dropIndicator = null,
}: AnimatedTaskItemProps) {
  const timing = useTiming();
  const coarsePointer = useCoarsePointer();
  const swipeX = useMotionValue(0);
  const completeHintOpacity = useTransform(swipeX, [16, SWIPE_COMMIT_PX], [0, 1]);
  const deleteHintOpacity = useTransform(swipeX, [-SWIPE_COMMIT_PX, -16], [1, 0]);
  const done = task.done;
  const [stage, setStage] = useState<Stage>(done ? STAGE.settled : STAGE.idle);
  const [was, setWas] = useState(done);

  if (was !== done) {
    setWas(done);
    setStage(done ? STAGE.tick : STAGE.unstrike);
  }

  const [optionsOpen, setOptionsOpen] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(task.title);

  const [editingDetails, setEditingDetails] = useState(false);
  const [detailsDraft, setDetailsDraft] = useState(task.details ?? '');

  const [addingSubtask, setAddingSubtask] = useState(false);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [editingSubtaskId, setEditingSubtaskId] = useState<string | null>(null);
  const [subtaskDraft, setSubtaskDraft] = useState('');

  const titleInputRef = useRef<HTMLInputElement>(null);
  const detailsRef = useRef<HTMLTextAreaElement>(null);
  const newSubtaskRef = useRef<HTMLInputElement>(null);
  const subtaskEditRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTitleDraft(task.title);
  }, [task.title]);

  useEffect(() => {
    setDetailsDraft(task.details ?? '');
  }, [task.details]);

  useEffect(() => {
    if (editingTitle) {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    }
  }, [editingTitle]);

  useEffect(() => {
    if (editingDetails) {
      detailsRef.current?.focus();
    }
  }, [editingDetails]);

  useEffect(() => {
    if (addingSubtask) {
      newSubtaskRef.current?.focus();
    }
  }, [addingSubtask]);

  useEffect(() => {
    if (editingSubtaskId) {
      subtaskEditRef.current?.focus();
      subtaskEditRef.current?.select();
    }
  }, [editingSubtaskId]);

  const onDrawn = () => {
    if (stage === STAGE.tick) setStage(STAGE.strike);
    if (stage === STAGE.untick) {
      setStage(STAGE.idle);
      onReverted?.(task.id);
    }
  };

  const onStruck = () => {
    if (stage === STAGE.strike) setStage(STAGE.nudge);
    if (stage === STAGE.unstrike) setStage(STAGE.untick);
  };

  const onFlicked = () => {
    if (stage !== STAGE.nudge) return;
    setStage(STAGE.settled);
    onSettled?.(task.id);
  };

  // Guarantee stage machine completes even if reduced motion or a CSS animation callback is skipped
  useEffect(() => {
    if (stage === STAGE.idle || stage === STAGE.settled) return;
    const ms =
      stage === STAGE.tick || stage === STAGE.untick
        ? 320
        : stage === STAGE.strike || stage === STAGE.unstrike
          ? 420
          : 340;
    const timer = window.setTimeout(() => {
      if (stage === STAGE.tick) setStage(STAGE.strike);
      else if (stage === STAGE.strike) setStage(STAGE.nudge);
      else if (stage === STAGE.nudge) {
        setStage(STAGE.settled);
        onSettled?.(task.id);
      } else if (stage === STAGE.unstrike) setStage(STAGE.untick);
      else if (stage === STAGE.untick) {
        setStage(STAGE.idle);
        onReverted?.(task.id);
      }
    }, ms);
    return () => window.clearTimeout(timer);
  }, [stage, task.id, onSettled, onReverted]);

  const labelVisual = getLabelVisual(task.space, labels);
  const overdue = isTaskOverdue(task);
  const linkedDeck = task.linkedDeckId
    ? decks.find((d) => d.id === task.linkedDeckId)
    : undefined;
  const doneSubtasks = task.subtasks.filter((s) => s.done).length;

  const commitTitle = () => {
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== task.title) {
      onUpdate(task.id, { title: trimmed });
    } else {
      setTitleDraft(task.title);
    }
    setEditingTitle(false);
  };

  const commitDetails = () => {
    const trimmed = detailsDraft.trim();
    if (trimmed !== (task.details ?? '')) {
      onUpdate(task.id, { details: trimmed || undefined });
    }
    setEditingDetails(false);
  };

  const commitNewSubtask = (keepOpen: boolean) => {
    const trimmed = newSubtaskTitle.trim();
    if (!trimmed) {
      if (!keepOpen) {
        setNewSubtaskTitle('');
        setAddingSubtask(false);
      }
      return;
    }
    onAddSubtask(task.id, trimmed);
    setNewSubtaskTitle('');
    if (keepOpen) {
      newSubtaskRef.current?.focus();
    } else {
      setAddingSubtask(false);
    }
  };

  const handleAddSubtask = (e: React.FormEvent) => {
    e.preventDefault();
    commitNewSubtask(true);
  };

  const commitSubtaskTitle = (subtaskId: string, originalTitle: string) => {
    const trimmed = subtaskDraft.trim();
    if (trimmed && trimmed !== originalTitle) {
      onUpdateSubtask(task.id, subtaskId, trimmed);
    }
    setEditingSubtaskId(null);
  };

  const labelOptions = [
    { value: '', label: 'No label' },
    ...labels.map((l) => ({ value: l.id, label: l.name })),
  ];

  const deckOptions = [
    { value: '', label: 'No deck' },
    ...decks.map((d) => ({ value: d.id, label: d.name })),
  ];

  const swipeEnabled =
    coarsePointer && !editingTitle && !editingDetails && !editingSubtaskId && !addingSubtask && !draggableProps;

  const handleSwipeEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.x > SWIPE_COMMIT_PX) {
      onToggleDone(task);
    } else if (info.offset.x < -SWIPE_COMMIT_PX) {
      onDelete(task.id);
    }
  };

  const dueLabel = task.dueDate ? formatDueLabel(task.dueDate, task.dueTime) : null;
  const hasMobileMeta =
    Boolean((dueLabel && !done) || task.recurrence || linkedDeck || (showSpaceBadge && labelVisual)) ||
    (!done && (task.priority === 'urgent' || task.priority === 'high'));

  const showNotesArea = Boolean(task.details) || editingDetails;
  const showSubtasksArea = task.subtasks.length > 0 || addingSubtask;

  return (
    <motion.div
      layout
      data-slot="task-item"
      data-testid={`task-row-${task.id}`}
      data-state={done ? 'checked' : 'unchecked'}
      data-priority={task.priority}
      style={{ [ACCENT_VAR]: 'var(--accent)' } as CSSProperties}
      animate={{ x: stage === STAGE.nudge ? FLICK : 0 }}
      transition={stage === STAGE.nudge ? timing(NUDGE) : INSTANT}
      onAnimationComplete={onFlicked}
      {...draggableProps}
      className={cx(
        'group relative rounded-2xl border transition-all duration-150 glass-surface',
        !done && task.priority === 'urgent'
          ? 'border-rose-500/75 ring-1 ring-rose-500/40 bg-rose-500/[0.04] hover:border-rose-500'
          : overdue
            ? 'border-rose-500/40 bg-rose-500/[0.04]'
            : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]',
        isDragging && 'opacity-40 scale-[0.985] border-[var(--accent)]/50 shadow-lg',
        done && stage === STAGE.settled && 'opacity-75',
      )}
    >
      {/* Google-Tasks-style glowing drag-and-drop insertion bar */}
      {dropIndicator && (
        <div
          data-testid={`drop-indicator-${dropIndicator}`}
          aria-hidden="true"
          className={cx(
            'pointer-events-none absolute left-2 right-2 z-20 flex items-center',
            dropIndicator === 'before' ? '-top-[5px]' : '-bottom-[5px]',
          )}
        >
          <span className="h-2 w-2 rounded-full bg-[var(--accent)] shadow-[0_0_8px_var(--accent)] shrink-0" />
          <span className="h-[2.5px] flex-1 rounded-full bg-[var(--accent)] shadow-[0_0_10px_var(--accent)]" />
        </div>
      )}

      {/* Swipe affordances (touch only): right = complete, left = delete */}
      {swipeEnabled && (
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
          <motion.div
            style={{ opacity: completeHintOpacity }}
            className="absolute inset-y-0 left-0 flex w-1/2 items-center gap-2 bg-gradient-to-r from-emerald-500/25 to-transparent pl-4 text-xs font-semibold text-emerald-500"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500 text-white">
              <Check className="h-3.5 w-3.5" />
            </span>
            {done ? 'Undo' : 'Done'}
          </motion.div>
          <motion.div
            style={{ opacity: deleteHintOpacity }}
            className="absolute inset-y-0 right-0 flex w-1/2 items-center justify-end gap-2 bg-gradient-to-l from-rose-500/25 to-transparent pr-4 text-xs font-semibold text-rose-500"
          >
            Delete
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-rose-500 text-white">
              <Trash2 className="h-3.5 w-3.5" />
            </span>
          </motion.div>
        </div>
      )}

      {/* Main Row */}
      <motion.div
        className="relative px-3 py-2.5 space-y-1.5"
        drag={swipeEnabled ? 'x' : false}
        dragDirectionLock
        dragSnapToOrigin
        dragElastic={0.6}
        dragConstraints={{ left: 0, right: 0 }}
        style={swipeEnabled ? { x: swipeX } : undefined}
        onDragEnd={swipeEnabled ? handleSwipeEnd : undefined}
      >
        <div className="flex items-center justify-between gap-2 sm:gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {draggableProps && (
              <span
                title="Drag to reorder"
                className="hidden sm:inline-flex cursor-grab active:cursor-grabbing text-[var(--text-tertiary)] opacity-0 group-hover:opacity-65 transition-opacity shrink-0"
              >
                <GripVertical className="h-3.5 w-3.5" />
              </span>
            )}

            <button
              type="button"
              role="checkbox"
              aria-checked={done}
              aria-label={`Mark "${task.title}" as ${done ? 'incomplete' : 'complete'}`}
              onClick={() => onToggleDone(task)}
              className="min-h-[36px] min-w-[36px] -m-1.5 inline-flex items-center justify-center shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
            >
              <TaskCheck filled={FILLED.includes(stage)} onDrawn={onDrawn} />
            </button>

            {/* Click-to-rename Title */}
            <div className="min-w-0 flex-1 flex items-center gap-2">
              {editingTitle ? (
                <input
                  ref={titleInputRef}
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={commitTitle}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitTitle();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setTitleDraft(task.title);
                      setEditingTitle(false);
                    }
                  }}
                  aria-label="Edit task title"
                  className="flex-1 rounded-xl border border-[var(--accent)] bg-[var(--surface-inset)] px-2.5 py-1 text-sm font-medium text-[var(--text-primary)] outline-none"
                />
              ) : (
                <div className="min-w-0 flex-1">
                  <TaskLabel
                    label={task.title}
                    struck={STRUCK.includes(stage)}
                    onStruck={onStruck}
                    onClick={() => setEditingTitle(true)}
                  />
                  {hasMobileMeta && (
                    <div
                      data-testid={`task-meta-${task.id}`}
                      className="sm:hidden mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-[var(--text-tertiary)]"
                    >
                      {!done && (task.priority === 'urgent' || task.priority === 'high') && (
                        <span className="inline-flex items-center gap-1">
                          <span className={cx('h-1.5 w-1.5 rounded-full', PRIORITY_META[task.priority].dotClass)} />
                          {PRIORITY_META[task.priority].label}
                        </span>
                      )}
                      {dueLabel && !done && (
                        <span className={cx(overdue && 'text-rose-500 font-semibold')}>{dueLabel}</span>
                      )}
                      {task.recurrence && (
                        <span className="inline-flex items-center gap-0.5">
                          <AnimatedMenuIcon type="repeat" className="h-3 w-3" />
                          {formatRecurrenceLabel(task.recurrence)}
                        </span>
                      )}
                      {showSpaceBadge && labelVisual && (
                        <span className="inline-flex items-center gap-1">
                          <span className={cx('h-1.5 w-1.5 rounded-full', labelVisual.dotClass)} />
                          {labelVisual.label}
                        </span>
                      )}
                      {linkedDeck && (
                        <button
                          type="button"
                          onClick={() => onOpenDeck?.(linkedDeck.id)}
                          className="inline-flex items-center gap-1 text-[var(--accent)] max-w-[140px] truncate cursor-pointer"
                        >
                          <AnimatedMenuIcon type="book" className="h-3 w-3 shrink-0" />
                          <span className="truncate">{linkedDeck.name}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Pills + Animated Quick Action Buttons */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {!done && (task.priority === 'urgent' || task.priority === 'high') && (
              <span
                title={`${PRIORITY_META[task.priority].label} priority`}
                className={cx(
                  'hidden sm:inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[11px] font-mono font-medium',
                  PRIORITY_META[task.priority].badgeClass,
                )}
              >
                <span className={cx('h-1.5 w-1.5 rounded-full', PRIORITY_META[task.priority].dotClass)} />
                <span className="hidden sm:inline">{PRIORITY_META[task.priority].label}</span>
              </span>
            )}

            {showSpaceBadge && labelVisual && (
              <span
                title={labelVisual.label}
                aria-label={labelVisual.label}
                className={cx(
                  'hidden sm:inline-flex h-6 items-center gap-1 rounded-full border px-1.5 sm:px-2 text-[11px] font-mono',
                  labelVisual.pillClass,
                )}
              >
                <span className={cx('h-2 w-2 sm:h-1.5 sm:w-1.5 rounded-full', labelVisual.dotClass)} />
                <span className="hidden sm:inline">{labelVisual.label}</span>
              </span>
            )}

            {task.recurrence && (
              <span className="menu-item-interactive hidden sm:inline-flex h-6 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/60 px-2 text-[11px] font-mono text-[var(--text-secondary)]">
                <AnimatedMenuIcon type="repeat" className="h-3 w-3" />
                {done
                  ? `Next: ${formatDueLabel(computeNextDueDate(task.dueDate, task.recurrence))}`
                  : formatRecurrenceLabel(task.recurrence)}
              </span>
            )}

            {task.dueDate && !done && (
              <span
                className={cx(
                  'hidden sm:inline-flex h-6 items-center rounded-full border px-2 text-[11px] font-mono',
                  overdue
                    ? 'border-rose-500/35 bg-rose-500/12 text-rose-600 dark:text-rose-300 font-semibold'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-subtle)]/60 text-[var(--text-secondary)]',
                )}
              >
                {formatDueLabel(task.dueDate, task.dueTime)}
              </span>
            )}

            {task.subtasks.length > 0 && (
              <span className="inline-flex h-6 items-center rounded-full border border-[var(--border-subtle)] px-1.5 sm:px-2 text-[11px] font-mono text-[var(--text-tertiary)]">
                {doneSubtasks}/{task.subtasks.length}
              </span>
            )}

            {linkedDeck && (
              <button
                type="button"
                onClick={() => onOpenDeck?.(linkedDeck.id)}
                className="menu-item-interactive hidden sm:inline-flex h-6 items-center gap-1 rounded-full border border-[var(--accent)]/30 bg-[var(--accent-subtle)] px-2 text-[11px] font-mono text-[var(--accent)] hover:opacity-85 transition cursor-pointer"
                title={`Open ${linkedDeck.name}`}
              >
                <AnimatedMenuIcon type="book" className="h-3 w-3 shrink-0" />
                <span className="max-w-[96px] truncate">{linkedDeck.name}</span>
              </button>
            )}

            {!done && (
              <button
                type="button"
                onClick={() => setAddingSubtask(true)}
                title="Add subtask"
                aria-label="Add subtask"
                className="menu-item-interactive h-6 w-6 hidden sm:inline-flex items-center justify-center rounded-full text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 transition cursor-pointer"
              >
                <AnimatedMenuIcon type="subtask" className="h-3.5 w-3.5" />
              </button>
            )}

            {!done && onStartTimer && (
              <button
                type="button"
                onClick={() => onStartTimer(task)}
                title="Focus timer"
                aria-label={`Start timer for ${task.title}`}
                className="menu-item-interactive h-6 w-6 hidden sm:inline-flex items-center justify-center rounded-full text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 transition cursor-pointer"
              >
                <AnimatedMenuIcon type="play" className="h-3 w-3" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setOptionsOpen((v) => !v)}
              aria-expanded={optionsOpen}
              aria-label={optionsOpen ? 'Hide options' : 'Task options'}
              title="Task options"
              className={cx(
                'menu-item-interactive h-8 w-8 sm:h-6 sm:w-6 inline-flex items-center justify-center rounded-full transition cursor-pointer',
                optionsOpen
                  ? 'bg-[var(--accent-subtle)] text-[var(--accent)]'
                  : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]',
              )}
            >
              <AnimatedMenuIcon type="sliders" className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Always-Visible Indented Notes Directly Under Task */}
        {showNotesArea && (
          <div
            data-testid={`task-notes-${task.id}`}
            className="ml-8 pl-3 border-l border-[var(--border-subtle)]"
          >
            {editingDetails ? (
              <textarea
                ref={detailsRef}
                rows={2}
                value={detailsDraft}
                onChange={(e) => setDetailsDraft(e.target.value)}
                onBlur={commitDetails}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    commitDetails();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setDetailsDraft(task.details ?? '');
                    setEditingDetails(false);
                  }
                }}
                placeholder="Write a note..."
                aria-label="Edit task note"
                className="w-full rounded-xl border border-[var(--accent)]/40 bg-[var(--surface-inset)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none resize-y"
              />
            ) : (
              <p
                onClick={() => setEditingDetails(true)}
                title="Click to edit note"
                className="text-xs leading-relaxed text-[var(--text-secondary)] whitespace-pre-wrap cursor-text rounded-lg px-1 py-0.5 -mx-1 hover:bg-[var(--surface-subtle)]/40 transition-colors"
              >
                {task.details}
              </p>
            )}
          </div>
        )}

        {/* Always-Visible Indented Subtasks Directly Under Task */}
        {showSubtasksArea && (
          <div
            data-testid={`task-subtasks-${task.id}`}
            className="ml-8 pl-3 border-l border-[var(--border-subtle)] space-y-1 pt-0.5"
          >
            {task.subtasks.map((sub) => (
              <div key={sub.id} className="flex items-center gap-2 group/sub">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={sub.done}
                  aria-label={`Mark subtask "${sub.title}" as ${sub.done ? 'incomplete' : 'complete'}`}
                  onClick={() => onToggleSubtask(task.id, sub.id)}
                  className={cx(
                    'h-4 w-4 rounded-full border flex items-center justify-center transition cursor-pointer shrink-0',
                    sub.done
                      ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-foreground)]'
                      : 'border-[var(--border-strong)] hover:border-[var(--accent)]',
                  )}
                >
                  {sub.done && (
                    <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M2.5 6.2 5 8.6 9.5 3.6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </button>

                {editingSubtaskId === sub.id ? (
                  <input
                    ref={subtaskEditRef}
                    type="text"
                    value={subtaskDraft}
                    onChange={(e) => setSubtaskDraft(e.target.value)}
                    onBlur={() => commitSubtaskTitle(sub.id, sub.title)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitSubtaskTitle(sub.id, sub.title);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setEditingSubtaskId(null);
                      }
                    }}
                    aria-label="Edit subtask title"
                    className="flex-1 rounded-lg border border-[var(--accent)] bg-[var(--surface-inset)] px-2 py-0.5 text-xs text-[var(--text-primary)] outline-none"
                  />
                ) : (
                  <span
                    onClick={() => {
                      setEditingSubtaskId(sub.id);
                      setSubtaskDraft(sub.title);
                    }}
                    title="Click to rename subtask"
                    className={cx(
                      'flex-1 text-xs cursor-text rounded px-1 py-0.5 -mx-1 hover:bg-[var(--surface-subtle)]/40 transition-colors',
                      sub.done ? 'line-through text-[var(--text-tertiary)]' : 'text-[var(--text-primary)]',
                    )}
                  >
                    {sub.title}
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => onDeleteSubtask(task.id, sub.id)}
                  aria-label={`Remove subtask ${sub.title}`}
                  className="h-5 w-5 inline-flex items-center justify-center rounded text-[var(--text-tertiary)] hover:text-rose-500 opacity-70 sm:opacity-0 sm:group-hover/sub:opacity-100 transition cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}

            {addingSubtask && (
              <form onSubmit={handleAddSubtask} className="flex items-center gap-1.5 pt-0.5">
                <input
                  ref={newSubtaskRef}
                  type="text"
                  value={newSubtaskTitle}
                  onChange={(e) => setNewSubtaskTitle(e.target.value)}
                  onBlur={() => commitNewSubtask(false)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setNewSubtaskTitle('');
                      setAddingSubtask(false);
                    }
                  }}
                  placeholder="Add step..."
                  aria-label="New subtask title"
                  className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-1 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none focus:border-[var(--accent)]/50"
                />
                <button
                  type="submit"
                  aria-label="Add step"
                  onMouseDown={(e) => e.preventDefault()}
                  className="menu-item-interactive h-7 w-7 inline-flex items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer"
                >
                  <AnimatedMenuIcon type="plus" className="h-3.5 w-3.5" />
                </button>
              </form>
            )}
          </div>
        )}
      </motion.div>

      {/* Collapsible Task Options Drawer */}
      {optionsOpen && (
        <div
          data-testid={`task-details-${task.id}`}
          className="ml-8 mr-3 mb-3 pl-3 pt-2 border-l border-t border-[var(--border-subtle)] space-y-2.5"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <GlassSelect
              value={task.space}
              onChange={(space) => onUpdate(task.id, { space })}
              options={labelOptions}
              icon={<AnimatedMenuIcon type="tag" className="h-3 w-3" />}
              ariaLabel="Label"
            />

            <GlassSelect
              value={task.priority}
              onChange={(priority) => onUpdate(task.id, { priority })}
              options={PRIORITY_OPTIONS}
              icon={<AnimatedMenuIcon type="flag" className="h-3 w-3" />}
              ariaLabel="Priority"
            />

            <GlassDatePopover
              dueDate={task.dueDate}
              dueTime={task.dueTime}
              onChange={(next) =>
                onUpdate(task.id, {
                  dueDate: next.dueDate,
                  dueTime: next.dueTime,
                  reminderMinutesBefore: next.dueDate ? task.reminderMinutesBefore ?? null : null,
                })
              }
              ariaLabel="Due Date and Time"
            />

            {task.dueDate && (
              <GlassSelect
                value={
                  task.reminderMinutesBefore == null ? '' : String(task.reminderMinutesBefore)
                }
                onChange={(val) =>
                  onUpdate(task.id, {
                    reminderMinutesBefore: val === '' ? null : Number(val),
                  })
                }
                options={REMINDER_OPTIONS}
                icon={<AnimatedMenuIcon type="bell" className="h-3 w-3" />}
                ariaLabel="Reminder"
              />
            )}

            <GlassRepeatPopover
              value={task.recurrence}
              onChange={(recurrence) => onUpdate(task.id, { recurrence })}
              ariaLabel="Repeat"
            />

            {decks.length > 0 && (
              <GlassSelect
                value={task.linkedDeckId ?? ''}
                onChange={(val) => onUpdate(task.id, { linkedDeckId: val || null })}
                options={deckOptions}
                icon={<AnimatedMenuIcon type="book" className="h-3 w-3" />}
                ariaLabel="Link deck"
              />
            )}
          </div>

          {!done && (
            <div className="flex sm:hidden flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAddingSubtask(true)}
                className="menu-item-interactive inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 text-xs text-[var(--text-secondary)] cursor-pointer"
              >
                <AnimatedMenuIcon type="subtask" className="h-3.5 w-3.5" />
                Add step
              </button>
              {!editingDetails && !task.details && (
                <button
                  type="button"
                  onClick={() => setEditingDetails(true)}
                  className="menu-item-interactive inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 text-xs text-[var(--text-secondary)] cursor-pointer"
                >
                  <AnimatedMenuIcon type="note" className="h-3.5 w-3.5" />
                  Add note
                </button>
              )}
              {onStartTimer && (
                <button
                  type="button"
                  onClick={() => onStartTimer(task)}
                  className="menu-item-interactive inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 text-xs text-[var(--text-secondary)] cursor-pointer"
                >
                  <AnimatedMenuIcon type="play" className="h-3 w-3" />
                  Focus timer
                </button>
              )}
            </div>
          )}

          <div className="flex items-center justify-between pt-0.5">
            <span className="text-[10px] font-mono text-[var(--text-tertiary)]">
              {task.source !== 'manual' ? task.source : ''}
              {task.focusedMinutes ? ` · ${task.focusedMinutes}m` : ''}
            </span>
            <button
              type="button"
              onClick={() => onDelete(task.id)}
              className="menu-item-interactive inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-rose-500 hover:bg-rose-500/10 cursor-pointer"
            >
              <AnimatedMenuIcon type="trash" className="h-3 w-3" />
              Delete
            </button>
          </div>
        </div>
      )}
    </motion.div>
  );
}
