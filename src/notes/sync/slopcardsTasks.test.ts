// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearMemoryFallbackForTests } from '../data/idbStore';
import {
  resetUploadedBlobCache,
  uploadNotesBlobToCloud,
} from './blobSync';
import {
  createLocalSlopcardsTask,
  hasPendingLocalSlopcardsTaskChanges,
  loadActiveSlopcardsTasks,
  mergeSlopcardsTasks,
  resetSlopcardsTasksSyncCursor,
  SLOPCARDS_TASKS_LAST_SYNC_KEY,
  softDeleteLocalSlopcardsTask,
  syncSlopcardsTasksWithCloud,
  toggleLocalSlopcardsTask,
  updateLocalSlopcardsTask,
  type SlopcardsTodoTask,
} from './slopcardsTasks';

describe('SlopCards To-Do Sync Store', () => {
  beforeEach(() => {
    clearMemoryFallbackForTests();
    resetUploadedBlobCache();
    resetSlopcardsTasksSyncCursor();
    window.localStorage.clear();
  });

  it('creates, toggles, and soft-deletes local to-dos cleanly', () => {
    const { task } = createLocalSlopcardsTask({
      title: 'Finish AC116 Tutorial',
      space: 'uni',
      priority: 'high',
      dueDate: '2026-12-01',
    });

    let active = loadActiveSlopcardsTasks();
    expect(active).toHaveLength(1);
    expect(active[0].title).toBe('Finish AC116 Tutorial');
    expect(active[0].done).toBe(false);

    toggleLocalSlopcardsTask(task.id);
    active = loadActiveSlopcardsTasks();
    expect(active[0].done).toBe(true);
    expect(active[0].completedAt).toBeTypeOf('number');

    softDeleteLocalSlopcardsTask(task.id);
    expect(loadActiveSlopcardsTasks()).toHaveLength(0);
  });

  it('merges local and remote SlopCards tasks using LWW updatedAt and sourceId deduplication', () => {
    const local: SlopcardsTodoTask[] = [
      {
        id: 't1',
        title: 'Local Old',
        space: 'uni',
        done: false,
        priority: 'medium',
        subtasks: [],
        source: 'manual',
        sortOrder: 0,
        createdAt: 100,
        updatedAt: 1000,
      },
    ];
    const remote: SlopcardsTodoTask[] = [
      {
        id: 't1',
        title: 'Remote Updated on SlopCards',
        space: 'uni',
        done: true,
        priority: 'high',
        subtasks: [],
        source: 'manual',
        sortOrder: 0,
        createdAt: 100,
        updatedAt: 2000,
      },
      {
        id: 't2',
        title: 'Created on SlopCards',
        space: 'work',
        done: false,
        priority: 'urgent',
        subtasks: [],
        source: 'manual',
        sortOrder: 1,
        createdAt: 1500,
        updatedAt: 1500,
      },
    ];

    const merged = mergeSlopcardsTasks(local, remote);
    expect(merged).toHaveLength(2);
    expect(merged.find((t) => t.id === 't1')?.title).toBe('Remote Updated on SlopCards');
    expect(merged.find((t) => t.id === 't1')?.done).toBe(true);
    expect(merged.find((t) => t.id === 't2')?.title).toBe('Created on SlopCards');
  });

  it('syncs tasks and labels with cloud endpoint and persists merged state', async () => {
    createLocalSlopcardsTask({ title: 'Local Notes Task', space: 'uni' });

    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          ok: true,
          tasks: [
            {
              id: 'remote_sc_1',
              title: 'SlopCards Study Goal',
              space: 'uni',
              done: false,
              priority: 'high',
              subtasks: [],
              source: 'manual',
              sortOrder: 0,
              createdAt: 1000,
              updatedAt: 5000,
            },
          ],
          labels: [
            { id: 'uni', name: 'Uni', color: 'coral', sortOrder: 0, updatedAt: 10 },
            { id: 'exams', name: 'Exams', color: 'rose', sortOrder: 3, updatedAt: 5000 },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const res = await syncSlopcardsTasksWithCloud('tok_abc', mockFetch);
    expect(res.ok).toBe(true);
    expect(res.status).toBe('synced');
    expect(res.tasks.map((t) => t.title)).toContain('SlopCards Study Goal');
    expect(res.tasks.map((t) => t.title)).toContain('Local Notes Task');
    expect(res.labels.map((l) => l.name)).toContain('Exams');

    // Second sync with no local changes sends empty arrays + lastSyncedAt and respects unchanged: true
    const secondFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const sent = JSON.parse(String(init?.body ?? '{}')) as {
        tasks: unknown[];
        labels: unknown[];
        lastSyncedAt?: number;
      };
      expect(sent.tasks).toHaveLength(0);
      expect(sent.labels).toHaveLength(0);
      expect(sent.lastSyncedAt).toBeGreaterThan(0);
      return new Response(
        JSON.stringify({ ok: true, unchanged: true, syncedAt: sent.lastSyncedAt }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;
    const res2 = await syncSlopcardsTasksWithCloud('tok_abc', secondFetch);
    expect(res2.ok).toBe(true);
    expect(res2.tasks.map((t) => t.title)).toContain('SlopCards Study Goal');
  });

  it('persists uploaded blob IDs in settings so HEAD /api/blobs/:id is not repeated across reloads', async () => {
    const fetchSpy = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'HEAD') {
        return new Response(null, { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    const ok1 = await uploadNotesBlobToCloud(
      {
        id: 'blob_pdf_1',
        name: 'lecture.pdf',
        mimeType: 'application/pdf',
        bytes: new Uint8Array([1, 2, 3]).buffer,
        createdAt: 1000,
      },
      'tok_blob',
      fetchSpy,
    );
    expect(ok1).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Second call (even after another reload where settings persist) skips HEAD completely
    const ok2 = await uploadNotesBlobToCloud(
      {
        id: 'blob_pdf_1',
        name: 'lecture.pdf',
        mimeType: 'application/pdf',
        bytes: new Uint8Array([1, 2, 3]).buffer,
        createdAt: 1000,
      },
      'tok_blob',
      fetchSpy,
    );
    expect(ok2).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('advances updatedAt monotonically past future server cursors so edits always sync and never revert', () => {
    const futureCursor = Date.now() + 365 * 86_400_000;
    window.localStorage.setItem(SLOPCARDS_TASKS_LAST_SYNC_KEY, String(futureCursor));

    const { task } = createLocalSlopcardsTask({ title: 'Future-safe task', space: 'uni' });
    expect(task.updatedAt).toBeGreaterThan(futureCursor);
    expect(hasPendingLocalSlopcardsTaskChanges()).toBe(true);

    const updated = updateLocalSlopcardsTask(task.id, { title: 'Edited future-safe task' });
    const found = updated.find((t) => t.id === task.id)!;
    expect(found.title).toBe('Edited future-safe task');
    expect(found.updatedAt).toBeGreaterThan(task.updatedAt);
  });
});
