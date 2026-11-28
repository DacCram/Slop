import { listAllDriveFolderFiles, pruneDriveBackupFolder } from '../../lib/backup/driveApi';
import { srsToday } from '../../lib/date';
import { readNotesSetting, writeNotesSetting } from '../data/idbStore';
import type { NotesDatabaseState } from '../data/types';
import { getNotesApiEndpoint } from '../sync/endpoint';
import {
  buildNotesBackupSnapshot,
  verifyNotesBackupSnapshot,
  type SlopnotesBackupSnapshot,
} from './snapshot';

export {
  buildNotesBackupSnapshot,
  verifyNotesBackupSnapshot,
  type SlopnotesBackupSnapshot,
} from './snapshot';

export const SETTING_NOTES_DRIVE_CONNECTED = 'slopnotes.drive.connected';
export const SETTING_NOTES_DRIVE_LAST_AT = 'slopnotes.drive.last_backup_at';
export const SETTING_NOTES_DRIVE_LAST_DAY = 'slopnotes.drive.last_backup_day';
export const SETTING_NOTES_DRIVE_LAST_ERROR = 'slopnotes.drive.last_error';

const DRIVE_FOLDER_NAME = 'Slopnotes Backups';
const DRIVE_API_ROOT = 'https://www.googleapis.com';

export interface NotesDriveBackupMeta {
  id: string;
  name: string;
  createdTime: string;
  createdAt: number;
  notebookCount: number;
  pageCount: number;
  checksum: string;
}

export interface NotesDriveBackupStatus {
  connected: boolean;
  lastBackupAt: number | null;
  lastBackupDay: string | null;
  lastError: string | null;
}

let cachedDriveToken: { authToken: string; accessToken: string; expiresAt: number } | null = null;

export function clearCachedNotesDriveToken(): void {
  cachedDriveToken = null;
}

export function isNotesDriveConnected(): boolean {
  return readNotesSetting(SETTING_NOTES_DRIVE_CONNECTED) === 'true';
}

export function markNotesDriveConnected(): void {
  writeNotesSetting(SETTING_NOTES_DRIVE_CONNECTED, 'true');
  writeNotesSetting(SETTING_NOTES_DRIVE_LAST_ERROR, null);
}

export function clearNotesDriveState(): void {
  clearCachedNotesDriveToken();
  writeNotesSetting(SETTING_NOTES_DRIVE_CONNECTED, null);
  writeNotesSetting(SETTING_NOTES_DRIVE_LAST_AT, null);
  writeNotesSetting(SETTING_NOTES_DRIVE_LAST_DAY, null);
  writeNotesSetting(SETTING_NOTES_DRIVE_LAST_ERROR, null);
}

export function getNotesDriveBackupStatus(): NotesDriveBackupStatus {
  const rawAt = readNotesSetting(SETTING_NOTES_DRIVE_LAST_AT);
  const parsedAt = rawAt ? Number(rawAt) : NaN;
  return {
    connected: isNotesDriveConnected(),
    lastBackupAt: Number.isFinite(parsedAt) && parsedAt > 0 ? parsedAt : null,
    lastBackupDay: readNotesSetting(SETTING_NOTES_DRIVE_LAST_DAY),
    lastError: readNotesSetting(SETTING_NOTES_DRIVE_LAST_ERROR),
  };
}

export function isNotesDailyDriveBackupDue(now = Date.now()): boolean {
  if (!isNotesDriveConnected()) return false;
  const lastDay = readNotesSetting(SETTING_NOTES_DRIVE_LAST_DAY);
  return lastDay !== srsToday(now);
}

