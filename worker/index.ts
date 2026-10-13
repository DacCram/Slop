import { validateChangeset } from '../src/lib/sync-core/validate';
import { createHLC, formatHLC } from '../src/lib/sync-core/hlc';
import type { SyncApiRequest, WorkerEnv } from './types';
import {
  authenticateRequest,
  handleGoogleAuthCallback,
  handleGoogleAuthRedirect,
  handleMasterSetupToken,
} from './auth';
import { deleteUserSession, getUserMeta, setUserMeta, syncUserWithD1 } from './d1Store';
import { getFreshDriveAccessToken, runScheduledGoogleDriveBackups } from './backupRunner';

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

  // 0. Static assets for PWA / Frontend (Laptop Off / 24/7 Cloud Hosting)
  if (!path.startsWith('/api')) {
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
  }

  // 1. Auth endpoints
  if (path === '/api/auth/google' || path === '/api/auth/google/start') {
    return handleGoogleAuthRedirect(request, env);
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

    // Retrieve or initialize server logical clock for this user
    let serverClockStr = await getUserMeta(env.DB, session.userId, 'server_clock_hlc');
    if (!serverClockStr) {
      const initClock = createHLC('server-1', Date.now(), 0);
      serverClockStr = formatHLC(initClock);
    }

    const result = await syncUserWithD1(
      env.DB,
      session.userId,
      validation.data,
      serverClockStr,
      Date.now(),
    );

    // Save advanced server clock
    await setUserMeta(env.DB, session.userId, 'server_clock_hlc', result.serverCursor.hlc);

    return jsonResponse(result, 200, cors);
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
    const backupPromise = runScheduledGoogleDriveBackups(env);
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(backupPromise);
    } else {
      await backupPromise;
    }
  },
};
