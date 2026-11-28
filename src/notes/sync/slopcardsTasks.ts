import { readNotesSetting, writeNotesSetting } from '../data/idbStore';
import { getNotesApiEndpoint, getSlopcardsApiEndpoint } from './endpoint';

export type SlopcardsTaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type SlopcardsTaskEffort = 'quick' | 'deep';
export type SlopcardsTaskSource = 'manual' | 'email' | 'blackboard' | 'template';
export type SlopcardsLabelColorKey =
  | 'coral'
  | 'sky'
  | 'emerald'
  | 'amber'
  | 'violet'
  | 'rose'
  | 'teal'
  | 'slate';

export interface SlopcardsTaskSubtask {
  id: string;
  title: string;
  done: boolean;
}

export interface SlopcardsTaskRecurrence {
  frequency: 'daily' | 'weekdays' | 'weekly' | 'biweekly' | 'monthly';
  interval?: number;
  daysOfWeek?: number[];
}

export interface SlopcardsTodoTask {
  id: string;
  title: string;
  details?: string;
  space: string;
  done: boolean;
  completedAt?: number;
  completedDay?: string;
  dueDate?: string;
  dueTime?: string;
  reminderMinutesBefore?: number | null;
  notifiedAt?: number;
  recurrence?: SlopcardsTaskRecurrence | null;
  priority: SlopcardsTaskPriority;
  effort?: SlopcardsTaskEffort;
  estimatedMinutes?: number;
  subtasks: SlopcardsTaskSubtask[];
  linkedDeckId?: string | null;
  source: SlopcardsTaskSource;
  sourceId?: string | null;
  sortOrder: number;
  focusedMinutes?: number;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
}

export interface SlopcardsTaskLabel {
  id: string;
  name: string;
  color: SlopcardsLabelColorKey;
  sortOrder: number;
  updatedAt: number;
  deletedAt?: number | null;
}

export type SlopcardsTasksSyncStatus =
  | 'idle'
  | 'syncing'
  | 'synced'
  | 'unauthenticated'
  | 'offline'
  | 'error';

export const DEFAULT_SLOPCARDS_LABELS: SlopcardsTaskLabel[] = [
  { id: 'uni', name: 'Uni', color: 'coral', sortOrder: 0, updatedAt: 1 },
  { id: 'work', name: 'Work', color: 'sky', sortOrder: 1, updatedAt: 1 },
  { id: 'personal', name: 'Personal', color: 'emerald', sortOrder: 2, updatedAt: 1 },
];

export const SLOPCARDS_LABEL_COLOR_HEX: Record<SlopcardsLabelColorKey, string> = {
  coral: '#D97757',
  sky: '#3B82F6',
  emerald: '#2E8B57',
  amber: '#F59E0B',
  violet: '#8B5CF6',
  rose: '#F43F5E',
  teal: '#14B8A6',
  slate: '#64748B',
};

export const SLOPCARDS_TASKS_KEY = 'slopnotes.slopcards.tasks.v1';
export const SLOPCARDS_LABELS_KEY = 'slopnotes.slopcards.labels.v1';
export const SLOPCARDS_TASKS_LAST_SYNC_KEY = 'slopnotes.slopcards.tasks_last_sync.v1';

export function getSlopcardsTasksLastSyncedAt(): number {
  const raw = readNotesSetting(SLOPCARDS_TASKS_LAST_SYNC_KEY);
  const n = raw ? Number(raw) : 0;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function monotonicTaskNow(minUpdatedAt = 0): number {
  return Math.max(Date.now(), getSlopcardsTasksLastSyncedAt() + 1, minUpdatedAt + 1);
}

export function resetSlopcardsTasksSyncCursor(): void {
  writeNotesSetting(SLOPCARDS_TASKS_LAST_SYNC_KEY, null);
}

export function hasPendingLocalSlopcardsTaskChanges(): boolean {
  const lastSyncedAt = getSlopcardsTasksLastSyncedAt();
  if (lastSyncedAt <= 0) return true;
  const tasks = loadAllSlopcardsTasks();
  if (tasks.some((t) => (t.updatedAt ?? 0) > lastSyncedAt)) return true;
  const labels = loadAllSlopcardsLabels();
  if (labels.some((l) => (l.updatedAt ?? 0) > lastSyncedAt)) return true;
  return false;
}

export function loadAllSlopcardsTasks(): SlopcardsTodoTask[] {
  const raw = readNotesSetting(SLOPCARDS_TASKS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SlopcardsTodoTask[]) : [];
  } catch {
    return [];
  }
}

