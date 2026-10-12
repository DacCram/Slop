import type {
  SyncChangeset,
  SyncCursor,
  SyncMergeResult,
  SyncState,
  ValidationResult,
  SyncRejection,
  SyncCardRecord,
  SyncDeckRecord,
  SyncFolderRecord,
  SyncReviewLogRecord,
} from './types';
import { applyChangeset } from './merge';

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function validateCursor(raw: unknown): raw is SyncCursor {
  if (!isRecord(raw)) return false;
  return (
    typeof raw.hlc === 'string' &&
    raw.hlc.length > 0 &&
    typeof raw.wallTime === 'number' &&
    !Number.isNaN(raw.wallTime)
  );
}

function validateCard(c: unknown): c is SyncCardRecord {
  if (!isRecord(c)) return false;
  return (
    typeof c.id === 'string' &&
    c.id.length > 0 &&
    typeof c.deckId === 'string' &&
    typeof c.front === 'string' &&
    typeof c.back === 'string' &&
    typeof c.updatedAt === 'string' &&
    typeof c.deleted === 'boolean'
  );
}

function validateDeck(d: unknown): d is SyncDeckRecord {
  if (!isRecord(d)) return false;
  return (
    typeof d.id === 'string' &&
    d.id.length > 0 &&
    typeof d.name === 'string' &&
    typeof d.updatedAt === 'string' &&
    typeof d.deleted === 'boolean' &&
    isRecord(d.settings)
  );
}

function validateFolder(f: unknown): f is SyncFolderRecord {
  if (!isRecord(f)) return false;
  return (
    typeof f.id === 'string' &&
    f.id.length > 0 &&
    typeof f.name === 'string' &&
    typeof f.updatedAt === 'string' &&
    typeof f.deleted === 'boolean'
  );
}

function validateReviewLog(l: unknown): l is SyncReviewLogRecord {
  if (!isRecord(l)) return false;
  return (
    typeof l.id === 'string' &&
    l.id.length > 0 &&
    typeof l.cardId === 'string' &&
    typeof l.reviewedAt === 'number' &&
    !Number.isNaN(l.reviewedAt) &&
    (l.rating === 1 || l.rating === 2 || l.rating === 3 || l.rating === 4) &&
    typeof l.hlc === 'string'
  );
}

/**
 * Defensively validates an untrusted or deserialized changeset.
 * Guarantees that arbitrary malformed payloads never throw unhandled exceptions.
 */
export function validateChangeset(raw: unknown): ValidationResult<SyncChangeset> {
  if (!isRecord(raw)) {
    return {
      ok: false,
      rejection: {
        rejected: true,
        reason: 'MALFORMED_PAYLOAD',
        details: 'Changeset must be a non-null object',
      },
    };
  }

  if (raw.schemaVersion !== 1) {
    return {
      ok: false,
      rejection: {
        rejected: true,
        reason: 'INVALID_SCHEMA_VERSION',
        details: `Expected schemaVersion 1, got ${String(raw.schemaVersion)}`,
      },
    };
  }

  if (!validateCursor(raw.clientCursor)) {
    return {
      ok: false,
      rejection: {
        rejected: true,
        reason: 'CORRUPTED_CURSOR',
        details: 'Invalid or missing clientCursor',
      },
    };
  }

  if (
    !Array.isArray(raw.folders) ||
    !Array.isArray(raw.decks) ||
    !Array.isArray(raw.cards) ||
    !Array.isArray(raw.reviewLogs)
  ) {
    return {
      ok: false,
      rejection: {
        rejected: true,
        reason: 'MALFORMED_PAYLOAD',
        details: 'Collections (folders, decks, cards, reviewLogs) must be arrays',
      },
    };
  }

  for (const c of raw.cards) {
    if (!validateCard(c)) {
      return {
        ok: false,
        rejection: {
          rejected: true,
          reason: 'CORRUPTED_RECORD',
          details: `Card record is invalid or missing required fields: ${JSON.stringify(c)}`,
        },
      };
    }
  }

  for (const d of raw.decks) {
    if (!validateDeck(d)) {
      return {
        ok: false,
        rejection: {
          rejected: true,
          reason: 'CORRUPTED_RECORD',
          details: `Deck record is invalid or missing required fields: ${JSON.stringify(d)}`,
        },
      };
    }
  }

  for (const f of raw.folders) {
    if (!validateFolder(f)) {
      return {
        ok: false,
        rejection: {
          rejected: true,
          reason: 'CORRUPTED_RECORD',
          details: `Folder record is invalid or missing required fields: ${JSON.stringify(f)}`,
        },
      };
    }
  }

  for (const l of raw.reviewLogs) {
    if (!validateReviewLog(l)) {
      return {
        ok: false,
        rejection: {
          rejected: true,
          reason: 'CORRUPTED_REVIEW_LOG',
          details: `Review log record is invalid or rating out of bounds: ${JSON.stringify(l)}`,
        },
      };
    }
  }

  return {
    ok: true,
    data: raw as unknown as SyncChangeset,
  };
}

/**
 * Safely validates and applies an untrusted changeset.
 * Never throws on arbitrary garbage, returning typed validation rejections instead.
 */
export function applyChangesetSafely(
  localState: SyncState,
  rawIncoming: unknown,
  wallTime?: number,
): ValidationResult<SyncMergeResult> {
  const validation = validateChangeset(rawIncoming);
  if (!validation.ok) {
    return validation;
  }

  try {
    const result = applyChangeset(localState, validation.data, wallTime);
    return { ok: true, data: result };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const rejection: SyncRejection = {
      rejected: true,
      reason: 'MALFORMED_PAYLOAD',
      details: `Unexpected error during applyChangeset: ${message}`,
    };
    return { ok: false, rejection };
  }
}
