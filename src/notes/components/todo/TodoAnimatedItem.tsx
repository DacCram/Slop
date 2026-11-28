import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { motion, useReducedMotion, type Transition } from 'framer-motion';
import {
  FileText,
  Flag,
  GripVertical,
  ListPlus,
  Plus,
  Repeat,
  SlidersHorizontal,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  SLOPCARDS_LABEL_COLOR_META,
  computeNextRecurrenceDate,
  formatSlopcardsDueLabel,
  formatSlopcardsRecurrenceLabel,
  isSlopcardsTaskOverdue,
  type SlopcardsTaskLabel,
  type SlopcardsTaskPriority,
  type SlopcardsTodoTask,
} from '../../sync/slopcardsTasks';
import {
  TodoGlassDatePopover,
  TodoGlassRepeatPopover,
  TodoGlassSelect,
} from './TodoGlassControls';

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

const PRIORITY_OPTIONS: ReadonlyArray<{ value: SlopcardsTaskPriority; label: string }> = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
];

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
      className="h-5 w-5 shrink-0 text-[var(--sn-subtle)]"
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
        fill="var(--sn-accent)"
        style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        initial={false}
        animate={{ scale: filled ? 1 : 0 }}
        transition={timing(FILL)}
      />
      <motion.path
        d="M7.4 12.4 10.6 15.5 16.6 8.9"
        fill="none"
        stroke="var(--sn-accent-fg, white)"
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
    <span onClick={onClick} className="min-w-0 flex-1 cursor-text" title="Click to rename">
      <motion.span
        style={STRIKE_STYLE}
        className={`text-sm font-medium leading-5 tracking-[-0.01em] transition-colors duration-300 ${
          struck ? 'text-[var(--sn-subtle)]' : 'text-[var(--sn-ink)]'
        }`}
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

