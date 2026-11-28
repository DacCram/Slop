import { readNotesSetting, writeNotesSetting } from '../data/idbStore';
import { getNotesApiEndpoint } from '../sync/endpoint';

export const NOTES_GEMINI_MODELS = [
  {
    id: 'gemini-flash-lite-latest',
    label: 'Gemini Flash-Lite (Latest)',
    description: 'Fast & responsive',
  },
  {
    id: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    description: 'Advanced reasoning',
  },
  {
    id: 'gemini-flash-latest',
    label: 'Gemini Flash (Latest)',
    description: 'Standard',
  },
] as const;

export type NotesGeminiModelId = (typeof NOTES_GEMINI_MODELS)[number]['id'];

export const DEFAULT_NOTES_GEMINI_MODEL: NotesGeminiModelId = 'gemini-flash-lite-latest';
export const SETTING_NOTES_GEMINI_MODEL = 'slopnotes.gemini.model';
export const SETTING_NOTES_GEMINI_UPDATED_AT = 'slopnotes.gemini.updated_at';
const SETTING_NOTES_GEMINI_KEY_LOCAL = 'slopnotes.gemini.api_key';

export function getStoredGeminiModel(): string {
  const saved = readNotesSetting(SETTING_NOTES_GEMINI_MODEL)?.trim();
  if (!saved || saved === 'gemini-2.5-flash') {
    return DEFAULT_NOTES_GEMINI_MODEL;
  }
  return saved;
}

export function setStoredGeminiModel(modelId: string): void {
  const clean = modelId.trim();
  writeNotesSetting(
    SETTING_NOTES_GEMINI_MODEL,
    clean && clean !== 'gemini-2.5-flash' ? clean : DEFAULT_NOTES_GEMINI_MODEL,
  );
}

export function getStoredGeminiUpdatedAt(): number {
  const raw = readNotesSetting(SETTING_NOTES_GEMINI_UPDATED_AT);
  const n = raw ? Number(raw) : 0;
  return Number.isFinite(n) ? n : 0;
}

export function touchGeminiSettingsUpdatedAt(ts = Date.now()): number {
  writeNotesSetting(SETTING_NOTES_GEMINI_UPDATED_AT, String(ts));
  return ts;
}

