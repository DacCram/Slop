import {
  authenticateRequest,
  deleteUserSession,
  extractRequestToken,
  handleGoogleAuthCallback,
  handleGoogleAuthRedirect,
  handleGoogleAuthStatus,
  handleMasterSetupToken,
  handleDeviceApprove,
  handleDeviceStart,
  handleDeviceToken,
  handlePairApprove,
  handlePairStart,
  handlePairToken,
} from './auth';
import {
  getFreshNotesDriveToken,
  maybeRunDailyNotesDriveBackupForUser,
  runNotesDriveBackupForUser,
  runScheduledNotesDriveBackups,
} from './backupRunner';
import {
  blobExistsInD1,
  getNotesUserMeta,
  loadBlobFromD1,
  MAX_NOTES_BLOB_BYTES,
  saveBlobInD1,
  setNotesUserMeta,
  syncNotesWithD1,
} from './d1Store';
import type { NotesSyncRequest, NotesWorkerEnv } from './types';

export type { NotesWorkerEnv } from './types';

export const NOTES_CSP =
  "default-src 'self'; script-src 'self' blob: https://accounts.google.com; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob: https:; media-src 'self' blob: data:; connect-src 'self' data: blob: https://slopnotes.recall-flashcards.workers.dev https://recall.recall-flashcards.workers.dev https://generativelanguage.googleapis.com https://accounts.google.com https://oauth2.googleapis.com https://www.googleapis.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://accounts.google.com;";

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin') ?? '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Blob-Name',
    'Access-Control-Expose-Headers': 'X-Blob-Name',
    'Access-Control-Allow-Credentials': 'true',
  };
}

