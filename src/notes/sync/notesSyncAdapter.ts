import { createHLC, formatHLC, parseHLC, receiveHLC, tickHLC } from '../../lib/sync-core/hlc';
type HLC = ReturnType<typeof createHLC>;
import { clearNotesDriveState } from '../backup/driveBackup';
import { readNotesSetting, writeNotesSetting } from '../data/idbStore';
import type {
  CustomPageTemplate,
  NoteNotebook,
  NotePage,
  NoteSection,
  NotesDatabaseState,
} from '../data/types';
import { getNotesApiEndpoint } from './endpoint';

export const SETTING_NOTES_SYNC_CURSOR = 'slopnotes.sync.cursor';
export const SETTING_NOTES_AUTH_TOKEN = 'slopnotes.auth.token';
export const SETTING_NOTES_USER_EMAIL = 'slopnotes.auth.email';
export const SETTING_NOTES_DIRTY_IDS = 'slopnotes.sync.dirty_ids';

export type NotesSyncStatusState = 'synced' | 'syncing' | 'offline' | 'error' | 'reconnect-needed';

export interface NotesSyncStatus {
  state: NotesSyncStatusState;
  lastSyncedAt: number | null;
  pendingCount: number;
  errorMessage?: string;
}

interface DirtyIdsMap {
  notebooks: string[];
  sections: string[];
  pages: string[];
  templates: string[];
  stats: string[];
}

export interface NotesSyncEntity {
  id: string;
  updatedAt: string;
  deleted?: boolean;
  deletedAt?: string;
  dataJson: string;
  notebookId?: string;
  sectionId?: string;
  title?: string;
  ocrText?: string;
}

export interface NotesSyncPayload {
  clientCursor: { hlc: string; wallTime: number };
  changeset: {
    notebooks: NotesSyncEntity[];
    sections: NotesSyncEntity[];
    pages: NotesSyncEntity[];
    templates: NotesSyncEntity[];
    stats: Record<string, { count: number; updatedAt: string }>;
  };
}

export interface RemoteChangedEntities {
  notebooks: NoteNotebook[];
  sections: NoteSection[];
  pages: NotePage[];
  templates: CustomPageTemplate[];
  stats: Record<string, number>;
}

export class NotesSyncAdapter {
  private clock: HLC;
  private dirty: DirtyIdsMap;
  private lastCursor: { hlc: string; wallTime: number } | null = null;
  private status: NotesSyncStatus;
  private listeners = new Set<(s: NotesSyncStatus) => void>();
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private maxWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private lastAutoTrigger: (() => void) | null = null;
  private isSyncing = false;
  private fetchFn: typeof fetch;
  private endpoint: string;
  private authToken: string | null;

  constructor(options?: { fetchFn?: typeof fetch; endpoint?: string; authToken?: string | null }) {
    this.fetchFn = options?.fetchFn ?? ((...args) => globalThis.fetch(...args));
    this.endpoint = options?.endpoint ?? getNotesApiEndpoint('/api/sync');
    this.authToken = options?.authToken ?? readNotesSetting(SETTING_NOTES_AUTH_TOKEN);
    this.clock = createHLC(`notes-${Math.random().toString(36).slice(2, 7)}`, Date.now(), 0);
    this.dirty = this.loadDirtyIds();
    this.lastCursor = this.loadCursor();

    this.status = {
      state: this.authToken ? 'synced' : 'offline',
      lastSyncedAt: this.lastCursor?.wallTime ?? null,
      pendingCount: this.getPendingCount(),
    };
  }

