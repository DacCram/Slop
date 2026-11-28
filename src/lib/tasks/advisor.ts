import { addDays, toDateStr } from '../date';
import { formatDueLabel, getShiftsForDate, isTaskOverdue } from './recurrence';
import {
  getDefaultEstimatedMinutes,
  PRIORITY_ORDER,
  type TodoTask,
  type WorkShift,
} from './types';

export interface TaskPickRecommendation {
  task: TodoTask;
  estimatedMinutes: number;
  reasons: string[];
  nextShiftNote?: string;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/**
 * Picks a single best task based on available time, due date/time, priority,
 * effort fit, and upcoming Code Ninjas work shifts.
 */
export function pickBestTaskNow(
  tasks: TodoTask[],
  shifts: WorkShift[],
  availableMinutes: number,
  now: Date = new Date(),
  excludeIds: string[] = [],
): TaskPickRecommendation | null {
  const todayStr = toDateStr(now);
  const tomorrowStr = addDays(todayStr, 1);
  const twoDaysStr = addDays(todayStr, 2);
  const excludeSet = new Set(excludeIds);

  const candidates = tasks.filter(
    (t) => !t.deletedAt && !t.done && !excludeSet.has(t.id),
  );
  if (candidates.length === 0) return null;

  // Check if a Code Ninjas shift starts soon today
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const todayShifts = getShiftsForDate(shifts, todayStr);
  let effectiveWindow = availableMinutes;
  let nextShiftNote: string | undefined;

  for (const shift of todayShifts) {
    const startMin = toMinutes(shift.startTime);
    const endMin = toMinutes(shift.endTime);
    if (nowMinutes >= startMin && nowMinutes < endMin) {
      nextShiftNote = `${shift.title} shift active until ${shift.endTime}`;
      break;
    }
    if (startMin > nowMinutes) {
      const minsUntil = startMin - nowMinutes;
      if (minsUntil < effectiveWindow) {
        effectiveWindow = Math.max(10, minsUntil);
      }
      if (minsUntil <= 120) {
        nextShiftNote = `${shift.title} shift starts at ${shift.startTime} (${minsUntil}m away)`;
      }
      break;
    }
  }

  let best: { task: TodoTask; score: number; est: number; reasons: string[] } | null = null;

  for (const task of candidates) {
    const est = task.estimatedMinutes ?? getDefaultEstimatedMinutes(task.effort);
    let score = 0;
    const reasons: string[] = [];

    if (isTaskOverdue(task, now)) {
      score += 55;
      reasons.push(`Overdue (${formatDueLabel(task.dueDate, task.dueTime, todayStr)})`);
    } else if (task.dueDate === todayStr) {
      score += 38;
      reasons.push(task.dueTime ? `Due today at ${task.dueTime}` : 'Due today');
    } else if (task.dueDate === tomorrowStr) {
      score += 24;
      reasons.push('Due tomorrow');
    } else if (task.dueDate && task.dueDate <= twoDaysStr) {
      score += 14;
      reasons.push(`Due ${formatDueLabel(task.dueDate, task.dueTime, todayStr)}`);
    } else if (!task.dueDate) {
      score += 2;
    }

    const prioWeight = PRIORITY_ORDER[task.priority] * 7;
    score += prioWeight;
    if (task.priority === 'urgent' || task.priority === 'high') {
      reasons.push(`${task.priority === 'urgent' ? 'Urgent' : 'High'} priority`);
    }

    if (est <= effectiveWindow) {
      score += 22;
      reasons.push(`Fits your ${availableMinutes}m window (~${est}m needed)`);
    } else {
      const overRatio = (est - effectiveWindow) / Math.max(10, effectiveWindow);
      score -= Math.min(35, Math.round(overRatio * 24));
      reasons.push(`Needs ~${est}m (tighter than ${effectiveWindow}m)`);
    }

    if (effectiveWindow <= 25 && task.effort === 'quick') {
      score += 12;
      reasons.push('Quick win');
    } else if (effectiveWindow >= 45 && task.effort === 'deep') {
      score += 8;
      reasons.push('Good fit for deep focus');
    }

    if (task.subtasks.length > 0) {
      const doneSub = task.subtasks.filter((s) => s.done).length;
      if (doneSub > 0 && doneSub < task.subtasks.length) {
        score += 6;
        reasons.push(`${doneSub}/${task.subtasks.length} subtasks done`);
      }
    }

    if (!best || score > best.score) {
      best = { task, score, est, reasons };
    }
  }

  if (!best) return null;
  return {
    task: best.task,
    estimatedMinutes: best.est,
    reasons: best.reasons,
    nextShiftNote,
  };
}
