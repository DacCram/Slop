import { readNotesSetting, writeNotesSetting } from './idbStore';
import type { NotebookVisit, NoteNotebook, NotePage } from './types';

/**
 * Cross-device "pick up where you left off". Each notebook carries its last visit (page and
 * scroll position) in its synced record, so opening the notebook on another device lands on
 * the same page and place. Writes are throttled: a visit only replaces the stored one when the
 * page changed or the reader moved a meaningful distance, and never more than once per
 * VISIT_MIN_INTERVAL_MS for small moves, so reading does not flood sync.
 */

const DEVICE_ID_KEY = 'slopnotes.deviceId';
/** A scroll smaller than this (world px) on the same page is not a new place. */
export const VISIT_MIN_MOVE = 120;
/** Same-page moves are recorded at most this often. */
export const VISIT_MIN_INTERVAL_MS = 20_000;

let cachedDeviceId: string | null = null;

export function getDeviceId(): string {
  if (cachedDeviceId) return cachedDeviceId;
  let id = readNotesSetting(DEVICE_ID_KEY);
  if (!id) {
    id = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    writeNotesSetting(DEVICE_ID_KEY, id);
  }
  cachedDeviceId = id;
  return id;
}

/** Test hook: forget the cached id so the next call re-reads storage. */
export function resetDeviceIdCacheForTests(): void {
  cachedDeviceId = null;
}

export function getDeviceLabel(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> | undefined =
  typeof navigator === 'undefined' ? undefined : navigator): string {
  if (!nav) return 'another device';
  const ua = nav.userAgent || '';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1)) return 'iPad';
  if (/iPhone|iPod/.test(ua)) return 'iPhone';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
  if (/Macintosh|Mac OS X/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows PC';
  if (/CrOS/.test(ua)) return 'Chromebook';
  if (/Linux/.test(ua)) return 'Linux PC';
  return 'another device';
}

/** True when `next` is worth writing over `prev` (see the module comment). */
export function shouldRecordVisit(prev: NotebookVisit | undefined, next: NotebookVisit): boolean {
  if (!prev) return true;
  if (prev.pageId !== next.pageId) return true;
  if (prev.deviceId !== next.deviceId) return true;
  const moved = Math.hypot(next.worldX - prev.worldX, next.worldY - prev.worldY);
  if (moved < VISIT_MIN_MOVE && Math.abs(next.scale - prev.scale) < 0.05) return false;
  return next.at - prev.at >= VISIT_MIN_INTERVAL_MS;
}

/** The visit's page when it still exists in this notebook. */
export function resolveVisitPage(
  notebook: Pick<NoteNotebook, 'id' | 'lastVisit'> | undefined,
  pages: readonly NotePage[],
): NotePage | undefined {
  const visit = notebook?.lastVisit;
  if (!visit) return undefined;
  return pages.find(
    (p) => p.id === visit.pageId && p.notebookId === notebook!.id && !p.deleted && !p.purged,
  );
}

/** pageId -> visit time, from every notebook's last visit (to rank "recently opened"). */
export function visitTimesByPage(notebooks: readonly NoteNotebook[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const nb of notebooks) {
    const v = nb.lastVisit;
    if (v && Number.isFinite(v.at)) out[v.pageId] = Math.max(out[v.pageId] ?? 0, v.at);
  }
  return out;
}

/** A visit recorded on another device, for "Last read on iPad" labels. */
export function visitFromOtherDevice(visit: NotebookVisit | undefined): NotebookVisit | undefined {
  if (!visit) return undefined;
  return visit.deviceId !== getDeviceId() ? visit : undefined;
}