  private loadDirtyIds(): DirtyIdsMap {
    const raw = readNotesSetting(SETTING_NOTES_DIRTY_IDS);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Partial<DirtyIdsMap>;
        return {
          notebooks: parsed.notebooks ?? [],
          sections: parsed.sections ?? [],
          pages: parsed.pages ?? [],
          templates: parsed.templates ?? [],
          stats: parsed.stats ?? [],
        };
      } catch {
        // ignore
      }
    }
    return { notebooks: [], sections: [], pages: [], templates: [], stats: [] };
  }

  private saveDirtyIds(): void {
    writeNotesSetting(SETTING_NOTES_DIRTY_IDS, JSON.stringify(this.dirty));
  }

  private loadCursor(): { hlc: string; wallTime: number } | null {
    const raw = readNotesSetting(SETTING_NOTES_SYNC_CURSOR);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as { hlc: string; wallTime: number };
    } catch {
      return null;
    }
  }

  public getAuthToken(): string | null {
    return this.authToken;
  }

  public observeRemoteHlc(hlc: string | null | undefined): void {
    if (!hlc || hlc === '0') return;
    try {
      const parsed = parseHLC(hlc);
      if (parsed.nodeId) {
        this.clock = receiveHLC(this.clock, parsed, Date.now());
      }
    } catch {
      // ignore malformed or legacy HLC strings
    }
  }

  public nextHlc(): string {
    this.clock = tickHLC(this.clock, Date.now());
    return formatHLC(this.clock);
  }

  public nextHlcAfter(minHlc?: string | null): string {
    this.observeRemoteHlc(minHlc);
    return this.nextHlc();
  }

  public getPendingCount(): number {
    return (
      this.dirty.notebooks.length +
      this.dirty.sections.length +
      this.dirty.pages.length +
      this.dirty.templates.length +
      this.dirty.stats.length
    );
  }

  public hasPendingChanges(): boolean {
    return this.getPendingCount() > 0 || !this.lastCursor;
  }

  private clearSyncTimers(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.maxWaitTimer) {
      clearTimeout(this.maxWaitTimer);
      this.maxWaitTimer = null;
    }
  }

  public markDirty(
    kind: keyof DirtyIdsMap,
    id: string,
    onAutoTrigger?: () => void,
  ): void {
    if (onAutoTrigger) {
      this.lastAutoTrigger = onAutoTrigger;
    }
    if (!this.dirty[kind].includes(id)) {
      this.dirty[kind].push(id);
      this.saveDirtyIds();
      this.status = { ...this.status, pendingCount: this.getPendingCount() };
      this.emit();
    }
    const trigger = onAutoTrigger ?? this.lastAutoTrigger;
    if (trigger && this.authToken) {
      if (this.debounceTimer) clearTimeout(this.debounceTimer);
      this.debounceTimer = setTimeout(() => {
        this.clearSyncTimers();
        trigger();
      }, 3500);
      if (!this.maxWaitTimer) {
        this.maxWaitTimer = setTimeout(() => {
          this.clearSyncTimers();
          trigger();
        }, 15_000);
      }
    }
  }

  public setAuthToken(token: string | null): void {
    this.authToken = token;
    writeNotesSetting(SETTING_NOTES_AUTH_TOKEN, token);
    if (!token) {
      this.lastCursor = null;
      writeNotesSetting(SETTING_NOTES_SYNC_CURSOR, null);
    }
    this.status = {
      ...this.status,
      state: token ? 'synced' : 'offline',
      errorMessage: undefined,
    };
    this.emit();
  }

  public getStatus(): NotesSyncStatus {
    return { ...this.status };
  }

  public subscribe(fn: (s: NotesSyncStatus) => void): () => void {
    this.listeners.add(fn);
    fn(this.getStatus());
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    const snap = this.getStatus();
    for (const fn of this.listeners) fn(snap);
  }

  /**
   * Builds a minimal delta payload containing ONLY dirty records,
   * or ALL local records on initial sync (!this.lastCursor).
   */
  public buildDeltaPayload(state: NotesDatabaseState): NotesSyncPayload {
    const isInitial = !this.lastCursor;
    const nbSet = new Set(this.dirty.notebooks);
    const secSet = new Set(this.dirty.sections);
    const pgSet = new Set(this.dirty.pages);
    const tplSet = new Set(this.dirty.templates);
    const stSet = new Set(this.dirty.stats);

    const notebooks = state.notebooks
      .filter((n) => isInitial || nbSet.has(n.id))
      .map((n) => ({
        id: n.id,
        updatedAt: n.updatedAt,
        deleted: n.deleted,
        deletedAt: n.deletedAt ? String(n.deletedAt) : undefined,
        dataJson: JSON.stringify(n),
      }));

    const sections = state.sections
      .filter((s) => isInitial || secSet.has(s.id))
      .map((s) => ({
        id: s.id,
        notebookId: s.notebookId,
        updatedAt: s.updatedAt,
        deleted: s.deleted,
        deletedAt: s.deletedAt ? String(s.deletedAt) : undefined,
        dataJson: JSON.stringify(s),
      }));

    const pages = state.pages
      .filter((p) => isInitial || pgSet.has(p.id))
      .map((p) => ({
        id: p.id,
        notebookId: p.notebookId,
        sectionId: p.sectionId,
        title: p.title,
        ocrText: p.ocrText,
        updatedAt: p.updatedAt,
        deleted: p.deleted,
        deletedAt: p.deletedAt ? String(p.deletedAt) : undefined,
        dataJson: JSON.stringify(p),
      }));

    const templates = state.templates
      .filter((t) => isInitial || tplSet.has(t.id))
      .map((t) => ({
        id: t.id,
        updatedAt: t.updatedAt,
        deleted: t.deleted,
        dataJson: JSON.stringify(t),
      }));

    const stats: Record<string, { count: number; updatedAt: string }> = {};
    const statDays = isInitial ? Object.keys(state.stats) : Array.from(stSet);
    for (const day of statDays) {
      if (typeof state.stats[day] === 'number') {
        stats[day] = { count: state.stats[day], updatedAt: this.nextHlc() };
      }
    }

    return {
      clientCursor: this.lastCursor ?? { hlc: '0', wallTime: 0 },
      changeset: { notebooks, sections, pages, templates, stats },
    };
  }

  public async flushPendingSync(
    stateOrGetter: NotesDatabaseState | (() => NotesDatabaseState),
    onApplyRemote: (
      merged: NotesDatabaseState,
      changed: RemoteChangedEntities,
    ) => Promise<void>,
    opts?: { keepalive?: boolean },
  ): Promise<boolean> {
    this.clearSyncTimers();
    if (!this.authToken || this.getPendingCount() === 0) return true;
    return this.syncNow(stateOrGetter, onApplyRemote, { keepalive: opts?.keepalive });
  }

  public async syncNow(
    stateOrGetter: NotesDatabaseState | (() => NotesDatabaseState),
    onApplyRemote: (
      merged: NotesDatabaseState,
      changed: RemoteChangedEntities,
    ) => Promise<void>,
    opts?: { forcePull?: boolean; keepalive?: boolean },
  ): Promise<boolean> {
    if (!this.authToken || this.isSyncing) return false;
    if (!opts?.forcePull && !this.hasPendingChanges()) return true;

    this.clearSyncTimers();
    const readState = typeof stateOrGetter === 'function' ? stateOrGetter : () => stateOrGetter;

    this.isSyncing = true;
    this.status = { ...this.status, state: 'syncing', errorMessage: undefined };
    this.emit();

    let syncSucceeded = false;
    try {
      const sentState = readState();
      const payload = this.buildDeltaPayload(sentState);

      const sentNbAt = new Map(payload.changeset.notebooks.map((n) => [n.id, n.updatedAt]));
      const sentSecAt = new Map(payload.changeset.sections.map((s) => [s.id, s.updatedAt]));
      const sentPgAt = new Map(payload.changeset.pages.map((p) => [p.id, p.updatedAt]));
      const sentTplAt = new Map(payload.changeset.templates.map((t) => [t.id, t.updatedAt]));
      const sentStats = new Map(
        Object.entries(payload.changeset.stats).map(([day, e]) => [day, e.count]),
      );

      const bodyStr = JSON.stringify(payload);
      const useKeepalive = Boolean(opts?.keepalive && bodyStr.length < 60_000);
      const res = await this.fetchFn(this.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.authToken}`,
        },
        body: bodyStr,
        ...(useKeepalive ? { keepalive: true } : {}),
      });

      if (res.status === 401) {
        this.status = {
          state: 'reconnect-needed',
          lastSyncedAt: this.status.lastSyncedAt,
          pendingCount: this.getPendingCount(),
          errorMessage: 'Session expired. Sign in again to resume sync.',
        };
        this.emit();
        return false;
      }

      if (res.status === 429) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        this.status = {
          state: 'error',
          lastSyncedAt: this.status.lastSyncedAt,
          pendingCount: this.getPendingCount(),
          errorMessage: errBody.error || 'Sync rate-limited; local notes are safe.',
        };
        this.emit();
        return false;
      }

      if (!res.ok) {
        throw new Error(`Sync failed (${res.status})`);
      }

      const data = (await res.json()) as {
        serverCursor: { hlc: string; wallTime: number };
        changeset: NotesSyncPayload['changeset'];
      };

      this.observeRemoteHlc(data.serverCursor?.hlc);
      for (const n of data.changeset?.notebooks ?? []) this.observeRemoteHlc(n.updatedAt);
      for (const s of data.changeset?.sections ?? []) this.observeRemoteHlc(s.updatedAt);
      for (const p of data.changeset?.pages ?? []) this.observeRemoteHlc(p.updatedAt);
      for (const t of data.changeset?.templates ?? []) this.observeRemoteHlc(t.updatedAt);

      const hasRemoteChanges =
        (data.changeset?.notebooks?.length ?? 0) > 0 ||
        (data.changeset?.sections?.length ?? 0) > 0 ||
        (data.changeset?.pages?.length ?? 0) > 0 ||
        (data.changeset?.templates?.length ?? 0) > 0 ||
        Object.keys(data.changeset?.stats ?? {}).length > 0;

      const latestState = readState();
      if (hasRemoteChanges) {
        const { merged, changed } = mergeRemoteChangesetWithDiff(latestState, data.changeset);
        await onApplyRemote(merged, changed);
      }

      if (data.serverCursor && data.serverCursor.hlc !== this.lastCursor?.hlc) {
        this.lastCursor = data.serverCursor;
        writeNotesSetting(SETTING_NOTES_SYNC_CURSOR, JSON.stringify(data.serverCursor));
      }

      // Clear only IDs whose local updatedAt hasn't advanced past what we sent
      const latestNbMap = new Map(latestState.notebooks.map((n) => [n.id, n.updatedAt]));
      const latestSecMap = new Map(latestState.sections.map((s) => [s.id, s.updatedAt]));
      const latestPgMap = new Map(latestState.pages.map((p) => [p.id, p.updatedAt]));
      const latestTplMap = new Map(latestState.templates.map((t) => [t.id, t.updatedAt]));

      this.dirty = {
        notebooks: this.dirty.notebooks.filter((id) => {
          const sentAt = sentNbAt.get(id);
          const curAt = latestNbMap.get(id);
          return !sentAt || (curAt !== undefined && curAt > sentAt);
        }),
        sections: this.dirty.sections.filter((id) => {
          const sentAt = sentSecAt.get(id);
          const curAt = latestSecMap.get(id);
          return !sentAt || (curAt !== undefined && curAt > sentAt);
        }),
        pages: this.dirty.pages.filter((id) => {
          const sentAt = sentPgAt.get(id);
          const curAt = latestPgMap.get(id);
          return !sentAt || (curAt !== undefined && curAt > sentAt);
        }),
        templates: this.dirty.templates.filter((id) => {
          const sentAt = sentTplAt.get(id);
          const curAt = latestTplMap.get(id);
          return !sentAt || (curAt !== undefined && curAt > sentAt);
        }),
        stats: this.dirty.stats.filter((day) => {
          const sentCount = sentStats.get(day);
          const curCount = latestState.stats[day];
          return sentCount === undefined || (curCount !== undefined && curCount > sentCount);
        }),
      };
      this.saveDirtyIds();

      this.status = {
        state: 'synced',
        lastSyncedAt: data.serverCursor.wallTime,
        pendingCount: this.getPendingCount(),
      };
      this.emit();
      syncSucceeded = true;
      return true;
    } catch (err) {
      this.status = {
        state: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error',
        lastSyncedAt: this.status.lastSyncedAt,
        pendingCount: this.getPendingCount(),
        errorMessage: err instanceof Error ? err.message : String(err),
      };
      this.emit();
      return false;
    } finally {
      this.isSyncing = false;
      if (syncSucceeded && this.getPendingCount() > 0 && this.lastAutoTrigger && this.authToken) {
        const trigger = this.lastAutoTrigger;
        if (this.debounceTimer) clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(() => {
          this.clearSyncTimers();
          trigger();
        }, 400);
      }
    }
  }
}

function pickNewerVisit(
  a: NoteNotebook['lastVisit'],
  b: NoteNotebook['lastVisit'],
): NoteNotebook['lastVisit'] {
  if (!a) return b;
  if (!b) return a;
  return (b.at ?? 0) > (a.at ?? 0) ? b : a;
}

export function mergeRemoteChangesetWithDiff(
  local: NotesDatabaseState,
  remote: NotesSyncPayload['changeset'],
): { merged: NotesDatabaseState; changed: RemoteChangedEntities } {
  const changed: RemoteChangedEntities = {
    notebooks: [],
    sections: [],
    pages: [],
    templates: [],
    stats: {},
  };

  const nbMap = new Map<string, NoteNotebook>(local.notebooks.map((n) => [n.id, n]));
  for (const r of remote.notebooks ?? []) {
    const parsed = JSON.parse(r.dataJson) as NoteNotebook;
    const cur = nbMap.get(r.id);
    // The last visit (cross-device resume) merges on its own clock: the newest visit survives
    // whichever side wins the record, so a rename on one device and reading on another both stick.
    const newerVisit = pickNewerVisit(cur?.lastVisit, parsed.lastVisit);
    if (!cur || r.updatedAt > cur.updatedAt) {
      const next = newerVisit === parsed.lastVisit ? parsed : { ...parsed, lastVisit: newerVisit };
      nbMap.set(r.id, next);
      changed.notebooks.push(next);
    } else if (newerVisit && newerVisit !== cur.lastVisit) {
      const next = { ...cur, lastVisit: newerVisit };
      nbMap.set(r.id, next);
      changed.notebooks.push(next);
    }
  }

  const secMap = new Map<string, NoteSection>(local.sections.map((s) => [s.id, s]));
  for (const r of remote.sections ?? []) {
    const parsed = JSON.parse(r.dataJson) as NoteSection;
    const cur = secMap.get(r.id);
    if (!cur || r.updatedAt > cur.updatedAt) {
      secMap.set(r.id, parsed);
      changed.sections.push(parsed);
    }
  }

  const pgMap = new Map<string, NotePage>(local.pages.map((p) => [p.id, p]));
  for (const r of remote.pages ?? []) {
    const parsed = JSON.parse(r.dataJson) as NotePage;
    const cur = pgMap.get(r.id);
    if (!cur || r.updatedAt > cur.updatedAt) {
      pgMap.set(r.id, parsed);
      changed.pages.push(parsed);
    }
  }

  const tplMap = new Map<string, CustomPageTemplate>(local.templates.map((t) => [t.id, t]));
  for (const r of remote.templates ?? []) {
    const parsed = JSON.parse(r.dataJson) as CustomPageTemplate;
    const cur = tplMap.get(r.id);
    if (!cur || r.updatedAt > cur.updatedAt) {
      tplMap.set(r.id, parsed);
      changed.templates.push(parsed);
    }
  }

  const stats: Record<string, number> = { ...local.stats };
  for (const [day, entry] of Object.entries(remote.stats ?? {})) {
    const nextVal = Math.max(stats[day] ?? 0, entry.count);
    if (nextVal !== stats[day]) {
      stats[day] = nextVal;
      changed.stats[day] = nextVal;
    }
  }

  return {
    merged: {
      notebooks: Array.from(nbMap.values()),
      sections: Array.from(secMap.values()),
      pages: Array.from(pgMap.values()),
      templates: Array.from(tplMap.values()),
      stats,
    },
    changed,
  };
}

export function mergeRemoteChangeset(
  local: NotesDatabaseState,
  remote: NotesSyncPayload['changeset'],
): NotesDatabaseState {
  return mergeRemoteChangesetWithDiff(local, remote).merged;
}

export async function connectWithNotesSetupToken(
  setupToken: string,
  email: string,
  endpoint: string = getNotesApiEndpoint('/api/auth/setup-token'),
  fetchFn: typeof fetch = (...args) => globalThis.fetch(...args),
): Promise<{ success: boolean; token?: string; email?: string; error?: string }> {
  try {
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ setupToken, email }),
    });
    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      return { success: false, error: errData.error ?? `HTTP ${res.status}` };
    }
    const data = (await res.json()) as { token: string; email: string };
    return { success: true, token: data.token, email: data.email };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function disconnectNotesAccount(
  authToken: string | null,
  fetchFn: typeof fetch = (...args) => globalThis.fetch(...args),
): void {
  if (authToken) {
    void fetchFn(getNotesApiEndpoint('/api/auth/logout'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
    }).catch(() => {});
  }
  writeNotesSetting(SETTING_NOTES_AUTH_TOKEN, null);
  writeNotesSetting(SETTING_NOTES_USER_EMAIL, null);
  writeNotesSetting(SETTING_NOTES_SYNC_CURSOR, null);
  clearNotesDriveState();
}
