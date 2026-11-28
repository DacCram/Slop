import { beforeEach, describe, expect, it } from 'vitest';
import { setRepository } from '../repo';
import { createMemoryRepository } from '../repo/memoryRepository';
import { parseQuickTaskInput } from './quickParse';
import { computeNextDueDate, getShiftsForDate, isTaskOverdue } from './recurrence';
import { calculateTaskStreak } from './streaks';
import { pickBestTaskNow } from './advisor';
import { createTaskFromTemplate } from './templates';
import { buildWeeklyReview, toWeeklyReviewMarkdown } from './weeklyReview';
import {
  addLabel,
  addSubtask,
  addTask,
  deleteLabel,
  loadLabels,
  loadTasks,
  restoreTaskSnapshot,
  rolloverRecurringTasks,
  toggleSubtask,
  toggleTaskDone,
  updateLabel,
  updateSubtask,
} from './taskStore';
import type { TodoTask, WorkShift } from './types';

describe('Tasks Domain Logic & Offline-First Store', () => {
  beforeEach(() => {
    const repo = createMemoryRepository();
    setRepository(repo);
  });

  it('parses natural-language quick-add tokens including every thursday', () => {
    const parsed = parseQuickTaskInput(
      'Submit AC116 lab @uni !high #deep tomorrow 5pm',
      '2026-11-24',
    );
    expect(parsed.title).toBe('Submit AC116 lab');
    expect(parsed.space).toBe('uni');
    expect(parsed.priority).toBe('high');
    expect(parsed.effort).toBe('deep');
    expect(parsed.dueDate).toBe('2026-11-25');
    expect(parsed.dueTime).toBe('17:00');

    const thu = parseQuickTaskInput('Take out bins every thursday', '2026-11-24');
    expect(thu.title).toBe('Take out bins');
    expect(thu.recurrence).toEqual({ frequency: 'weekly', daysOfWeek: [4] });
    expect(thu.dueDate).toBe('2026-11-26');
  });

  it('computes next due dates for recurring tasks', () => {
    expect(computeNextDueDate('2026-11-24', { frequency: 'daily' }, '2026-11-24')).toBe('2026-11-25');
    expect(computeNextDueDate('2026-11-24', { frequency: 'weekly' }, '2026-11-24')).toBe('2026-12-01');
    expect(computeNextDueDate('2026-11-27', { frequency: 'weekdays' }, '2026-11-27')).toBe('2026-11-30');
  });

  it('detects overdue tasks by date and time', () => {
    const now = new Date(2026, 10, 24, 15, 0, 0);
    const pastTask: TodoTask = {
      id: 't1',
      title: 'Past',
      space: 'uni',
      done: false,
      dueDate: '2026-11-23',
      priority: 'medium',
      effort: 'quick',
      subtasks: [],
      source: 'manual',
      sortOrder: 0,
      createdAt: 1,
      updatedAt: 1,
    };
    const sameDayPastTime: TodoTask = {
      ...pastTask,
      id: 't2',
      dueDate: '2026-11-24',
      dueTime: '14:00',
    };
    const sameDayFutureTime: TodoTask = {
      ...pastTask,
      id: 't3',
      dueDate: '2026-11-24',
      dueTime: '18:00',
    };

    expect(isTaskOverdue(pastTask, now)).toBe(true);
    expect(isTaskOverdue(sameDayPastTime, now)).toBe(true);
    expect(isTaskOverdue(sameDayFutureTime, now)).toBe(false);
  });

  it('calculates task streaks for days with all due tasks done', () => {
    const tasks: TodoTask[] = [
      {
        id: '1',
        title: 'Yesterday 1',
        space: 'uni',
        done: true,
        dueDate: '2026-11-23',
        completedDay: '2026-11-23',
        priority: 'medium',
        effort: 'quick',
        subtasks: [],
        source: 'manual',
        sortOrder: 0,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: '2',
        title: 'Day before',
        space: 'work',
        done: true,
        dueDate: '2026-11-22',
        completedDay: '2026-11-22',
        priority: 'medium',
        effort: 'quick',
        subtasks: [],
        source: 'manual',
        sortOrder: 0,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: '3',
        title: 'Today pending',
        space: 'personal',
        done: false,
        dueDate: '2026-11-24',
        priority: 'medium',
        effort: 'quick',
        subtasks: [],
        source: 'manual',
        sortOrder: 0,
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const res = calculateTaskStreak(tasks, '2026-11-24');
    expect(res.streak).toBe(2);
    expect(res.todayCleared).toBe(false);
    expect(res.todayDueTotal).toBe(1);
    expect(res.weekDays).toHaveLength(7);
  });

  it('picks the best task now considering available time, due date, priority, and Code Ninjas shifts', () => {
    const now = new Date(2026, 10, 24, 15, 30, 0);
    const shifts: WorkShift[] = [
      {
        id: 's1',
        title: 'Code Ninjas',
        daysOfWeek: [2], // Tuesday 2026-11-24
        startTime: '16:00',
        endTime: '19:00',
        updatedAt: 1,
      },
    ];
    expect(getShiftsForDate(shifts, '2026-11-24')).toHaveLength(1);

    const quickUrgent: TodoTask = {
      id: 'q1',
      title: 'Email lab TA',
      space: 'uni',
      done: false,
      dueDate: '2026-11-24',
      priority: 'high',
      effort: 'quick',
      estimatedMinutes: 15,
      subtasks: [],
      source: 'manual',
      sortOrder: 0,
      createdAt: 1,
      updatedAt: 1,
    };
    const deepTask: TodoTask = {
      id: 'd1',
      title: 'Write 2000-word essay',
      space: 'uni',
      done: false,
      dueDate: '2026-11-26',
      priority: 'medium',
      effort: 'deep',
      estimatedMinutes: 90,
      subtasks: [],
      source: 'manual',
      sortOrder: 1,
      createdAt: 1,
      updatedAt: 1,
    };

    const pick = pickBestTaskNow([deepTask, quickUrgent], shifts, 25, now);
    expect(pick?.task.id).toBe('q1');
    expect(pick?.nextShiftNote).toContain('Code Ninjas');
  });

  it('creates template tasks with standard subtasks and builds weekly review markdown', () => {
    const exam = createTaskFromTemplate('exam-prep', { title: 'AC116 Midterm' });
    expect(exam.space).toBe('uni');
    expect(exam.subtasks.length).toBe(5);

    const assignment = createTaskFromTemplate('assignment');
    expect(assignment.subtasks.length).toBe(5);

    const job = createTaskFromTemplate('job-application');
    expect(job.space).toBe('work');
    expect(job.subtasks.length).toBe(5);

    const now = new Date(2026, 10, 24, 12, 0, 0);
    const summary = buildWeeklyReview([exam, job], [], now);
    const md = toWeeklyReviewMarkdown(summary);
    expect(md).toContain('Weekly Roundup');
    expect(md).toContain('Done This Week');
    expect(md).toContain('Overdue & Needs Attention');
  });

  it('supports non-stacking recurring rollover, unlabeled quick notes, and editable labels', () => {
    // 1. Unlabeled quick note defaults: space='', no dueDate, no reminder, effort=undefined
    const note = addTask({ title: 'Quick thought' });
    expect(note.space).toBe('');
    expect(note.dueDate).toBeUndefined();
    expect(note.reminderMinutesBefore).toBeNull();
    expect(note.effort).toBeUndefined();

    // 2. Non-stacking Thursday recurring task
    const thuTask = addTask({
      title: 'Take out bins',
      dueDate: '2026-11-26', // Thursday
      recurrence: { frequency: 'weekly', daysOfWeek: [4] },
    });
    addSubtask(thuTask.id, 'Wheel bin to curb');
    const afterSub = loadTasks().find((x) => x.id === thuTask.id)!;
    expect(afterSub.subtasks).toHaveLength(1);
    updateSubtask(thuTask.id, afterSub.subtasks[0].id, 'Wheel green bin to curb');
    expect(loadTasks().find((x) => x.id === thuTask.id)!.subtasks[0].title).toBe('Wheel green bin to curb');
    toggleSubtask(thuTask.id, afterSub.subtasks[0].id);

    // Ticking done marks single record done without spawning a duplicate
    const res = toggleTaskDone(thuTask.id, true)!;
    expect(res.task.done).toBe(true);
    expect(res.spawnedTask).toBeNull();
    expect(loadTasks().filter((x) => x.title === 'Take out bins')).toHaveLength(1);

    // Next cycle arrives (Friday 2026-11-27): resets in-place for next Thursday (2026-12-03), still 1 record
    const rolled = rolloverRecurringTasks('2026-11-27');
    expect(rolled).toBe(true);
    const afterRoll = loadTasks().find((x) => x.id === thuTask.id)!;
    expect(afterRoll.done).toBe(false);
    expect(afterRoll.dueDate).toBe('2026-12-03');
    expect(afterRoll.subtasks[0].done).toBe(false);
    expect(loadTasks().filter((x) => x.title === 'Take out bins')).toHaveLength(1);

    // Undo restores exact pre-completion state
    restoreTaskSnapshot(res.previousSnapshot);
    const restored = loadTasks().find((x) => x.id === thuTask.id)!;
    expect(restored.done).toBe(false);

    // 3. Label CRUD & safe reassignment on delete
    const custom = addLabel({ name: 'Gym', color: 'violet' });
    expect(loadLabels().some((l) => l.id === custom.id && l.name === 'Gym')).toBe(true);
    updateLabel(custom.id, { name: 'Fitness', color: 'teal' });
    expect(loadLabels().some((l) => l.id === custom.id && l.name === 'Fitness')).toBe(true);

    const gymTask = addTask({ title: 'Leg day', space: custom.id });
    deleteLabel(custom.id);
    expect(loadLabels().some((l) => l.id === custom.id)).toBe(false);
    expect(loadTasks().find((x) => x.id === gymTask.id)?.space).toBe('');
  });
});
