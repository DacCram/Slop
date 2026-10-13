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

  it('defaults all features to enabled (true) if unset', () => {
    const settings = getFeatureSettings();
    expect(settings.journalRenderer).toBe(true);
    expect(settings.examMode).toBe(true);
    expect(settings.weakSpots).toBe(true);
    expect(settings.studyHistory).toBe(true);
    expect(settings.srsOptions).toBe(true);
    expect(settings.tags).toBe(true);
  });

  it('correctly reports isFeatureEnabled for individual keys', () => {
    expect(isFeatureEnabled('journalRenderer')).toBe(true);
    expect(isFeatureEnabled('examMode')).toBe(true);
    expect(isFeatureEnabled('weakSpots')).toBe(true);
    expect(isFeatureEnabled('studyHistory')).toBe(true);
    expect(isFeatureEnabled('srsOptions')).toBe(true);
    expect(isFeatureEnabled('tags')).toBe(true);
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