export function saveAllSlopcardsTasks(tasks: SlopcardsTodoTask[]): void {
  writeNotesSetting(SLOPCARDS_TASKS_KEY, JSON.stringify(tasks));
}

export function loadActiveSlopcardsTasks(): SlopcardsTodoTask[] {
  return sortSlopcardsTasks(loadAllSlopcardsTasks().filter((t) => !t.deletedAt));
}

export function loadAllSlopcardsLabels(): SlopcardsTaskLabel[] {
  const raw = readNotesSetting(SLOPCARDS_LABELS_KEY);
  if (!raw) return DEFAULT_SLOPCARDS_LABELS.map((l) => ({ ...l }));
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? (parsed as SlopcardsTaskLabel[])
      : DEFAULT_SLOPCARDS_LABELS.map((l) => ({ ...l }));
  } catch {
    return DEFAULT_SLOPCARDS_LABELS.map((l) => ({ ...l }));
  }
}

export function saveAllSlopcardsLabels(labels: SlopcardsTaskLabel[]): void {
  writeNotesSetting(SLOPCARDS_LABELS_KEY, JSON.stringify(labels));
}

export function loadActiveSlopcardsLabels(): SlopcardsTaskLabel[] {
  return loadAllSlopcardsLabels()
    .filter((l) => !l.deletedAt)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
}

export function sortSlopcardsTasks(tasks: SlopcardsTodoTask[]): SlopcardsTodoTask[] {
  return [...tasks].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    if (!a.done) {
      return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
    }
    return (b.completedAt ?? b.updatedAt) - (a.completedAt ?? a.updatedAt);
  });
}

export function mergeSlopcardsTasks(
  local: SlopcardsTodoTask[],
  remote: SlopcardsTodoTask[],
): SlopcardsTodoTask[] {
  const byId = new Map<string, SlopcardsTodoTask>();
  const idBySource = new Map<string, string>();
  for (const t of [...local, ...remote]) {
    if (!t || typeof t.id !== 'string') continue;
    const matchedId = (t.sourceId && idBySource.get(t.sourceId)) || t.id;
    const existing = byId.get(matchedId);
    if (!existing || (t.updatedAt ?? 0) > (existing.updatedAt ?? 0)) {
      const normalized = matchedId === t.id ? t : { ...t, id: matchedId };
      byId.set(matchedId, normalized);
      if (normalized.sourceId) idBySource.set(normalized.sourceId, matchedId);
    } else if ((t.updatedAt ?? 0) === (existing.updatedAt ?? 0) && t.deletedAt && !existing.deletedAt) {
      byId.set(matchedId, t);
    }
  }
  return Array.from(byId.values());
}

export function mergeSlopcardsLabels(
  local: SlopcardsTaskLabel[],
  remote: SlopcardsTaskLabel[],
): SlopcardsTaskLabel[] {
  const byId = new Map<string, SlopcardsTaskLabel>();
  for (const l of [...local, ...remote]) {
    if (!l || typeof l.id !== 'string') continue;
    const existing = byId.get(l.id);
    if (!existing || (l.updatedAt ?? 0) > (existing.updatedAt ?? 0)) {
      byId.set(l.id, l);
    }
  }
  return Array.from(byId.values());
}

export const SLOPCARDS_LABEL_COLOR_META: Record<
  SlopcardsLabelColorKey,
  { hex: string; dotClass: string; badgeClass: string }