export interface TodoAnimatedItemProps {
  task: SlopcardsTodoTask;
  labels: SlopcardsTaskLabel[];
  showSpaceBadge?: boolean;
  onToggleDone: (task: SlopcardsTodoTask) => void;
  onSettled?: (taskId: string) => void;
  onReverted?: (taskId: string) => void;
  onUpdate: (taskId: string, patch: Partial<SlopcardsTodoTask>) => void;
  onDelete: (taskId: string) => void;
  onAddSubtask: (taskId: string, title: string) => void;
  onUpdateSubtask: (taskId: string, subtaskId: string, title: string) => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
  onDeleteSubtask: (taskId: string, subtaskId: string) => void;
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

export function TodoAnimatedItem({
  task,
  labels,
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
  draggableProps,
  isDragging = false,
  dropIndicator = null,
}: TodoAnimatedItemProps) {
  const timing = useTiming();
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
    if (editingDetails) detailsRef.current?.focus();
  }, [editingDetails]);

  useEffect(() => {
    if (addingSubtask) newSubtaskRef.current?.focus();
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

  const lbl = labels.find((l) => l.id === task.space && !l.deletedAt);
  const lblMeta = lbl ? SLOPCARDS_LABEL_COLOR_META[lbl.color] ?? SLOPCARDS_LABEL_COLOR_META.slate : null;
  const overdue = isSlopcardsTaskOverdue(task);
  const doneSubtasks = (task.subtasks ?? []).filter((s) => s.done).length;
  const showNotesArea = Boolean(task.details) || editingDetails;
  const showSubtasksArea = (task.subtasks?.length ?? 0) > 0 || addingSubtask;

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
    if (keepOpen) newSubtaskRef.current?.focus();
    else setAddingSubtask(false);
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

  const isEditingAny =
    editingTitle || editingDetails || addingSubtask || editingSubtaskId !== null;

  return (
    <motion.div
      layout
      data-slot="task-item"
      data-testid={`slopcards-todo-item-${task.id}`}
      data-state={done ? 'checked' : 'unchecked'}
      animate={{ x: stage === STAGE.nudge ? FLICK : 0 }}
      transition={stage === STAGE.nudge ? timing(NUDGE) : INSTANT}
      onAnimationComplete={onFlicked}
      onDragOver={draggableProps?.onDragOver}
      onDrop={draggableProps?.onDrop}
      className={`group relative rounded-2xl border transition-all duration-150 ${
        !done && task.priority === 'urgent'
          ? 'border-rose-500/75 bg-rose-500/[0.04] ring-1 ring-rose-500/40 hover:border-rose-500'
          : overdue
            ? 'border-rose-500/40 bg-rose-500/[0.04]'
            : 'border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)]/75 hover:border-[var(--sn-glass-border-strong)]'
      } ${isDragging ? 'scale-[0.985] border-[var(--sn-accent)]/50 opacity-40 shadow-lg' : ''} ${
        done && stage === STAGE.settled ? 'opacity-75' : ''
      }`}
    >
      {dropIndicator && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute left-2 right-2 z-20 flex items-center ${
            dropIndicator === 'before' ? '-top-[5px]' : '-bottom-[5px]'
          }`}
        >
          <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--sn-accent)] shadow-[0_0_8px_var(--sn-accent)]" />
          <span className="h-[2.5px] flex-1 rounded-full bg-[var(--sn-accent)] shadow-[0_0_10px_var(--sn-accent)]" />
        </div>
      )}

      <div className="space-y-1.5 px-3 py-2.5">
        <div className="flex items-center justify-between gap-2 sm:gap-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            {draggableProps && !isEditingAny && (
              <span
                draggable={draggableProps.draggable}
                onDragStart={draggableProps.onDragStart}
                onDragEnd={draggableProps.onDragEnd}
                title="Drag to reorder"
                className="hidden shrink-0 cursor-grab text-[var(--sn-subtle)] opacity-55 transition-opacity group-hover:opacity-100 active:cursor-grabbing sm:inline-flex"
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
              className="-m-1.5 inline-flex min-h-[36px] min-w-[36px] shrink-0 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-accent)]"
            >
              <TaskCheck filled={FILLED.includes(stage)} onDrawn={onDrawn} />
            </button>

            <div className="flex min-w-0 flex-1 items-center gap-2">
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
                  className="lg-input flex-1 rounded-xl border-[var(--sn-accent)] px-2.5 py-1 text-sm font-medium outline-none"
                />
              ) : (
                <TaskLabel
                  label={task.title}
                  struck={STRUCK.includes(stage)}
                  onStruck={onStruck}
                  onClick={() => setEditingTitle(true)}
                />
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            {!done && (task.priority === 'urgent' || task.priority === 'high') && (
              <span
                className={`inline-flex h-6 items-center gap-1 rounded-full border px-2 font-mono text-[11px] font-medium ${
                  task.priority === 'urgent'
                    ? 'border-rose-500/35 bg-rose-500/12 text-rose-500'
                    : 'border-amber-500/35 bg-amber-500/12 text-amber-500'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    task.priority === 'urgent' ? 'bg-rose-500' : 'bg-amber-500'
                  }`}
                />
                <span className="hidden sm:inline">
                  {task.priority === 'urgent' ? 'Urgent' : 'High'}
                </span>
              </span>
            )}

            {showSpaceBadge && lbl && lblMeta && (
              <span
                className={`inline-flex h-6 items-center gap-1 rounded-full border border-transparent px-1.5 font-mono text-[11px] sm:px-2 ${lblMeta.badgeClass}`}
              >
                <span className={`h-2 w-2 rounded-full sm:h-1.5 sm:w-1.5 ${lblMeta.dotClass}`} />
                <span className="hidden sm:inline">{lbl.name}</span>
              </span>
            )}

            {task.recurrence && (
              <span className="hidden h-6 items-center gap-1 rounded-full border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] px-2 font-mono text-[11px] text-[var(--sn-muted)] sm:inline-flex">
                <Repeat className="h-3 w-3" />
                {done
                  ? `Next: ${formatSlopcardsDueLabel(
                      computeNextRecurrenceDate(task.dueDate ?? '', task.recurrence),
                    )}`
                  : formatSlopcardsRecurrenceLabel(task.recurrence)}
              </span>
            )}

            {task.dueDate && !done && (
              <span
                className={`hidden h-6 items-center rounded-full border px-2 font-mono text-[11px] sm:inline-flex ${
                  overdue
                    ? 'border-rose-500/35 bg-rose-500/12 font-semibold text-rose-500'
                    : 'border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] text-[var(--sn-muted)]'
                }`}
              >
                {formatSlopcardsDueLabel(task.dueDate, task.dueTime)}
              </span>
            )}

            {(task.subtasks?.length ?? 0) > 0 && (
              <span className="sn-tabular inline-flex h-6 items-center rounded-full border border-[var(--sn-glass-border)] px-1.5 font-mono text-[11px] text-[var(--sn-subtle)] sm:px-2">
                {doneSubtasks}/{task.subtasks.length}
              </span>
            )}

            {!done && (
              <button
                type="button"
                data-testid={`btn-add-subtask-${task.id}`}
                onClick={() => setAddingSubtask(true)}
                title="Add subtask"
                aria-label="Add subtask"
                className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-[var(--sn-subtle)] opacity-75 transition hover:bg-[var(--sn-surface-soft)] hover:text-[var(--sn-ink)] group-hover:opacity-100"
              >
                <ListPlus className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setOptionsOpen((v) => !v)}
              aria-expanded={optionsOpen}
              aria-label={optionsOpen ? 'Hide options' : 'Task options'}
              title="Task options"
              className={`inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition ${
                optionsOpen
                  ? 'bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]'
                  : 'text-[var(--sn-subtle)] hover:bg-[var(--sn-surface-soft)] hover:text-[var(--sn-ink)]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Always-Visible Indented Notes */}
        {showNotesArea && (
          <div className="ml-8 border-l border-[var(--sn-glass-border)] pl-3">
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
                className="lg-input w-full resize-y rounded-xl px-2.5 py-1.5 text-xs"
              />
            ) : (
              <p
                onClick={() => setEditingDetails(true)}
                title="Click to edit note"
                className="-mx-1 cursor-text whitespace-pre-wrap rounded-lg px-1 py-0.5 text-xs leading-relaxed text-[var(--sn-muted)] transition-colors hover:bg-[var(--sn-surface-soft)]"
              >
                {task.details}
              </p>
            )}
          </div>
        )}

        {/* Always-Visible Indented Subtasks */}
        {showSubtasksArea && (
          <div className="ml-8 space-y-1 border-l border-[var(--sn-glass-border)] pl-3 pt-0.5">
            {(task.subtasks ?? []).map((sub) => (
              <div key={sub.id} className="group/sub flex items-center gap-2">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={sub.done}
                  aria-label={`Mark subtask "${sub.title}" as ${sub.done ? 'incomplete' : 'complete'}`}
                  onClick={() => onToggleSubtask(task.id, sub.id)}
                  className={`flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full border transition ${
                    sub.done
                      ? 'border-[var(--sn-accent)] bg-[var(--sn-accent)] text-white'
                      : 'border-[var(--sn-glass-border-strong)] hover:border-[var(--sn-accent)]'
                  }`}
                >
                  {sub.done && (
                    <svg
                      viewBox="0 0 12 12"
                      className="h-2.5 w-2.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path
                        d="M2.5 6.2 5 8.6 9.5 3.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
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
                    className="lg-input flex-1 rounded-lg border-[var(--sn-accent)] px-2 py-0.5 text-xs outline-none"
                  />
                ) : (
                  <span
                    onClick={() => {
                      setEditingSubtaskId(sub.id);
                      setSubtaskDraft(sub.title);
                    }}
                    title="Click to rename subtask"
                    className={`-mx-1 flex-1 cursor-text rounded px-1 py-0.5 text-xs transition-colors hover:bg-[var(--sn-surface-soft)] ${
                      sub.done ? 'text-[var(--sn-subtle)] line-through' : 'text-[var(--sn-ink)]'
                    }`}
                  >
                    {sub.title}
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => onDeleteSubtask(task.id, sub.id)}
                  aria-label={`Remove subtask ${sub.title}`}
                  className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[var(--sn-subtle)] opacity-60 transition hover:text-rose-500 group-hover/sub:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}

            {addingSubtask && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  commitNewSubtask(true);
                }}
                className="flex items-center gap-1.5 pt-0.5"
              >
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
                  className="lg-input flex-1 rounded-xl px-2.5 py-1 text-xs"
                />
                <button
                  type="submit"
                  aria-label="Add step"
                  onMouseDown={(e) => e.preventDefault()}
                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-xl border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] text-[var(--sn-ink)] hover:border-[var(--sn-glass-border-strong)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </form>
            )}
          </div>
        )}
      </div>

      {/* Collapsible Task Options Drawer */}
      {optionsOpen && (
        <div className="mb-3 ml-8 mr-3 space-y-2.5 border-l border-t border-[var(--sn-glass-border)] pl-3 pt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <TodoGlassSelect
              value={task.space}
              onChange={(space) => onUpdate(task.id, { space })}
              options={labelOptions}
              icon={<Tag className="h-3 w-3" />}
              ariaLabel="Label"
            />
            <TodoGlassSelect
              value={task.priority}
              onChange={(priority) => onUpdate(task.id, { priority })}
              options={PRIORITY_OPTIONS}
              icon={<Flag className="h-3 w-3" />}
              ariaLabel="Priority"
            />
            <TodoGlassDatePopover
              dueDate={task.dueDate}
              dueTime={task.dueTime}
              onChange={(next) =>
                onUpdate(task.id, {
                  dueDate: next.dueDate,
                  dueTime: next.dueTime,
                })
              }
              ariaLabel="Due Date and Time"
            />
            <TodoGlassRepeatPopover
              value={task.recurrence}
              onChange={(recurrence) => onUpdate(task.id, { recurrence })}
              ariaLabel="Repeat"
            />
            {!task.details && (
              <button
                type="button"
                onClick={() => setEditingDetails(true)}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] px-2.5 py-1.5 text-xs font-medium text-[var(--sn-muted)] hover:text-[var(--sn-ink)]"
              >
                <FileText className="h-3 w-3" /> Add note
              </button>
            )}
            {!done && (
              <button
                type="button"
                onClick={() => setAddingSubtask(true)}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] px-2.5 py-1.5 text-xs font-medium text-[var(--sn-muted)] hover:text-[var(--sn-ink)]"
              >
                <ListPlus className="h-3 w-3" /> Add step
              </button>
            )}
          </div>

          <div className="flex items-center justify-end pt-0.5">
            <button
              type="button"
              onClick={() => onDelete(task.id)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-xs text-rose-500 hover:bg-rose-500/10"
            >
              <Trash2 className="h-3 w-3" />
              Delete
            </button>
          </div>
        </div>
      )}
    </motion.div>
  );
}
