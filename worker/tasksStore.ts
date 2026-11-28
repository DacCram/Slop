import type { TodoTask, TaskLabel, TaskSpace, TaskSource, WorkShift } from '../src/lib/tasks/types';
import type { D1Database, D1PreparedStatement, WorkerEnv } from './types';
import { deriveUserId } from './auth';

const TASKS_VERSION_KEY = 'tasks_version';
const ID_LOOKUP_CHUNK_SIZE = 90;
const BATCH_WRITE_CHUNK_SIZE = 100;

async function getTasksVersion(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare('SELECT value FROM user_meta WHERE user_id = ? AND key = ?')
    .bind(userId, TASKS_VERSION_KEY)
    .first<{ value: string }>();
  const parsed = row?.value ? Number(row.value) : 0;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function makeBumpTasksVersionStmt(
  db: D1Database,
  userId: string,
  version: number,
): D1PreparedStatement {
  return db
    .prepare('INSERT OR REPLACE INTO user_meta (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)')
    .bind(userId, TASKS_VERSION_KEY, String(version), version);
}

async function execBatchStatements(
  db: D1Database,
  statements: D1PreparedStatement[],
): Promise<void> {
  for (let i = 0; i < statements.length; i += BATCH_WRITE_CHUNK_SIZE) {
    await db.batch(statements.slice(i, i + BATCH_WRITE_CHUNK_SIZE));
  }
}

export interface D1TaskRow {
  id: string;
  user_id: string;
  title: string;
  details: string | null;
  space: string;
  done: number;
  completed_at: number | null;
  completed_day: string | null;
  due_date: string | null;
  due_time: string | null;
  reminder_minutes_before: number | null;
  recurrence_json: string | null;
  priority: string;
  effort: string;
  estimated_minutes: number | null;
  subtasks_json: string | null;
  linked_deck_id: string | null;
  source: string;
  source_id: string | null;
  sort_order: number;
  focused_minutes: number;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

export interface D1WorkShiftRow {
  id: string;
  user_id: string;
  title: string;
  date: string | null;
  days_of_week_json: string | null;
  start_time: string;
  end_time: string;
  notes: string | null;
  updated_at: number;
  deleted_at: number | null;
}

export interface ImportedTaskPayload {
  title: string;
  due?: string;
  dueDate?: string;
  dueTime?: string;
  space?: string;
  source?: string;
  sourceId: string;
  details?: string;
  priority?: string;
  effort?: string;
  sourceUpdatedAt?: number;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

function parseDueFields(item: ImportedTaskPayload): { dueDate: string | null; dueTime: string | null } {
  let dueDate: string | null = null;
  let dueTime: string | null = null;

  if (typeof item.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(item.dueDate.trim())) {
    const trimmed = item.dueDate.trim();
    dueDate = trimmed.slice(0, 10);
    const timePart = trimmed.match(/T(\d{2}:\d{2})/);
    if (timePart) dueTime = timePart[1];
  } else if (typeof item.due === 'string' && item.due.trim().length > 0) {
    const trimmed = item.due.trim();
    const dateMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
    if (dateMatch) dueDate = dateMatch[1];
    const timeMatch = trimmed.match(/[T\s](\d{2}:\d{2})/);
    if (timeMatch) dueTime = timeMatch[1];
  }

  if (typeof item.dueTime === 'string' && /^\d{2}:\d{2}$/.test(item.dueTime.trim())) {
    dueTime = item.dueTime.trim();
  }

  return { dueDate, dueTime };
}

function normalizeSpace(space: unknown, fallback: TaskSpace = ''): TaskSpace {
  if (typeof space !== 'string') return fallback;
  const s = space.trim().toLowerCase();
  if (s === '') return '';
  if (/^[a-z0-9_-]{1,48}$/.test(s)) return s;
  return fallback;
}

function normalizeSource(source: unknown): TaskSource {
  const s = typeof source === 'string' ? source.trim().toLowerCase() : '';
  if (s === 'email' || s === 'blackboard') return s;
  return 'blackboard';
}

function rowToTodoTask(r: D1TaskRow): TodoTask {
  return {
    id: r.id,
    title: r.title,
    details: r.details ?? undefined,
    space: normalizeSpace(r.space),
    done: r.done === 1,
    completedAt: r.completed_at ?? undefined,
    completedDay: r.completed_day ?? undefined,
    dueDate: r.due_date ?? undefined,
    dueTime: r.due_time ?? undefined,
    reminderMinutesBefore: r.reminder_minutes_before ?? null,
    recurrence: r.recurrence_json ? JSON.parse(r.recurrence_json) : null,
    priority: (r.priority as TodoTask['priority']) || 'medium',
    effort: (r.effort as TodoTask['effort']) || 'quick',
    estimatedMinutes: r.estimated_minutes ?? undefined,
    subtasks: r.subtasks_json ? JSON.parse(r.subtasks_json) : [],
    linkedDeckId: r.linked_deck_id ?? null,
    source: (r.source as TaskSource) || 'manual',
    sourceId: r.source_id ?? null,
    sortOrder: r.sort_order ?? 0,
    focusedMinutes: r.focused_minutes ?? 0,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at ?? null,
  };
}

function rowToWorkShift(r: D1WorkShiftRow): WorkShift {
  return {
    id: r.id,
    title: r.title,
    date: r.date ?? undefined,
    daysOfWeek: r.days_of_week_json ? JSON.parse(r.days_of_week_json) : undefined,
    startTime: r.start_time,
    endTime: r.end_time,
    notes: r.notes ?? undefined,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at ?? null,
  };
}

export async function handleTasksImport(
  request: Request,
  env: WorkerEnv,
  cors: Record<string, string>,
): Promise<Response> {
  const expectedToken = env.TASKS_IMPORT_TOKEN?.trim();
  if (!expectedToken) {
    return new Response(
      JSON.stringify({ error: 'TASKS_IMPORT_TOKEN secret is not configured on Worker' }),
      { status: 503, headers: { 'Content-Type': 'application/json', ...cors } },
    );
  }

  const authHeader = request.headers.get('Authorization')?.trim() ?? '';
  const suppliedToken = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : authHeader;

  if (!suppliedToken || !timingSafeEqualStr(suppliedToken, expectedToken)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', ...cors },
    });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Malformed JSON body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', ...cors },
    });
  }

  const rawList = Array.isArray(rawBody)
    ? rawBody
    : rawBody && typeof rawBody === 'object' && Array.isArray((rawBody as { tasks?: unknown }).tasks)
      ? (rawBody as { tasks: unknown[] }).tasks
      : null;

  if (!rawList) {
    return new Response(
      JSON.stringify({ error: 'Request body must be an array or { tasks: [...] }' }),
      { status: 400, headers: { 'Content-Type': 'application/json', ...cors } },
    );
  }

  const userId = deriveUserId(env.STUDENT_EMAIL || 'student@recall.local');
  const now = Date.now();
  let created = 0;
  let updated = 0;
  let unchanged = 0;

  for (let idx = 0; idx < rawList.length; idx++) {
    const item = rawList[idx] as Partial<ImportedTaskPayload>;
    if (
      !item ||
      typeof item !== 'object' ||
      typeof item.title !== 'string' ||
      !item.title.trim() ||
      typeof item.sourceId !== 'string' ||
      !item.sourceId.trim()
    ) {
      return new Response(
        JSON.stringify({ error: `Invalid task at index ${idx}: title and sourceId are required` }),
        { status: 400, headers: { 'Content-Type': 'application/json', ...cors } },
      );
    }

    const title = item.title.trim();
    const sourceId = item.sourceId.trim();
    const space = normalizeSpace(item.space, 'uni');
    const source = normalizeSource(item.source);
    const { dueDate, dueTime } = parseDueFields(item as ImportedTaskPayload);
    const details = typeof item.details === 'string' && item.details.trim() ? item.details.trim() : null;

    const existing = await env.DB.prepare(
      'SELECT * FROM tasks WHERE user_id = ? AND source_id = ?',
    )
      .bind(userId, sourceId)
      .first<D1TaskRow>();

    if (!existing) {
      const id = `imp_${sourceId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)}_${now.toString(36)}`;
      const reminderDefault = dueDate ? 60 : null;
      const priority = typeof item.priority === 'string' ? item.priority : 'medium';
      const effort = typeof item.effort === 'string' ? item.effort : 'deep';
      const estMins = effort === 'quick' ? 15 : 45;
      const updatedAtVal =
        item.sourceUpdatedAt && Number.isFinite(item.sourceUpdatedAt) ? item.sourceUpdatedAt : now;
      await env.DB.prepare(
        `INSERT INTO tasks (
          id, user_id, title, details, space, done, completed_at, completed_day,
          due_date, due_time, reminder_minutes_before, recurrence_json, priority, effort,
          estimated_minutes, subtasks_json, linked_deck_id, source, source_id,
          sort_order, focused_minutes, created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          id,
          userId,
          title,
          details,
          space,
          0,
          null,
          null,
          dueDate,
          dueTime,
          reminderDefault,
          null,
          priority,
          effort,
          estMins,
          '[]',
          null,
          source,
          sourceId,
          -(now + idx),
          0,
          now,
          updatedAtVal,
          null,
        )
        .run();
      created++;
    } else {
      // Out-of-order guard: if caller supplies an older sourceUpdatedAt than what we have, skip
      if (
        typeof item.sourceUpdatedAt === 'number' &&
        Number.isFinite(item.sourceUpdatedAt) &&
        item.sourceUpdatedAt < existing.updated_at
      ) {
        unchanged++;
        continue;
      }

      const nextDetails = details !== null ? details : existing.details;
      const changed =
        existing.title !== title ||
        existing.due_date !== dueDate ||
        existing.due_time !== dueTime ||
        existing.space !== space ||
        existing.source !== source ||
        existing.details !== nextDetails;

      if (!changed) {
        unchanged++;
        continue;
      }

      const nextUpdatedAt =
        typeof item.sourceUpdatedAt === 'number' && Number.isFinite(item.sourceUpdatedAt)
          ? Math.max(now, item.sourceUpdatedAt)
          : now;

      await env.DB.prepare(
        `UPDATE tasks
         SET title = ?, details = ?, due_date = ?, due_time = ?, space = ?, source = ?, updated_at = ?
         WHERE user_id = ? AND id = ?`,
      )
        .bind(title, nextDetails, dueDate, dueTime, space, source, nextUpdatedAt, userId, existing.id)
        .run();
      updated++;
    }
  }

  if (created > 0 || updated > 0) {
    await makeBumpTasksVersionStmt(env.DB, userId, Math.max(now, Date.now())).run();
  }

  return new Response(
    JSON.stringify({ ok: true, created, updated, unchanged, total: rawList.length }),
    { status: 200, headers: { 'Content-Type': 'application/json', ...cors } },
  );
}

function parseStoredLabels(raw: string | null | undefined): TaskLabel[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TaskLabel[]) : [];
  } catch {
    return [];
  }
}

export async function syncTasksAndShiftsWithD1(
  db: D1Database,
  userId: string,
  incomingTasks: TodoTask[],
  incomingShifts: WorkShift[],
  incomingLabels: TaskLabel[] = [],
  lastSyncedAt?: number,
): Promise<{
  unchanged?: boolean;
  incremental?: boolean;
  tasks?: TodoTask[];
  shifts?: WorkShift[];
  labels?: TaskLabel[];
  syncedAt: number;
}> {
  const hasLastSync = typeof lastSyncedAt === 'number' && Number.isFinite(lastSyncedAt) && lastSyncedAt > 0;
  const hasIncoming =
    incomingTasks.length > 0 || incomingShifts.length > 0 || incomingLabels.length > 0;

  // Fast-path: zero-change pull when client already has a cursor
  let serverVersion = 0;
  if (hasLastSync) {
    serverVersion = await getTasksVersion(db, userId);
    if (!hasIncoming && serverVersion > 0 && lastSyncedAt >= serverVersion) {
      return { unchanged: true, syncedAt: serverVersion };
    }
    if (!hasIncoming && serverVersion > 0 && lastSyncedAt < serverVersion) {
      const [taskDeltaRes, shiftDeltaRes, labelMeta] = await Promise.all([
        db
          .prepare('SELECT * FROM tasks WHERE user_id = ? AND updated_at > ?')
          .bind(userId, lastSyncedAt)
          .all<D1TaskRow>(),
        db
          .prepare('SELECT * FROM work_shifts WHERE user_id = ? AND updated_at > ?')
          .bind(userId, lastSyncedAt)
          .all<D1WorkShiftRow>(),
        db
          .prepare('SELECT value FROM user_meta WHERE user_id = ? AND key = ?')
          .bind(userId, 'task_labels')
          .first<{ value: string }>(),
      ]);
      return {
        incremental: true,
        tasks: (taskDeltaRes.results ?? []).map(rowToTodoTask),
        shifts: (shiftDeltaRes.results ?? []).map(rowToWorkShift),
        labels: parseStoredLabels(labelMeta?.value),
        syncedAt: serverVersion,
      };
    }
  }

  const writeStatements: D1PreparedStatement[] = [];
  let maxWrittenUpdatedAt = 0;

  // 1. Tasks
  const validIncomingTasks = incomingTasks.filter(
    (t) => t && typeof t.id === 'string' && typeof t.title === 'string',
  );
  const existingTasksById = new Map<string, D1TaskRow>();
  const existingTaskIdBySource = new Map<string, string>();
  let loadedFullTasks = false;

  if (!hasLastSync || serverVersion === 0) {
    const existingTaskRes = await db
      .prepare('SELECT * FROM tasks WHERE user_id = ?')
      .bind(userId)
      .all<D1TaskRow>();
    loadedFullTasks = true;
    for (const r of existingTaskRes.results ?? []) {
      existingTasksById.set(r.id, r);
      if (r.source_id) existingTaskIdBySource.set(r.source_id, r.id);
    }
  } else if (validIncomingTasks.length > 0) {
    const taskIds = Array.from(new Set(validIncomingTasks.map((t) => t.id)));
    for (let i = 0; i < taskIds.length; i += ID_LOOKUP_CHUNK_SIZE) {
      const chunk = taskIds.slice(i, i + ID_LOOKUP_CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(', ');
      const res = await db
        .prepare(`SELECT * FROM tasks WHERE user_id = ? AND id IN (${placeholders})`)
        .bind(userId, ...chunk)
        .all<D1TaskRow>();
      for (const r of res.results ?? []) {
        existingTasksById.set(r.id, r);
        if (r.source_id) existingTaskIdBySource.set(r.source_id, r.id);
      }
    }
    const sourceIds = Array.from(
      new Set(
        validIncomingTasks
          .map((t) => t.sourceId)
          .filter((sid): sid is string => typeof sid === 'string' && sid.length > 0),
      ),
    );
    for (let i = 0; i < sourceIds.length; i += ID_LOOKUP_CHUNK_SIZE) {
      const chunk = sourceIds.slice(i, i + ID_LOOKUP_CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(', ');
      const res = await db
        .prepare(`SELECT * FROM tasks WHERE user_id = ? AND source_id IN (${placeholders})`)
        .bind(userId, ...chunk)
        .all<D1TaskRow>();
      for (const r of res.results ?? []) {
        existingTasksById.set(r.id, r);
        if (r.source_id) existingTaskIdBySource.set(r.source_id, r.id);
      }
    }
  }

  for (const t of validIncomingTasks) {
    const matchedId = (t.sourceId && existingTaskIdBySource.get(t.sourceId)) || t.id;
    const existing = existingTasksById.get(matchedId);
    if (existing && t.updatedAt <= existing.updated_at) continue;

    const updatedAtVal = t.updatedAt ?? Date.now();
    if (updatedAtVal > maxWrittenUpdatedAt) maxWrittenUpdatedAt = updatedAtVal;

    const rowToSave: D1TaskRow = {
      id: matchedId,
      user_id: userId,
      title: t.title,
      details: t.details ?? null,
      space: normalizeSpace(t.space),
      done: t.done ? 1 : 0,
      completed_at: t.completedAt ?? null,
      completed_day: t.completedDay ?? null,
      due_date: t.dueDate ?? null,
      due_time: t.dueTime ?? null,
      reminder_minutes_before: t.reminderMinutesBefore ?? null,
      recurrence_json: t.recurrence ? JSON.stringify(t.recurrence) : null,
      priority: t.priority ?? 'medium',
      effort: t.effort ?? 'quick',
      estimated_minutes: t.estimatedMinutes ?? null,
      subtasks_json: JSON.stringify(t.subtasks ?? []),
      linked_deck_id: t.linkedDeckId ?? null,
      source: t.source ?? 'manual',
      source_id: t.sourceId ?? null,
      sort_order: t.sortOrder ?? 0,
      focused_minutes: t.focusedMinutes ?? 0,
      created_at: t.createdAt ?? Date.now(),
      updated_at: updatedAtVal,
      deleted_at: t.deletedAt ?? null,
    };

    writeStatements.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO tasks (
            id, user_id, title, details, space, done, completed_at, completed_day,
            due_date, due_time, reminder_minutes_before, recurrence_json, priority, effort,
            estimated_minutes, subtasks_json, linked_deck_id, source, source_id,
            sort_order, focused_minutes, created_at, updated_at, deleted_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          rowToSave.id,
          rowToSave.user_id,
          rowToSave.title,
          rowToSave.details,
          rowToSave.space,
          rowToSave.done,
          rowToSave.completed_at,
          rowToSave.completed_day,
          rowToSave.due_date,
          rowToSave.due_time,
          rowToSave.reminder_minutes_before,
          rowToSave.recurrence_json,
          rowToSave.priority,
          rowToSave.effort,
          rowToSave.estimated_minutes,
          rowToSave.subtasks_json,
          rowToSave.linked_deck_id,
          rowToSave.source,
          rowToSave.source_id,
          rowToSave.sort_order,
          rowToSave.focused_minutes,
          rowToSave.created_at,
          rowToSave.updated_at,
          rowToSave.deleted_at,
        ),
    );

    existingTasksById.set(matchedId, rowToSave);
    if (rowToSave.source_id) existingTaskIdBySource.set(rowToSave.source_id, matchedId);
  }

  // 2. Work Shifts
  const validIncomingShifts = incomingShifts.filter(
    (s) => s && typeof s.id === 'string' && typeof s.startTime === 'string' && typeof s.endTime === 'string',
  );
  const existingShiftsById = new Map<string, D1WorkShiftRow>();
  let loadedFullShifts = false;

  if (!hasLastSync || serverVersion === 0) {
    const existingShiftRes = await db
      .prepare('SELECT * FROM work_shifts WHERE user_id = ?')
      .bind(userId)
      .all<D1WorkShiftRow>();
    loadedFullShifts = true;
    for (const r of existingShiftRes.results ?? []) {
      existingShiftsById.set(r.id, r);
    }
  } else if (validIncomingShifts.length > 0) {
    const shiftIds = Array.from(new Set(validIncomingShifts.map((s) => s.id)));
    for (let i = 0; i < shiftIds.length; i += ID_LOOKUP_CHUNK_SIZE) {
      const chunk = shiftIds.slice(i, i + ID_LOOKUP_CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(', ');
      const res = await db
        .prepare(`SELECT * FROM work_shifts WHERE user_id = ? AND id IN (${placeholders})`)
        .bind(userId, ...chunk)
        .all<D1WorkShiftRow>();
      for (const r of res.results ?? []) {
        existingShiftsById.set(r.id, r);
      }
    }
  }

  for (const s of validIncomingShifts) {
    const existing = existingShiftsById.get(s.id);
    if (existing && s.updatedAt <= existing.updated_at) continue;

    const updatedAtVal = s.updatedAt ?? Date.now();
    if (updatedAtVal > maxWrittenUpdatedAt) maxWrittenUpdatedAt = updatedAtVal;

    const shiftToSave: D1WorkShiftRow = {
      id: s.id,
      user_id: userId,
      title: s.title || 'Code Ninjas',
      date: s.date ?? null,
      days_of_week_json: s.daysOfWeek ? JSON.stringify(s.daysOfWeek) : null,
      start_time: s.startTime,
      end_time: s.endTime,
      notes: s.notes ?? null,
      updated_at: updatedAtVal,
      deleted_at: s.deletedAt ?? null,
    };

    writeStatements.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO work_shifts (
            id, user_id, title, date, days_of_week_json, start_time, end_time, notes, updated_at, deleted_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          shiftToSave.id,
          shiftToSave.user_id,
          shiftToSave.title,
          shiftToSave.date,
          shiftToSave.days_of_week_json,
          shiftToSave.start_time,
          shiftToSave.end_time,
          shiftToSave.notes,
          shiftToSave.updated_at,
          shiftToSave.deleted_at,
        ),
    );

    existingShiftsById.set(s.id, shiftToSave);
  }

  // 3. Merge custom task labels in user_meta ('task_labels')
  const labelMeta = await db
    .prepare('SELECT value FROM user_meta WHERE user_id = ? AND key = ?')
    .bind(userId, 'task_labels')
    .first<{ value: string }>();
  const storedLabels = parseStoredLabels(labelMeta?.value);

  const labelMap = new Map<string, TaskLabel>();
  for (const l of storedLabels) {
    if (l && typeof l.id === 'string') labelMap.set(l.id, l);
  }
  let labelsDirty = false;
  for (const l of incomingLabels) {
    if (!l || typeof l.id !== 'string' || typeof l.name !== 'string') continue;
    const existing = labelMap.get(l.id);
    if (!existing || (l.updatedAt ?? 0) > (existing.updatedAt ?? 0)) {
      labelMap.set(l.id, l);
      labelsDirty = true;
      if ((l.updatedAt ?? 0) > maxWrittenUpdatedAt) maxWrittenUpdatedAt = l.updatedAt ?? 0;
    }
  }
  const mergedLabels = Array.from(labelMap.values());
  if (labelsDirty && mergedLabels.length > 0) {
    writeStatements.push(
      db
        .prepare(
          'INSERT OR REPLACE INTO user_meta (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)',
        )
        .bind(userId, 'task_labels', JSON.stringify(mergedLabels), Date.now()),
    );
  }

  const nextVersion =
    writeStatements.length > 0
      ? Math.max(Date.now(), serverVersion, maxWrittenUpdatedAt)
      : serverVersion > 0
        ? serverVersion
        : Date.now();

  if (writeStatements.length > 0 || serverVersion === 0) {
    writeStatements.push(makeBumpTasksVersionStmt(db, userId, nextVersion));
    await execBatchStatements(db, writeStatements);
  }

  if (!loadedFullTasks || !loadedFullShifts) {
    // Incremental return path when client supplied a valid cursor and serverVersion > 0
    const [taskDeltaRes, shiftDeltaRes] = await Promise.all([
      db
        .prepare('SELECT * FROM tasks WHERE user_id = ? AND updated_at > ?')
        .bind(userId, lastSyncedAt)
        .all<D1TaskRow>(),
      db
        .prepare('SELECT * FROM work_shifts WHERE user_id = ? AND updated_at > ?')
        .bind(userId, lastSyncedAt)
        .all<D1WorkShiftRow>(),
    ]);
    return {
      incremental: true,
      tasks: (taskDeltaRes.results ?? []).map(rowToTodoTask),
      shifts: (shiftDeltaRes.results ?? []).map(rowToWorkShift),
      labels: mergedLabels,
      syncedAt: nextVersion,
    };
  }

  return {
    tasks: Array.from(existingTasksById.values()).map(rowToTodoTask),
    shifts: Array.from(existingShiftsById.values()).map(rowToWorkShift),
    labels: mergedLabels,
    syncedAt: nextVersion,
  };
}