> = {
  coral: {
    hex: '#D97757',
    dotClass: 'bg-[#D97757]',
    badgeClass: 'bg-[#D97757]/15 text-[#D97757]',
  },
  sky: {
    hex: '#3B82F6',
    dotClass: 'bg-sky-500',
    badgeClass: 'bg-sky-500/15 text-sky-400',
  },
  emerald: {
    hex: '#2E8B57',
    dotClass: 'bg-emerald-500',
    badgeClass: 'bg-emerald-500/15 text-emerald-400',
  },
  amber: {
    hex: '#F59E0B',
    dotClass: 'bg-amber-500',
    badgeClass: 'bg-amber-500/15 text-amber-400',
  },
  violet: {
    hex: '#8B5CF6',
    dotClass: 'bg-violet-500',
    badgeClass: 'bg-violet-500/15 text-violet-400',
  },
  rose: {
    hex: '#F43F5E',
    dotClass: 'bg-rose-500',
    badgeClass: 'bg-rose-500/15 text-rose-400',
  },
  teal: {
    hex: '#14B8A6',
    dotClass: 'bg-teal-500',
    badgeClass: 'bg-teal-500/15 text-teal-400',
  },
  slate: {
    hex: '#64748B',
    dotClass: 'bg-slate-400',
    badgeClass: 'bg-slate-500/15 text-slate-400',
  },
};

export function getTodayIsoDate(now = Date.now()): string {
  const d = new Date(now);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + days);
  return getTodayIsoDate(dt.getTime());
}

export function isSlopcardsTaskOverdue(
  task: SlopcardsTodoTask,
  today = getTodayIsoDate(),
): boolean {
  if (task.done || !task.dueDate) return false;
  return task.dueDate < today;
}

export function formatSlopcardsDueLabel(
  dueDate?: string,
  dueTime?: string,
  today = getTodayIsoDate(),
): string | null {
  if (!dueDate) return null;
  const yesterday = addDaysIso(today, -1);
  const tomorrow = addDaysIso(today, 1);
  let label = dueDate;
  if (dueDate === today) label = 'Today';
  else if (dueDate === tomorrow) label = 'Tomorrow';
  else if (dueDate === yesterday) label = 'Yesterday';
  else {
    const [y, m, d] = dueDate.split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    label = dt.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  }
  return dueTime ? `${label} ${dueTime}` : label;
}

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function formatSlopcardsRecurrenceLabel(
  rec?: SlopcardsTaskRecurrence | null,
): string | null {
  if (!rec) return null;
  if (rec.frequency === 'daily') return 'Daily';
  if (rec.frequency === 'weekdays') return 'Weekdays';
  if (rec.frequency === 'monthly') return 'Monthly';
  if (rec.frequency === 'biweekly') return 'Biweekly';
  if (rec.frequency === 'weekly') {
    if (rec.daysOfWeek && rec.daysOfWeek.length === 1) {
      return `Every ${WEEKDAY_SHORT[rec.daysOfWeek[0]] ?? 'Week'}`;
    }
    if (rec.daysOfWeek && rec.daysOfWeek.length > 1) {
      return rec.daysOfWeek.map((d) => WEEKDAY_SHORT[d] ?? '').join(', ');
    }
    return 'Weekly';
  }
  return null;
}

export function computeNextRecurrenceDate(
  fromDate: string,
  rec: SlopcardsTaskRecurrence,
): string {
  const base = fromDate || getTodayIsoDate();
  if (rec.frequency === 'daily') return addDaysIso(base, rec.interval ?? 1);
  if (rec.frequency === 'weekdays') {
    let next = addDaysIso(base, 1);
    for (let i = 0; i < 7; i++) {
      const [y, m, d] = next.split('-').map(Number);
      const day = new Date(y, (m || 1) - 1, d || 1).getDay();
      if (day >= 1 && day <= 5) return next;
      next = addDaysIso(next, 1);
    }
    return next;
  }
  if (rec.frequency === 'biweekly') return addDaysIso(base, 14);
  if (rec.frequency === 'monthly') {
    const [y, m, d] = base.split('-').map(Number);
    const dt = new Date(y, m || 1, d || 1);
    return getTodayIsoDate(dt.getTime());
  }
  if (rec.frequency === 'weekly') {
    if (rec.daysOfWeek && rec.daysOfWeek.length > 0) {
      const wanted = new Set(rec.daysOfWeek);
      for (let i = 1; i <= 7; i++) {
        const cand = addDaysIso(base, i);
        const [y, m, d] = cand.split('-').map(Number);
        if (wanted.has(new Date(y, (m || 1) - 1, d || 1).getDay())) return cand;
      }
    }
    return addDaysIso(base, 7 * (rec.interval ?? 1));
  }
  return addDaysIso(base, 1);
}

