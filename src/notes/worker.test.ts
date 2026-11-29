import { describe, expect, it, vi } from 'vitest';
import {
  runNotesDriveBackupForUser,
  runScheduledNotesDriveBackupsWithTokenSource,
} from '../../worker-notes/backupRunner';
import { handleNotesWorkerRequest, NOTES_CSP } from '../../worker-notes/index';
import type {
  D1Database,
  D1ExecResult,
  D1PreparedStatement,
  D1Result,
  NotesWorkerEnv,
} from '../../worker-notes/types';
import { verifyNotesBackupSnapshot } from './backup/snapshot';

class FakeNotesD1Database implements D1Database {
  tables = new Map<string, Map<string, Record<string, unknown>>>([
    ['user_sessions', new Map()],
    ['user_meta', new Map()],
    ['notebooks', new Map()],
    ['sections', new Map()],
    ['pages', new Map()],
    ['templates', new Map()],
    ['stats', new Map()],
    ['blobs', new Map()],
    ['blob_chunks', new Map()],
  ]);

  prepare(query: string): D1PreparedStatement {
    return new FakeNotesStmt(this, query, []);
  }

  async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
    const out: D1Result<T>[] = [];
    for (const s of statements) out.push(await s.run<T>());
    return out;
  }

  async exec(_query: string): Promise<D1ExecResult> {
    return { count: 0, duration: 1 };
  }
}

class FakeNotesStmt implements D1PreparedStatement {
  constructor(
    private db: FakeNotesD1Database,
    private query: string,
    private values: unknown[],
  ) {}

  bind(...values: unknown[]): D1PreparedStatement {
    return new FakeNotesStmt(this.db, this.query, values);
  }

  async first<T = unknown>(colName?: string): Promise<T | null> {
    const res = await this.run<T>();
    if (res.results.length === 0) return null;
    const row = res.results[0];
    if (colName && row && typeof row === 'object') {
      return (row as Record<string, unknown>)[colName] as T;
    }
    return row;
  }

  async all<T = unknown>(): Promise<D1Result<T>> {
    return this.run<T>();
  }

