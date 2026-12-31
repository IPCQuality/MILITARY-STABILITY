import type { User } from 'firebase/auth';
import { Timestamp } from 'firebase/firestore';
import type { ApprovalStatus, UserProfile, UserRole } from '../../shared/types/handover';
import { mapAuthErrorMessage } from '../../domain/handover/handoverLogic';
import {
  normalizeAllowedApps,
  normalizeDirectApp,
  sanitizeAllowedAppsForRole,
} from '../../domain/pressTest/pressTestLogic';
import { auth, firebaseProjectConfig, testFirestoreConnection } from '../config/firebase';

export { firebaseProjectConfig, testFirestoreConnection };

export const WORKSPACE_ID = 'military-stability';
export const PRIMARY_ADMIN_EMAIL = 'suryadi.k94@gmail.com';

const LEGACY_LOCAL_KEYS = [
  'ms_handover_demo_reports_v1',
  'ms_handover_demo_reports_v2',
  'ms_handover_demo_session_v1',
];

const USER_PROFILE_CACHE_KEY = 'ms_user_profile_cache_v1';
const USER_PROFILE_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 jam

const FIRESTORE_ASSERTION_RETRY_KEY = 'ms_fs_assertion_reload_ts_v1';
const FIRESTORE_ASSERTION_COOLDOWN_MS = 30_000;

export function isFirestoreInternalAssertionError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  return (
    msg.includes('internal assertion failed') ||
    msg.includes('unexpected state (id: ca9)') ||
    msg.includes('unexpected state (id: b815)')
  );
}

/**
 * Jika SDK Firestore mengalami Internal Assertion Failed (ca9/b815), AsyncQueue menjadi
 * rusak permanen hingga tab dimuat ulang. Muat ulang halaman maksimal sekali per cooldown
 * untuk memulihkan sesi secara otomatis tanpa risiko infinite reload loop.
 */
export function attemptFirestoreClientRecovery(err: unknown): boolean {
  if (!isFirestoreInternalAssertionError(err) || typeof window === 'undefined') {
    return false;
  }
  try {
    const rawLast = window.sessionStorage.getItem(FIRESTORE_ASSERTION_RETRY_KEY);
    const lastTs = rawLast ? Number(rawLast) : 0;
    const now = Date.now();
    if (Number.isFinite(lastTs) && lastTs > 0 && now - lastTs < FIRESTORE_ASSERTION_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(FIRESTORE_ASSERTION_RETRY_KEY, String(now));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

export function isFirestoreOfflineError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '').toLowerCase()
      : '';
  return (
    code === 'unavailable' ||
    msg.includes('the client is offline') ||
    msg.includes('could not reach cloud firestore') ||
    msg.includes('unavailable')
  );
}

export function saveCachedUserProfile(profile: UserProfile): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      USER_PROFILE_CACHE_KEY,
      JSON.stringify({ savedAt: Date.now(), profile })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function normalizePhotoUrl(raw?: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^http:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed.slice('http://'.length)}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (!parsed.hostname) return null;
    const normalized = parsed.toString();
    if (normalized.length > 1000) return null;
    return normalized;
  } catch {
    return null;
  }
}

export function extractPhotoUrlFromFirebaseUser(
  firebaseUser: User | null | undefined,
  explicitPhotoUrl?: string | null
): string | null {
  const fromExplicit = normalizePhotoUrl(explicitPhotoUrl);
  if (fromExplicit) return fromExplicit;
  if (!firebaseUser) return null;

  const direct = normalizePhotoUrl(firebaseUser.photoURL);
  if (direct) return direct;

  const providers = Array.isArray(firebaseUser.providerData)
    ? firebaseUser.providerData
    : [];
  const googleProvider = providers.find((p) => p?.providerId === 'google.com');
  const fromGoogle = normalizePhotoUrl(googleProvider?.photoURL);
  if (fromGoogle) return fromGoogle;

  for (const p of providers) {
    const candidate = normalizePhotoUrl(p?.photoURL);
    if (candidate) return candidate;
  }
  return null;
}

