import {
  collection,
  deleteField,
  doc,
  getCountFromServer,
  getDocs,
  onSnapshot,
  serverTimestamp,
  updateDoc,
  where,
  query,
  type QuerySnapshot,
  type DocumentData,
} from 'firebase/firestore';
import type {
  AppId,
  ApprovalStatus,
  DirectAppTarget,
  UserProfile,
  UserRole,
} from '../../shared/types/handover';
import {
  getBrowserLocalStorage,
  readAdminPendingCountCache,
  readAdminUsersCache,
  writeAdminPendingCountCache,
  writeAdminUsersCache,
} from '../../domain/handover/reportCache';
import {
  getRoleDefaultAllowedApps,
  normalizeAllowedApps,
  normalizeDirectApp,
  sanitizeAllowedAppsForRole,
} from '../../domain/pressTest/pressTestLogic';
import { db } from '../config/firebase';
import {
  attemptFirestoreClientRecovery,
  formatCaughtError,
  handleFirestoreError,
  isFirestoreInternalAssertionError,
  isFirestoreOfflineError,
  normalizeApprovalStatus,
  normalizePhotoUrl,
  normalizeUserRole,
  OperationType,
  PRIMARY_ADMIN_EMAIL,
  toIsoString,
} from './firebaseShared';

export interface AdminManagedUser extends UserProfile {
  createdAt: string;
  updatedAt: string;
}

