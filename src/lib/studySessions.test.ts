// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  getCompletedStudySessions,
  recordCompletedStudySession,
  shouldFadeKeyboardHints,
  SESSIONS_COMPLETED_KEY,
} from './studySessions';
import { createMemoryRepository } from './repo/memoryRepository';
import { readSetting, setRepository } from './repo';

describe('studySessions helper', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
  });

  it('starts with 0 completed sessions by default', () => {
    expect(getCompletedStudySessions()).toBe(0);
    expect(shouldFadeKeyboardHints(0)).toBe(false);
  });

  it('increments sessions correctly and persists via repository settings', () => {
    expect(recordCompletedStudySession()).toBe(1);
    expect(getCompletedStudySessions()).toBe(1);
    expect(shouldFadeKeyboardHints(1)).toBe(false);

    expect(recordCompletedStudySession()).toBe(2);
    expect(getCompletedStudySessions()).toBe(2);
    expect(shouldFadeKeyboardHints(2)).toBe(false);

    expect(recordCompletedStudySession()).toBe(3);
    expect(getCompletedStudySessions()).toBe(3);
    expect(shouldFadeKeyboardHints(3)).toBe(true);
    expect(readSetting(SESSIONS_COMPLETED_KEY)).toBe('3');
  });

  it('correctly reports shouldFadeKeyboardHints for >= 3 sessions', () => {
    expect(shouldFadeKeyboardHints(2)).toBe(false);
    expect(shouldFadeKeyboardHints(3)).toBe(true);
    expect(shouldFadeKeyboardHints(10)).toBe(true);
  });
});