export function readCachedUserProfile(
  uid: string,
  options?: { allowExpired?: boolean }
): UserProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(USER_PROFILE_CACHE_KEY);
    if (!raw) return null;
    const decoded = JSON.parse(raw) as
      | ({ savedAt?: number; profile?: Partial<UserProfile> } & Partial<UserProfile>)
      | null;
    if (!decoded) return null;

    const hasWrapper = 'profile' in decoded && decoded.profile && typeof decoded.savedAt === 'number';
    if (
      hasWrapper &&
      !options?.allowExpired &&
      Date.now() - (decoded.savedAt as number) > USER_PROFILE_CACHE_TTL_MS
    ) {
      return null;
    }

    const parsed: Partial<UserProfile> | undefined = hasWrapper
      ? decoded.profile
      : decoded;
    if (parsed && parsed.id === uid && typeof parsed.email === 'string') {
      const normalizedRole = normalizeUserRole(parsed.role);
      const normalizedAllowedApps =
        normalizedRole === 'admin'
          ? (['ms', 'press-test', 'backup'] as UserProfile['allowedApps'])
          : sanitizeAllowedAppsForRole(
              normalizedRole,
              normalizeAllowedApps(parsed.allowedApps)
            );
      const normalizedDirectApp =
        normalizedRole === 'admin' ? undefined : normalizeDirectApp(parsed.directApp);
      return {
        id: parsed.id,
        email: parsed.email,
        fullName: String(parsed.fullName || 'Pengawas'),
        role: normalizedRole,
        canEditAll: Boolean(parsed.canEditAll),
        approvalStatus: normalizeApprovalStatus(parsed.approvalStatus),
        ...(normalizedAllowedApps !== undefined ? { allowedApps: normalizedAllowedApps } : {}),
        ...(normalizedDirectApp ? { directApp: normalizedDirectApp } : {}),
        photoURL: normalizePhotoUrl(parsed.photoURL),
      };
    }
  } catch {
    // ignore invalid cache
  }
  return null;
}

export function clearCachedUserProfile(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(USER_PROFILE_CACHE_KEY);
  } catch {
    // ignore storage errors
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  details?: Record<string, unknown>;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  details?: Record<string, unknown>
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
    ...(details ? { details } : {}),
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatCaughtError(err: unknown, fallback: string): string {
  if (err instanceof Error) {
    try {
      const parsed = JSON.parse(err.message) as Partial<FirestoreErrorInfo>;
      if (parsed && typeof parsed.error === 'string') {
        return mapAuthErrorMessage(parsed.error);
      }
    } catch {
      // Bukan JSON FirestoreErrorInfo
    }
    return mapAuthErrorMessage(err.message);
  }
  return fallback;
}

export function normalizeUserRole(rawRole?: string | null): UserRole {
  const lower = (rawRole ?? '').trim().toLowerCase();
  if (lower === 'admin') return 'admin';
  if (lower === 'supervisor') return 'supervisor';
  if (lower === 'operator') return 'operator';
  if (lower === 'tamu') return 'tamu';
  return 'pengawas';
}

export function normalizeApprovalStatus(
  rawStatus?: string | null,
  isPrimaryAdmin = false
): ApprovalStatus {
  if (isPrimaryAdmin) return 'approved';
  const lower = (rawStatus ?? '').trim().toLowerCase();
  if (lower === 'approved') return 'approved';
  if (lower === 'rejected') return 'rejected';
  return 'pending';
}

export function clearLegacyDemoStorage(): void {
  if (typeof window === 'undefined') return;
  for (const key of LEGACY_LOCAL_KEYS) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore storage access issues
    }
  }
}

export function toIsoString(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    return value;
  }
  return new Date().toISOString();
}
