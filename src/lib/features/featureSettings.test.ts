// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  getFeatureSettings,
  isFeatureEnabled,
  setFeatureEnabled,
} from './featureSettings';
import { getRepository, setRepository } from '../repo';
import { createMemoryRepository } from '../repo/memoryRepository';

describe('Feature Settings & Toggles (featureSettings.ts)', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
  });

  it('defaults core features to enabled (true) and linkGameResults to false if unset', () => {
    const settings = getFeatureSettings();
    expect(settings.journalRenderer).toBe(true);
    expect(settings.examMode).toBe(true);
    expect(settings.weakSpots).toBe(true);
    expect(settings.studyHistory).toBe(true);
    expect(settings.srsOptions).toBe(true);
    expect(settings.tags).toBe(true);
    expect(settings.linkGameResults).toBe(false);
    expect(settings.studyStopwatch).toBe(true);
  });

  it('correctly reports isFeatureEnabled for individual keys', () => {
    expect(isFeatureEnabled('journalRenderer')).toBe(true);
    expect(isFeatureEnabled('examMode')).toBe(true);
    expect(isFeatureEnabled('weakSpots')).toBe(true);
    expect(isFeatureEnabled('studyHistory')).toBe(true);
    expect(isFeatureEnabled('srsOptions')).toBe(true);
    expect(isFeatureEnabled('tags')).toBe(true);
    expect(isFeatureEnabled('linkGameResults')).toBe(false);
    expect(isFeatureEnabled('studyStopwatch')).toBe(true);
  });

  it('persists studyStopwatch under recall.feature.study_stopwatch with default true', () => {
    expect(isFeatureEnabled('studyStopwatch')).toBe(true);
    setFeatureEnabled('studyStopwatch', false);
    expect(isFeatureEnabled('studyStopwatch')).toBe(false);
    expect(getRepository().getSetting('recall.feature.study_stopwatch')).toBe('false');

    setFeatureEnabled('studyStopwatch', true);
    expect(isFeatureEnabled('studyStopwatch')).toBe(true);
    expect(getRepository().getSetting('recall.feature.study_stopwatch')).toBe('true');
  });

  it('persists linkGameResults under recall.feature.game_priority with default false', () => {
    expect(isFeatureEnabled('linkGameResults')).toBe(false);
    setFeatureEnabled('linkGameResults', true);
    expect(isFeatureEnabled('linkGameResults')).toBe(true);
    expect(getRepository().getSetting('recall.feature.game_priority')).toBe('true');

    setFeatureEnabled('linkGameResults', false);
    expect(isFeatureEnabled('linkGameResults')).toBe(false);
    expect(getRepository().getSetting('recall.feature.game_priority')).toBe('false');
  });

  it('updates a feature toggle and persists it via repository interface', () => {
    setFeatureEnabled('journalRenderer', false);
    expect(isFeatureEnabled('journalRenderer')).toBe(false);

    const repo = getRepository();
    expect(repo.getSetting('recall.feature.journal')).toBe('false');

    setFeatureEnabled('journalRenderer', true);
    expect(isFeatureEnabled('journalRenderer')).toBe(true);
    expect(repo.getSetting('recall.feature.journal')).toBe('true');
  });

  it('handles boundary and corrupted string values gracefully', () => {
    const repo = getRepository();
    // Non-boolean junk values should resolve safely to default (true)
    repo.setSetting('recall.feature.journal', 'invalid-string');
    expect(isFeatureEnabled('journalRenderer')).toBe(true);

    repo.setSetting('recall.feature.journal', '');
    expect(isFeatureEnabled('journalRenderer')).toBe(true);

    repo.setSetting('recall.feature.journal', '0');
    expect(isFeatureEnabled('journalRenderer')).toBe(false);

    repo.setSetting('recall.feature.journal', '1');
    expect(isFeatureEnabled('journalRenderer')).toBe(true);
  });
});
