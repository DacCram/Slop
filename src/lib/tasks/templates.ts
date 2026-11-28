import { uid } from '../util';
import type { TaskEffort, TaskPriority, TaskSpace, TodoTask } from './types';

export type TaskTemplateId = 'exam-prep' | 'assignment' | 'job-application';

export interface TaskTemplateDefinition {
  id: TaskTemplateId;
  name: string;
  description: string;
  defaultTitle: string;
  space: TaskSpace;
  effort: TaskEffort;
  priority: TaskPriority;
  estimatedMinutes: number;
  subtasks: string[];
}

export const TASK_TEMPLATES: TaskTemplateDefinition[] = [
  {
    id: 'exam-prep',
    name: 'Exam Prep',
    description: 'Structured 5-step exam revision workflow with active recall.',
    defaultTitle: 'Exam Prep',
    space: 'uni',
    effort: 'deep',
    priority: 'high',
    estimatedMinutes: 60,
    subtasks: [
      'Review lecture notes & syllabus scope',
      'Summarize weak concepts & formulas',
      'Complete timed practice exam questions',
      'Run spaced-repetition deck review',
      'Final rapid concept check',
    ],
  },
  {
    id: 'assignment',
    name: 'Assignment',
    description: 'From rubric breakdown to final proofread and submission.',
    defaultTitle: 'Coursework Assignment',
    space: 'uni',
    effort: 'deep',
    priority: 'high',
    estimatedMinutes: 60,
    subtasks: [
      'Read rubric & marking requirements',
      'Gather research, readings & references',
      'Write first draft / solve core problems',
      'Edit structure & verify against rubric',
      'Final proofread & submit',
    ],
  },
  {
    id: 'job-application',
    name: 'Job Application',
    description: 'Targeted application checklist from research to follow-up.',
    defaultTitle: 'Job Application',
    space: 'work',
    effort: 'deep',
    priority: 'medium',
    estimatedMinutes: 45,
    subtasks: [
      'Research role, team & company',
      'Tailor CV / resume to key requirements',
      'Draft cover letter / application responses',
      'Review portfolio & reference links',
      'Submit application & log follow-up date',
    ],
  },
];

export function createTaskFromTemplate(
  templateId: TaskTemplateId,
  overrides?: {
    title?: string;
    details?: string;
    space?: TaskSpace;
    dueDate?: string;
    dueTime?: string;
    linkedDeckId?: string | null;
    sortOrder?: number;
  },
): TodoTask {
  const template =
    TASK_TEMPLATES.find((t) => t.id === templateId) ?? TASK_TEMPLATES[0];
  const now = Date.now();
  return {
    id: uid(),
    title: (overrides?.title ?? '').trim() || template.defaultTitle,
    details: overrides?.details?.trim() || undefined,
    space: overrides?.space ?? template.space,
    done: false,
    dueDate: overrides?.dueDate || undefined,
    dueTime: overrides?.dueTime || undefined,
    reminderMinutesBefore: overrides?.dueDate ? 60 : null,
    recurrence: null,
    priority: template.priority,
    effort: template.effort,
    estimatedMinutes: template.estimatedMinutes,
    subtasks: template.subtasks.map((title) => ({
      id: uid(),
      title,
      done: false,
    })),
    linkedDeckId: overrides?.linkedDeckId ?? null,
    source: 'template',
    sourceId: null,
    sortOrder: overrides?.sortOrder ?? now,
    focusedMinutes: 0,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}
