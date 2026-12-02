import type { StudyAppState } from '../types/study';
import { validateImportedState } from './storage';

export const DRIVE_FOLDER_NAME = 'DersRotası';
export const DRIVE_FILE_NAME = 'dersrotasi-verilerim.json';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const DRIVE_ID_REGEX = /^[a-zA-Z0-9_-]{8,128}$/;

export class DriveAuthError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'DriveAuthError';
    this.status = status;
  }
}

export interface DriveBackupSummary {
  folderId: string | null;
  folderUrl: string | null;
  fileId: string | null;
  modifiedTime: string | null;
  remoteState: StudyAppState | null;
}

export interface DriveSyncSaveResult {
  folderId: string;
  folderUrl: string;
  fileId: string;
  modifiedTime: string;
}

export function isValidDriveId(value: unknown): value is string {
  return typeof value === 'string' && DRIVE_ID_REGEX.test(value);
}

export function buildSafeDriveFolderUrl(folderId: string | null): string | null {
  if (!isValidDriveId(folderId)) return null;
  return `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}`;
}

/**
 * Compares local and remote study state timestamps to tell which copy is newer.
 */
export function compareSyncTimestamps(
  localUpdatedAt?: string | null,
  remoteModifiedTime?: string | null
): 'remote-newer' | 'local-newer' | 'equal' | 'unknown' {
  const localMs = localUpdatedAt ? Date.parse(localUpdatedAt) : Number.NaN;
  const remoteMs = remoteModifiedTime ? Date.parse(remoteModifiedTime) : Number.NaN;
  if (Number.isNaN(localMs) || Number.isNaN(remoteMs)) {
    return 'unknown';
  }
  const diff = remoteMs - localMs;
  if (Math.abs(diff) <= 3000) return 'equal';
  return diff > 0 ? 'remote-newer' : 'local-newer';
}

/**
 * Formats an ISO timestamp for Turkish Drive sync status display.
 */
export function formatSyncTimeTurkish(iso: string | null): string {
  if (!iso) return 'Henüz senkronize edilmedi';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return 'Bilinmiyor';
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

async function driveJsonFetch<T>(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401) {
    throw new DriveAuthError(
      'Google Drive oturum süreniz doldu. Lütfen erişimi yenileyip tekrar deneyin.',
      401
    );
  }
  if (res.status === 403) {
    throw new DriveAuthError(
      'Google Drive erişim izni eksik görünüyor. Lütfen Google hesabınızla yeniden bağlanıp Drive iznini onaylayın.',
      403
    );
  }
  if (!res.ok) {
    let apiMsg = 'Google Drive işlemi tamamlanamadı.';
    try {
      const errData = (await res.json()) as { error?: { message?: string } };
      if (errData?.error?.message) {
        apiMsg = errData.error.message;
      }
    } catch {
      // ignore parse errors
    }
    throw new Error(apiMsg);
  }
  return (await res.json()) as T;
}

interface DriveFileEntry {
  id?: string;
  name?: string;
  modifiedTime?: string;
}

interface DriveFilesListResponse {
  files?: DriveFileEntry[];
}

function escapeDriveQueryString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function findDersRotasiFolder(accessToken: string): Promise<DriveFileEntry | null> {
  const q = `mimeType = 'application/vnd.google-apps.folder' and name = '${escapeDriveQueryString(
    DRIVE_FOLDER_NAME
  )}' and trashed = false`;
  const params = new URLSearchParams({
    q,
    spaces: 'drive',
    fields: 'files(id, name, modifiedTime)',
    orderBy: 'modifiedTime desc',
    pageSize: '5',
  });
  const data = await driveJsonFetch<DriveFilesListResponse>(
    `${DRIVE_API_BASE}/files?${params.toString()}`,
    accessToken
  );
  const first = data.files?.[0];
  return first && isValidDriveId(first.id) ? first : null;
}

async function findDataFileInFolder(
  accessToken: string,
  folderId: string
): Promise<DriveFileEntry | null> {
  if (!isValidDriveId(folderId)) return null;
  const q = `'${folderId}' in parents and name = '${escapeDriveQueryString(
    DRIVE_FILE_NAME
  )}' and trashed = false`;
  const params = new URLSearchParams({
    q,
    spaces: 'drive',
    fields: 'files(id, name, modifiedTime)',
    orderBy: 'modifiedTime desc',
    pageSize: '5',
  });
  const data = await driveJsonFetch<DriveFilesListResponse>(
    `${DRIVE_API_BASE}/files?${params.toString()}`,
    accessToken
  );
  const first = data.files?.[0];
  return first && isValidDriveId(first.id) ? first : null;
}

