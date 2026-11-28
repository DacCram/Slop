import type { D1Database, UserSession, WorkerEnv } from './types';
import { deleteUserSession, getUserMeta, getUserSession, saveUserSession, setUserMeta } from './d1Store';

const SESSION_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000; // 90 days (sliding)
const SESSION_RENEW_THRESHOLD_MS = 60 * 24 * 60 * 60 * 1000; // renew when < 60 days left

/** Simple fast cryptographically random token generator */
export function generateToken(byteLength: number = 32): string {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const arr = new Uint8Array(byteLength);
    crypto.getRandomValues(arr);
    return Array.from(arr)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return (
    Math.random().toString(36).substring(2) +
    Math.random().toString(36).substring(2) +
    Date.now().toString(36)
  );
}

/** Simple deterministic hash for userId derivation from email */
export function deriveUserId(email: string): string {
  let hash = 0;
  for (let i = 0; i < email.length; i++) {
    hash = (hash << 5) - hash + email.charCodeAt(i);
    hash |= 0;
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  return `usr_${hex}_${email.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8)}`;
}

export async function authenticateRequest(
  request: Request,
  env: WorkerEnv,
): Promise<UserSession | null> {
  const authHeader = request.headers.get('Authorization');
  let token: string | null = null;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  }

  if (!token) {
    const cookieHeader = request.headers.get('Cookie');
    if (cookieHeader) {
      const match = cookieHeader.match(/recall_session=([^;]+)/);
      if (match) token = match[1].trim();
    }
  }

  if (!token) return null;
  const session = await getUserSession(env.DB, token);
  if (!session) return null;

  // Sliding renewal: an actively used session never lapses (so a reboot or a
  // few weeks away never forces a fresh Google sign-in).
  const now = Date.now();
  if (session.expiresAt - now < SESSION_RENEW_THRESHOLD_MS) {
    const newExpiry = now + SESSION_LIFETIME_MS;
    try {
      await env.DB.prepare('UPDATE user_sessions SET expires_at = ? WHERE token = ?')
        .bind(newExpiry, token)
        .run();
      session.expiresAt = newExpiry;
    } catch {
      // Non-fatal: the session is still valid for now
    }
  }
  return session;
}

const ALLOWED_RETURN_ORIGINS = new Set([
  'https://slopcards.pages.dev',
  'https://recall.recall-flashcards.workers.dev',
  'https://slopcards.recall-flashcards.workers.dev',
  'https://slopnotes.pages.dev',
  'https://slopnotes.recall-flashcards.workers.dev',
]);

const SLOPCARDS_PREVIEW_HOST_RE = /^[a-z0-9-]+\.slopcards\.pages\.dev$/;
const SLOPNOTES_PREVIEW_HOST_RE = /^[a-z0-9-]+\.slopnotes\.pages\.dev$/;

/**
 * Validates a post-login return origin. Only the worker's own origin,
 * trusted Slopcards/Recall/Slopnotes deployment origins, and local development origins
 * are allowed, so a session token is never handed to a third-party site.
 */
export function resolveReturnOrigin(candidate: string | null, selfOrigin: string): string {
  if (!candidate) return selfOrigin;
  try {
    const u = new URL(candidate, selfOrigin);
    if (u.origin === selfOrigin) return u.origin;
    if (ALLOWED_RETURN_ORIGINS.has(u.origin)) return u.origin;
    if (
      u.protocol === 'https:' &&
      !u.port &&
      (SLOPCARDS_PREVIEW_HOST_RE.test(u.hostname) || SLOPNOTES_PREVIEW_HOST_RE.test(u.hostname))
    ) {
      return u.origin;
    }
    if (
      (u.protocol === 'http:' || u.protocol === 'https:') &&
      (u.hostname === 'localhost' || u.hostname === '127.0.0.1')
    ) {
      return u.origin;
    }
  } catch {
    // fall through
  }
  return selfOrigin;
}

export function handleGoogleAuthStatus(
  request: Request,
  env: WorkerEnv,
  corsHeadersFn?: (req: Request, env: WorkerEnv) => Record<string, string>,
): Response {
  const cors = corsHeadersFn
    ? corsHeadersFn(request, env)
    : {
        'Access-Control-Allow-Origin': request.headers.get('Origin') ?? '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Allow-Credentials': 'true',
      };
  const clientIdConfigured = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_ID.trim().length > 0);
  const clientSecretConfigured = Boolean(env.GOOGLE_CLIENT_SECRET && env.GOOGLE_CLIENT_SECRET.trim().length > 0);
  return new Response(
    JSON.stringify({
      configured: clientIdConfigured && clientSecretConfigured,
      clientIdConfigured,
      clientSecretConfigured,
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        ...cors,
      },
    },
  );
}

