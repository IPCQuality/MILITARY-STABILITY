import {
  GoogleAuthProvider,
  linkWithPopup,
  reauthenticateWithPopup,
  type UserCredential,
} from 'firebase/auth';
import { auth } from '../config/firebase';
import { formatCaughtError } from './firebaseShared';

export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;

// Token disimpan ketat di memori saja (tidak pernah di localStorage / sessionStorage)
let driveAccessToken: string | null = null;
let driveConnectedEmail: string | null = null;

export class DriveAuthExpiredError extends Error {
  constructor(message = 'Sesi izin Google Drive telah berakhir. Hubungkan ulang Google Drive Anda.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

export interface DriveFolderInfo {
  id: string;
  name: string;
  webViewLink?: string;
}

export interface DriveUploadedFileInfo {
  id: string;
  name: string;
  webViewLink?: string;
  updatedExisting: boolean;
}

export function getDriveAccessToken(): string | null {
  return driveAccessToken;
}

export function getDriveConnectedEmail(): string | null {
  return driveConnectedEmail;
}

export function hasDriveConnection(): boolean {
  return Boolean(driveAccessToken);
}

export function clearDriveSession(): void {
  driveAccessToken = null;
  driveConnectedEmail = null;
}

export async function connectAdminGoogleDriveFirebase(
  expectedAdminEmail?: string
): Promise<{
  ok: boolean;
  email?: string;
  error?: string;
}> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return {
      ok: false,
      error: 'Sesi login tidak ditemukan. Silakan masuk ulang sebagai Admin.',
    };
  }

  const provider = new GoogleAuthProvider();
  for (const scope of DRIVE_SCOPES) {
    provider.addScope(scope);
  }
  const loginHint = expectedAdminEmail?.trim() || currentUser.email || undefined;
  provider.setCustomParameters({
    prompt: 'consent select_account',
    ...(loginHint ? { login_hint: loginHint } : {}),
  });

  try {
    const hasGoogleProvider = currentUser.providerData.some(
      (p) => p?.providerId === 'google.com'
    );

    let cred: UserCredential;
    if (hasGoogleProvider) {
      cred = await reauthenticateWithPopup(currentUser, provider);
    } else {
      try {
        cred = await linkWithPopup(currentUser, provider);
      } catch (linkErr) {
        const code =
          typeof linkErr === 'object' && linkErr !== null && 'code' in linkErr
            ? String((linkErr as { code?: unknown }).code ?? '')
            : '';
        if (
          code === 'auth/provider-already-linked' ||
          code === 'auth/credential-already-in-use'
        ) {
          cred = await reauthenticateWithPopup(currentUser, provider);
        } else {
          throw linkErr;
        }
      }
    }

    const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
    const token = oauthCred?.accessToken?.trim() ?? '';
    if (!token) {
      return {
        ok: false,
        error:
          'Token akses Google Drive tidak diterima. Pastikan Anda mencentang izin Google Drive saat menyetujui akses.',
      };
    }

    const grantedEmail = (cred.user.email || loginHint || '').trim();
    driveAccessToken = token;
    driveConnectedEmail = grantedEmail || null;

    return {
      ok: true,
      email: grantedEmail || undefined,
    };
  } catch (err) {
    const rawCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    if (rawCode === 'auth/popup-closed-by-user') {
      return {
        ok: false,
        error: 'Jendela izin Google Drive ditutup sebelum proses selesai.',
      };
    }
    if (rawCode === 'auth/popup-blocked') {
      return {
        ok: false,
        error: 'Popup browser diblokir. Izinkan popup untuk situs ini lalu coba lagi.',
      };
    }
    if (rawCode === 'auth/user-mismatch') {
      return {
        ok: false,
        error: 'Pilih akun Google yang sama dengan akun Admin yang sedang login.',
      };
    }
    return {
      ok: false,
      error: formatCaughtError(err, 'Gagal menghubungkan akun Google Drive Admin.'),
    };
  }
}

function escapeDriveQueryLiteral(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function parseDriveErrorMessage(res: Response): Promise<string> {
  try {
    const json = (await res.json()) as {
      error?: { message?: string };
    };
    const msg = json?.error?.message;
    if (msg && msg.trim()) return msg.trim();
  } catch {
    // ignore non-json error response
  }
  return `Google Drive merespons kode HTTP ${res.status}`;
}

async function fetchDriveJson<T>(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers ?? {}),
    },
  });

  if (res.status === 401) {
    clearDriveSession();
    throw new DriveAuthExpiredError();
  }

  if (!res.ok) {
    const message = await parseDriveErrorMessage(res);
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export async function ensureDriveFolder(
  accessToken: string,
  folderName: string,
  parentId?: string
): Promise<DriveFolderInfo> {
  const escapedName = escapeDriveQueryLiteral(folderName);
  const parentClause = parentId
    ? `'${escapeDriveQueryLiteral(parentId)}' in parents`
    : `'root' in parents`;
  const q = `mimeType = 'application/vnd.google-apps.folder' and name = '${escapedName}' and ${parentClause} and trashed = false`;

  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
    q
  )}&fields=${encodeURIComponent('files(id,name,webViewLink)')}&spaces=drive&pageSize=10`;

  const searchRes = await fetchDriveJson<{ files?: DriveFolderInfo[] }>(
    searchUrl,
    accessToken
  );

  const existing = searchRes.files?.[0];
  if (existing?.id) {
    return existing;
  }

  const createUrl =
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink';
  return fetchDriveJson<DriveFolderInfo>(createUrl, accessToken, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });
}

async function findExistingFileInFolder(
  accessToken: string,
  filename: string,
  parentId: string
): Promise<string | null> {
  const escapedName = escapeDriveQueryLiteral(filename);
  const escapedParent = escapeDriveQueryLiteral(parentId);
  const q = `mimeType != 'application/vnd.google-apps.folder' and name = '${escapedName}' and '${escapedParent}' in parents and trashed = false`;
  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
    q
  )}&fields=${encodeURIComponent('files(id)')}&spaces=drive&pageSize=5`;

  const data = await fetchDriveJson<{ files?: { id: string }[] }>(url, accessToken);
  return data.files?.[0]?.id ?? null;
}

export async function uploadBinaryFileToDrive(
  accessToken: string,
  params: {
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
    parentId: string;
  }
): Promise<DriveUploadedFileInfo> {
  const existingId = await findExistingFileInFolder(
    accessToken,
    params.filename,
    params.parentId
  );

  const boundary = `quality_one_drive_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 10)}`;

  const metadata = existingId
    ? { name: params.filename, mimeType: params.mimeType }
    : {
        name: params.filename,
        mimeType: params.mimeType,
        parents: [params.parentId],
      };

  const preamble =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${params.mimeType}\r\n\r\n`;
  const epilogue = `\r\n--${boundary}--`;

  const payloadBlob = new Blob([preamble, new Uint8Array(params.bytes), epilogue], {
    type: `multipart/related; boundary="${boundary}"`,
  });

  const targetUrl = existingId
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
        existingId
      )}?uploadType=multipart&fields=id,name,webViewLink`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink';

  const result = await fetchDriveJson<{
    id: string;
    name: string;
    webViewLink?: string;
  }>(targetUrl, accessToken, {
    method: existingId ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: payloadBlob,
  });

  return {
    ...result,
    updatedExisting: Boolean(existingId),
  };
}
