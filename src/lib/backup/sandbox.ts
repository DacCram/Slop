/**
 * src/lib/backup/sandbox.ts
 * Integrity verification, test-restore sandbox, and secrets checking.
 */
import { createMemoryRepository } from '../repo/memoryRepository';
import { parseSnapshot, verifySnapshot, type Snapshot, CURRENT_SCHEMA_VERSION } from './snapshot';
import type { TestRestoreResult } from './types';

const FORBIDDEN_SECRET_PATTERNS = [
  /google_refresh_token/i,
  /auth_token/i,
  /session_secret/i,
  /app_master_key/i,
  /client_secret/i,
  /bearer\s+[a-zA-Z0-9_\-\.]{15,}/i,
];

/**
 * Ensures that a candidate snapshot contains zero credentials, auth tokens, or secrets.
 * Throws an Error if any sensitive token or secret is discovered.
 */
export function assertNoSecrets(obj: unknown): void {
  const json = typeof obj === 'string' ? obj : JSON.stringify(obj);

  for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
    if (pattern.test(json)) {
      throw new Error(`Security violation: Snapshot contains forbidden secret pattern: ${pattern}`);
    }
  }

  // Also check nested settings keys if present
  if (typeof obj === 'object' && obj !== null) {
    const s = obj as Record<string, unknown>;
    const settings = (s.settings ?? (s.data as any)?.settings) as Record<string, unknown> | undefined;
    if (settings && typeof settings === 'object') {
      for (const k of Object.keys(settings)) {
        if (/token|secret|password|auth/i.test(k)) {
          throw new Error(`Security violation: Settings contains forbidden secret key: ${k}`);
        }
      }
    }
  }
}

/**
 * Performs a dry-run test restore into a temporary in-memory sandbox repository.
 * Verifies cryptographic checksum, schema version compatibility, entity counts,
 * and data integrity without affecting the live application state.
 */
export function testRestore(snapshotOrJson: Snapshot | string): TestRestoreResult {
  let snapshot: Snapshot;

  try {
    if (typeof snapshotOrJson === 'string') {
      snapshot = parseSnapshot(snapshotOrJson);
    } else {
      snapshot = snapshotOrJson;
    }
  } catch (err: unknown) {
    return {
      valid: false,
      checksumMatch: false,
      schemaVersion: 0,
      foldersCount: 0,
      decksCount: 0,
      cardsCount: 0,
      reviewLogsCount: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  // 1. Verify schema version
  if (typeof snapshot.schemaVersion !== 'number' || snapshot.schemaVersion > CURRENT_SCHEMA_VERSION) {
    return {
      valid: false,
      checksumMatch: false,
      schemaVersion: snapshot.schemaVersion ?? 0,
      foldersCount: 0,
      decksCount: 0,
      cardsCount: 0,
      reviewLogsCount: 0,
      error: `Unsupported schema version: ${snapshot.schemaVersion} (max supported: ${CURRENT_SCHEMA_VERSION})`,
    };
  }

  // 2. Cryptographic Tamper Verification (FIPS 180-4 SHA-256)
  const checksumMatch = verifySnapshot(snapshot);
  if (!checksumMatch) {
    return {
      valid: false,
      checksumMatch: false,
      schemaVersion: snapshot.schemaVersion,
      foldersCount: 0,
      decksCount: 0,
      cardsCount: 0,
      reviewLogsCount: 0,
      error: 'Corrupted or tampered snapshot: checksum mismatch',
    };
  }

  // 3. Secrets verification
  try {
    assertNoSecrets(snapshot);
  } catch (err: unknown) {
    return {
      valid: false,
      checksumMatch: true,
      schemaVersion: snapshot.schemaVersion,
      foldersCount: 0,
      decksCount: 0,
      cardsCount: 0,
      reviewLogsCount: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  // 4. Hydrate into isolated temporary in-memory sandbox repository
  try {
    const payload = snapshot.data;
    const folders = payload.folders ?? [];
    const decks = payload.decks ?? [];
    let cardsCount = 0;
    let reviewLogsCount = 0;

    for (const d of decks) {
      const cards = d.cards ?? [];
      cardsCount += cards.length;
      for (const c of cards) {
        reviewLogsCount += c.history?.length ?? 0;
      }
    }

    const sandboxRepo = createMemoryRepository({
      version: 1,
      folders,
      decks,
      stats: payload.stats ?? { days: {} },
    });

    // Verify sandbox integrity
    if (sandboxRepo.getDecks().length !== decks.length || sandboxRepo.getFolders().length !== folders.length) {
      return {
        valid: false,
        checksumMatch: true,
        schemaVersion: snapshot.schemaVersion,
        foldersCount: folders.length,
        decksCount: decks.length,
        cardsCount,
        reviewLogsCount,
        error: 'Integrity check failed: sandbox entity count mismatch',
      };
    }

    return {
      valid: true,
      checksumMatch: true,
      schemaVersion: snapshot.schemaVersion,
      foldersCount: folders.length,
      decksCount: decks.length,
      cardsCount,
      reviewLogsCount,
    };
  } catch (err: unknown) {
    return {
      valid: false,
      checksumMatch: true,
      schemaVersion: snapshot.schemaVersion,
      foldersCount: 0,
      decksCount: 0,
      cardsCount: 0,
      reviewLogsCount: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