const WEEKDAY_MAP: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

export function parseQuickSlopcardsTaskInput(
  raw: string,
  today: string,
  labels: SlopcardsTaskLabel[],
): {
  title: string;
  dueDate?: string;
  dueTime?: string;
  recurrence?: SlopcardsTaskRecurrence | null;
  priority: SlopcardsTaskPriority;
  space?: string;
} {
  let text = raw.trim();
  let dueDate: string | undefined;
  let recurrence: SlopcardsTaskRecurrence | null | undefined;
  let priority: SlopcardsTaskPriority = 'medium';
  let space: string | undefined;

  // Priority tokens (!urgent, !high, !low)
  text = text.replace(/\B!(urgent|high|medium|low)\b/gi, (_, p: string) => {
    priority = p.toLowerCase() as SlopcardsTaskPriority;
    return '';
  });

  // Label tokens (#uni, #work, etc.)
  text = text.replace(/\B#([a-z0-9_-]+)\b/gi, (full, tag: string) => {
    const match = labels.find(
      (l) => l.name.toLowerCase() === tag.toLowerCase() || l.id.toLowerCase() === tag.toLowerCase(),
    );
    if (match) {
      space = match.id;
      return '';
    }
    return full;
  });

  // Recurrence: "every <weekday>" / "daily" / "weekdays"
  const everyDayMatch = text.match(
    /\bevery\s+(sun(?:day)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?)\b/i,
  );
  if (everyDayMatch) {
    const dow = WEEKDAY_MAP[everyDayMatch[1].toLowerCase()];
    if (dow !== undefined) {
      recurrence = { frequency: 'weekly', daysOfWeek: [dow] };
      text = text.replace(everyDayMatch[0], '');
      const [y, m, d] = today.split('-').map(Number);
      const todayDow = new Date(y, (m || 1) - 1, d || 1).getDay();
      const delta = (dow - todayDow + 7) % 7;
      dueDate = addDaysIso(today, delta);
    }
  } else if (/\bdaily\b/i.test(text)) {
    recurrence = { frequency: 'daily' };
    text = text.replace(/\bdaily\b/i, '');
    dueDate = today;
  } else if (/\bweekdays\b/i.test(text)) {
    recurrence = { frequency: 'weekdays' };
    text = text.replace(/\bweekdays\b/i, '');
  }

  if (/\btomorrow\b/i.test(text)) {
    dueDate = addDaysIso(today, 1);
    text = text.replace(/\btomorrow\b/i, '');
  } else if (/\btoday\b/i.test(text)) {
    dueDate = today;
    text = text.replace(/\btoday\b/i, '');
  }

  return {
    title: text.replace(/\s+/g, ' ').trim() || raw.trim(),
    dueDate,
    recurrence,
    priority,
    space,
  };
}

export function createLocalSlopcardsTask(input: {
  title: string;
  details?: string;
  space?: string;
  priority?: SlopcardsTaskPriority;
  dueDate?: string;
  dueTime?: string;
  recurrence?: SlopcardsTaskRecurrence | null;
  subtasks?: string[];
}): { task: SlopcardsTodoTask; allTasks: SlopcardsTodoTask[] } {
  const existing = loadAllSlopcardsTasks();
  const maxExisting = existing.reduce((m, t) => Math.max(m, t.updatedAt ?? 0), 0);
  const now = monotonicTaskNow(maxExisting);
  const minSort = existing.reduce((m, t) => Math.min(m, t.sortOrder ?? 0), 0);
  const task: SlopcardsTodoTask = {
    id: `tsk_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title: input.title.trim() || 'Untitled to-do',
    details: input.details?.trim() || undefined,
    space: input.space ?? '',
    done: false,
    dueDate: input.dueDate?.trim() || undefined,
    dueTime: input.dueTime?.trim() || undefined,
    recurrence: input.recurrence ?? null,
    priority: input.priority ?? 'medium',
    effort: 'quick',
    estimatedMinutes: 15,
    subtasks: (input.subtasks ?? [])
      .map((st) => st.trim())
      .filter(Boolean)
      .map((st, idx) => ({
        id: `sub_${now.toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        title: st,
        done: false,
      })),
    linkedDeckId: null,
    source: 'manual',
    sourceId: null,
    sortOrder: minSort - 1,
    focusedMinutes: 0,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  const allTasks = [task, ...existing];
  saveAllSlopcardsTasks(allTasks);
  return { task, allTasks };
}

