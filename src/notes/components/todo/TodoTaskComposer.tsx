import { useEffect, useRef, useState } from 'react';
import { FileText, Flag, Plus, Sparkles, Tag } from 'lucide-react';
import {
  getTodayIsoDate,
  parseQuickSlopcardsTaskInput,
  type SlopcardsTaskLabel,
  type SlopcardsTaskPriority,
  type SlopcardsTaskRecurrence,
} from '../../sync/slopcardsTasks';
import {
  TodoGlassDatePopover,
  TodoGlassRepeatPopover,
  TodoGlassSelect,
} from './TodoGlassControls';

export interface AddSlopcardsTaskInput {
  title: string;
  details?: string;
  space?: string;
  dueDate?: string;
  dueTime?: string;
  recurrence?: SlopcardsTaskRecurrence | null;
  priority?: SlopcardsTaskPriority;
}

interface TodoTaskComposerProps {
  defaultSpace: string;
  labels: SlopcardsTaskLabel[];
  layout?: 'rail' | 'bar';
  onAddTask: (input: AddSlopcardsTaskInput) => void;
  onOpenTemplates: () => void;
}

const PRIORITY_OPTIONS: ReadonlyArray<{ value: SlopcardsTaskPriority; label: string }> = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
];

export function TodoTaskComposer({
  defaultSpace,
  labels,
  layout = 'bar',
  onAddTask,
  onOpenTemplates,
}: TodoTaskComposerProps) {
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [showNotesInput, setShowNotesInput] = useState(layout === 'rail');
  const [space, setSpace] = useState<string>(defaultSpace);
  const [dueDate, setDueDate] = useState<string | undefined>(undefined);
  const [dueTime, setDueTime] = useState<string | undefined>(undefined);
  const [recurrence, setRecurrence] = useState<SlopcardsTaskRecurrence | null>(null);
  const [priority, setPriority] = useState<SlopcardsTaskPriority>('medium');
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSpace(defaultSpace);
  }, [defaultSpace]);

  const reset = () => {
    setTitle('');
    setDetails('');
    if (layout === 'bar') setShowNotesInput(false);
    setSpace(defaultSpace);
    setDueDate(undefined);
    setDueTime(undefined);
    setRecurrence(null);
    setPriority('medium');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;

    const parsed = parseQuickSlopcardsTaskInput(trimmed, getTodayIsoDate(), labels);
    const finalRecurrence = recurrence ?? parsed.recurrence ?? null;
    const finalDueDate = dueDate ?? parsed.dueDate;
    const finalDueTime = finalDueDate ? (dueTime ?? parsed.dueTime) : undefined;

    onAddTask({
      title: parsed.title || trimmed,
      details: details.trim() || undefined,
      space: parsed.space ?? space,
      dueDate: finalDueDate,
      dueTime: finalDueTime,
      recurrence: finalRecurrence,
      priority: priority !== 'medium' ? priority : parsed.priority,
    });

    reset();
  };

  const labelOptions = [
    { value: '', label: 'No label' },
    ...labels.map((l) => ({ value: l.id, label: l.name })),
  ];

  const optionPills = (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="composer-options">
      <TodoGlassSelect
        value={space}
        onChange={setSpace}
        options={labelOptions}
        icon={<Tag className="h-3 w-3" />}
        ariaLabel="New task label"
      />
      <TodoGlassDatePopover
        dueDate={dueDate}
        dueTime={dueTime}
        onChange={(next) => {
          setDueDate(next.dueDate);
          setDueTime(next.dueTime);
        }}
        ariaLabel="New task date and time"
      />
      <TodoGlassRepeatPopover
        value={recurrence}
        onChange={setRecurrence}
        ariaLabel="New task repeat"
      />
      <TodoGlassSelect
        value={priority}
        onChange={setPriority}
        options={PRIORITY_OPTIONS}
        icon={<Flag className="h-3 w-3" />}
        ariaLabel="New task priority"
      />
    </div>
  );

  if (layout === 'rail') {
    return (
      <form
        onSubmit={handleSubmit}
        className="space-y-3 rounded-3xl border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)]/80 p-4 shadow-[0_8px_28px_rgba(0,0,0,0.08)]"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]">
              <Plus className="h-3.5 w-3.5" />
            </span>
            <h2 className="sn-serif text-base font-semibold text-[var(--sn-ink)]">New Task</h2>
          </div>

          <button
            type="button"
            onClick={onOpenTemplates}
            title="Templates"
            aria-label="Task templates"
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] px-2.5 text-xs font-medium text-[var(--sn-muted)] transition hover:border-[var(--sn-glass-border-strong)] hover:text-[var(--sn-ink)]"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Templates</span>
          </button>
        </div>

        <input
          ref={titleRef}
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Quick note or task... (e.g. Bins every thursday)"
          aria-label="New task title"
          className="lg-input w-full rounded-2xl px-3.5 py-2.5 text-sm"
        />

        <textarea
          rows={2}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="Notes (optional)..."
          aria-label="New task notes"
          className="lg-input w-full resize-none rounded-2xl px-3.5 py-2 text-xs"
        />

        {optionPills}

        <button
          type="submit"
          disabled={!title.trim()}
          className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[var(--sn-active-bg)] px-4 text-xs font-semibold text-[var(--sn-active-ink)] shadow-sm transition hover:opacity-90 disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add task</span>
        </button>
      </form>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-2 rounded-2xl border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)]/80 p-2.5 transition-colors hover:border-[var(--sn-glass-border-strong)]"
    >
      <div className="flex items-center gap-2">
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]">
          <Plus className="h-3.5 w-3.5" />
        </span>

        <input
          ref={titleRef}
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Quick note or task... (e.g. Bins every thursday)"
          aria-label="New task title"
          className="min-w-0 flex-1 bg-transparent text-sm text-[var(--sn-ink)] placeholder:text-[var(--sn-subtle)] outline-none"
        />

        <button
          type="button"
          onClick={() => setShowNotesInput((v) => !v)}
          title="Add note"
          aria-label="Toggle task notes"
          aria-expanded={showNotesInput}
          className={`inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border transition ${
            showNotesInput || details
              ? 'border-[var(--sn-accent)]/50 bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]'
              : 'border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
          }`}
        >
          <FileText className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onOpenTemplates}
          title="Templates"
          aria-label="Task templates"
          className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] text-[var(--sn-muted)] transition hover:border-[var(--sn-glass-border-strong)] hover:text-[var(--sn-ink)]"
        >
          <Sparkles className="h-3.5 w-3.5" />
        </button>

        <button
          type="submit"
          disabled={!title.trim()}
          className="h-7 shrink-0 cursor-pointer rounded-full bg-[var(--sn-active-bg)] px-3 text-xs font-semibold text-[var(--sn-active-ink)] transition hover:opacity-90 disabled:opacity-40"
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
          className="lg-input w-full resize-none rounded-xl px-3 py-1.5 text-xs"
        />
      )}

      {optionPills}
    </form>
  );
}