export async function syncGeminiSettingsWithCloud(
  authToken: string | null,
  opts?: { push?: boolean; fetchFn?: typeof fetch },
): Promise<{
  ok: boolean;
  geminiApiKey: string;
  geminiModel: string;
  updatedAt: number;
  error?: string;
}> {
  const localKey = (readNotesSetting(SETTING_NOTES_GEMINI_KEY_LOCAL) ?? '').trim();
  const localModel = getStoredGeminiModel();
  const localUpdatedAt = getStoredGeminiUpdatedAt();
  if (!authToken) {
    return {
      ok: false,
      geminiApiKey: localKey,
      geminiModel: localModel,
      updatedAt: localUpdatedAt,
      error: 'Not signed in',
    };
  }
  const fetchFn = opts?.fetchFn ?? ((...args: Parameters<typeof fetch>) => globalThis.fetch(...args));
  const endpoint = getNotesApiEndpoint('/api/user-settings');
  const headers: Record<string, string> = {
    Authorization: `Bearer ${authToken}`,
    'Content-Type': 'application/json',
  };

  try {
    if (opts?.push) {
      const updatedAt = touchGeminiSettingsUpdatedAt(Date.now());
      const res = await fetchFn(endpoint, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          geminiApiKey: localKey,
          geminiModel: localModel,
          updatedAt,
          force: true,
        }),
      });
      if (!res.ok) {
        return {
          ok: false,
          geminiApiKey: localKey,
          geminiModel: localModel,
          updatedAt,
          error: `HTTP ${res.status}`,
        };
      }
      const saved = (await res.json()) as {
        geminiApiKey?: string;
        geminiModel?: string;
        updatedAt?: number;
      };
      return {
        ok: true,
        geminiApiKey: saved.geminiApiKey ?? localKey,
        geminiModel: saved.geminiModel ?? localModel,
        updatedAt: saved.updatedAt ?? updatedAt,
      };
    }

    const res = await fetchFn(endpoint, { method: 'GET', headers });
    if (!res.ok) {
      return {
        ok: false,
        geminiApiKey: localKey,
        geminiModel: localModel,
        updatedAt: localUpdatedAt,
        error: `HTTP ${res.status}`,
      };
    }
    const remote = (await res.json()) as {
      geminiApiKey?: string;
      geminiModel?: string;
      updatedAt?: number;
    };
    const remoteKey = (remote.geminiApiKey ?? '').trim();
    const remoteModel = (remote.geminiModel ?? DEFAULT_NOTES_GEMINI_MODEL).trim() || DEFAULT_NOTES_GEMINI_MODEL;
    const remoteTs = typeof remote.updatedAt === 'number' ? remote.updatedAt : 0;

    if (remoteTs > localUpdatedAt || (!localKey && Boolean(remoteKey))) {
      writeNotesSetting(SETTING_NOTES_GEMINI_KEY_LOCAL, remoteKey || null);
      setStoredGeminiModel(remoteModel);
      touchGeminiSettingsUpdatedAt(remoteTs || Date.now());
      return {
        ok: true,
        geminiApiKey: remoteKey,
        geminiModel: remoteModel,
        updatedAt: remoteTs,
      };
    }

    if (localKey && (localUpdatedAt > remoteTs || !remoteKey)) {
      const pushTs = localUpdatedAt || touchGeminiSettingsUpdatedAt(Date.now());
      const putRes = await fetchFn(endpoint, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          geminiApiKey: localKey,
          geminiModel: localModel,
          updatedAt: pushTs,
        }),
      });
      if (putRes.ok) {
        return {
          ok: true,
          geminiApiKey: localKey,
          geminiModel: localModel,
          updatedAt: pushTs,
        };
      }
    }

    return {
      ok: true,
      geminiApiKey: localKey,
      geminiModel: localModel,
      updatedAt: localUpdatedAt,
    };
  } catch (err) {
    return {
      ok: false,
      geminiApiKey: localKey,
      geminiModel: localModel,
      updatedAt: localUpdatedAt,
      error: err instanceof Error ? err.message : 'Network error',
    };
  }
}

export interface NotesGeminiCallParams {
  apiKey: string;
  body: Record<string, unknown>;
  model?: string;
  fetchFn?: typeof fetch;
}

export interface NotesGeminiCallResult {
  text: string;
  modelUsed: string;
}

function isModelUnavailableError(status: number, message: string): boolean {
  if (status === 404) return true;
  const lower = message.toLowerCase();
  return (
    lower.includes('no longer available') ||
    lower.includes('deprecated') ||
    lower.includes('not found') ||
    lower.includes('not supported')
  );
}

export async function callNotesGeminiGenerateContent({
  apiKey,
  body,
  model,
  fetchFn = fetch,
}: NotesGeminiCallParams): Promise<NotesGeminiCallResult> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('Please add your Google Gemini API key in Settings.');
  }

  const preferred = (model ?? getStoredGeminiModel()).trim() || DEFAULT_NOTES_GEMINI_MODEL;
  const candidates = [
    preferred,
    ...NOTES_GEMINI_MODELS.map((m) => m.id).filter((id) => id !== preferred),
  ];

  let lastError = 'Gemini request failed.';
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidate)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';
      return { text, modelUsed: candidate };
    }

    const errJson = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    const msg = errJson?.error?.message || `Gemini request failed (${res.status})`;
    lastError = msg;

    if (!isModelUnavailableError(res.status, msg)) {
      throw new Error(msg);
    }
  }

  throw new Error(lastError);
}
