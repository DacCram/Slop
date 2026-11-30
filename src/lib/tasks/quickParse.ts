import { addDays, srsToday } from '../date';
import { getCurrentOrNextOccurrence } from './recurrence';
import type { TaskEffort, TaskLabel, TaskPriority, TaskRecurrence, TaskSpace } from './types';

export interface ParsedQuickTask {
  title: string;
  space?: TaskSpace;
  priority?: TaskPriority;
  effort?: TaskEffort;
  dueDate?: string;
  dueTime?: string;
  recurrence?: TaskRecurrence;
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

function nextWeekdayDate(targetDay: number, baseDateStr: string): string {
  const [y, m, d] = baseDateStr.split('-').map(Number);
  const base = new Date(y, (m || 1) - 1, d || 1);
  const current = base.getDay();
  let diff = (targetDay - current + 7) % 7;
  if (diff === 0) diff = 7;
  return addDays(baseDateStr, diff);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Parses natural-language task tokens:
 *   @uni | @work | @personal | @<label>
 *   !urgent | !high | !medium | !med | !low
 *   #quick | #deep
 *   every thursday | daily | weekdays | weekly | every 2 weeks | monthly
 *   today | tomorrow | mon..sun | YYYY-MM-DD
 *   5pm | 14:30 | 9:30am
 */
export function parseQuickTaskInput(
  raw: string,
  baseDateStr: string = srsToday(),
  labels: TaskLabel[] = [],
): ParsedQuickTask {
  let text = raw.trim();
  let space: TaskSpace | undefined;
  let priority: TaskPriority | undefined;
  let effort: TaskEffort | undefined;
  let dueDate: string | undefined;
  let dueTime: string | undefined;
  let recurrence: TaskRecurrence | undefined;

  text = text.replace(/(?:^|\s)@([a-z0-9_-]+)/gi, (match, token: string) => {
    const lower = token.toLowerCase();
    if (lower === 'uni' || lower === 'work' || lower === 'personal') {
      space = lower;
      return ' ';
    }
    const matchedLabel = labels.find(
      (l) =>
        !l.deletedAt &&
        (l.id.toLowerCase() === lower || l.name.toLowerCase().replace(/\s+/g, '') === lower),
    );
    if (matchedLabel) {
      space = matchedLabel.id;
      return ' ';
    }
    return match;
  });

  text = text.replace(/(?:^|\s)!(urgent|high|medium|med|low)\b/gi, (_, p: string) => {
    const norm = p.toLowerCase();
    priority = norm === 'med' ? 'medium' : (norm as TaskPriority);
    return ' ';
  });

  text = text.replace(/(?:^|\s)#(quick|deep)\b/gi, (_, e: string) => {
    effort = e.toLowerCase() as TaskEffort;
    return ' ';
  });

  // Recurrence phrases (e.g., "every thursday", "every thu", "every day", "daily", "weekdays", "weekly")
  text = text.replace(
    /(?:^|\s)every\s+(sun|sunday|mon|monday|tue|tuesday|wed|wednesday|thu|thursday|fri|friday|sat|saturday)\b/gi,
    (match, day: string) => {
      const idx = WEEKDAY_MAP[day.toLowerCase()];
      if (idx !== undefined) {
        recurrence = { frequency: 'weekly', daysOfWeek: [idx] };
        return ' ';
      }
      return match;
    },
  );

  if (!recurrence) {
    text = text.replace(/(?:^|\s)(every\s+2\s+weeks|biweekly)\b/gi, () => {
      recurrence = { frequency: 'biweekly' };
      return ' ';
    });
  }
  if (!recurrence) {
    text = text.replace(/(?:^|\s)(every\s+weekdays?|weekdays)\b/gi, () => {
      recurrence = { frequency: 'weekdays' };
      return ' ';
    });
  }
  if (!recurrence) {
    text = text.replace(/(?:^|\s)(every\s+day|daily)\b/gi, () => {
      recurrence = { frequency: 'daily' };
      return ' ';
    });
  }
  if (!recurrence) {
    text = text.replace(/(?:^|\s)(every\s+week|weekly)\b/gi, () => {
      recurrence = { frequency: 'weekly' };
      return ' ';
    });
  }
  if (!recurrence) {
    text = text.replace(/(?:^|\s)(every\s+month|monthly)\b/gi, () => {
      recurrence = { frequency: 'monthly' };
      return ' ';
    });
  }

  text = text.replace(/(?:^|\s)(\d{4}-\d{2}-\d{2})\b/, (_, iso: string) => {
    dueDate = iso;
    return ' ';
  });

  // Relative offsets: "in 3 days", "in 2 weeks", "next week" (7 days out), "tonight"
  text = text.replace(/(?:^|\s)in\s+(\d{1,3})\s+(days?|weeks?)\b/gi, (match, nStr: string, unit: string) => {
    if (dueDate) return match;
    const n = Number(nStr);
    dueDate = addDays(baseDateStr, unit.toLowerCase().startsWith('week') ? n * 7 : n);
    return ' ';
  });
  text = text.replace(/(?:^|\s)next\s+week\b/gi, (match) => {
    if (dueDate) return match;
    dueDate = addDays(baseDateStr, 7);
    return ' ';
  });
  text = text.replace(/(?:^|\s)tonight\b/gi, (match) => {
    if (dueDate) return match;
    dueDate = baseDateStr;
    if (!dueTime) dueTime = '20:00';
    return ' ';
  });

  text = text.replace(/(?:^|\s)(today|tomorrow|tmrw|tmr)\b/gi, (match, kw: string) => {
    if (dueDate) return match;
    dueDate = kw.toLowerCase() === 'today' ? baseDateStr : addDays(baseDateStr, 1);
    return ' ';
  });

  text = text.replace(
    /(?:^|\s)(mon|monday|tue|tuesday|wed|wednesday|thu|thursday|fri|friday|sat|saturday|sun|sunday)\b/gi,
    (match, day: string) => {
      if (dueDate) return match;
      const idx = WEEKDAY_MAP[day.toLowerCase()];
      if (idx !== undefined) {
        dueDate = nextWeekdayDate(idx, baseDateStr);
        return ' ';
      }
      return match;
    },
  );

  // 12-hour time like 5pm, 9:30am
  text = text.replace(/(?:^|\s)(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/gi, (_, hStr: string, mStr: string | undefined, mer: string) => {
    let h = Number(hStr);
    const m = mStr ? Number(mStr) : 0;
    if (h >= 1 && h <= 12 && m >= 0 && m <= 59) {
      const lower = mer.toLowerCase();
      if (lower === 'pm' && h !== 12) h += 12;
      if (lower === 'am' && h === 12) h = 0;
      dueTime = `${pad2(h)}:${pad2(m)}`;
      return ' ';
    }
    return _;
  });

  // 24-hour time like 14:30
  if (!dueTime) {
    text = text.replace(/(?:^|\s)([01]?\d|2[0-3]):([0-5]\d)\b/, (_, hStr: string, mStr: string) => {
      dueTime = `${pad2(Number(hStr))}:${mStr}`;
      return ' ';
    });
  }

  if (recurrence && !dueDate) {
    dueDate = getCurrentOrNextOccurrence(recurrence, baseDateStr);
  }

  // If a time was specified without a date, default to today
  if (dueTime && !dueDate) {
    dueDate = baseDateStr;
  }

  let title = text.replace(/\s+/g, ' ').trim();
  // Drop connector words left dangling once a date/time was lifted out ("Essay due", "Pay rent by").
  if (dueDate || dueTime) {
    title = title.replace(/\s+(due|by|on|at|before)$/i, '').trim();
  }
  return { title, space, priority, effort, dueDate, dueTime, recurrence };
}