export function updateLocalSlopcardsTask(
  id: string,
  patch: Partial<SlopcardsTodoTask>,
): SlopcardsTodoTask[] {
  const all = loadAllSlopcardsTasks();
  const target = all.find((t) => t.id === id);
  const now = monotonicTaskNow(target?.updatedAt ?? 0);
  const next = all.map((t) => (t.id === id ? { ...t, ...patch, updatedAt: now } : t));
  saveAllSlopcardsTasks(next);
  return next;
}

export function toggleLocalSlopcardsTask(id: string): SlopcardsTodoTask[] {
  const all = loadAllSlopcardsTasks();
  const target = all.find((t) => t.id === id);
  const now = monotonicTaskNow(target?.updatedAt ?? 0);
  const today = getTodayIsoDate(now);
  const next = all.map((t) => {
    if (t.id !== id) return t;
    if (!t.done && t.recurrence) {
      return {
        ...t,
        dueDate: computeNextRecurrenceDate(t.dueDate ?? today, t.recurrence),
        subtasks: t.subtasks.map((s) => ({ ...s, done: false })),
        updatedAt: now,
      };
    }
    const nextDone = !t.done;
    return {
      ...t,
      done: nextDone,
      completedAt: nextDone ? now : undefined,
      completedDay: nextDone ? today : undefined,
      updatedAt: now,
    };
  });
  saveAllSlopcardsTasks(next);
  return next;
}

export function softDeleteLocalSlopcardsTask(id: string): SlopcardsTodoTask[] {
  const all = loadAllSlopcardsTasks();
  const target = all.find((t) => t.id === id);
  const now = monotonicTaskNow(target?.updatedAt ?? 0);
  const next = all.map((t) => (t.id === id ? { ...t, deletedAt: now, updatedAt: now } : t));
  saveAllSlopcardsTasks(next);
  return next;
}

export function clearCompletedLocalSlopcardsTasks(spaceFilter?: string): SlopcardsTodoTask[] {
  const all = loadAllSlopcardsTasks();
  const maxExisting = all.reduce((m, t) => Math.max(m, t.updatedAt ?? 0), 0);
  const now = monotonicTaskNow(maxExisting);
  const next = all.map((t) => {
    if (!t.done || t.deletedAt) return t;
    if (spaceFilter !== undefined && t.space !== spaceFilter) return t;
    return { ...t, deletedAt: now, updatedAt: now };
  });
  saveAllSlopcardsTasks(next);
  return next;
}