export async function fetchNotesDriveAccessToken(
  authToken: string | null,
  fetchFn: typeof fetch = (...args) => globalThis.fetch(...args),
): Promise<string | null> {
  if (!authToken) return null;
  if (
    cachedDriveToken &&
    cachedDriveToken.authToken === authToken &&
    Date.now() < cachedDriveToken.expiresAt - 120_000
  ) {
    return cachedDriveToken.accessToken;
  }
  try {
    const res = await fetchFn(getNotesApiEndpoint('/api/auth/drive-token'), {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { accessToken?: string; expiresIn?: number };
    if (!data.accessToken) return null;
    cachedDriveToken = {
      authToken,
      accessToken: data.accessToken,
      expiresAt: Date.now() + (data.expiresIn ?? 3600) * 1000,
    };
    return data.accessToken;
  } catch {
    return null;
  }
}

async function findOrCreateDriveBackupFolder(
  accessToken: string,
  fetchFn: typeof fetch = (...args) => globalThis.fetch(...args),
): Promise<string> {
  const q = encodeURIComponent(
    `name = '${DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
  );
  const res = await fetchFn(`${DRIVE_API_ROOT}/drive/v3/files?q=${q}&fields=files(id)`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 401) {
    clearCachedNotesDriveToken();
    throw new Error('Drive token expired (HTTP 401)');
  }
  if (res.ok) {
    const data = (await res.json()) as { files?: Array<{ id: string }> };
    if (data.files && data.files.length > 0) return data.files[0].id;
  }
  const createRes = await fetchFn(`${DRIVE_API_ROOT}/drive/v3/files`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (createRes.status === 401) {
    clearCachedNotesDriveToken();
    throw new Error('Drive token expired (HTTP 401)');
  }
  if (!createRes.ok) throw new Error('Failed to create Slopnotes Backups folder in Drive');
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function uploadNotesBackupToDrive(
  accessToken: string,
  state: NotesDatabaseState,
  fetchFn: typeof fetch = (...args) => globalThis.fetch(...args),
): Promise<{ fileId: string; fileName: string; snapshot: SlopnotesBackupSnapshot }> {
  const snapshot = buildNotesBackupSnapshot(state);
  const folderId = await findOrCreateDriveBackupFolder(accessToken, fetchFn);
  const dateStr = new Date(snapshot.createdAt).toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const fileName = `slopnotes-backup-${dateStr}.json`;
  const boundary = `-------SlopnotesClientBoundary${Date.now()}`;
  const metadata = JSON.stringify({
    name: fileName,
    mimeType: 'application/json',
    parents: [folderId],
    appProperties: {
      app: 'slopnotes',
      snapshotId: snapshot.id,
      checksum: snapshot.checksum,
      notebookCount: String(snapshot.notebookCount),
      pageCount: String(snapshot.pageCount),
      createdAt: String(snapshot.createdAt),
    },
  });
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(snapshot)}\r\n--${boundary}--`;

  const res = await fetchFn(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );
  if (res.status === 401) {
    clearCachedNotesDriveToken();
    throw new Error('Drive token expired (HTTP 401)');
  }
  if (!res.ok) throw new Error(`Drive upload failed (${res.status})`);
  const json = (await res.json()) as { id: string };

  // Enforce 10-day rolling retention loop (non-fatal if pruning fails)
  await pruneDriveBackupFolder(fetchFn, DRIVE_API_ROOT, accessToken, folderId, {
    now: snapshot.createdAt,
  }).catch(() => 0);

  writeNotesSetting(SETTING_NOTES_DRIVE_LAST_AT, String(snapshot.createdAt));
  writeNotesSetting(SETTING_NOTES_DRIVE_LAST_DAY, srsToday(snapshot.createdAt));
  writeNotesSetting(SETTING_NOTES_DRIVE_LAST_ERROR, null);

  return { fileId: json.id, fileName, snapshot };
}

export async function listNotesDriveBackups(
  accessToken: string,
  fetchFn: typeof fetch = (...args) => globalThis.fetch(...args),
): Promise<NotesDriveBackupMeta[]> {
  const folderId = await findOrCreateDriveBackupFolder(accessToken, fetchFn);
  const files = await listAllDriveFolderFiles(
    fetchFn,
    DRIVE_API_ROOT,
    accessToken,
    folderId,
    "mimeType = 'application/json'",
  );
  return files.map((f) => {
    const props = f.appProperties ?? {};
    const createdAt = props.createdAt
      ? Number(props.createdAt)
      : new Date(f.createdTime ?? 0).getTime() || 0;
    return {
      id: f.id,
      name: f.name,
      createdTime: f.createdTime ?? new Date(createdAt).toISOString(),
      createdAt,
      notebookCount: props.notebookCount ? Number(props.notebookCount) : 0,
      pageCount: props.pageCount ? Number(props.pageCount) : 0,
      checksum: props.checksum ?? '',
    };
  });
}

export async function downloadNotesDriveBackup(
  accessToken: string,
  fileId: string,
  fetchFn: typeof fetch = (...args) => globalThis.fetch(...args),
): Promise<SlopnotesBackupSnapshot> {
  const res = await fetchFn(`${DRIVE_API_ROOT}/drive/v3/files/${fileId}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 401) {
    clearCachedNotesDriveToken();
    throw new Error('Drive token expired (HTTP 401)');
  }
  if (!res.ok) throw new Error(`Failed to download backup (${res.status})`);
  const json = await res.json();
  const verified = verifyNotesBackupSnapshot(json);
  if (!verified) throw new Error('Backup checksum or format verification failed');
  return verified;
}

export async function backUpNotesToDriveNow(
  state: NotesDatabaseState,
  authToken: string | null,
  fetchFn: typeof fetch = (...args) => globalThis.fetch(...args),
): Promise<{
  success: boolean;
  fileId?: string;
  fileName?: string;
  createdAt?: number;
  error?: string;
  reconnectNeeded?: boolean;
}> {
  if (!authToken) {
    return {
      success: false,
      error: 'Sign in with Google first to enable Google Drive backups.',
      reconnectNeeded: true,
    };
  }
  const accessToken = await fetchNotesDriveAccessToken(authToken, fetchFn);
  if (!accessToken) {
    const msg = 'Google Drive session expired or not connected. Reconnect with Google to resume backups.';
    writeNotesSetting(SETTING_NOTES_DRIVE_LAST_ERROR, msg);
    return { success: false, error: msg, reconnectNeeded: true };
  }
  try {
    const result = await uploadNotesBackupToDrive(accessToken, state, fetchFn);
    markNotesDriveConnected();
    return {
      success: true,
      fileId: result.fileId,
      fileName: result.fileName,
      createdAt: result.snapshot.createdAt,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    writeNotesSetting(SETTING_NOTES_DRIVE_LAST_ERROR, msg);
    return {
      success: false,
      error: msg,
      reconnectNeeded: /401|token expired|unauthorized/i.test(msg),
    };
  }
}