/**
 * Read-only check of the user's Google Drive for the DersRotası folder and backup file.
 * Does NOT create or mutate any files in Drive.
 */
export async function inspectDriveBackup(accessToken: string): Promise<DriveBackupSummary> {
  const folder = await findDersRotasiFolder(accessToken);
  if (!folder || !isValidDriveId(folder.id)) {
    return {
      folderId: null,
      folderUrl: null,
      fileId: null,
      modifiedTime: null,
      remoteState: null,
    };
  }

  const folderId = folder.id;
  const folderUrl = buildSafeDriveFolderUrl(folderId);
  const dataFile = await findDataFileInFolder(accessToken, folderId);

  if (!dataFile || !isValidDriveId(dataFile.id)) {
    return {
      folderId,
      folderUrl,
      fileId: null,
      modifiedTime: null,
      remoteState: null,
    };
  }

  const fileId = dataFile.id;
  const rawRes = await fetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    }
  );

  if (rawRes.status === 401 || rawRes.status === 403) {
    throw new DriveAuthError(
      'Google Drive dosyasını okumak için oturum yenilenmesi gerekiyor.',
      rawRes.status
    );
  }

  let remoteState: StudyAppState | null = null;
  if (rawRes.ok) {
    try {
      const parsed = await rawRes.json();
      remoteState = validateImportedState(parsed);
    } catch {
      remoteState = null;
    }
  }

  return {
    folderId,
    folderUrl,
    fileId,
    modifiedTime: dataFile.modifiedTime || remoteState?.updatedAt || null,
    remoteState,
  };
}

async function createDersRotasiFolder(accessToken: string): Promise<string> {
  const created = await driveJsonFetch<DriveFileEntry>(
    `${DRIVE_API_BASE}/files?fields=id`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: DRIVE_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );
  if (!isValidDriveId(created.id)) {
    throw new Error('Google Drive klasörü oluşturulamadı.');
  }
  return created.id;
}

/**
 * Saves the current StudyAppState JSON into the DersRotası folder in Google Drive.
 * Creates the folder/file if missing, or updates the existing file in place.
 * Must only be invoked after explicit user confirmation.
 */
export async function saveStateToDrive(
  accessToken: string,
  state: StudyAppState,
  known?: { folderId?: string | null; fileId?: string | null }
): Promise<DriveSyncSaveResult> {
  let folderId = known?.folderId && isValidDriveId(known.folderId) ? known.folderId : null;
  let fileId = known?.fileId && isValidDriveId(known.fileId) ? known.fileId : null;

  if (!folderId) {
    const existingFolder = await findDersRotasiFolder(accessToken);
    folderId = existingFolder && isValidDriveId(existingFolder.id)
      ? existingFolder.id
      : await createDersRotasiFolder(accessToken);
  }

  if (!fileId) {
    const existingFile = await findDataFileInFolder(accessToken, folderId);
    if (existingFile && isValidDriveId(existingFile.id)) {
      fileId = existingFile.id;
    }
  }

  const payload: StudyAppState = {
    ...state,
    updatedAt: new Date().toISOString(),
  };
  const jsonBody = JSON.stringify(payload, null, 2);

  if (fileId) {
    const updated = await driveJsonFetch<DriveFileEntry>(
      `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,modifiedTime`,
      accessToken,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: jsonBody,
      }
    );
    const verifiedFileId = isValidDriveId(updated.id) ? updated.id : fileId;
    return {
      folderId,
      folderUrl: buildSafeDriveFolderUrl(folderId)!,
      fileId: verifiedFileId,
      modifiedTime: updated.modifiedTime || payload.updatedAt!,
    };
  }

  // Create new file inside DersRotası folder using multipart upload
  const boundary = `dersrotasi_${Date.now().toString(36)}`;
  const metadata = JSON.stringify({
    name: DRIVE_FILE_NAME,
    mimeType: 'application/json',
    parents: [folderId],
  });

  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadata,
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    jsonBody,
    `--${boundary}--`,
  ].join('\r\n');

  const created = await driveJsonFetch<DriveFileEntry>(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,modifiedTime`,
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );

  if (!isValidDriveId(created.id)) {
    throw new Error('Google Drive yedek dosyası oluşturulamadı.');
  }

  return {
    folderId,
    folderUrl: buildSafeDriveFolderUrl(folderId)!,
    fileId: created.id,
    modifiedTime: created.modifiedTime || payload.updatedAt!,
  };
}
