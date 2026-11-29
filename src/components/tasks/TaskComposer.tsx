import { useEffect, useRef, useState } from 'react';
import type { Deck } from '../../types';
import { srsToday } from '../../lib/date';
import { cx } from '../../lib/util';
import { parseQuickTaskInput } from '../../lib/tasks/quickParse';
import { formatDueLabel, formatRecurrenceLabel } from '../../lib/tasks/recurrence';
import type { AddTaskInput } from '../../lib/tasks/taskStore';
import type {
  TaskLabel,
  TaskPriority,
  TaskRecurrence,
  TaskSpace,
} from '../../lib/tasks/types';
import { AnimatedMenuIcon } from '../AnimatedMenuIcon';
import { GlassDatePopover } from './GlassDatePopover';
import { GlassRepeatPopover } from './GlassRepeatPopover';
import { GlassSelect } from './GlassSelect';

interface TaskComposerProps {
  defaultSpace: TaskSpace;
  labels: TaskLabel[];
  decks: Deck[];
  layout?: 'rail' | 'bar';
  /** Increment to move keyboard focus into the title field (e.g. "N" hotkey). */
  focusSignal?: number;
  onAddTask: (input: AddTaskInput) => void;
  onOpenTemplates: () => void;
}

const PRIORITY_OPTIONS: ReadonlyArray<{ value: TaskPriority; label: string }> = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
];

const REMINDER_OPTIONS = [
  { value: '', label: 'No alert' },
  { value: '0', label: 'At time' },
  { value: '15', label: '15m before' },
  { value: '60', label: '1h before' },
  { value: '1440', label: '1d before' },
] as const;

