import { validateChangeset } from '../src/lib/sync-core/validate';
import { createHLC, formatHLC } from '../src/lib/sync-core/hlc';
import type { SyncApiRequest, WorkerEnv } from './types';
import {
  authenticateRequest,
  handleGoogleAuthCallback,
  handleGoogleAuthRedirect,
  handleGoogleAuthStatus,
  handleMasterSetupToken,
} from './auth';
import { deleteUserSession, getInMemoryServerClock, syncUserWithD1 } from './d1Store';
import { handleTasksImport, syncTasksAndShiftsWithD1 } from './tasksStore';
import type { TaskLabel, TodoTask, WorkShift } from '../src/lib/tasks/types';
import {
  getFreshDriveAccessToken,
  maybeRunDailyDriveBackupForUser,
  runScheduledGoogleDriveBackups,
} from './backupRunner';
import { runScheduledNotesDriveBackupsWithTokenSource } from '../worker-notes/backupRunner';

function jsonResponse(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
  });
}

function corsHeaders(request: Request, env: WorkerEnv): Record<string, string> {
  const origin = request.headers.get('Origin') ?? '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Credentials': 'true',
  };
}

export async function handleWorkerRequest(
  request: Request,
  env: WorkerEnv,
  fetchFn: typeof fetch = fetch,
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const cors = corsHeaders(request, env);

  // Handle CORS preflight
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  // 0. Redirect legacy recall.recall-flashcards.workers.dev frontend traffic to slopcards.pages.dev
  if (!path.startsWith('/api')) {
    if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
      const target = `https://slopcards.pages.dev${path}${url.search}`;
      return Response.redirect(target, 301);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
  }

  // Version endpoint
  if (path === '/api/version') {
    return jsonResponse(
      {
        version: env.CF_VERSION_METADATA?.id || 'live',
        tag: env.CF_VERSION_METADATA?.tag,
      },
      200,
      cors,
    );
  }

  // 1. Auth endpoints
  if (path === '/api/auth/google' || path === '/api/auth/google/start') {
    return handleGoogleAuthRedirect(request, env);
  }

  if (path === '/api/auth/google/status' && (request.method === 'GET' || request.method === 'HEAD')) {
    return handleGoogleAuthStatus(request, env, corsHeaders);
  }

  if (path === '/api/auth/drive-token' && request.method === 'GET') {
    const session = await authenticateRequest(request, env);
    if (!session) {
      return jsonResponse({ error: 'Unauthorized: Session missing or expired' }, 401, cors);
    }
    const tokenInfo = await getFreshDriveAccessToken(env, session.userId, fetchFn);
    if (!tokenInfo) {
      return jsonResponse(
        { error: 'Google Drive not connected or refresh token expired' },
        404,
        cors,
      );
    }
    return jsonResponse(tokenInfo, 200, cors);
  }

  if (path === '/api/auth/google/callback') {
    return handleGoogleAuthCallback(request, env, fetchFn);
  }

  if (path === '/api/auth/setup-token' && request.method === 'POST') {
    const res = await handleMasterSetupToken(request, env);
    // attach CORS
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    return res;
  }

  if (path === '/api/auth/me') {
    const session = await authenticateRequest(request, env);
    if (!session) {
      return jsonResponse({ authenticated: false }, 200, cors);
    }
    return jsonResponse(
      {
        authenticated: true,
        token: session.token,
        user: {
          id: session.userId,
          email: session.email,
        },
      },
      200,
      cors,
    );
  }

  if (path === '/api/auth/logout' && request.method === 'POST') {
    const authHeader = request.headers.get('Authorization');
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    if (token) {
      await deleteUserSession(env.DB, token);
    }
    return jsonResponse({ success: true }, 200, {
      ...cors,
      'Set-Cookie': 'recall_session=; Path=/; HttpOnly; Max-Age=0',
    });
  }

  // 2. Sync endpoint: POST /api/sync
  if (path === '/api/sync' && request.method === 'POST') {
    const session = await authenticateRequest(request, env);
    if (!session) {
      return jsonResponse(
        { error: 'Unauthorized: Session missing or expired', code: 'UNAUTHORIZED' },
        401,
        cors,
      );
    }

    let body: SyncApiRequest;
    try {
      body = (await request.json()) as SyncApiRequest;
    } catch {
      return jsonResponse({ error: 'Malformed JSON payload' }, 400, cors);
    }

    if (!body || !body.changeset || !body.clientCursor) {
      return jsonResponse({ error: 'Missing clientCursor or changeset in request' }, 400, cors);
    }

    const validation = validateChangeset(body.changeset);
    if (!validation.ok) {
      return jsonResponse(
        { error: 'Validation failed', rejection: validation.rejection },
        400,
        cors,
      );
    }

    // Retrieve or initialize server logical clock for this user (in-memory; fallback to user_meta inside syncUserWithD1)
    const nowWall = Date.now();
    const serverClockStr =
      getInMemoryServerClock(session.userId) ?? formatHLC(createHLC('server-1', nowWall, 0));

    try {
      const result = await syncUserWithD1(
        env.DB,
        session.userId,
        validation.data,
        serverClockStr,
        nowWall,
      );

      // Ensure at least one daily Google Drive backup is written when the user syncs (reusing preloaded user_meta)
      await maybeRunDailyDriveBackupForUser(env, session.userId, fetchFn, result.userMetaMap);

      const { userMetaMap: _metaMap, ...responsePayload } = result;
      return jsonResponse(responsePayload, 200, cors);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const isQuotaError = /limit|exceeded|quota|rows_read|rows_written|rate_limit|over_quota|D1_ERROR/i.test(errMsg);
      if (isQuotaError) {
        // Compute seconds until 00:00:00 UTC when Cloudflare daily D1 quotas reset
        const now = new Date();
        const midnightUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0));
        const secondsUntilReset = Math.max(60, Math.floor((midnightUtc.getTime() - now.getTime()) / 1000));
        const retryAfter = Math.min(secondsUntilReset, 3600); // Back off up to 1 hr or until reset

        return jsonResponse(
          {
            error: 'Cloudflare D1 daily operation limit reached. All study data and progress are 100% safely preserved locally. Cloud sync will automatically resume when the daily limit resets at 00:00 UTC.',
            code: 'RATE_LIMITED',
            retryAfter,
            resetAt: midnightUtc.toISOString(),
          },
          429,
          cors,
        );
      }
      return jsonResponse(
        { error: 'Internal server error during sync', details: errMsg },
        500,
        cors,
      );
    }
  }

  // 3. Tasks Import (Wednesday Roundup) & Tasks Sync
  if (path === '/api/tasks/import' && request.method === 'POST') {
    return handleTasksImport(request, env, cors);
  }

  if (path === '/api/tasks/sync' && request.method === 'POST') {
    const session = await authenticateRequest(request, env);
    if (!session) {
      return jsonResponse(
        { error: 'Unauthorized: Session missing or expired', code: 'UNAUTHORIZED' },
        401,
        cors,
      );
    }
    let body: {
      tasks?: TodoTask[];
      shifts?: WorkShift[];
      labels?: TaskLabel[];
      lastSyncedAt?: number;
    };
    try {
      body = (await request.json()) as {
        tasks?: TodoTask[];
        shifts?: WorkShift[];
        labels?: TaskLabel[];
        lastSyncedAt?: number;
      };
    } catch {
      return jsonResponse({ error: 'Malformed JSON payload' }, 400, cors);
    }
    const result = await syncTasksAndShiftsWithD1(
      env.DB,
      session.userId,
      Array.isArray(body?.tasks) ? body.tasks : [],
      Array.isArray(body?.shifts) ? body.shifts : [],
      Array.isArray(body?.labels) ? body.labels : [],
      typeof body?.lastSyncedAt === 'number' && Number.isFinite(body.lastSyncedAt)
        ? body.lastSyncedAt
        : undefined,
    );
    return jsonResponse({ ok: true, ...result }, 200, cors);
  }

  return jsonResponse({ error: 'Not found' }, 404, cors);
}

// Default export for Cloudflare Workers runtime
export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleWorkerRequest(request, env);
  },
  async scheduled(
    _event: unknown,
    env: WorkerEnv,
    ctx?: { waitUntil: (p: Promise<unknown>) => void },
  ): Promise<void> {
    const backupPromise = (async () => {
      await runScheduledGoogleDriveBackups(env);
      if (env.NOTES_DB) {
        await runScheduledNotesDriveBackupsWithTokenSource(env.NOTES_DB, env.DB, {
          clientId: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
        }).catch(() => {});
      }
    })();
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(backupPromise);
    } else {
      await backupPromise;
    }
  },
};