export function addLocalSlopcardsSubtask(taskId: string, title: string): SlopcardsTodoTask[] {
  const clean = title.trim();
  if (!clean) return loadAllSlopcardsTasks();
  const all = loadAllSlopcardsTasks();
  const target = all.find((t) => t.id === taskId);
  const now = monotonicTaskNow(target?.updatedAt ?? 0);
  const next = all.map((t) =>
    t.id === taskId
      ? {
          ...t,
          subtasks: [
            ...(t.subtasks ?? []),
            {
              id: `sub_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
              title: clean,
              done: false,
            },
          ],
          updatedAt: now,
        }
      : t,
  );
  saveAllSlopcardsTasks(next);
  return next;
}

export function toggleLocalSlopcardsSubtask(
  taskId: string,
  subtaskId: string,
): SlopcardsTodoTask[] {
  const all = loadAllSlopcardsTasks();
  const target = all.find((t) => t.id === taskId);
  const now = monotonicTaskNow(target?.updatedAt ?? 0);
  const next = all.map((t) =>
    t.id === taskId
      ? {
          ...t,
          subtasks: (t.subtasks ?? []).map((s) =>
            s.id === subtaskId ? { ...s, done: !s.done } : s,
          ),
          updatedAt: now,
        }
      : t,
  );
  saveAllSlopcardsTasks(next);
  return next;
}

export function updateLocalSlopcardsSubtask(
  taskId: string,
  subtaskId: string,
  title: string,
): SlopcardsTodoTask[] {
  const clean = title.trim();
  if (!clean) return loadAllSlopcardsTasks();
  const all = loadAllSlopcardsTasks();
  const target = all.find((t) => t.id === taskId);
  const now = monotonicTaskNow(target?.updatedAt ?? 0);
  const next = all.map((t) =>
    t.id === taskId
      ? {
          ...t,
          subtasks: (t.subtasks ?? []).map((s) =>
            s.id === subtaskId ? { ...s, title: clean } : s,
          ),
          updatedAt: now,
        }
      : t,
  );
  saveAllSlopcardsTasks(next);
  return next;
}

export function deleteLocalSlopcardsSubtask(
  taskId: string,
  subtaskId: string,
): SlopcardsTodoTask[] {
  const all = loadAllSlopcardsTasks();
  const target = all.find((t) => t.id === taskId);
  const now = monotonicTaskNow(target?.updatedAt ?? 0);
  const next = all.map((t) =>
    t.id === taskId
      ? {
          ...t,
          subtasks: (t.subtasks ?? []).filter((s) => s.id !== subtaskId),
          updatedAt: now,
        }
      : t,
  );
  saveAllSlopcardsTasks(next);
  return next;
}

export interface SlopcardsTaskTemplate {
  id: 'exam-prep' | 'assignment' | 'lecture-review';
  name: string;
  description: string;
  defaultTitle: string;
  priority: SlopcardsTaskPriority;
  subtasks: string[];
}

export const SLOPCARDS_TASK_TEMPLATES: SlopcardsTaskTemplate[] = [
  {
    id: 'exam-prep',
    name: 'Exam Prep',
    description: 'Structured sprint with past papers and weak-topic review.',
    defaultTitle: 'Practice past paper questions',
    priority: 'high',
    subtasks: [
      'Complete Section A under timed conditions',
      'Complete Section B & check workings',
      'Review mark scheme & weak topics',
    ],
  },
  {
    id: 'assignment',
    name: 'Assignment',
    description: 'Draft, verify rubric criteria, and submit cleanly.',
    defaultTitle: 'Finalize & submit assignment',
    priority: 'urgent',
    subtasks: [
      'Check rubric requirements',
      'Verify citations & formatting',
      'Export PDF & upload',
    ],
  },
  {
    id: 'lecture-review',
    name: 'Lecture Review',
    description: 'Turn lecture annotations into active recall flashcards.',
    defaultTitle: 'Review lecture notes & make flashcards',
    priority: 'medium',
    subtasks: [
      'Re-read annotated slides',
      'Summarize key formulas & definitions',
      'Create active recall cards in SlopCards',
    ],
  },
];

export function reorderLocalSlopcardsTasks(orderedIds: string[]): SlopcardsTodoTask[] {
  const existing = loadAllSlopcardsTasks();
  const maxExisting = existing.reduce((m, t) => Math.max(m, t.updatedAt ?? 0), 0);
  const now = monotonicTaskNow(maxExisting);
  const orderMap = new Map<string, number>();
  orderedIds.forEach((id, idx) => orderMap.set(id, idx));
  const next = existing.map((t) => {
    const newOrder = orderMap.get(t.id);
    if (newOrder === undefined || newOrder === t.sortOrder) return t;
    return { ...t, sortOrder: newOrder, updatedAt: now };
  });
  saveAllSlopcardsTasks(next);
  return next;
}

export function restoreLocalSlopcardsTasksSnapshot(
  snapshot: SlopcardsTodoTask[],
): SlopcardsTodoTask[] {
  const now = Date.now();
  const snapById = new Map(snapshot.map((t) => [t.id, t]));
  const current = loadAllSlopcardsTasks();
  const seen = new Set<string>();
  const merged: SlopcardsTodoTask[] = [];
  for (const s of snapshot) {
    seen.add(s.id);
    merged.push({ ...s, updatedAt: now });
  }
  for (const c of current) {
    if (seen.has(c.id)) continue;
    merged.push(snapById.has(c.id) ? c : { ...c, deletedAt: c.deletedAt ?? now, updatedAt: now });
  }
  saveAllSlopcardsTasks(merged);
  return merged;
}

export function insertPrebuiltLocalSlopcardsTask(task: SlopcardsTodoTask): SlopcardsTodoTask[] {
  const existing = loadAllSlopcardsTasks();
  const minSort = existing.reduce((m, t) => Math.min(m, t.sortOrder ?? 0), 0);
  const next = [{ ...task, sortOrder: minSort - 1 }, ...existing];
  saveAllSlopcardsTasks(next);
  return next;
}

export function addLocalSlopcardsLabel(
  name: string,
  color: SlopcardsLabelColorKey = 'coral',
): SlopcardsTaskLabel[] {
  const clean = name.trim();
  if (!clean) return loadAllSlopcardsLabels();
  const all = loadAllSlopcardsLabels();
  const maxExisting = all.reduce((m, l) => Math.max(m, l.updatedAt ?? 0), 0);
  const now = monotonicTaskNow(maxExisting);
  const maxOrder = all.reduce((m, l) => Math.max(m, l.sortOrder ?? 0), 0);
  const label: SlopcardsTaskLabel = {
    id: `lbl_${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    name: clean,
    color,
    sortOrder: maxOrder + 1,
    updatedAt: now,
  };
  const next = [...all, label];
  saveAllSlopcardsLabels(next);
  return next;
}

export function updateLocalSlopcardsLabel(
  id: string,
  patch: Partial<SlopcardsTaskLabel>,
): SlopcardsTaskLabel[] {
  const all = loadAllSlopcardsLabels();
  const target = all.find((l) => l.id === id);
  const now = monotonicTaskNow(target?.updatedAt ?? 0);
  const next = all.map((l) => (l.id === id ? { ...l, ...patch, updatedAt: now } : l));
  saveAllSlopcardsLabels(next);
  return next;
}

export function deleteLocalSlopcardsLabel(id: string): {
  labels: SlopcardsTaskLabel[];
  tasks: SlopcardsTodoTask[];
} {
  const allLabels = loadAllSlopcardsLabels();
  const target = allLabels.find((l) => l.id === id);
  const now = monotonicTaskNow(target?.updatedAt ?? 0);
  const nextLabels = allLabels.map((l) =>
    l.id === id ? { ...l, deletedAt: now, updatedAt: now } : l,
  );
  saveAllSlopcardsLabels(nextLabels);
  const nextTasks = loadAllSlopcardsTasks().map((t) =>
    t.space === id ? { ...t, space: '', updatedAt: now } : t,
  );
  saveAllSlopcardsTasks(nextTasks);
  return { labels: nextLabels, tasks: nextTasks };
}

let slopcardsTasksSyncInFlight: Promise<{
  ok: boolean;
  status: SlopcardsTasksSyncStatus;
  tasks: SlopcardsTodoTask[];
  labels: SlopcardsTaskLabel[];
  error?: string;
}> | null = null;

export async function syncSlopcardsTasksWithCloud(
  authToken: string | null,
  fetchFn: typeof fetch = (...args) => globalThis.fetch(...args),
): Promise<{
  ok: boolean;
  status: SlopcardsTasksSyncStatus;
  tasks: SlopcardsTodoTask[];
  labels: SlopcardsTaskLabel[];
  error?: string;
}> {
  const localTasks = loadAllSlopcardsTasks();
  const localLabels = loadAllSlopcardsLabels();
  if (!authToken) {
    return {
      ok: false,
      status: 'unauthenticated',
      tasks: sortSlopcardsTasks(localTasks.filter((t) => !t.deletedAt)),
      labels: localLabels.filter((l) => !l.deletedAt),
      error: 'Sign in with Google or Setup Token to sync SlopCards to-dos.',
    };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      status: 'offline',
      tasks: sortSlopcardsTasks(localTasks.filter((t) => !t.deletedAt)),
      labels: localLabels.filter((l) => !l.deletedAt),
      error: 'Offline',
    };
  }

  if (slopcardsTasksSyncInFlight) {
    return slopcardsTasksSyncInFlight;
  }

  slopcardsTasksSyncInFlight = (async () => {
    try {
    const lastSyncedAt = getSlopcardsTasksLastSyncedAt();
    const outgoingTasks =
      lastSyncedAt > 0
        ? localTasks.filter((t) => (t.updatedAt ?? 0) > lastSyncedAt)
        : localTasks;
    const outgoingLabels =
      lastSyncedAt > 0
        ? localLabels.filter((l) => (l.updatedAt ?? 0) > lastSyncedAt)
        : localLabels;
    const bodyStr = JSON.stringify({
      tasks: outgoingTasks,
      shifts: [],
      labels: outgoingLabels,
      ...(lastSyncedAt > 0 ? { lastSyncedAt } : {}),
    });
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    };

    let res = await fetchFn(getNotesApiEndpoint('/api/tasks/sync'), {
      method: 'POST',
      headers,
      body: bodyStr,
    });
    if (res.status === 404) {
      res = await fetchFn(getSlopcardsApiEndpoint('/api/tasks/sync'), {
        method: 'POST',
        headers,
        body: bodyStr,
      });
    }

    if (res.status === 401) {
      return {
        ok: false,
        status: 'unauthenticated',
        tasks: sortSlopcardsTasks(localTasks.filter((t) => !t.deletedAt)),
        labels: localLabels.filter((l) => !l.deletedAt),
        error: 'Session expired. Reconnect in Settings to sync SlopCards to-dos.',
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        status: 'error',
        tasks: sortSlopcardsTasks(localTasks.filter((t) => !t.deletedAt)),
        labels: localLabels.filter((l) => !l.deletedAt),
        error: `Tasks sync failed (HTTP ${res.status})`,
      };
    }

    const data = (await res.json()) as {
      unchanged?: boolean;
      tasks?: SlopcardsTodoTask[];
      labels?: SlopcardsTaskLabel[];
      syncedAt?: number;
    };

    if (typeof data.syncedAt === 'number' && Number.isFinite(data.syncedAt) && data.syncedAt > 0) {
      writeNotesSetting(SLOPCARDS_TASKS_LAST_SYNC_KEY, String(data.syncedAt));
    } else if (lastSyncedAt === 0) {
      writeNotesSetting(SLOPCARDS_TASKS_LAST_SYNC_KEY, String(Date.now()));
    }

    if (data.unchanged) {
      const currentTasks = loadAllSlopcardsTasks();
      const currentLabels = loadAllSlopcardsLabels();
      return {
        ok: true,
        status: 'synced',
        tasks: sortSlopcardsTasks(currentTasks.filter((t) => !t.deletedAt)),
        labels: currentLabels
          .filter((l) => !l.deletedAt)
          .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
      };
    }

    const mergedTasks = Array.isArray(data.tasks)
      ? mergeSlopcardsTasks(loadAllSlopcardsTasks(), data.tasks)
      : loadAllSlopcardsTasks();
    saveAllSlopcardsTasks(mergedTasks);

    const mergedLabels = Array.isArray(data.labels)
      ? mergeSlopcardsLabels(loadAllSlopcardsLabels(), data.labels)
      : loadAllSlopcardsLabels();
    saveAllSlopcardsLabels(mergedLabels);

    return {
      ok: true,
      status: 'synced',
      tasks: sortSlopcardsTasks(mergedTasks.filter((t) => !t.deletedAt)),
      labels: mergedLabels
        .filter((l) => !l.deletedAt)
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    };
  } catch (err) {
    return {
      ok: false,
      status: 'error',
      tasks: sortSlopcardsTasks(localTasks.filter((t) => !t.deletedAt)),
      labels: localLabels.filter((l) => !l.deletedAt),
      error: err instanceof Error ? err.message : 'Network error',
    };
  } finally {
    slopcardsTasksSyncInFlight = null;
  }
  })();

  return slopcardsTasksSyncInFlight;
}