function mapUsersSnapshot(snapshot: QuerySnapshot<DocumentData>): AdminManagedUser[] {
  const mapped: AdminManagedUser[] = snapshot.docs.map((d) => {
    const data = d.data();
    const email = String(data.email ?? '');
    const isPrimaryAdmin = email.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL;
    const role = isPrimaryAdmin
      ? 'admin'
      : normalizeUserRole(String(data.role ?? 'pengawas'));
    const normalizedAllowedApps =
      role === 'admin'
        ? (['ms', 'press-test', 'backup'] as AppId[])
        : sanitizeAllowedAppsForRole(role, normalizeAllowedApps(data.allowedApps));
    const normalizedDirectApp =
      role === 'admin' ? undefined : normalizeDirectApp(data.directApp);
    return {
      id: d.id,
      email,
      fullName: String(data.fullName ?? 'Pengawas'),
      role,
      canEditAll:
        Boolean(data.canEditAll) || role === 'admin' || role === 'supervisor',
      approvalStatus: normalizeApprovalStatus(
        typeof data.approvalStatus === 'string' ? data.approvalStatus : undefined,
        isPrimaryAdmin
      ),
      ...(normalizedAllowedApps !== undefined ? { allowedApps: normalizedAllowedApps } : {}),
      ...(normalizedDirectApp ? { directApp: normalizedDirectApp } : {}),
      photoURL: normalizePhotoUrl(data.photoURL),
      createdAt: toIsoString(data.createdAt),
      updatedAt: toIsoString(data.updatedAt),
    };
  });

  const statusRank: Record<ApprovalStatus, number> = {
    pending: 0,
    approved: 1,
    rejected: 2,
  };
  mapped.sort((a, b) => {
    const rankDiff = statusRank[a.approvalStatus] - statusRank[b.approvalStatus];
    if (rankDiff !== 0) return rankDiff;
    const aIsAdmin = a.role === 'admin' ? 0 : 1;
    const bIsAdmin = b.role === 'admin' ? 0 : 1;
    if (aIsAdmin !== bIsAdmin) return aIsAdmin - bIsAdmin;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
  return mapped;
}

export async function getPendingUsersCountForAdmin(
  forceRefresh = false
): Promise<number> {
  const storage = getBrowserLocalStorage();
  if (!forceRefresh) {
    const cached = readAdminPendingCountCache(storage);
    if (cached !== null) {
      return cached;
    }
  }

  try {
    const q = query(
      collection(db, 'users'),
      where('approvalStatus', '==', 'pending')
    );
    const snap = await getCountFromServer(q);
    const count = snap.data().count;
    writeAdminPendingCountCache(storage, count);
    return count;
  } catch {
    return readAdminPendingCountCache(storage, { allowExpired: true }) ?? 0;
  }
}

export async function loadUsersForAdminFirebase(
  forceRefresh = false
): Promise<{ users: AdminManagedUser[]; fromCache: boolean; error?: string }> {
  const storage = getBrowserLocalStorage();
  if (!forceRefresh) {
    const cached = readAdminUsersCache(storage);
    if (cached) {
      return { users: cached, fromCache: true };
    }
  }

  const usersPath = 'users';
  try {
    const snapshot = await getDocs(collection(db, usersPath));
    const mapped = mapUsersSnapshot(snapshot);
    writeAdminUsersCache(storage, mapped);
    const pendingCount = mapped.filter((u) => u.approvalStatus === 'pending').length;
    writeAdminPendingCountCache(storage, pendingCount);
    return { users: mapped, fromCache: false };
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      const stale = readAdminUsersCache(storage, { allowExpired: true });
      return {
        users: stale ?? [],
        fromCache: true,
        error: 'Daftar pengguna sedang offline; menampilkan data cache lokal.',
      };
    }
    try {
      handleFirestoreError(error, OperationType.LIST, usersPath);
    } catch (thrown) {
      return {
        users: [],
        fromCache: false,
        error: formatCaughtError(thrown, 'Gagal memuat daftar konfirmasi pengguna.'),
      };
    }
  }
}

export function subscribeUsersForAdmin(
  onData: (users: AdminManagedUser[]) => void,
  onError: (message: string) => void
): () => void {
  const usersPath = 'users';
  const storage = getBrowserLocalStorage();
  return onSnapshot(
    collection(db, usersPath),
    (snapshot) => {
      const mapped = mapUsersSnapshot(snapshot);
      writeAdminUsersCache(storage, mapped);
      onData(mapped);
    },
    (error) => {
      if (isFirestoreInternalAssertionError(error)) {
        attemptFirestoreClientRecovery(error);
        onError('Sinkronisasi database lokal perlu disegarkan. Silakan muat ulang halaman.');
        return;
      }
      try {
        handleFirestoreError(error, OperationType.LIST, usersPath);
      } catch (thrown) {
        onError(formatCaughtError(thrown, 'Gagal memuat daftar konfirmasi pengguna.'));
      }
    }
  );
}

export async function updateUserApprovalByAdmin(
  targetUserId: string,
  updates: {
    approvalStatus: ApprovalStatus;
    role?: UserRole;
    allowedApps?: AppId[];
    directApp?: DirectAppTarget | null;
  },
  adminUser: UserProfile
): Promise<{ ok: boolean; error?: string }> {
  if (adminUser.role !== 'admin' || adminUser.approvalStatus !== 'approved') {
    return { ok: false, error: 'Hanya Admin aktif yang dapat mengonfirmasi akun pengguna.' };
  }

  const trimmedId = targetUserId.trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(trimmedId)) {
    return { ok: false, error: 'ID pengguna tidak valid.' };
  }

  if (
    updates.approvalStatus !== 'pending' &&
    updates.approvalStatus !== 'approved' &&
    updates.approvalStatus !== 'rejected'
  ) {
    return { ok: false, error: 'Status persetujuan tidak valid.' };
  }

  const storage = getBrowserLocalStorage();
  const existingCachedUsers = readAdminUsersCache(storage, { allowExpired: true });
  const targetCached = existingCachedUsers?.find((u) => u.id === trimmedId);
  const isTargetPrimaryAdmin =
    (targetCached?.email ?? '').trim().toLowerCase() === PRIMARY_ADMIN_EMAIL;
  const isCallerPrimaryAdmin =
    adminUser.email.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL;

  if (
    isTargetPrimaryAdmin &&
    (!isCallerPrimaryAdmin || updates.approvalStatus !== 'approved' || updates.role !== 'admin')
  ) {
    return { ok: false, error: 'Akun Admin utama tidak dapat diubah atau dinonaktifkan.' };
  }

  const nextRole: UserRole = isTargetPrimaryAdmin
    ? 'admin'
    : normalizeUserRole(updates.role ?? 'pengawas');
  const nextCanEditAll = nextRole === 'admin' || nextRole === 'supervisor';
  const baseAllowedApps: AppId[] =
    isTargetPrimaryAdmin || nextRole === 'admin'
      ? ['ms', 'press-test', 'backup']
      : sanitizeAllowedAppsForRole(
          nextRole,
          normalizeAllowedApps(updates.allowedApps) ?? getRoleDefaultAllowedApps(nextRole)
        ) ?? getRoleDefaultAllowedApps(nextRole);

  const requestedDirectApp =
    updates.directApp === undefined
      ? targetCached?.directApp
      : updates.directApp === null
        ? undefined
        : normalizeDirectApp(updates.directApp);
  const nextDirectApp: DirectAppTarget | undefined =
    requestedDirectApp &&
    (isTargetPrimaryAdmin || nextRole === 'admin' || baseAllowedApps.includes(requestedDirectApp))
      ? requestedDirectApp
      : undefined;
  const nextAllowedApps: AppId[] =
    !isTargetPrimaryAdmin && nextRole !== 'admin' && nextDirectApp
      ? [nextDirectApp]
      : baseAllowedApps;

  const userPath = `users/${trimmedId}`;
  const userRef = doc(db, 'users', trimmedId);

  try {
    await updateDoc(userRef, {
      approvalStatus: updates.approvalStatus,
      role: nextRole,
      canEditAll: nextCanEditAll,
      allowedApps: nextAllowedApps,
      directApp: nextDirectApp ?? deleteField(),
      updatedAt: serverTimestamp(),
    });

    const cachedUsers = readAdminUsersCache(storage, { allowExpired: true });
    if (cachedUsers) {
      const nowIso = new Date().toISOString();
      const nextUsers = cachedUsers.map((u) => {
        if (u.id !== trimmedId) return u;
        const { directApp: _prevDirectApp, ...rest } = u;
        return {
          ...rest,
          approvalStatus: updates.approvalStatus,
          role: nextRole,
          canEditAll: nextCanEditAll,
          allowedApps: nextAllowedApps,
          ...(nextDirectApp ? { directApp: nextDirectApp } : {}),
          updatedAt: nowIso,
        };
      });
      writeAdminUsersCache(storage, nextUsers);
      const pendingCount = nextUsers.filter((u) => u.approvalStatus === 'pending').length;
      writeAdminPendingCountCache(storage, pendingCount);
    }

    return { ok: true };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    } catch (thrown) {
      return {
        ok: false,
        error: formatCaughtError(thrown, 'Gagal memperbarui status persetujuan pengguna.'),
      };
    }
  }
}
