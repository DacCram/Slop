import type { D1Database, NotesUserSession, NotesWorkerEnv } from './types';

const SESSION_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;
const SESSION_RENEW_THRESHOLD_MS = 60 * 24 * 60 * 60 * 1000;
const SESSION_CACHE_TTL_MS = 5 * 60 * 1000;
const SESSION_CACHE_MAX_SIZE = 256;
const RECALL_OAUTH_PUBLIC_ORIGIN = 'https://recall.recall-flashcards.workers.dev';

interface CachedNotesSession {
  session: NotesUserSession;
  cachedAt: number;
}

const sessionCacheByDb = new WeakMap<D1Database, Map<string, CachedNotesSession>>();
const authWorkerSessionCache = new Map<string, CachedNotesSession>();

function getSessionCache(db?: D1Database): Map<string, CachedNotesSession> {
  if (!db) return authWorkerSessionCache;
  let map = sessionCacheByDb.get(db);
  if (!map) {
    map = new Map<string, CachedNotesSession>();
    sessionCacheByDb.set(db, map);
  }
  return map;
}

function setCachedSession(
  cache: Map<string, CachedNotesSession>,
  token: string,
  session: NotesUserSession,
): void {
  if (cache.size >= SESSION_CACHE_MAX_SIZE) {
    const firstKey = cache.keys().next().value;
    if (firstKey !== undefined) cache.delete(firstKey);
  }
  cache.set(token, { session, cachedAt: Date.now() });
}