export function TaskComposer({
  defaultSpace,
  labels,
  decks,
  layout = 'bar',
  focusSignal = 0,
  onAddTask,
  onOpenTemplates,
}: TaskComposerProps) {
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [showNotesInput, setShowNotesInput] = useState(layout === 'rail');
  const [space, setSpace] = useState<TaskSpace>(defaultSpace);
  const [dueDate, setDueDate] = useState<string | undefined>(undefined);
  const [dueTime, setDueTime] = useState<string | undefined>(undefined);
  const [recurrence, setRecurrence] = useState<TaskRecurrence | null>(null);
  const [reminder, setReminder] = useState<string>('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [linkedDeckId, setLinkedDeckId] = useState<string>('');
  const titleRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [barExpanded, setBarExpanded] = useState(false);

  useEffect(() => {
    setSpace(defaultSpace);
  }, [defaultSpace]);

  useEffect(() => {
    if (!focusSignal) return;
    const el = titleRef.current;
    // Only the visible composer (rail on desktop, bar on mobile) takes focus.
    if (el && el.offsetParent !== null) {
      el.focus();
      if (layout === 'bar') setBarExpanded(true);
    }
  }, [focusSignal, layout]);

  // The bar collapses back to a single line once focus leaves it with nothing typed.
  const handleBarBlur = (e: React.FocusEvent<HTMLFormElement>) => {
    const next = e.relatedTarget as Node | null;
    if (next && formRef.current?.contains(next)) return;
    // Portal menus (selects, date pickers) render outside the form; keep open while one is active.
    if (next instanceof HTMLElement && next.closest('[role="listbox"], [role="dialog"], [data-glass-popover]')) return;
    if (!title.trim() && !details.trim()) setBarExpanded(false);
  };

  const reset = () => {
    setTitle('');
    setDetails('');
    if (layout === 'bar') setShowNotesInput(false);
    setSpace(defaultSpace);
    setDueDate(undefined);
    setDueTime(undefined);
    setRecurrence(null);
    setReminder('');
    setPriority('medium');
    setLinkedDeckId('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;

    const parsed = parseQuickTaskInput(trimmed, srsToday(), labels);
    const finalRecurrence = recurrence ?? parsed.recurrence ?? null;
    const finalDueDate = dueDate ?? parsed.dueDate;
    const finalDueTime = finalDueDate ? (dueTime ?? parsed.dueTime) : undefined;
    const finalReminder = finalDueDate
      ? reminder !== ''
        ? Number(reminder)
        : null
      : null;

    onAddTask({
      title: parsed.title || trimmed,
      details: details.trim() || undefined,
      space: parsed.space ?? space,
      dueDate: finalDueDate,
      dueTime: finalDueTime,
      reminderMinutesBefore: finalReminder,
      recurrence: finalRecurrence,
      priority: priority !== 'medium' ? priority : parsed.priority,
      linkedDeckId: linkedDeckId || null,
    });

    reset();
    if (layout === 'bar') titleRef.current?.focus();
  };

  // Live preview of what natural-language parsing picked up, so nothing is a surprise on Add.
  const parsePreview = (() => {
    const trimmed = title.trim();
    if (!trimmed) return null;
    const parsed = parseQuickTaskInput(trimmed, srsToday(), labels);
    const bits: string[] = [];
    if (parsed.dueDate && !dueDate) bits.push(formatDueLabel(parsed.dueDate, parsed.dueTime));
    if (parsed.recurrence && !recurrence) bits.push(formatRecurrenceLabel(parsed.recurrence));
    if (parsed.space && parsed.space !== space) {
      bits.push(labels.find((l) => l.id === parsed.space)?.name ?? parsed.space);
    }
    if (parsed.priority && priority === 'medium') bits.push(`${parsed.priority} priority`);
    if (bits.length === 0) return null;
    return { title: parsed.title || trimmed, bits };
  })();

  const previewLine = parsePreview ? (
    <div
      data-testid="composer-parse-preview"
      className="flex flex-wrap items-center gap-1 px-1 text-[10px] font-mono text-[var(--text-tertiary)]"
    >
      <span className="text-[var(--text-secondary)] truncate max-w-[60%]">{parsePreview.title}</span>
      {parsePreview.bits.map((b) => (
        <span
          key={b}
          className="inline-flex items-center rounded-full border border-[var(--accent)]/30 bg-[var(--accent-subtle)] px-1.5 py-px text-[var(--accent)]"
        >
          {b}
        </span>
      ))}
    </div>
  ) : null;

  const labelOptions = [
    { value: '', label: 'No label' },
    ...labels.map((l) => ({ value: l.id, label: l.name })),
  ];

  const deckOptions = [
    { value: '', label: 'No deck' },
    ...decks.map((d) => ({ value: d.id, label: d.name })),
  ];

  const optionPills = (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="composer-options">
      <GlassSelect
        value={space}
        onChange={setSpace}
        options={labelOptions}
        icon={<AnimatedMenuIcon type="tag" className="h-3 w-3" />}
        ariaLabel="New task label"
      />

      <GlassDatePopover
        dueDate={dueDate}
        dueTime={dueTime}
        onChange={(next) => {
          setDueDate(next.dueDate);
          setDueTime(next.dueTime);
          if (!next.dueDate) setReminder('');
        }}
        ariaLabel="New task date and time"
      />

      <GlassRepeatPopover
        value={recurrence}
        onChange={setRecurrence}
        ariaLabel="New task repeat"
      />

      {dueDate && (
        <GlassSelect
          value={reminder}
          onChange={setReminder}
          options={REMINDER_OPTIONS}
          icon={<AnimatedMenuIcon type="bell" className="h-3 w-3" />}
          ariaLabel="New task reminder"
        />
      )}

      <GlassSelect
        value={priority}
        onChange={setPriority}
        options={PRIORITY_OPTIONS}
        icon={<AnimatedMenuIcon type="flag" className="h-3 w-3" />}
        ariaLabel="New task priority"
      />

      {decks.length > 0 && (
        <GlassSelect
          value={linkedDeckId}
          onChange={setLinkedDeckId}
          options={deckOptions}
          icon={<AnimatedMenuIcon type="book" className="h-3 w-3" />}
          ariaLabel="New task linked deck"
        />
      )}
    </div>
  );

  if (layout === 'rail') {
    return (
      <form
        onSubmit={handleSubmit}
        className="rounded-3xl border border-[var(--border-subtle)] glass-surface p-4 space-y-3 shadow-[0_8px_28px_rgba(0,0,0,0.08)]"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="h-6 w-6 rounded-full bg-[var(--accent-subtle)] text-[var(--accent)] inline-flex items-center justify-center">
              <AnimatedMenuIcon type="plus" className="h-3.5 w-3.5" />
            </span>
            <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
              New Task
            </h2>
          </div>

          <button
            type="button"
            onClick={onOpenTemplates}
            title="Templates"
            aria-label="Task templates"
            className="menu-item-interactive inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition cursor-pointer"
          >
            <AnimatedMenuIcon type="sparkles" className="h-3.5 w-3.5" />
            <span>Templates</span>
          </button>
        </div>

        <input
          ref={titleRef}
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add a task, e.g. Essay due fri 3pm"
          aria-label="New task title"
          className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none focus:border-[var(--accent)]/50 transition"
        />

        {previewLine}

        <textarea
          rows={2}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="Notes (optional)..."
          aria-label="New task notes"
          className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3.5 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none focus:border-[var(--accent)]/50 resize-none transition"
        />

        {optionPills}

        <button
          type="submit"
          disabled={!title.trim()}
          className="menu-item-interactive w-full inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-foreground)] shadow-sm transition hover:opacity-90 disabled:opacity-40 cursor-pointer"
        >
          <AnimatedMenuIcon type="plus" className="h-3.5 w-3.5" />
          <span>Add task</span>
        </button>
      </form>
    );
  }

  const showBarOptions = barExpanded || Boolean(title.trim()) || showNotesInput;

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      onFocus={() => setBarExpanded(true)}
      onBlur={handleBarBlur}
      data-expanded={showBarOptions ? 'true' : 'false'}
      className="rounded-2xl border border-[var(--border-subtle)] glass-surface p-2.5 space-y-2 transition-colors hover:border-[var(--border-strong)]"
    >
      <div className="flex items-center gap-2">
        <span className="h-6 w-6 rounded-full bg-[var(--accent-subtle)] text-[var(--accent)] inline-flex items-center justify-center shrink-0">
          <AnimatedMenuIcon type="plus" className="h-3.5 w-3.5" />
        </span>

        <input
          ref={titleRef}
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add a task..."
          title="Natural language works: try 'Essay due fri 3pm' or 'Bins every thursday'"
          aria-label="New task title"
          enterKeyHint="done"
          className="flex-1 min-w-0 bg-transparent text-base sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none"
        />

        <button
          type="button"
          onClick={() => setShowNotesInput((v) => !v)}
          title="Add note"
          aria-label="Toggle task notes"
          aria-expanded={showNotesInput}
          className={cx(
            'menu-item-interactive h-7 w-7 rounded-full border inline-flex items-center justify-center transition cursor-pointer shrink-0',
            showNotesInput || details
              ? 'border-[var(--accent)]/50 bg-[var(--accent-subtle)] text-[var(--accent)]'
              : 'border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
          )}
        >
          <AnimatedMenuIcon type="note" className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onOpenTemplates}
          title="Templates"
          aria-label="Task templates"
          className="menu-item-interactive h-7 w-7 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] inline-flex items-center justify-center transition cursor-pointer shrink-0"
        >
          <AnimatedMenuIcon type="sparkles" className="h-3.5 w-3.5" />
        </button>

        <button
          type="submit"
          disabled={!title.trim()}
          className="h-7 rounded-full bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--accent-foreground)] transition hover:opacity-90 disabled:opacity-40 cursor-pointer shrink-0"
        >
          Add
        </button>
      </div>

      {showNotesInput && (
        <textarea
          rows={2}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="Notes (optional)..."
          aria-label="New task notes"
          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-1.5 text-base sm:text-xs text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none focus:border-[var(--accent)]/50 resize-none"
        />
      )}

      {previewLine}
      {showBarOptions && optionPills}
      {showBarOptions && !title.trim() && (
        <p className="px-1 text-[10px] font-mono text-[var(--text-tertiary)]">
          Tip: &quot;Essay due fri 3pm @uni !high&quot; fills in the date, label and priority.
        </p>
      )}
    </form>
  );
}