function jsonResponse(
  data: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  if (!headers.has('Content-Security-Policy')) {
    headers.set('Content-Security-Policy', NOTES_CSP);
  }
  if (!headers.has('X-Content-Type-Options')) {
    headers.set('X-Content-Type-Options', 'nosniff');
  }
  if (!headers.has('X-Frame-Options')) {
    headers.set('X-Frame-Options', 'DENY');
  }
  if (!headers.has('Referrer-Policy')) {
    headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function handleNotesWorkerRequest(
  request: Request,
  env: NotesWorkerEnv,
  fetchFn: typeof fetch = fetch,
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const cors = corsHeaders(request);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  // Redirect legacy workers.dev frontend traffic to https://slopnotes.pages.dev
  if (!path.startsWith('/api')) {
    if (
      url.hostname.endsWith('.workers.dev') &&
      url.hostname !== 'localhost' &&
      url.hostname !== '127.0.0.1'
    ) {
      return Response.redirect(`https://slopnotes.pages.dev${path}${url.search}`, 301);
    }
    if (env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      return withSecurityHeaders(assetRes);
    }
    return jsonResponse({ error: 'Assets binding unavailable' }, 500, cors);
  }

  if (path === '/api/health') {
    return jsonResponse({ ok: true, app: 'slopnotes', stage: 'prod' }, 200, cors);
  }

  if (path === '/api/clip' && request.method === 'POST') {
    let body: { url?: string };
    try {
      body = (await request.json()) as { url?: string };
    } catch {
      return jsonResponse({ error: 'Malformed JSON body' }, 400, cors);
    }
    const rawUrl = (body.url ?? '').trim();
    if (!rawUrl) {
      return jsonResponse({ error: 'URL is required' }, 400, cors);
    }
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return jsonResponse({ error: 'Invalid URL format' }, 400, cors);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return jsonResponse({ error: 'Only http:// and https:// URLs are supported' }, 400, cors);
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^169\.254\./.test(host)
    ) {
      return jsonResponse({ error: 'Private or local network URLs are not allowed' }, 403, cors);
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10_000);
      const res = await fetchFn(parsed.toString(), {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': 'SlopNotes-Clipper/1.0 (+https://slopnotes.pages.dev)',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
        },
      });
      clearTimeout(timeoutId);
      if (!res.ok) {
        return jsonResponse(
          { error: `Target site returned HTTP ${res.status}. You can still paste the article text manually.` },
          502,
          cors,
        );
      }
      const rawHtml = (await res.text()).slice(0, 1_500_000);
      const decodeEntities = (s: string) =>
        s
          .replace(/&nbsp;/gi, ' ')
          .replace(/&amp;/gi, '&')
          .replace(/&lt;/gi, '<')
          .replace(/&gt;/gi, '>')
          .replace(/&quot;/gi, '"')
          .replace(/&#39;|&apos;/gi, "'")
          .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
          .replace(/\s+/g, ' ')
          .trim();

      const ogTitleMatch = rawHtml.match(
        /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i,
      );
      const titleMatch = rawHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const title = decodeEntities(ogTitleMatch?.[1] ?? titleMatch?.[1] ?? parsed.hostname);

      const cleanedHtml = rawHtml
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
        .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
        .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
        .replace(/<footer[\s\S]*?<\/footer>/gi, ' ');

      const blockMatches = Array.from(
        cleanedHtml.matchAll(/<(h[1-4]|p|li|blockquote)[^>]*>([\s\S]*?)<\/\1>/gi),
      );
      const paragraphs: string[] = [];
      for (const m of blockMatches) {
        const plain = decodeEntities(m[2].replace(/<[^>]+>/g, ' '));
        if (plain.length >= 20 && paragraphs.length < 140) {
          paragraphs.push(plain);
        }
      }
      if (paragraphs.length === 0) {
        const fallback = decodeEntities(cleanedHtml.replace(/<[^>]+>/g, ' '));
        if (fallback) paragraphs.push(fallback.slice(0, 16_000));
      }
      const text = paragraphs.join('\n\n').slice(0, 40_000);
      return jsonResponse(
        {
          ok: true,
          title,
          url: res.url || parsed.toString(),
          paragraphs,
          text,
        },
        200,
        cors,
      );
    } catch (err) {
      return jsonResponse(
        {
          error:
            err instanceof Error
              ? `Could not fetch URL (${err.message}). Paste article text below to print.`
              : 'Could not fetch URL. Paste article text below to print.',
        },
        502,
        cors,
      );
    }
  }

  if (path === '/api/version') {
    return jsonResponse(
      {
        app: 'slopnotes',
        stage: 'prod',
        version: env.CF_VERSION_METADATA?.id || 'dev',
        tag: env.CF_VERSION_METADATA?.tag ?? null,
      },
      200,
      cors,
    );
  }

  // Auth endpoints
  if (path === '/api/auth/google' || path === '/api/auth/google/start') {
    return handleGoogleAuthRedirect(request, env);
  }
  if (path === '/api/auth/google/callback') {
    return handleGoogleAuthCallback(request, env, fetchFn);
  }
  if (path === '/api/auth/google/status') {
    return handleGoogleAuthStatus(env, cors);
  }
  if (path === '/api/auth/setup-token' && request.method === 'POST') {
    return handleMasterSetupToken(request, env, cors);
  }
  if (path === '/api/auth/pair/start' && request.method === 'POST') {
    return handlePairStart(request, env, cors);
  }
  if (path === '/api/auth/pair/approve' && request.method === 'POST') {
    return handlePairApprove(request, env, cors);
  }
  if (path === '/api/auth/pair/token' && request.method === 'POST') {
    return handlePairToken(request, env, cors);
  }
  if (path === '/api/auth/device/start' && request.method === 'POST') {
    return handleDeviceStart(request, env, cors);
  }
  if (path === '/api/auth/device/approve' && request.method === 'POST') {
    return handleDeviceApprove(request, env, cors);
  }
  if (path === '/api/auth/device/token' && request.method === 'POST') {
    return handleDeviceToken(request, env, cors);
  }
  if (path === '/api/auth/drive-token' && request.method === 'GET') {
    const session = await authenticateRequest(request, env);
    if (!session) return jsonResponse({ error: 'Unauthorized' }, 401, cors);
    const authHeader = request.headers.get('Authorization') ?? `Bearer ${session.token}`;
    const tokenInfo = await getFreshNotesDriveToken(env, session.userId, fetchFn, authHeader);
    if (!tokenInfo) return jsonResponse({ error: 'Drive not connected' }, 404, cors);
    return jsonResponse(tokenInfo, 200, cors);
  }
  if (path === '/api/auth/me') {
    const session = await authenticateRequest(request, env);
    if (!session) return jsonResponse({ authenticated: false }, 200, cors);
    return jsonResponse(
      {
        authenticated: true,
        token: session.token,
        user: { id: session.userId, email: session.email },
      },
      200,
      cors,
    );
  }
  if (path === '/api/auth/logout' && request.method === 'POST') {
    const token = extractRequestToken(request);
    if (token && env.DB) await deleteUserSession(env.DB, token);
    if (token && env.AUTH_WORKER) {
      await env.AUTH_WORKER.fetch('https://recall.internal/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    return jsonResponse({ success: true }, 200, {
      ...cors,
      'Set-Cookie': 'slopnotes_session=; Path=/; HttpOnly; Max-Age=0',
    });
  }

  // Sync endpoint
  if (path === '/api/sync' && request.method === 'POST') {
    if (!env.DB) return jsonResponse({ error: 'Database unavailable' }, 503, cors);
    const session = await authenticateRequest(request, env);
    if (!session) {
      return jsonResponse({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401, cors);
    }

    let body: NotesSyncRequest;
    try {
      body = (await request.json()) as NotesSyncRequest;
    } catch {
      return jsonResponse({ error: 'Malformed JSON payload' }, 400, cors);
    }

    if (!body?.changeset || !body?.clientCursor) {
      return jsonResponse({ error: 'Missing clientCursor or changeset' }, 400, cors);
    }

    try {
      const result = await syncNotesWithD1(
        env.DB,
        session.userId,
        body.clientCursor.hlc ?? '0',
        body.changeset,
      );
      const authHeader = request.headers.get('Authorization') ?? `Bearer ${session.token}`;
      await maybeRunDailyNotesDriveBackupForUser(env, session.userId, fetchFn, authHeader);
      return jsonResponse(result, 200, cors);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/limit|exceeded|quota|rows_read|rows_written|rate_limit|over_quota|D1_ERROR/i.test(msg)) {
        return jsonResponse(
          {
            error: 'D1 daily quota reached; notes are safely preserved locally.',
            code: 'RATE_LIMITED',
            retryAfter: 600,
          },
          429,
          cors,
        );
      }
      return jsonResponse({ error: 'Sync error', details: msg }, 500, cors);
    }
  }

  // Backup endpoints
  if (path === '/api/backup/drive-now' && request.method === 'POST') {
    if (!env.DB) return jsonResponse({ error: 'Database unavailable' }, 503, cors);
    const session = await authenticateRequest(request, env);
    if (!session) {
      return jsonResponse({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401, cors);
    }
    const authHeader = request.headers.get('Authorization') ?? `Bearer ${session.token}`;
    const result = await runNotesDriveBackupForUser(env, session.userId, fetchFn, authHeader);
    return jsonResponse(result, result.success ? 200 : 400, cors);
  }

  if (path === '/api/backup/status' && request.method === 'GET') {
    if (!env.DB) return jsonResponse({ error: 'Database unavailable' }, 503, cors);
    const session = await authenticateRequest(request, env);
    if (!session) {
      return jsonResponse({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401, cors);
    }
    const authHeader = request.headers.get('Authorization') ?? `Bearer ${session.token}`;
    const [lastAtRaw, lastDay, tokenInfo] = await Promise.all([
      getNotesUserMeta(env.DB, session.userId, 'last_drive_backup_at'),
      getNotesUserMeta(env.DB, session.userId, 'last_drive_backup_day'),
      getFreshNotesDriveToken(env, session.userId, fetchFn, authHeader),
    ]);
    const parsedAt = lastAtRaw ? Number(lastAtRaw) : NaN;
    return jsonResponse(
      {
        driveConnected: Boolean(tokenInfo),
        lastDriveBackupAt: Number.isFinite(parsedAt) ? parsedAt : null,
        lastDriveBackupDay: lastDay,
      },
      200,
      cors,
    );
  }

  // User settings sync endpoints (Gemini API key & model across devices)
  if (path === '/api/user-settings' && (request.method === 'GET' || request.method === 'PUT')) {
    if (!env.DB) return jsonResponse({ error: 'Database unavailable' }, 503, cors);
    const session = await authenticateRequest(request, env);
    if (!session) {
      return jsonResponse({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401, cors);
    }
    const raw = await getNotesUserMeta(env.DB, session.userId, 'user_settings');
    let existing = {
      geminiApiKey: '',
      geminiModel: 'gemini-flash-lite-latest',
      updatedAt: 0,
    };
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Partial<typeof existing>;
        existing = {
          geminiApiKey: typeof parsed.geminiApiKey === 'string' ? parsed.geminiApiKey : '',
          geminiModel:
            typeof parsed.geminiModel === 'string' && parsed.geminiModel.trim()
              ? parsed.geminiModel
              : 'gemini-flash-lite-latest',
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
        };
      } catch {
        // ignore malformed stored metadata
      }
    }

    if (request.method === 'GET') {
      return jsonResponse(existing, 200, cors);
    }

    let payload: {
      geminiApiKey?: string;
      geminiModel?: string;
      updatedAt?: number;
      force?: boolean;
    };
    try {
      payload = (await request.json()) as typeof payload;
    } catch {
      return jsonResponse({ error: 'Malformed JSON payload' }, 400, cors);
    }

    const incomingTs =
      typeof payload.updatedAt === 'number' && Number.isFinite(payload.updatedAt)
        ? payload.updatedAt
        : Date.now();
    if (!payload.force && incomingTs < existing.updatedAt) {
      return jsonResponse(existing, 200, cors);
    }

    const next = {
      geminiApiKey:
        typeof payload.geminiApiKey === 'string'
          ? payload.geminiApiKey.trim()
          : existing.geminiApiKey,
      geminiModel:
        typeof payload.geminiModel === 'string' && payload.geminiModel.trim()
          ? payload.geminiModel.trim()
          : existing.geminiModel,
      updatedAt: Math.max(incomingTs, existing.updatedAt),
    };
    await setNotesUserMeta(env.DB, session.userId, 'user_settings', JSON.stringify(next));
    return jsonResponse(next, 200, cors);
  }

  // Proxy SlopCards To-dos & Labels two-way sync via AUTH_WORKER (or recall public origin)
  if (path === '/api/tasks/sync' && request.method === 'POST') {
    const session = await authenticateRequest(request, env);
    if (!session) {
      return jsonResponse({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401, cors);
    }
    const rawBody = await request.text();
    const authHeader = request.headers.get('Authorization') ?? `Bearer ${session.token}`;
    try {
      const targetRes = env.AUTH_WORKER
        ? await env.AUTH_WORKER.fetch('https://recall.internal/api/tasks/sync', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: authHeader,
            },
            body: rawBody,
          })
        : await fetchFn('https://recall.recall-flashcards.workers.dev/api/tasks/sync', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: authHeader,
            },
            body: rawBody,
          });
      const text = await targetRes.text();
      return new Response(text, {
        status: targetRes.status,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          ...cors,
        },
      });
    } catch (err) {
      return jsonResponse(
        {
          error: 'Failed to sync tasks with SlopCards',
          details: err instanceof Error ? err.message : String(err),
        },
        502,
        cors,
      );
    }
  }

  // Binary Blob Sync endpoints: /api/blobs/:id
  if (path.startsWith('/api/blobs/')) {
    if (!env.DB) return jsonResponse({ error: 'Database unavailable' }, 503, cors);
    const session = await authenticateRequest(request, env);
    if (!session) {
      return jsonResponse({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401, cors);
    }
    const blobId = decodeURIComponent(path.slice('/api/blobs/'.length)).trim();
    if (!blobId || blobId.includes('/')) {
      return jsonResponse({ error: 'Invalid blob id' }, 400, cors);
    }

    if (request.method === 'HEAD') {
      const exists = await blobExistsInD1(env.DB, session.userId, blobId);
      return new Response(null, { status: exists ? 200 : 404, headers: cors });
    }

    if (request.method === 'PUT') {
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength > MAX_NOTES_BLOB_BYTES) {
        return jsonResponse({ error: 'Blob exceeds 20 MB sync limit' }, 413, cors);
      }
      const rawName = request.headers.get('X-Blob-Name') || blobId;
      let decodedName = rawName;
      try {
        decodedName = decodeURIComponent(rawName);
      } catch {
        // keep raw
      }
      const mimeType = request.headers.get('Content-Type') || 'application/octet-stream';
      const saved = await saveBlobInD1(env.DB, session.userId, blobId, decodedName, mimeType, bytes);
      return jsonResponse({ ok: true, id: blobId, ...saved }, 200, cors);
    }

    if (request.method === 'GET') {
      const blob = await loadBlobFromD1(env.DB, session.userId, blobId);
      if (!blob) return jsonResponse({ error: 'Blob not found' }, 404, cors);
      const copy = new Uint8Array(blob.bytes.byteLength);
      copy.set(blob.bytes);
      return new Response(copy.buffer, {
        status: 200,
        headers: {
          'Content-Type': blob.mimeType,
          'X-Blob-Name': encodeURIComponent(blob.name),
          'Cache-Control': 'private, max-age=31536000, immutable',
          ...cors,
        },
      });
    }
  }

  // Optional server-side Office -> PDF conversion proxy (falls back cleanly to client OOXML renderer)
  if (path === '/api/convert' && request.method === 'POST') {
    const convertSession = await authenticateRequest(request, env);
    if (!convertSession) {
      return jsonResponse({ error: 'Sign in to convert documents' }, 401, cors);
    }
    if (env.CONVERTER_URL) {
      try {
        const formData = await request.formData();
        const convRes = await fetchFn(
          `${env.CONVERTER_URL.replace(/\/+$/, '')}/forms/libreoffice/convert`,
          {
            method: 'POST',
            body: formData,
          },
        );
        if (convRes.ok) {
          const converted = new Uint8Array(await convRes.arrayBuffer());
          const looksLikePdf =
            converted.length > 4 &&
            converted[0] === 0x25 &&
            converted[1] === 0x50 &&
            converted[2] === 0x44 &&
            converted[3] === 0x46;
          if (looksLikePdf) {
            return new Response(converted, {
              status: 200,
              headers: { 'Content-Type': 'application/pdf', ...cors },
            });
          }
        }
      } catch {
        // fall through to client-fallback response
      }
    }
    return jsonResponse({ mode: 'client-fallback', supported: true }, 200, cors);
  }

  return jsonResponse({ error: 'Not found' }, 404, cors);
}

export default {
  async fetch(request: Request, env: NotesWorkerEnv): Promise<Response> {
    return handleNotesWorkerRequest(request, env);
  },
  async scheduled(
    _event: unknown,
    env: NotesWorkerEnv,
    ctx?: { waitUntil: (p: Promise<unknown>) => void },
  ): Promise<void> {
    const p = runScheduledNotesDriveBackups(env);
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(p);
    } else {
      await p;
    }
  },
};