export function generateToken(byteLength = 32): string {
  const arr = new Uint8Array(byteLength);
  crypto.getRandomValues(arr);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function deriveUserId(email: string): string {
  let hash = 0;
  for (let i = 0; i < email.length; i++) {
    hash = (hash << 5) - hash + email.charCodeAt(i);
    hash |= 0;
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  return `usr_${hex}_${email.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8)}`;
}

const ALLOWED_RETURN_ORIGINS = new Set([
  'https://slopnotes.pages.dev',
  'https://slopnotes.recall-flashcards.workers.dev',
]);

const SLOPNOTES_PREVIEW_HOST_RE = /^[a-z0-9-]+\.slopnotes\.pages\.dev$/;

export function resolveReturnOrigin(candidate: string | null, selfOrigin: string): string {
  if (!candidate) return 'https://slopnotes.pages.dev';
  try {
    const u = new URL(candidate, selfOrigin);
    if (u.origin === selfOrigin) return u.origin;
    if (ALLOWED_RETURN_ORIGINS.has(u.origin)) return u.origin;
    if (u.protocol === 'https:' && !u.port && SLOPNOTES_PREVIEW_HOST_RE.test(u.hostname)) {
      return u.origin;
    }
    if (
      (u.protocol === 'http:' || u.protocol === 'https:') &&
      (u.hostname === 'localhost' || u.hostname === '127.0.0.1')
    ) {
      return u.origin;
    }
  } catch {
    // ignore
  }
  return 'https://slopnotes.pages.dev';
}

export async function getUserSession(db: D1Database, token: string): Promise<NotesUserSession | null> {
  const now = Date.now();
  const cache = getSessionCache(db);
  const cached = cache.get(token);
  if (cached && now - cached.cachedAt < SESSION_CACHE_TTL_MS && cached.session.expiresAt >= now) {
    return cached.session;
  }

  const row = await db
    .prepare('SELECT token, user_id, email, created_at, expires_at FROM user_sessions WHERE token = ?')
    .bind(token)
    .first<{ token: string; user_id: string; email: string; created_at: number; expires_at: number }>();
  if (!row || row.expires_at < now) {
    cache.delete(token);
    return null;
  }
  const session: NotesUserSession = {
    token: row.token,
    userId: row.user_id,
    email: row.email,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
  setCachedSession(cache, token, session);
  return session;
}

export async function saveUserSession(db: D1Database, session: NotesUserSession): Promise<void> {
  await db
    .prepare(
      'INSERT OR REPLACE INTO user_sessions (token, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    )
    .bind(session.token, session.userId, session.email, session.createdAt, session.expiresAt)
    .run();
  setCachedSession(getSessionCache(db), session.token, session);
}

export async function deleteUserSession(db: D1Database, token: string): Promise<void> {
  getSessionCache(db).delete(token);
  authWorkerSessionCache.delete(token);
  await db.prepare('DELETE FROM user_sessions WHERE token = ?').bind(token).run();
}

export function extractRequestToken(request: Request): string | null {
  const authHeader = request.headers.get('Authorization');
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookieHeader = request.headers.get('Cookie');
  if (cookieHeader) {
    const notesMatch = cookieHeader.match(/slopnotes_session=([^;]+)/);
    if (notesMatch?.[1]) return notesMatch[1].trim();
    const recallMatch = cookieHeader.match(/recall_session=([^;]+)/);
    if (recallMatch?.[1]) return recallMatch[1].trim();
  }
  return null;
}

export async function authenticateRequest(
  request: Request,
  env: NotesWorkerEnv,
): Promise<NotesUserSession | null> {
  const token = extractRequestToken(request);
  if (!token) return null;

  if (env.DB) {
    const session = await getUserSession(env.DB, token);
    if (session) {
      const now = Date.now();
      if (session.expiresAt - now < SESSION_RENEW_THRESHOLD_MS) {
        const nextExpiry = now + SESSION_LIFETIME_MS;
        await env.DB.prepare('UPDATE user_sessions SET expires_at = ? WHERE token = ?')
          .bind(nextExpiry, token)
          .run()
          .catch(() => {});
        session.expiresAt = nextExpiry;
      }
      return session;
    }
  }

  // Fallback: validate shared token against the primary recall auth worker
  if (env.AUTH_WORKER) {
    const now = Date.now();
    const cachedRemote = authWorkerSessionCache.get(token);
    if (
      cachedRemote &&
      now - cachedRemote.cachedAt < SESSION_CACHE_TTL_MS &&
      cachedRemote.session.expiresAt >= now
    ) {
      return cachedRemote.session;
    }
    try {
      const res = await env.AUTH_WORKER.fetch('https://recall.internal/api/auth/me', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as {
          authenticated?: boolean;
          token?: string;
          user?: { id?: string; email?: string };
        };
        if (data?.authenticated && data.user?.id) {
          const session: NotesUserSession = {
            token: data.token ?? token,
            userId: data.user.id,
            email: data.user.email ?? 'student@slopnotes.local',
            createdAt: now,
            expiresAt: now + SESSION_LIFETIME_MS,
          };
          setCachedSession(authWorkerSessionCache, token, session);
          return session;
        }
      }
    } catch {
      // ignore service binding failure
    }
  }

  return null;
}

export async function handleGoogleAuthStatus(
  env: NotesWorkerEnv,
  cors: Record<string, string>,
): Promise<Response> {
  const clientIdConfigured = Boolean(env.GOOGLE_CLIENT_ID?.trim());
  const clientSecretConfigured = Boolean(env.GOOGLE_CLIENT_SECRET?.trim());
  if (clientIdConfigured && clientSecretConfigured) {
    return new Response(
      JSON.stringify({
        configured: true,
        clientIdConfigured,
        clientSecretConfigured,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json', ...cors } },
    );
  }

  if (env.AUTH_WORKER) {
    try {
      const res = await env.AUTH_WORKER.fetch('https://recall.internal/api/auth/google/status');
      if (res.ok) {
        const data = await res.json();
        return new Response(JSON.stringify(data), {
          status: 200,
          headers: { 'Content-Type': 'application/json', ...cors },
        });
      }
    } catch {
      // fall through
    }
  }

  return new Response(
    JSON.stringify({
      configured: false,
      clientIdConfigured,
      clientSecretConfigured,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json', ...cors } },
  );
}

export async function handleMasterSetupToken(
  request: Request,
  env: NotesWorkerEnv,
  cors: Record<string, string>,
): Promise<Response> {
  const rawBody = await request.text();
  if (env.DB && env.APP_MASTER_KEY) {
    try {
      const body = JSON.parse(rawBody) as { setupToken?: string; email?: string };
      if (!body?.setupToken || body.setupToken !== env.APP_MASTER_KEY) {
        return new Response(JSON.stringify({ error: 'Invalid setup token' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json', ...cors },
        });
      }
      const email = body.email?.trim() || env.STUDENT_EMAIL || 'student@slopnotes.local';
      const userId = deriveUserId(email);
      const token = generateToken(32);
      const now = Date.now();
      const session: NotesUserSession = {
        token,
        userId,
        email,
        createdAt: now,
        expiresAt: now + SESSION_LIFETIME_MS,
      };
      await saveUserSession(env.DB, session);
      return new Response(JSON.stringify({ token, userId, email, expiresAt: session.expiresAt }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Set-Cookie': `slopnotes_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_LIFETIME_MS / 1000}`,
          ...cors,
        },
      });
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid request body' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...cors },
      });
    }
  }

  if (env.AUTH_WORKER) {
    try {
      const res = await env.AUTH_WORKER.fetch('https://recall.internal/api/auth/setup-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: rawBody,
      });
      const text = await res.text();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...cors,
      };
      if (res.ok) {
        try {
          const parsed = JSON.parse(text) as { token?: string };
          if (parsed.token) {
            headers['Set-Cookie'] =
              `slopnotes_session=${parsed.token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_LIFETIME_MS / 1000}`;
          }
        } catch {
          // ignore
        }
      }
      return new Response(text, { status: res.status, headers });
    } catch {
      // fall through
    }
  }

  return new Response(JSON.stringify({ error: 'Setup token authentication unavailable' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json', ...cors },
  });
}

export function handleGoogleAuthRedirect(request: Request, env: NotesWorkerEnv): Response {
  const url = new URL(request.url);
  const returnOrigin = resolveReturnOrigin(
    url.searchParams.get('return_to') || request.headers.get('Referer'),
    url.origin,
  );

  if (!env.GOOGLE_CLIENT_ID) {
    if (env.AUTH_WORKER) {
      const delegated = new URL(`${RECALL_OAUTH_PUBLIC_ORIGIN}/api/auth/google/start`);
      delegated.searchParams.set('return_to', returnOrigin);
      return Response.redirect(delegated.toString(), 302);
    }
    const redirectUrl = new URL(returnOrigin);
    redirectUrl.searchParams.set('auth_error', 'google_not_configured');
    return Response.redirect(redirectUrl.toString(), 302);
  }

  const googleUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  googleUrl.searchParams.set('client_id', env.GOOGLE_CLIENT_ID);
  googleUrl.searchParams.set('redirect_uri', `${url.origin}/api/auth/google/callback`);
  googleUrl.searchParams.set('response_type', 'code');
  googleUrl.searchParams.set(
    'scope',
    'openid email profile https://www.googleapis.com/auth/drive.file',
  );
  googleUrl.searchParams.set('access_type', 'offline');
  googleUrl.searchParams.set('prompt', 'consent select_account');
  googleUrl.searchParams.set('state', returnOrigin);
  return Response.redirect(googleUrl.toString(), 302);
}

export async function handleGoogleAuthCallback(
  request: Request,
  env: NotesWorkerEnv,
  fetchFn: typeof fetch = fetch,
): Promise<Response> {
  const url = new URL(request.url);
  const returnOrigin = resolveReturnOrigin(url.searchParams.get('state'), url.origin);
  if (!env.DB || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    const redirectUrl = new URL(returnOrigin);
    redirectUrl.searchParams.set('auth_error', 'google_credentials_missing');
    return Response.redirect(redirectUrl.toString(), 302);
  }
  const code = url.searchParams.get('code');
  if (!code) {
    return new Response(JSON.stringify({ error: 'Missing code' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const tokenRes = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: `${url.origin}/api/auth/google/callback`,
      grant_type: 'authorization_code',
    }),
  });
  if (!tokenRes.ok) {
    return new Response(JSON.stringify({ error: 'OAuth token exchange failed' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  const tokenData = (await tokenRes.json()) as { access_token: string; refresh_token?: string };
  const userinfoRes = await fetchFn('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  if (!userinfoRes.ok) {
    return new Response(JSON.stringify({ error: 'Failed to retrieve profile' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  const userinfo = (await userinfoRes.json()) as { email: string };
  if (env.STUDENT_EMAIL && userinfo.email.toLowerCase() !== env.STUDENT_EMAIL.toLowerCase()) {
    return new Response(JSON.stringify({ error: 'Forbidden' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const userId = deriveUserId(userinfo.email);
  const sessionToken = generateToken(32);
  const now = Date.now();
  await saveUserSession(env.DB, {
    token: sessionToken,
    userId,
    email: userinfo.email,
    createdAt: now,
    expiresAt: now + SESSION_LIFETIME_MS,
  });

  if (tokenData.refresh_token) {
    await env.DB.prepare(
      'INSERT OR REPLACE INTO user_meta (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)',
    )
      .bind(userId, 'google_refresh_token', tokenData.refresh_token, now)
      .run();
  }

  const target = `${returnOrigin}/?auth_success=1&token=${sessionToken}&email=${encodeURIComponent(userinfo.email)}&drive=1`;
  return new Response(null, {
    status: 302,
    headers: {
      Location: target,
      'Set-Cookie': `slopnotes_session=${sessionToken}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_LIFETIME_MS / 1000}`,
    },
  });
}

// ---------------------------------------------------------------------------
// Short-lived pairing codes and device codes.
//
// The Flutter app cannot complete a browser-only OAuth redirect, so a user who
// is already signed in on the website approves a short-lived code. No master
// key is ever entered into the app.
// ---------------------------------------------------------------------------

const PAIR_TTL_MS = 10 * 60 * 1000;
const PAIR_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface PairingRecord {
  code: string;
  flow: 'pair' | 'device';
  status: 'pending' | 'approved';
  createdAt: number;
  expiresAt: number;
  token?: string;
  email?: string;
  userId?: string;
  deviceCode?: string;
}

function pairResponse(
  body: unknown,
  status: number,
  cors: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...cors },
  });
}

function randomCode(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => PAIR_ALPHABET[b % PAIR_ALPHABET.length])
    .join('');
}

function pairOwner(code: string): string {
  return `auth_pair:${code}`;
}

async function readPairRecord(env: NotesWorkerEnv, code: string): Promise<PairingRecord | null> {
  if (!env.DB || !/^[A-Z0-9]{6,12}$/.test(code)) return null;
  const row = await env.DB.prepare('SELECT value FROM user_meta WHERE user_id = ? AND key = ?')
    .bind(pairOwner(code), 'record')
    .first<{ value: string }>();
  if (!row) return null;
  try {
    const record = JSON.parse(row.value) as PairingRecord;
    if (record.expiresAt < Date.now()) {
      await deletePairRecord(env, code);
      return null;
    }
    return record;
  } catch {
    return null;
  }
}

async function writePairRecord(
  env: NotesWorkerEnv,
  code: string,
  record: PairingRecord,
): Promise<void> {
  if (!env.DB) return;
  await env.DB.prepare(
    'INSERT OR REPLACE INTO user_meta (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)',
  )
    .bind(pairOwner(code), 'record', JSON.stringify(record), Date.now())
    .run();
}

async function deletePairRecord(env: NotesWorkerEnv, code: string): Promise<void> {
  if (!env.DB) return;
  await env.DB.prepare('DELETE FROM user_meta WHERE user_id = ? AND key = ?')
    .bind(pairOwner(code), 'record')
    .run();
}

async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = JSON.parse(await request.text()) as Record<string, unknown>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function handlePairStart(
  request: Request,
  env: NotesWorkerEnv,
  cors: Record<string, string>,
): Promise<Response> {
  if (!env.DB) return pairResponse({ error: 'Database unavailable' }, 503, cors);
  const now = Date.now();
  const code = randomCode(6);
  const record: PairingRecord = {
    code,
    flow: 'pair',
    status: 'pending',
    createdAt: now,
    expiresAt: now + PAIR_TTL_MS,
  };
  await writePairRecord(env, code, record);
  const site = resolveReturnOrigin(null, new URL(request.url).origin);
  return pairResponse(
    {
      code,
      expiresAt: record.expiresAt,
      verificationUrl: `${site}/?pair=${code}`,
      interval: 3,
    },
    200,
    cors,
  );
}

export async function handlePairApprove(
  request: Request,
  env: NotesWorkerEnv,
  cors: Record<string, string>,
): Promise<Response> {
  const session = await authenticateRequest(request, env);
  if (!session) return pairResponse({ error: 'Sign in on the website first' }, 401, cors);
  const body = await readJsonBody(request);
  const code = String(body.code ?? '').toUpperCase().trim();
  const record = await readPairRecord(env, code);
  if (!record) return pairResponse({ error: 'Code expired or invalid' }, 404, cors);
  record.status = 'approved';
  record.token = session.token;
  record.email = session.email;
  record.userId = session.userId;
  await writePairRecord(env, code, record);
  return pairResponse({ approved: true, email: session.email }, 200, cors);
}

export async function handlePairToken(
  request: Request,
  env: NotesWorkerEnv,
  cors: Record<string, string>,
): Promise<Response> {
  const body = await readJsonBody(request);
  const code = String(body.code ?? '').toUpperCase().trim();
  const record = await readPairRecord(env, code);
  if (!record) return pairResponse({ error: 'Code expired or invalid' }, 404, cors);
  if (record.status !== 'approved' || !record.token) {
    return pairResponse({ status: 'pending' }, 202, cors);
  }
  await deletePairRecord(env, code);
  return pairResponse(
    {
      token: record.token,
      email: record.email ?? '',
      drive: true,
    },
    200,
    cors,
  );
}

export async function handleDeviceStart(
  request: Request,
  env: NotesWorkerEnv,
  cors: Record<string, string>,
): Promise<Response> {
  if (!env.DB) return pairResponse({ error: 'Database unavailable' }, 503, cors);
  const now = Date.now();
  const deviceCode = generateToken(20);
  const userCode = randomCode(8);
  const record: PairingRecord = {
    code: userCode,
    flow: 'device',
    status: 'pending',
    createdAt: now,
    expiresAt: now + PAIR_TTL_MS,
    deviceCode,
  };
  await writePairRecord(env, userCode, record);
  const site = resolveReturnOrigin(null, new URL(request.url).origin);
  return pairResponse(
    {
      deviceCode,
      userCode,
      verificationUrl: `${site}/?device_code=${encodeURIComponent(deviceCode)}`,
      expiresIn: PAIR_TTL_MS / 1000,
      interval: 5,
    },
    200,
    cors,
  );
}

export async function handleDeviceApprove(
  request: Request,
  env: NotesWorkerEnv,
  cors: Record<string, string>,
): Promise<Response> {
  const session = await authenticateRequest(request, env);
  if (!session) return pairResponse({ error: 'Sign in on the website first' }, 401, cors);
  const body = await readJsonBody(request);
  const deviceCode = String(body.deviceCode ?? '').trim();
  const userCode = String(body.userCode ?? '').toUpperCase().trim();
  const code = userCode.length > 0 ? userCode : '';
  const record = code.length > 0 ? await readPairRecord(env, code) : null;
  if (!record || record.flow !== 'device' || record.deviceCode !== deviceCode) {
    return pairResponse({ error: 'Device code invalid or expired' }, 404, cors);
  }
  record.status = 'approved';
  record.token = session.token;
  record.email = session.email;
  record.userId = session.userId;
  await writePairRecord(env, record.code, record);
  return pairResponse({ approved: true, email: session.email }, 200, cors);
}

export async function handleDeviceToken(
  request: Request,
  env: NotesWorkerEnv,
  cors: Record<string, string>,
): Promise<Response> {
  const body = await readJsonBody(request);
  const deviceCode = String(body.deviceCode ?? '').trim();
  if (!env.DB || !deviceCode) {
    return pairResponse({ error: 'Invalid device code' }, 400, cors);
  }
  const row = await env.DB.prepare(
    'SELECT user_id, value FROM user_meta WHERE key = ?',
  )
    .bind('record')
    .all<{ user_id: string; value: string }>();
  for (const r of row.results ?? []) {
    if (!r.user_id.startsWith('auth_pair:')) continue;
    let record: PairingRecord;
    try {
      record = JSON.parse(r.value) as PairingRecord;
    } catch {
      continue;
    }
    if (record.flow !== 'device' || record.deviceCode !== deviceCode) continue;
    if (record.expiresAt < Date.now()) {
      await deletePairRecord(env, record.code);
      return pairResponse({ error: 'Code expired' }, 410, cors);
    }
    if (record.status !== 'approved' || !record.token) {
      return pairResponse({ status: 'pending' }, 202, cors);
    }
    await deletePairRecord(env, record.code);
    return pairResponse(
      { token: record.token, email: record.email ?? '', drive: true },
      200,
      cors,
    );
  }
  return pairResponse({ error: 'Device code not found' }, 404, cors);
}
