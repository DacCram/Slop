/**
 * src/lib/repo/index.ts
 * Process-wide repository singleton + settings helpers.
 * Components and helpers must use these (or the store) and never touch storage directly.
 */
import { createLegacyRepository } from './legacyRepository';
import type { Repository } from './types';

export type { Repository, RepoStatus, RepoEvent } from './types';

let current: Repository | null = null;

export function getRepository(): Repository {
  if (!current) current = createLegacyRepository();
  return current;
}

/** Install the repository chosen at boot (or a test double). Disposes any previous one. */
export function setRepository(repo: Repository | null): void {
  if (current && current !== repo) current.dispose();
  current = repo;
}

/** Read a user setting / preference (theme, active deck, API key, ...). Synchronous. */
export function readSetting(key: string): string | null {
  return getRepository().getSetting(key);
}

/** Write a user setting / preference. `null` removes it. */
export function writeSetting(key: string, value: string | null): void {
  getRepository().setSetting(key, value);
}
