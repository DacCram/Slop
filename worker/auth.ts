import type { UserSession, WorkerEnv } from './types';
import { getUserSession, saveUserSession, setUserMeta } from './d1Store';

const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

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
  return getUserSession(env.DB, token);
}

export async function handleMasterSetupToken(
  request: Request,
  env: WorkerEnv,
): Promise<Response> {
  try {
    const body = (await request.json()) as { setupToken?: string };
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

    const email = env.STUDENT_EMAIL || 'student@recall.local';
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

export async function handleGoogleAuthRedirect(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);

  if (!env.GOOGLE_CLIENT_ID) {
    // Graceful development session fallback when Google OAuth credentials are not configured in local environment
    const email = env.STUDENT_EMAIL || 'student@recall.local';
    const userId = deriveUserId(email);
    const sessionToken = generateToken(32);
    const now = Date.now();

    const session: UserSession = {
      token: sessionToken,
      userId,
      email,
      createdAt: now,
      expiresAt: now + SESSION_LIFETIME_MS,
    };

    await saveUserSession(env.DB, session);

    const redirectTarget = `${url.origin}/?auth_success=1&token=${sessionToken}&email=${encodeURIComponent(email)}`;
    return new Response(null, {
      status: 302,
      headers: {
        Location: redirectTarget,
        'Set-Cookie': `recall_session=${sessionToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_LIFETIME_MS / 1000}`,
      },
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
  googleUrl.searchParams.set('prompt', 'consent');

  return Response.redirect(googleUrl.toString(), 302);
}

export async function handleGoogleAuthCallback(
  request: Request,
  env: WorkerEnv,
  fetchFn: typeof fetch = fetch,
): Promise<Response> {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  if (!code) {
    return new Response(JSON.stringify({ error: 'Missing code parameter' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    return new Response(JSON.stringify({ error: 'Google OAuth credentials not configured' }), {
      status: 500,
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

  // Set cookie and redirect back to app
  const redirectTarget = `${url.origin}/?auth_success=1&token=${sessionToken}`;
  return new Response(null, {
    status: 302,
    headers: {
      Location: redirectTarget,
      'Set-Cookie': `recall_session=${sessionToken}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_LIFETIME_MS / 1000}`,
    },
  });
}
