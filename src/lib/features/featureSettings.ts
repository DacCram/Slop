/**
 * src/lib/features/featureSettings.ts
 * Manages user feature settings and toggles, persisted via the repository interface.
 */

import { readSetting, writeSetting } from '../repo';

export type FeatureKey =
  | 'journalRenderer'
  | 'examMode'
  | 'weakSpots'
  | 'studyHistory'
  | 'srsOptions'
  | 'tags'
  | 'linkGameResults'
  | 'studyStopwatch'
  | 'gradeSlider';

export interface FeatureSettings {
  journalRenderer: boolean;
  examMode: boolean;
  weakSpots: boolean;
  studyHistory: boolean;
  srsOptions: boolean;
  tags: boolean;
  linkGameResults: boolean;
  studyStopwatch: boolean;
  gradeSlider: boolean;
}

export const FEATURE_STORAGE_KEYS: Record<FeatureKey, string> = {
  journalRenderer: 'recall.feature.journal',
  examMode: 'recall.feature.exam',
  weakSpots: 'recall.feature.weak_spots',
  studyHistory: 'recall.feature.history',
  srsOptions: 'recall.feature.srs_options',
  tags: 'recall.feature.tags',
  linkGameResults: 'recall.feature.game_priority',
  studyStopwatch: 'recall.feature.study_stopwatch',
  gradeSlider: 'recall.feature.grade_slider',
};

export const FEATURE_METADATA: Record<
  FeatureKey,
  { label: string; description: string; defaultVal: boolean }
> = {
  journalRenderer: {
    label: 'Accounting Journal Table',
    description: 'Format Dr/Cr journal entries into debit and credit ledger tables with balance validation.',
    defaultVal: true,
  },
  examMode: {
    label: 'Exam Readiness Planner',
    description: 'Target exam dates, daily pacing plan, and retention mastery forecast per course.',
    defaultVal: true,
  },
  weakSpots: {
    label: 'Weak Spots & Leeches',
    description: 'Track difficult cards and memory leeches with targeted revision sessions.',
    defaultVal: true,
  },
  studyHistory: {
    label: 'Study History & Retention',
    description: '12-week activity heatmap and weekly memory retention trends.',
    defaultVal: true,
  },
  srsOptions: {
    label: 'SRS Reverse & Type-In Modes',
    description: 'Enable answer-to-question reverse prompt and type-in answer verification in SRS study.',
    defaultVal: true,
  },
  tags: {
    label: 'Tags & Filtered Study',
    description: 'Card categorization tags and tag-filtered revision sessions.',
    defaultVal: true,
  },
  linkGameResults: {
    label: 'Link Game Results to Scheduling',
    description: 'Prioritize cards missed in games across Learn rounds and due review queues.',
    defaultVal: false,
  },
  studyStopwatch: {
    label: 'Study Stopwatch',
    description: 'Show a focus-aware session stopwatch in study mode headers that automatically pauses when you switch tabs.',
    defaultVal: true,
  },
  gradeSlider: {
    label: 'Grading Slider (FSRS Experiment)',
    description:
      'Replace the four grade buttons with a scale. Again, Hard, Good and Easy stay as stops (keys 1 to 4 still work), and you can drag between them to grade a recall more precisely. FSRS decks blend the neighbouring outcomes; SM-2 decks use the nearest grade.',
    defaultVal: false,
  },
};

function parseBooleanSetting(raw: string | null, defaultVal: boolean): boolean {
  if (raw === null || raw === undefined || raw === '') return defaultVal;
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  return defaultVal;
}

export function isFeatureEnabled(key: FeatureKey): boolean {
  const storageKey = FEATURE_STORAGE_KEYS[key];
  const raw = readSetting(storageKey);
  return parseBooleanSetting(raw, FEATURE_METADATA[key].defaultVal);
}

export function setFeatureEnabled(key: FeatureKey, enabled: boolean): void {
  const storageKey = FEATURE_STORAGE_KEYS[key];
  writeSetting(storageKey, enabled ? 'true' : 'false');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('recall:feature-settings-changed', { detail: { key, enabled } }));
  }
}

export function getFeatureSettings(): FeatureSettings {
  return {
    journalRenderer: isFeatureEnabled('journalRenderer'),
    examMode: isFeatureEnabled('examMode'),
    weakSpots: isFeatureEnabled('weakSpots'),
    studyHistory: isFeatureEnabled('studyHistory'),
    srsOptions: isFeatureEnabled('srsOptions'),
    tags: isFeatureEnabled('tags'),
    linkGameResults: isFeatureEnabled('linkGameResults'),
    studyStopwatch: isFeatureEnabled('studyStopwatch'),
    gradeSlider: isFeatureEnabled('gradeSlider'),
  };
}