  async run<T = unknown>(): Promise<D1Result<T>> {
    const q = this.query.trim();
    if (/^SELECT\s/i.test(q)) {
      const m = q.match(/FROM\s+([a-zA-Z_]+)/i);
      const table = m ? this.db.tables.get(m[1]) : undefined;
      if (!table) return { results: [], success: true };
      let rows = Array.from(table.values());
      if (q.includes('user_id = ?')) {
        let idx = 0;
        const userId = this.values[idx++];
        rows = rows.filter((r) => r.user_id === userId);
        if (q.includes('key = ?')) {
          const key = this.values[idx++];
          rows = rows.filter((r) => r.key === key);
        }
        if (q.includes('blob_id = ?')) {
          const bid = this.values[idx++];
          rows = rows.filter((r) => r.blob_id === bid);
        } else if (/\bid\s+IN\s*\(/i.test(q)) {
          const idSet = new Set(this.values.slice(idx));
          rows = rows.filter((r) => idSet.has(r.id));
          idx = this.values.length;
        } else if (/\bday\s+IN\s*\(/i.test(q)) {
          const daySet = new Set(this.values.slice(idx));
          rows = rows.filter((r) => daySet.has(r.day));
          idx = this.values.length;
        } else if (/\bid\s*=\s*\?/i.test(q)) {
          const id = this.values[idx++];
          rows = rows.filter((r) => r.id === id);
        }
        if (q.includes('synced_at > ?')) {
          const cutoff = String(this.values[idx++]);
          rows = rows.filter((r) => String(r.synced_at ?? '') > cutoff);
        } else if (q.includes('updated_at > ?')) {
          const cutoff = String(this.values[idx++]);
          rows = rows.filter((r) => String(r.updated_at ?? '') > cutoff);
        }
        if (q.includes('deleted = 0')) {
          rows = rows.filter((r) => Number(r.deleted ?? 0) === 0);
        }
      } else if (q.includes('token = ?')) {
        rows = rows.filter((r) => r.token === this.values[0]);
      } else if (q.includes("key = 'google_refresh_token'")) {
        rows = rows.filter((r) => r.key === 'google_refresh_token');
      }
      if (/ORDER BY chunk_index ASC/i.test(q)) {
        rows.sort((a, b) => Number(a.chunk_index) - Number(b.chunk_index));
      }
      if (/LIMIT 1/i.test(q)) rows = rows.slice(0, 1);
      return { results: rows as T[], success: true };
    }

    if (/^INSERT\s/i.test(q)) {
      const m = q.match(/INTO\s+([a-zA-Z_]+)\s*\(([^)]+)\)/i);
      if (!m) return { results: [], success: true };
      const tableName = m[1];
      const table = this.db.tables.get(tableName);
      if (!table) return { results: [], success: true };
      const cols = m[2].split(',').map((c) => c.trim());
      const valueTupleMatch = q.match(/VALUES\s*\(([^)]+)\)/i);
      const exprs = valueTupleMatch
        ? valueTupleMatch[1].split(',').map((s) => s.trim())
        : cols.map(() => '?');
      const row: Record<string, unknown> = {};
      let vIdx = 0;
      for (let i = 0; i < cols.length; i++) {
        const expr = exprs[i] ?? '?';
        if (expr === '?') row[cols[i]] = this.values[vIdx++];
        else if (expr === 'NULL') row[cols[i]] = null;
        else if (/^\d+$/.test(expr)) row[cols[i]] = Number(expr);
        else row[cols[i]] = expr;
      }
      let pk = `${row.user_id}:${row.id}`;
      if (tableName === 'user_sessions') pk = String(row.token);
      else if (tableName === 'user_meta') pk = `${row.user_id}:${row.key}`;
      else if (tableName === 'stats') pk = `${row.user_id}:${row.day}`;
      else if (tableName === 'blob_chunks') pk = `${row.user_id}:${row.blob_id}:${row.chunk_index}`;
      table.set(pk, row);
      return { results: [], success: true };
    }

    if (/^DELETE\s/i.test(q)) {
      const m = q.match(/FROM\s+([a-zA-Z_]+)/i);
      const tableName = m?.[1];
      const table = tableName ? this.db.tables.get(tableName) : undefined;
      if (!table) return { results: [], success: true };
      if (tableName === 'blob_chunks') {
        const [uid, bid] = this.values;
        for (const [k, r] of table.entries()) {
          if (r.user_id === uid && r.blob_id === bid) table.delete(k);
        }
      } else if (tableName === 'user_sessions') {
        table.delete(String(this.values[0]));
      }
      return { results: [], success: true };
    }

    return { results: [], success: true };
  }
}

interface MockDriveFile {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  appProperties?: Record<string, string>;
  createdTime: string;
  content?: string;
}

