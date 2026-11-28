import { describe, expect, it } from 'vitest';
import { FakeD1Database } from '../../worker/fakeD1';
import { handleWorkerRequest } from '../../worker/index';
import type { WorkerEnv } from '../../worker/types';
import { deriveUserId } from '../../worker/auth';

function createTestEnv(overrides?: Partial<WorkerEnv>): WorkerEnv {
  return {
    DB: new FakeD1Database(),
    STUDENT_EMAIL: 'student@example.com',
    APP_MASTER_KEY: 'master-key',
    TASKS_IMPORT_TOKEN: 'wednesday-roundup-secret-token',
    ...overrides,
  };
}

describe('Worker Tasks Import (/api/tasks/import) & Sync (/api/tasks/sync)', () => {
  it('rejects unauthenticated or misconfigured requests to /api/tasks/import', async () => {
    const envNoSecret = createTestEnv({ TASKS_IMPORT_TOKEN: undefined });
    const res503 = await handleWorkerRequest(
      new Request('https://recall.recall-flashcards.workers.dev/api/tasks/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer anything' },
        body: JSON.stringify({ tasks: [] }),
      }),
      envNoSecret,
    );
    expect(res503.status).toBe(503);

    const env = createTestEnv();
    const res401 = await handleWorkerRequest(
      new Request('https://recall.recall-flashcards.workers.dev/api/tasks/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong-token' },
        body: JSON.stringify({ tasks: [] }),
      }),
      env,
    );
    expect(res401.status).toBe(401);
  });

  it('imports Uni deadlines, deduplicates on sourceId, updates changed items, and leaves missing items intact', async () => {
    const env = createTestEnv();
    const req1 = new Request('https://recall.recall-flashcards.workers.dev/api/tasks/import', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer wednesday-roundup-secret-token',
      },
      body: JSON.stringify({
        tasks: [
          {
            title: 'AC116 Problem Set 4',
            due: '2026-11-27T23:59:00Z',
            space: 'uni',
            source: 'blackboard',
            sourceId: 'bb-ac116-ps4',
          },
          {
            title: 'Law & Business Case Brief',
            dueDate: '2026-11-29',
            dueTime: '17:00',
            space: 'uni',
            source: 'email',
            sourceId: 'gmail-msg-991',
          },
        ],
      }),
    });

    const res1 = await handleWorkerRequest(req1, env);
    expect(res1.status).toBe(200);
    const body1 = await res1.json();
    expect(body1).toMatchObject({ ok: true, created: 2, updated: 0, unchanged: 0, total: 2 });

    // Re-post same payload + updated title/due on first item, while omitting second item
    const req2 = new Request('https://recall.recall-flashcards.workers.dev/api/tasks/import', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer wednesday-roundup-secret-token',
      },
      body: JSON.stringify({
        tasks: [
          {
            title: 'AC116 Problem Set 4 (Extended)',
            due: '2026-11-28T23:59:00Z',
            space: 'uni',
            source: 'blackboard',
            sourceId: 'bb-ac116-ps4',
          },
        ],
      }),
    });

    const res2 = await handleWorkerRequest(req2, env);
    expect(res2.status).toBe(200);
    const body2 = await res2.json();
    expect(body2).toMatchObject({ ok: true, created: 0, updated: 1, unchanged: 0, total: 1 });

    // Repeat identical call -> idempotent (0 created, 0 updated, 1 unchanged)
    const req3 = new Request('https://recall.recall-flashcards.workers.dev/api/tasks/import', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer wednesday-roundup-secret-token',
      },
      body: JSON.stringify({
        tasks: [
          {
            title: 'AC116 Problem Set 4 (Extended)',
            due: '2026-11-28T23:59:00Z',
            space: 'uni',
            source: 'blackboard',
            sourceId: 'bb-ac116-ps4',
          },
        ],
      }),
    });
    const res3 = await handleWorkerRequest(req3, env);
    const body3 = await res3.json();
    expect(body3).toMatchObject({ ok: true, created: 0, updated: 0, unchanged: 1 });

    // Verify both tasks remain in D1 (omitted gmail-msg-991 was NOT deleted)
    const userId = deriveUserId('student@example.com');
    const tasksTable = env.DB.tables.get('tasks')!;
    const userTasks = Array.from(tasksTable.values()).filter((r) => r.user_id === userId);
    expect(userTasks).toHaveLength(2);
    const ps4 = userTasks.find((r) => r.source_id === 'bb-ac116-ps4');
    expect(ps4?.title).toBe('AC116 Problem Set 4 (Extended)');
    expect(ps4?.due_date).toBe('2026-11-28');
    expect(ps4?.due_time).toBe('23:59');
  });

  it('syncs imported tasks and client tasks/shifts via authenticated /api/tasks/sync', async () => {
    const env = createTestEnv();
    const userId = deriveUserId('student@example.com');
    const sessionToken = 'tok-student-sync';
    await env.DB.prepare(
      'INSERT INTO user_sessions (token, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    )
      .bind(sessionToken, userId, 'student@example.com', Date.now(), Date.now() + 1_000_000)
      .run();

    // 1. Import via roundup
    await handleWorkerRequest(
      new Request('https://recall.recall-flashcards.workers.dev/api/tasks/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer wednesday-roundup-secret-token',
        },
        body: JSON.stringify({
          tasks: [
            {
              title: 'Blackboard Quiz 3',
              dueDate: '2026-11-26',
              space: 'uni',
              source: 'blackboard',
              sourceId: 'bb-quiz-3',
            },
          ],
        }),
      }),
      env,
    );

    // 2. Client syncs local task + Code Ninjas shift and pulls imported Blackboard Quiz 3
    const syncRes = await handleWorkerRequest(
      new Request('https://recall.recall-flashcards.workers.dev/api/tasks/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          tasks: [
            {
              id: 'local-1',
              title: 'Prep Code Ninjas lesson',
              space: 'work',
              done: false,
              priority: 'medium',
              subtasks: [],
              source: 'manual',
              sortOrder: 0,
              createdAt: 1000,
              updatedAt: 1000,
            },
            {
              id: 'local-note',
              title: 'Quick unlabeled note',
              space: '',
              done: false,
              priority: 'medium',
              subtasks: [],
              source: 'manual',
              sortOrder: 1,
              createdAt: 1001,
              updatedAt: 1001,
            },
          ],
          shifts: [
            {
              id: 'shift-1',
              title: 'Code Ninjas',
              daysOfWeek: [3, 5],
              startTime: '16:00',
              endTime: '19:00',
              updatedAt: 1000,
            },
          ],
          labels: [
            {
              id: 'gym',
              name: 'Gym',
              color: 'violet',
              sortOrder: 3,
              updatedAt: 1000,
            },
          ],
        }),
      }),
      env,
    );

    expect(syncRes.status).toBe(200);
    const syncData = await syncRes.json();
    expect(syncData.ok).toBe(true);
    expect(syncData.tasks).toHaveLength(3);
    expect(syncData.tasks.some((t: any) => t.sourceId === 'bb-quiz-3')).toBe(true);
    expect(syncData.tasks.find((t: any) => t.id === 'local-note')?.space).toBe('');
    expect(syncData.shifts).toHaveLength(1);
    expect(syncData.shifts[0].title).toBe('Code Ninjas');
    expect(syncData.labels).toHaveLength(1);
    expect(syncData.labels[0].name).toBe('Gym');

    // 3. Unchanged pull with lastSyncedAt skips tasks & work_shifts reads completely
    const queriesAfter: string[] = [];
    const origPrepare = env.DB.prepare.bind(env.DB);
    env.DB.prepare = (sql: string) => {
      queriesAfter.push(sql.trim());
      return origPrepare(sql);
    };

    const unchangedRes = await handleWorkerRequest(
      new Request('https://recall.recall-flashcards.workers.dev/api/tasks/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          tasks: [],
          shifts: [],
          labels: [],
          lastSyncedAt: syncData.syncedAt,
        }),
      }),
      env,
    );
    expect(unchangedRes.status).toBe(200);
    const unchangedData = await unchangedRes.json();
    expect(unchangedData.unchanged).toBe(true);
    expect(queriesAfter.some((q) => q.includes('FROM tasks'))).toBe(false);
    expect(queriesAfter.some((q) => q.includes('FROM work_shifts'))).toBe(false);
  });
});
