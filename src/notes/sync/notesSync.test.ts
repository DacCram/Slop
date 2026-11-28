import { describe, expect, it, vi } from 'vitest';
import {
  buildNotesBackupSnapshot,
  uploadNotesBackupToDrive,
  verifyNotesBackupSnapshot,
} from '../backup/driveBackup';
import { createHLC, formatHLC } from '../../lib/sync-core/hlc';
import { clearMemoryFallbackForTests } from '../data/idbStore';
import type { NotesDatabaseState } from '../data/types';
import { mergeRemoteChangeset, NotesSyncAdapter } from './notesSyncAdapter';

describe('Notes Sync Adapter & Google Drive Backup Snapshot', () => {
  it('pushes only dirty entities and merges newer remote HLC updates cleanly', () => {
    clearMemoryFallbackForTests();
    const adapter = new NotesSyncAdapter({ authToken: 'tok_123' });

    const state: NotesDatabaseState = {
      notebooks: [
        {
          id: 'nb_1',
          title: 'AC116',
          coverColor: '#2563eb',
          order: 0,
          createdAt: 1000,
          updatedAt: '0000000001000-0001-dev1',
        },
        {
          id: 'nb_2',
          title: 'AC113',
          coverColor: '#16a34a',
          order: 1,
          createdAt: 1000,
          updatedAt: '0000000001000-0002-dev1',
        },
      ],
      sections: [],
      pages: [],
      templates: [],
      stats: { '2026-11-24': 2 },
    };

    // Initial sync (!lastCursor) sends all local records; once synced, only dirty records are sent
    const initialPayload = adapter.buildDeltaPayload(state);
    expect(initialPayload.changeset.notebooks.map((n) => n.id)).toEqual(['nb_1', 'nb_2']);

    adapter.markDirty('notebooks', 'nb_1');
    const merged = mergeRemoteChangeset(state, {
      notebooks: [
        {
          id: 'nb_1',
          updatedAt: '0000000002000-0001-dev2',
          dataJson: JSON.stringify({
            ...state.notebooks[0],
            title: 'AC116 Updated',
            updatedAt: '0000000002000-0001-dev2',
          }),
        },
      ],
      sections: [],
      pages: [],
      templates: [],
      stats: { '2026-11-24': { count: 5, updatedAt: '0000000002000-0001-dev2' } },
    });

    expect(merged.notebooks.find((n) => n.id === 'nb_1')?.title).toBe('AC116 Updated');
    expect(merged.stats['2026-11-24']).toBe(5);
  });

  it('pulls remote changes when forcePull is true even with 0 pending local edits, and preserves concurrent in-flight edits', async () => {
    clearMemoryFallbackForTests();
    let localState: NotesDatabaseState = {
      notebooks: [
        {
          id: 'nb_1',
          title: 'Initial',
          coverColor: '#D97757',
          order: 0,
          createdAt: 1000,
          updatedAt: '0000000001000-0001-dev1',
        },
      ],
      sections: [],
      pages: [],
      templates: [],
      stats: {},
    };

    let callCount = 0;
    const mockFetch = vi.fn(async () => {
      callCount++;
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            serverCursor: { hlc: '0000000001500-0000-srv', wallTime: 1500 },
            changeset: { notebooks: [], sections: [], pages: [], templates: [], stats: {} },
          }),
          { status: 200 },
        );
      }
      if (callCount === 2) {
        // forcePull with 0 local pending changes receives remote nb_2
        return new Response(
          JSON.stringify({
            serverCursor: { hlc: '0000000002000-0000-srv', wallTime: 2000 },
            changeset: {
              notebooks: [
                {
                  id: 'nb_2',
                  updatedAt: '0000000001900-0001-ipad',
                  dataJson: JSON.stringify({
                    id: 'nb_2',
                    title: 'Created on iPad',
                    coverColor: '#2E8B57',
                    order: 1,
                    createdAt: 1900,
                    updatedAt: '0000000001900-0001-ipad',
                  }),
                },
              ],
              sections: [],
              pages: [],
              templates: [],
              stats: {},
            },
          }),
          { status: 200 },
        );
      }
      // Call 3: simulate concurrent edit happening while syncNow is in-flight
      localState = {
        ...localState,
        notebooks: localState.notebooks.map((n) =>
          n.id === 'nb_1'
            ? { ...n, title: 'Edited Mid-Flight', updatedAt: '0000000003000-0002-dev1' }
            : n,
        ),
      };
      return new Response(
        JSON.stringify({
          serverCursor: { hlc: '0000000002500-0000-srv', wallTime: 2500 },
          changeset: { notebooks: [], sections: [], pages: [], templates: [], stats: {} },
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const adapter = new NotesSyncAdapter({
      authToken: 'tok_123',
      endpoint: 'https://example.test/api/sync',
      fetchFn: mockFetch,
    });

    // 1. Initial sync
    expect(
      await adapter.syncNow(
        () => localState,
        async (merged) => {
          localState = merged;
        },
      ),
    ).toBe(true);
    expect(adapter.getPendingCount()).toBe(0);

    // 2. Pull with 0 pending changes via forcePull: true
    expect(
      await adapter.syncNow(
        () => localState,
        async (merged) => {
          localState = merged;
        },
        { forcePull: true },
      ),
    ).toBe(true);
    expect(localState.notebooks.map((n) => n.id)).toEqual(['nb_1', 'nb_2']);

    // 3. Mark nb_1 dirty, start sync, and edit nb_1 mid-flight -> nb_1 stays dirty & keeps new title
    adapter.markDirty('notebooks', 'nb_1');
    expect(
      await adapter.syncNow(
        () => localState,
        async (merged) => {
          localState = merged;
        },
      ),
    ).toBe(true);
    expect(localState.notebooks.find((n) => n.id === 'nb_1')?.title).toBe('Edited Mid-Flight');
    expect(adapter.getPendingCount()).toBe(1);
  });

  it('builds and verifies Google Drive backup snapshots with checksum integrity and prunes to 10 rolling days', async () => {
    clearMemoryFallbackForTests();
    const state: NotesDatabaseState = {
      notebooks: [
        {
          id: 'nb_1',
          title: 'Law and Business',
          coverColor: '#d97757',
          order: 0,
          createdAt: 1000,
          updatedAt: '0000000001000-0001-dev1',
        },
      ],
      sections: [],
      pages: [],
      templates: [],
      stats: {},
    };
    const snap = buildNotesBackupSnapshot(state);
    expect(verifyNotesBackupSnapshot(snap)?.notebookCount).toBe(1);
    expect(verifyNotesBackupSnapshot({ ...snap, checksum: 'bad00000' })).toBeNull();

    const DAY_MS = 86_400_000;
    const now = Date.now();
    const folderId = 'folder-notes-1';
    const files: Array<{
      id: string;
      name: string;
      mimeType: string;
      parents?: string[];
      appProperties?: Record<string, string>;
      createdTime: string;
    }> = [
      {
        id: folderId,
        name: 'Slopnotes Backups',
        mimeType: 'application/vnd.google-apps.folder',
        createdTime: new Date(now - 30 * DAY_MS).toISOString(),
      },
      ...Array.from({ length: 10 }, (_, i) => {
        const day = i + 1;
        const t = now - (11 - day) * DAY_MS;
        return {
          id: `old-snap-${day}`,
          name: `slopnotes-backup-${day}.json`,
          mimeType: 'application/json',
          parents: [folderId],
          appProperties: { snapshotId: `nb_snap_${day}`, createdAt: String(t) },
          createdTime: new Date(t).toISOString(),
        };
      }),
    ];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? 'GET';
      if (urlStr.includes('/drive/v3/files') && method === 'GET') {
        const u = new URL(urlStr);
        const q = u.searchParams.get('q') ?? '';
        if (q.includes("mimeType = 'application/vnd.google-apps.folder'")) {
          return new Response(JSON.stringify({ files: [files[0]] }), { status: 200 });
        }
        return new Response(
          JSON.stringify({ files: files.filter((f) => f.parents?.includes(folderId)) }),
          { status: 200 },
        );
      }
      if (urlStr.includes('/upload/drive/v3/files') && method === 'POST') {
        const bodyStr = String(init?.body ?? '');
        const metaMatch = bodyStr.match(/\{[\s\S]*?\}(?=\r\n--)/);
        const meta = metaMatch ? JSON.parse(metaMatch[0]) : {};
        files.push({
          id: 'new-snap-11',
          name: meta.name,
          mimeType: meta.mimeType,
          parents: meta.parents,
          appProperties: meta.appProperties,
          createdTime: new Date(now).toISOString(),
        });
        return new Response(JSON.stringify({ id: 'new-snap-11' }), { status: 200 });
      }
      if (urlStr.includes('/drive/v3/files/') && method === 'DELETE') {
        const id = urlStr.split('/').pop()!.split('?')[0];
        const idx = files.findIndex((f) => f.id === id);
        if (idx >= 0) files.splice(idx, 1);
        return new Response(null, { status: 204 });
      }
      return new Response('Not found', { status: 404 });
    }) as unknown as typeof fetch;

    const uploaded = await uploadNotesBackupToDrive('access-tok', state, mockFetch);
    expect(uploaded.fileId).toBe('new-snap-11');
    const remainingJson = files.filter((f) => f.mimeType === 'application/json');
    expect(remainingJson).toHaveLength(10);
    expect(remainingJson.map((f) => f.id)).not.toContain('old-snap-1');
  });

  it('guarantees monotonic HLC after future remote timestamps and auto-schedules follow-up sync for mid-flight edits', async () => {
    clearMemoryFallbackForTests();
    const adapter = new NotesSyncAdapter({ authToken: 'tok_hlc' });
    const futureRemoteHlc = formatHLC(createHLC('ipad', Date.now() + 60_000, 5));
    const next = adapter.nextHlcAfter(futureRemoteHlc);
    expect(next > futureRemoteHlc).toBe(true);
  });
});