function createMockDriveFetch(initialFiles: MockDriveFile[] = []) {
  const folderId = 'notes-drive-folder-1';
  const files: MockDriveFile[] = [
    {
      id: folderId,
      name: 'Slopnotes Backups',
      mimeType: 'application/vnd.google-apps.folder',
      createdTime: '2026-10-01T00:00:00Z',
    },
    ...initialFiles.map((f) => ({ ...f, parents: f.parents ?? [folderId] })),
  ];
  let seq = 1;

  const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method ?? 'GET';

    if (urlStr.includes('oauth2.googleapis.com/token')) {
      return new Response(
        JSON.stringify({ access_token: 'fresh-drive-token', expires_in: 3600 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (urlStr.includes('/drive/v3/files') && method === 'GET') {
      const u = new URL(urlStr);
      const q = u.searchParams.get('q') ?? '';
      if (q.includes("mimeType = 'application/vnd.google-apps.folder'")) {
        return new Response(
          JSON.stringify({ files: files.filter((f) => f.mimeType === 'application/vnd.google-apps.folder') }),
          { status: 200 },
        );
      }
      const listed = files
        .filter((f) => f.parents?.includes(folderId))
        .sort((a, b) => new Date(b.createdTime).getTime() - new Date(a.createdTime).getTime());
      return new Response(JSON.stringify({ files: listed }), { status: 200 });
    }

    if (urlStr.includes('/upload/drive/v3/files') && method === 'POST') {
      const bodyStr = String(init?.body ?? '');
      const metaMatch = bodyStr.match(/\{[\s\S]*?\}(?=\r\n--)/);
      const meta = metaMatch ? JSON.parse(metaMatch[0]) : {};
      const parts = bodyStr.split('\r\n\r\n');
      const jsonContent = parts[2]?.split('\r\n--')[0] ?? '';
      const id = `drive-file-${seq++}`;
      files.push({
        id,
        name: meta.name,
        mimeType: meta.mimeType,
        parents: meta.parents,
        appProperties: meta.appProperties,
        createdTime: new Date().toISOString(),
        content: jsonContent,
      });
      return new Response(JSON.stringify({ id }), { status: 200 });
    }

    if (urlStr.includes('/drive/v3/files/') && method === 'DELETE') {
      const id = urlStr.split('/').pop()!.split('?')[0];
      const idx = files.findIndex((f) => f.id === id);
      if (idx >= 0) files.splice(idx, 1);
      return new Response(null, { status: 204 });
    }

    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
  }) as unknown as typeof fetch;

  return { fetchFn, files };
}

function createAuthDelegationEnv(): NotesWorkerEnv {
  const db = new FakeNotesD1Database();
  const authWorker: NotesWorkerEnv['AUTH_WORKER'] = {
    fetch: async (input: Request | string, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.url);
      if (url.pathname === '/api/auth/google/status') {
        return new Response(
          JSON.stringify({ configured: true, clientIdConfigured: true, clientSecretConfigured: true }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.pathname === '/api/auth/me') {
        const auth = new Headers(init?.headers).get('Authorization');
        if (auth === 'Bearer shared-tok-1') {
          return new Response(
            JSON.stringify({
              authenticated: true,
              token: 'shared-tok-1',
              user: { id: 'usr_1', email: 'student@example.com' },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ authenticated: false }), { status: 200 });
      }
      if (url.pathname === '/api/auth/drive-token') {
        return new Response(
          JSON.stringify({ accessToken: 'delegated-drive-tok', expiresIn: 3600 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.pathname === '/api/auth/setup-token') {
        return new Response(
          JSON.stringify({ token: 'shared-tok-1', userId: 'usr_1', email: 'student@example.com' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.pathname === '/api/tasks/sync') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { tasks?: unknown[] };
        return new Response(
          JSON.stringify({
            ok: true,
            tasks: [
              ...(body.tasks ?? []),
              {
                id: 'sc_task_1',
                title: 'Review AC116 Lecture 5',
                space: 'uni',
                done: false,
                priority: 'high',
                subtasks: [],
                source: 'manual',
                sortOrder: 0,
                createdAt: 1000,
                updatedAt: 2000,
              },
            ],
            labels: [],
            syncedAt: 2000,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not found', { status: 404 });
    },
  };
  return { DB: db, AUTH_WORKER: authWorker };
}

describe('Slopnotes Worker', () => {
  it('serves /api/health, /api/version, /api/convert, and delegates /api/auth/* to AUTH_WORKER', async () => {
    const healthRes = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/health'),
      {},
    );
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({ ok: true, app: 'slopnotes', stage: 'prod' });

    const verRes = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/version'),
      { CF_VERSION_METADATA: { id: 'ver-prod-1', tag: 'v2' } },
    );
    expect(verRes.status).toBe(200);
    const verBody = (await verRes.json()) as { app: string; version: string };
    expect(verBody.app).toBe('slopnotes');
    expect(verBody.version).toBe('ver-prod-1');

    const env = createAuthDelegationEnv();
    const unauthConvRes = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/convert', {
        method: 'POST',
      }),
      {},
    );
    expect(unauthConvRes.status).toBe(401);
    expect(await unauthConvRes.json()).toEqual({ error: 'Sign in to convert documents' });

    const convRes = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/convert', {
        method: 'POST',
        headers: { Authorization: 'Bearer shared-tok-1' },
      }),
      env,
    );
    expect(convRes.status).toBe(200);
    expect(await convRes.json()).toEqual({ mode: 'client-fallback', supported: true });

    const statusRes = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/auth/google/status'),
      env,
    );
    expect(await statusRes.json()).toEqual({
      configured: true,
      clientIdConfigured: true,
      clientSecretConfigured: true,
    });

    const startRes = await handleNotesWorkerRequest(
      new Request(
        'https://slopnotes.recall-flashcards.workers.dev/api/auth/google/start?return_to=https://slopnotes.pages.dev',
      ),
      env,
    );
    expect(startRes.status).toBe(302);
    expect(startRes.headers.get('Location')).toBe(
      'https://recall.recall-flashcards.workers.dev/api/auth/google/start?return_to=https%3A%2F%2Fslopnotes.pages.dev',
    );

    const driveTokRes = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/auth/drive-token', {
        headers: { Authorization: 'Bearer shared-tok-1' },
      }),
      env,
    );
    expect(driveTokRes.status).toBe(200);
    expect(await driveTokRes.json()).toEqual({
      accessToken: 'delegated-drive-tok',
      expiresIn: 3600,
    });
  });

  it('redirects workers.dev frontend traffic 301 to https://slopnotes.pages.dev and serves localhost assets with CSP', async () => {
    const redir = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/'),
      {},
    );
    expect(redir.status).toBe(301);
    expect(redir.headers.get('Location')).toBe('https://slopnotes.pages.dev/');

    const localAsset = await handleNotesWorkerRequest(
      new Request('http://localhost:5174/'),
      {
        ASSETS: {
          fetch: async () => new Response('<html></html>', { status: 200 }),
        },
      },
    );
    expect(localAsset.status).toBe(200);
    expect(localAsset.headers.get('Content-Security-Policy')).toBe(NOTES_CSP);
  });

  it('syncs notebooks & pages across Device A (iPad) and Device B (PC/Phone) and triggers daily Drive backup once per day', async () => {
    const env = createAuthDelegationEnv();
    const { fetchFn, files } = createMockDriveFetch();

    // Device A pushes a notebook
    const syncA1 = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer shared-tok-1',
        },
        body: JSON.stringify({
          clientCursor: { hlc: '0', wallTime: 0 },
          changeset: {
            notebooks: [
              {
                id: 'nb_1',
                updatedAt: '0000000001000-0001-ipad',
                dataJson: JSON.stringify({
                  id: 'nb_1',
                  title: 'AC116 Notes',
                  coverColor: '#D97757',
                  order: 0,
                  createdAt: 1000,
                  updatedAt: '0000000001000-0001-ipad',
                }),
              },
            ],
            sections: [],
            pages: [],
            templates: [],
            stats: {},
          },
        }),
      }),
      env,
      fetchFn,
    );
    expect(syncA1.status).toBe(200);
    const bodyA1 = (await syncA1.json()) as { serverCursor: { hlc: string } };
    expect(files.filter((f) => f.mimeType === 'application/json')).toHaveLength(1);

    // Device B pulls with empty changeset and cursor '0'
    const syncB1 = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer shared-tok-1',
        },
        body: JSON.stringify({
          clientCursor: { hlc: '0', wallTime: 0 },
          changeset: { notebooks: [], sections: [], pages: [], templates: [], stats: {} },
        }),
      }),
      env,
      fetchFn,
    );
    expect(syncB1.status).toBe(200);
    const bodyB1 = (await syncB1.json()) as {
      changeset: { notebooks: Array<{ id: string }> };
    };
    expect(bodyB1.changeset.notebooks.map((n) => n.id)).toEqual(['nb_1']);
    // Same day: daily backup did not duplicate
    expect(files.filter((f) => f.mimeType === 'application/json')).toHaveLength(1);

    // Device B edits nb_1 and pushes
    const syncB2 = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer shared-tok-1',
        },
        body: JSON.stringify({
          clientCursor: bodyA1.serverCursor,
          changeset: {
            notebooks: [
              {
                id: 'nb_1',
                updatedAt: '0000000002000-0001-pc',
                dataJson: JSON.stringify({
                  id: 'nb_1',
                  title: 'AC116 Edited on PC',
                  coverColor: '#D97757',
                  order: 0,
                  createdAt: 1000,
                  updatedAt: '0000000002000-0001-pc',
                }),
              },
            ],
            sections: [],
            pages: [],
            templates: [],
            stats: {},
          },
        }),
      }),
      env,
      fetchFn,
    );
    expect(syncB2.status).toBe(200);

    // Device A pulls with its previous cursor and receives Device B's edit
    const syncA2 = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer shared-tok-1',
        },
        body: JSON.stringify({
          clientCursor: bodyA1.serverCursor,
          changeset: { notebooks: [], sections: [], pages: [], templates: [], stats: {} },
        }),
      }),
      env,
      fetchFn,
    );
    expect(syncA2.status).toBe(200);
    const bodyA2 = (await syncA2.json()) as {
      changeset: { notebooks: Array<{ id: string; dataJson: string }> };
    };
    expect(bodyA2.changeset.notebooks).toHaveLength(1);
    expect(JSON.parse(bodyA2.changeset.notebooks[0].dataJson).title).toBe('AC116 Edited on PC');
  });

  it('stores and retrieves multi-chunk binary blobs (>180 KB) via /api/blobs/:id', async () => {
    const env = createAuthDelegationEnv();
    const payload = new Uint8Array(210 * 1024);
    for (let i = 0; i < payload.length; i++) payload[i] = (i * 31) & 0xff;

    const putRes = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/blobs/blob_pdf_1', {
        method: 'PUT',
        headers: {
          Authorization: 'Bearer shared-tok-1',
          'Content-Type': 'application/pdf',
          'X-Blob-Name': encodeURIComponent('Lecture 1.pdf'),
        },
        body: payload,
      }),
      env,
    );
    expect(putRes.status).toBe(200);
    const putJson = (await putRes.json()) as { ok: boolean; chunkCount: number };
    expect(putJson.ok).toBe(true);
    expect(putJson.chunkCount).toBe(2);

    const headRes = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/blobs/blob_pdf_1', {
        method: 'HEAD',
        headers: { Authorization: 'Bearer shared-tok-1' },
      }),
      env,
    );
    expect(headRes.status).toBe(200);

    const getRes = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/blobs/blob_pdf_1', {
        method: 'GET',
        headers: { Authorization: 'Bearer shared-tok-1' },
      }),
      env,
    );
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get('Content-Type')).toBe('application/pdf');
    expect(decodeURIComponent(getRes.headers.get('X-Blob-Name')!)).toBe('Lecture 1.pdf');
    const outBytes = new Uint8Array(await getRes.arrayBuffer());
    expect(outBytes.length).toBe(payload.length);
    expect(outBytes[0]).toBe(payload[0]);
    expect(outBytes[payload.length - 1]).toBe(payload[payload.length - 1]);
  });

  it('enforces 10-day rolling retention in Slopnotes Backups and produces checksum-verified snapshots', async () => {
    const DAY_MS = 86_400_000;
    const now = Date.now();
    const seeded = Array.from({ length: 10 }, (_, idx) => {
      const day = idx + 1;
      const t = now - (11 - day) * DAY_MS;
      return {
        id: `snap-file-${day}`,
        name: `slopnotes-backup-day-${day}.json`,
        mimeType: 'application/json',
        appProperties: {
          app: 'slopnotes',
          snapshotId: `nb_snap_day_${day}`,
          createdAt: String(t),
        },
        createdTime: new Date(t).toISOString(),
      };
    });

    const { fetchFn, files } = createMockDriveFetch(seeded);
    const notesDb = new FakeNotesD1Database();
    const tokenDb = new FakeNotesD1Database();

    await tokenDb
      .prepare('INSERT INTO user_meta (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)')
      .bind('usr_1', 'google_refresh_token', 'refresh-tok-1', now)
      .run();

    await notesDb
      .prepare(
        'INSERT INTO notebooks (id, user_id, data_json, updated_at, deleted, deleted_at, synced_at) VALUES (?, ?, ?, ?, 0, NULL, ?)',
      )
      .bind(
        'nb_1',
        'usr_1',
        JSON.stringify({
          id: 'nb_1',
          title: 'Corporate Finance',
          coverColor: '#D97757',
          order: 0,
          createdAt: now,
          updatedAt: '0000000001000-0001-dev1',
        }),
        '0000000001000-0001-dev1',
        '0000000001000-0001-dev1',
      )
      .run();

    await runScheduledNotesDriveBackupsWithTokenSource(
      notesDb as any,
      tokenDb as any,
      { clientId: 'cid', clientSecret: 'csec' },
      fetchFn,
    );

    const jsonFiles = files.filter((f) => f.mimeType === 'application/json');
    expect(jsonFiles).toHaveLength(10);
    expect(jsonFiles.map((f) => f.id)).not.toContain('snap-file-1');

    const newest = jsonFiles.find((f) => f.id.startsWith('drive-file-'));
    expect(newest?.content).toBeTruthy();
    const verified = verifyNotesBackupSnapshot(JSON.parse(newest!.content!));
    expect(verified?.notebookCount).toBe(1);
    expect(verified?.state.notebooks[0].title).toBe('Corporate Finance');

    // Also verify direct runNotesDriveBackupForUser
    const directRes = await runNotesDriveBackupForUser(
      {
        DB: notesDb as any,
        GOOGLE_CLIENT_ID: 'cid',
        GOOGLE_CLIENT_SECRET: 'csec',
      },
      'usr_none',
      fetchFn,
    );
    expect(directRes.success).toBe(false);
  });

  it('proxies /api/tasks/sync to AUTH_WORKER when authenticated and rejects 401 otherwise', async () => {
    const env = createAuthDelegationEnv();
    const unauthRes = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/tasks/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tasks: [], shifts: [], labels: [] }),
      }),
      env,
    );
    expect(unauthRes.status).toBe(401);

    const authRes = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/tasks/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer shared-tok-1',
        },
        body: JSON.stringify({ tasks: [], shifts: [], labels: [] }),
      }),
      env,
    );
    expect(authRes.status).toBe(200);
    const body = (await authRes.json()) as { ok: boolean; tasks: Array<{ id: string; title: string }> };
    expect(body.ok).toBe(true);
    expect(body.tasks.map((t) => t.id)).toContain('sc_task_1');
  });

  it('syncs Gemini API key and model per authenticated user via /api/user-settings', async () => {
    const db = new FakeNotesD1Database();
    const env: NotesWorkerEnv = { DB: db as any };
    await db
      .prepare('INSERT INTO user_sessions (token, user_id, email, created_at) VALUES (?, ?, ?, ?)')
      .bind('tok-u1', 'user-1', 'u1@example.com', Date.now())
      .run();
    await db
      .prepare('INSERT INTO user_sessions (token, user_id, email, created_at) VALUES (?, ?, ?, ?)')
      .bind('tok-u2', 'user-2', 'u2@example.com', Date.now())
      .run();

    const unauth = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/user-settings', {
        method: 'GET',
      }),
      env,
    );
    expect(unauth.status).toBe(401);

    const putRes = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/user-settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok-u1',
        },
        body: JSON.stringify({
          geminiApiKey: 'AIzaTestSyncKey123',
          geminiModel: 'gemini-flash-lite-latest',
          updatedAt: 5000,
          force: true,
        }),
      }),
      env,
    );
    expect(putRes.status).toBe(200);

    const getU1 = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/user-settings', {
        method: 'GET',
        headers: { Authorization: 'Bearer tok-u1' },
      }),
      env,
    );
    expect(getU1.status).toBe(200);
    const u1Data = (await getU1.json()) as { geminiApiKey: string; geminiModel: string };
    expect(u1Data.geminiApiKey).toBe('AIzaTestSyncKey123');
    expect(u1Data.geminiModel).toBe('gemini-flash-lite-latest');

    const getU2 = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/user-settings', {
        method: 'GET',
        headers: { Authorization: 'Bearer tok-u2' },
      }),
      env,
    );
    const u2Data = (await getU2.json()) as { geminiApiKey: string };
    expect(u2Data.geminiApiKey).toBe('');
  });

  it('skips full-table scans on unchanged pull-only /api/sync and caches sessions', async () => {
    const db = new FakeNotesD1Database();
    const env: NotesWorkerEnv = { DB: db as any };
    await db
      .prepare('INSERT INTO user_sessions (token, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
      .bind('tok-fast', 'user-fast', 'fast@example.com', Date.now(), Date.now() + 1_000_000)
      .run();

    const executedSql: string[] = [];
    const origPrepare = db.prepare.bind(db);
    db.prepare = (sql: string) => {
      executedSql.push(sql.trim());
      return origPrepare(sql);
    };

    // 1. Initial push of 1 page
    const pushRes = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-fast' },
        body: JSON.stringify({
          clientCursor: { hlc: '0', wallTime: 0 },
          changeset: {
            notebooks: [],
            sections: [],
            pages: [
              {
                id: 'pg_1',
                notebookId: 'nb_1',
                sectionId: 'sec_1',
                title: 'Lecture 1',
                updatedAt: '0000000001000-0001-dev1',
                dataJson: JSON.stringify({ id: 'pg_1', title: 'Lecture 1' }),
              },
            ],
            templates: [],
            stats: {},
          },
        }),
      }),
      env,
    );
    expect(pushRes.status).toBe(200);
    const pushJson = (await pushRes.json()) as { serverCursor: { hlc: string } };
    // Should NOT have pre-scanned notebooks, sections, templates, or full pages without IN
    expect(executedSql.some((s) => s.includes('SELECT id, updated_at FROM notebooks'))).toBe(false);
    expect(executedSql.some((s) => s.includes('SELECT id, updated_at FROM pages WHERE user_id = ?') && !s.includes('IN'))).toBe(false);
    expect(executedSql.some((s) => s.includes('FROM pages WHERE user_id = ? AND id IN'))).toBe(true);

    // 2. Subsequent unchanged pull-only sync should touch ONLY user_meta (last_write_hlc), 0 table scans, 0 session DB hits
    executedSql.length = 0;
    const pullRes = await handleNotesWorkerRequest(
      new Request('https://slopnotes.recall-flashcards.workers.dev/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-fast' },
        body: JSON.stringify({
          clientCursor: { hlc: pushJson.serverCursor.hlc, wallTime: Date.now() },
          changeset: {
            notebooks: [],
            sections: [],
            pages: [],
            templates: [],
            stats: {},
          },
        }),
      }),
      env,
    );
    expect(pullRes.status).toBe(200);
    expect(executedSql.some((s) => s.includes('FROM user_sessions'))).toBe(false);
    expect(executedSql.some((s) => s.includes('FROM pages'))).toBe(false);
    expect(executedSql.some((s) => s.includes('FROM notebooks'))).toBe(false);
    expect(executedSql.some((s) => s.includes('FROM sections'))).toBe(false);
    expect(executedSql.some((s) => s.includes('FROM stats'))).toBe(false);
    expect(executedSql.some((s) => s.includes('INSERT OR REPLACE INTO user_meta'))).toBe(false);
    expect(executedSql.length).toBeGreaterThanOrEqual(1);
    expect(executedSql.length).toBeLessThanOrEqual(2);
    expect(executedSql.every((s) => s.includes('FROM user_meta WHERE user_id = ? AND key = ?'))).toBe(true);
  });
});
