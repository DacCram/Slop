/**
 * src/lib/backup/driveApi.ts
 *
 * Small fetch-only Google Drive helpers shared by the browser Drive destination
 * and the Cloudflare Worker cron backup runner.
 *
 * Why this exists: Drive's files.list returns at most 100 files per page by
 * default. Each backup writes one JSON snapshot plus one CSV per deck, so after
 * a few days the folder holds far more than 100 files. Listing only the first
 * page (newest first) meant the oldest backups were never even seen by the
 * retention pass, so they were never deleted. Every listing now paginates.
 */
import { planDriveFolderCleanup, type DriveFileRecord } from './retention';

export const DRIVE_LIST_FIELDS = 'nextPageToken,files(id,name,mimeType,createdTime,appProperties)';

export class DriveAuthError extends Error {
  constructor() {
    super('Drive token expired (HTTP 401)');
    this.name = 'DriveAuthError';
  }
}

/**
 * Lists every non-trashed file in a Drive folder, following nextPageToken.
 * Throws DriveAuthError on 401 and Error on other failures.
 */
export async function listAllDriveFolderFiles(
  fetchFn: typeof fetch,
  apiRoot: string,
  token: string,
  folderId: string,
  extraQuery?: string,
): Promise<DriveFileRecord[]> {
  const q = `'${folderId}' in parents and trashed = false${extraQuery ? ` and ${extraQuery}` : ''}`;
  const out: DriveFileRecord[] = [];
  let pageToken: string | undefined;
  // Hard cap on pages as a safety valve against a misbehaving API.
  for (let page = 0; page < 50; page++) {
    const params = new URLSearchParams({
      q,
      fields: DRIVE_LIST_FIELDS,
      orderBy: 'createdTime desc',
      pageSize: '1000',
    });
    if (pageToken) params.set('pageToken', pageToken);

    const res = await fetchFn(`${apiRoot}/drive/v3/files?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) throw new DriveAuthError();
    if (!res.ok) throw new Error(`Drive list failed: ${res.status}`);

    const data = (await res.json()) as { files?: DriveFileRecord[]; nextPageToken?: string };
    out.push(...(data.files ?? []));
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }
  return out;
}

/**
 * Applies the 10-day rolling retention loop to the backup folder, deleting
 * expired JSON snapshots, their CSVs, and orphaned CSVs.
 * Returns the number of files deleted.
 */
export async function pruneDriveBackupFolder(
  fetchFn: typeof fetch,
  apiRoot: string,
  token: string,
  folderId: string,
  options?: { now?: number; maxDays?: number },
): Promise<number> {
  const files = await listAllDriveFolderFiles(fetchFn, apiRoot, token, folderId);
  const toDelete = planDriveFolderCleanup(files, options);
  let deleted = 0;
  for (const id of toDelete) {
    const res = await fetchFn(`${apiRoot}/drive/v3/files/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) throw new DriveAuthError();
    if (res.ok || res.status === 404) deleted++;
  }
  return deleted;
}