export async function handleMasterSetupToken(
  request: Request,
  env: WorkerEnv,
): Promise<Response> {
  try {
    const body = (await request.json()) as { setupToken?: string; email?: string };
    if (!body || !body.setupToken) {
      return new Response(JSON.stringify({ error: 'Missing setupToken' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (!env.APP_MASTER_KEY || body.setupToken !== env.APP_MASTER_KEY) {
      return new Response(JSON.stringify({ error: 'Invalid master setup token' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const email = (body.email && body.email.trim()) || env.STUDENT_EMAIL || 'student@recall.local';
    const userId = deriveUserId(email);
    const token = generateToken(32);
    const now = Date.now();

    const session: UserSession = {
      token,
      userId,
      email,
      createdAt: now,
      expiresAt: now + SESSION_LIFETIME_MS,
    };

    await saveUserSession(env.DB, session);

    return new Response(
      JSON.stringify({
        token,
        userId,
        email,
        expiresAt: session.expiresAt,
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Set-Cookie': `recall_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_LIFETIME_MS / 1000}`,
        },
      },
    );
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

export function handleGoogleAuthRedirect(request: Request, env: WorkerEnv): Response {
  const url = new URL(request.url);

  if (!env.GOOGLE_CLIENT_ID) {
    const candidate = url.searchParams.get('return_to') || request.headers.get('Referer');
    const accept = request.headers.get('Accept') || '';
    const prefersJson = accept.includes('application/json') && !accept.includes('text/html');

    if (candidate && !prefersJson) {
      const returnOrigin = resolveReturnOrigin(candidate, url.origin);
      const redirectUrl = new URL(returnOrigin);
      redirectUrl.searchParams.set('auth_error', 'google_not_configured');
      return Response.redirect(redirectUrl.toString(), 302);
    }

    return new Response(JSON.stringify({ error: 'GOOGLE_CLIENT_ID not configured' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const redirectUri = `${url.origin}/api/auth/google/callback`;

  const googleUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  googleUrl.searchParams.set('client_id', env.GOOGLE_CLIENT_ID);
  googleUrl.searchParams.set('redirect_uri', redirectUri);
  googleUrl.searchParams.set('response_type', 'code');
  googleUrl.searchParams.set(
    'scope',
    'openid email profile https://www.googleapis.com/auth/drive.file',
  );
  googleUrl.searchParams.set('access_type', 'offline');
  googleUrl.searchParams.set('prompt', 'consent select_account');
  googleUrl.searchParams.set(
    'state',
    resolveReturnOrigin(url.searchParams.get('return_to'), url.origin),
  );

  return Response.redirect(googleUrl.toString(), 302);
}

export async function handleGoogleAuthCallback(
  request: Request,
  env: WorkerEnv,
  fetchFn: typeof fetch = fetch,
): Promise<Response> {
  const url = new URL(request.url);

  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    const returnOrigin = resolveReturnOrigin(url.searchParams.get('state'), url.origin);
    const redirectUrl = new URL(returnOrigin);
    redirectUrl.searchParams.set('auth_error', 'google_credentials_missing');
    return Response.redirect(redirectUrl.toString(), 302);
  }

  const code = url.searchParams.get('code');
  if (!code) {
    return new Response(JSON.stringify({ error: 'Missing code parameter' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const redirectUri = `${url.origin}/api/auth/google/callback`;

  // Exchange code for tokens
  const tokenRes = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    return new Response(JSON.stringify({ error: 'OAuth token exchange failed', details: errText }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const tokenData = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    id_token?: string;
  };

  // Fetch user profile info
  const userinfoRes = await fetchFn('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });

  if (!userinfoRes.ok) {
    return new Response(JSON.stringify({ error: 'Failed to retrieve Google profile' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const userinfo = (await userinfoRes.json()) as { email: string; sub: string };

  // Single-user authorization check
  if (env.STUDENT_EMAIL && userinfo.email.toLowerCase() !== env.STUDENT_EMAIL.toLowerCase()) {
    return new Response(
      JSON.stringify({
        error: 'Forbidden: Email not authorized',
        message: `Recall is configured for single-student access. ${userinfo.email} is not authorized.`,
      }),
      { status: 403, headers: { 'Content-Type': 'application/json' } },
    );
  }

  const userId = deriveUserId(userinfo.email);
  const sessionToken = generateToken(32);
  const now = Date.now();

  const session: UserSession = {
    token: sessionToken,
    userId,
    email: userinfo.email,
    createdAt: now,
    expiresAt: now + SESSION_LIFETIME_MS,
  };

  await saveUserSession(env.DB, session);

  // If a refresh token was issued, persist it for the automated Edge Google Drive backup job
  if (tokenData.refresh_token) {
    await setUserMeta(env.DB, userId, 'google_refresh_token', tokenData.refresh_token);
  }
  const existingRefreshToken = await getUserMeta(env.DB, userId, 'google_refresh_token');
  const hasRefreshToken = Boolean(tokenData.refresh_token || existingRefreshToken);

  // Set cookie and redirect back to the app (validated origin from OAuth state)
  const returnOrigin = resolveReturnOrigin(url.searchParams.get('state'), url.origin);
  const driveFlag = hasRefreshToken ? '&drive=1' : '';
  const redirectTarget = `${returnOrigin}/?auth_success=1&token=${sessionToken}&email=${encodeURIComponent(userinfo.email)}${driveFlag}`;
  return new Response(null, {
    status: 302,
    headers: {
      Location: redirectTarget,
      'Set-Cookie': `recall_session=${sessionToken}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_LIFETIME_MS / 1000}`,
    },
  });
}
