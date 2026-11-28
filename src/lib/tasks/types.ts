export type TaskSpace = string;

export type TaskView = 'today' | 'all' | 'unlabeled' | string;

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export type TaskEffort = 'quick' | 'deep';

export type TaskSource = 'manual' | 'email' | 'blackboard' | 'template';

export type RecurrenceFrequency = 'daily' | 'weekdays' | 'weekly' | 'biweekly' | 'monthly';

export interface TaskRecurrence {
  frequency: RecurrenceFrequency;
  interval?: number;
  daysOfWeek?: number[];
}

export interface TaskSubtask {
  id: string;
  title: string;
  done: boolean;
}

export interface TodoTask {
  id: string;
  title: string;
  details?: string;
  space: TaskSpace;
  done: boolean;
  completedAt?: number;
  completedDay?: string;
  dueDate?: string;
  dueTime?: string;
  reminderMinutesBefore?: number | null;
  notifiedAt?: number;
  recurrence?: TaskRecurrence | null;
  priority: TaskPriority;
  effort?: TaskEffort;
  estimatedMinutes?: number;
  subtasks: TaskSubtask[];
  linkedDeckId?: string | null;
  source: TaskSource;
  sourceId?: string | null;
  sortOrder: number;
  focusedMinutes?: number;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
}

export interface WorkShift {
  id: string;
  title: string;
  date?: string;
  daysOfWeek?: number[];
  startTime: string;
  endTime: string;
  notes?: string;
  updatedAt: number;
  deletedAt?: number | null;
}

export type LabelColorKey =
  | 'coral'
  | 'sky'
  | 'emerald'
  | 'amber'
  | 'violet'
  | 'rose'
  | 'teal'
  | 'slate';

export interface TaskLabel {
  id: string;
  name: string;
  color: LabelColorKey;
  sortOrder: number;
  updatedAt: number;
  deletedAt?: number | null;
}

export interface SpaceVisualMeta {
  id: string;
  label: string;
  accent: string;
  dotClass: string;
  pillClass: string;
  borderClass: string;
}

export const LABEL_COLOR_META: Record<
  LabelColorKey,
  { accent: string; dotClass: string; pillClass: string; borderClass: string }
> = {
  coral: {
    accent: '#D97757',
    dotClass: 'bg-[#D97757]',
    pillClass: 'bg-[#D97757]/12 text-[#b85334] dark:text-[#f09b7d] border-[#D97757]/30',
    borderClass: 'border-l-[#D97757]',
  },
  sky: {
    accent: '#3B82F6',
    dotClass: 'bg-sky-500',
    pillClass: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/30',
    borderClass: 'border-l-sky-500',
  },
  emerald: {
    accent: '#2E8B57',
    dotClass: 'bg-emerald-500',
    pillClass: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    borderClass: 'border-l-emerald-500',
  },
  amber: {
    accent: '#F59E0B',
    dotClass: 'bg-amber-500',
    pillClass: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30',
    borderClass: 'border-l-amber-500',
  },
  violet: {
    accent: '#8B5CF6',
    dotClass: 'bg-violet-500',
    pillClass: 'bg-violet-500/12 text-violet-700 dark:text-violet-300 border-violet-500/30',
    borderClass: 'border-l-violet-500',
  },
  rose: {
    accent: '#F43F5E',
    dotClass: 'bg-rose-500',
    pillClass: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30',
    borderClass: 'border-l-rose-500',
  },
  teal: {
    accent: '#14B8A6',
    dotClass: 'bg-teal-500',
    pillClass: 'bg-teal-500/12 text-teal-700 dark:text-teal-300 border-teal-500/30',
    borderClass: 'border-l-teal-500',
  },
  slate: {
    accent: '#64748B',
    dotClass: 'bg-slate-400',
    pillClass: 'bg-slate-500/12 text-slate-700 dark:text-slate-300 border-slate-500/30',
    borderClass: 'border-l-slate-400',
  },
};

export const DEFAULT_TASK_LABELS: TaskLabel[] = [
  { id: 'uni', name: 'Uni', color: 'coral', sortOrder: 0, updatedAt: 1 },
  { id: 'work', name: 'Work', color: 'sky', sortOrder: 1, updatedAt: 1 },
  { id: 'personal', name: 'Personal', color: 'emerald', sortOrder: 2, updatedAt: 1 },
];

export const SPACE_META: Record<string, SpaceVisualMeta> = {
  uni: { id: 'uni', label: 'Uni', ...LABEL_COLOR_META.coral },
  work: { id: 'work', label: 'Work', ...LABEL_COLOR_META.sky },
  personal: { id: 'personal', label: 'Personal', ...LABEL_COLOR_META.emerald },
};

export function getLabelVisual(space: string, labels: TaskLabel[]): SpaceVisualMeta | null {
  if (!space) return null;
  const found = labels.find((l) => l.id === space && !l.deletedAt);
  if (found) {
    const colorMeta = LABEL_COLOR_META[found.color] ?? LABEL_COLOR_META.slate;
    return { id: found.id, label: found.name, ...colorMeta };
  }
  return SPACE_META[space] ?? null;
}

export const PRIORITY_ORDER: Record<TaskPriority, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export const PRIORITY_META: Record<
  TaskPriority,
  { label: string; badgeClass: string; dotClass: string }
> = {
  urgent: {
    label: 'Urgent',
    badgeClass: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30',
    dotClass: 'bg-rose-500',
  },
  high: {
    label: 'High',
    badgeClass: 'bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/30',
    dotClass: 'bg-amber-500',
  },
  medium: {
    label: 'Medium',
    badgeClass: 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]',
    dotClass: 'bg-stone-400',
  },
  low: {
    label: 'Low',
    badgeClass: 'bg-transparent text-[var(--text-tertiary)] border-[var(--border-subtle)]',
    dotClass: 'bg-stone-300 dark:bg-stone-600',
  },
};

export function getDefaultEstimatedMinutes(effort?: TaskEffort): number {
  return effort === 'deep' ? 45 : 15;
}
