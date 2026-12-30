import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clock,
  Lock,
  Save,
  Search,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import {
  APP_IDS,
  type AppId,
  type ApprovalStatus,
  type DirectAppTarget,
  type UserProfile,
  type UserRole,
} from '../../shared/types/handover';
import {
  loadUsersForAdminFirebase,
  PRIMARY_ADMIN_EMAIL,
  saveCachedUserProfile,
  updateUserApprovalByAdmin,
  type AdminManagedUser,
} from '../../backend/services';
import { resetDocumentScrollPosition } from '../hooks/useBodyScrollLock';
import { formatDateTimeId } from '../../domain/handover/handoverLogic';
import {
  areAllowedAppsEqual,
  getConfiguredAllowedApps,
  getRoleDefaultAllowedApps,
} from '../../domain/pressTest/pressTestLogic';
import { UserAvatar } from '../ui/UserAvatar';

interface AdminViewProps {
  currentUser: UserProfile;
  refreshNonce?: number;
  onCurrentUserUpdated?: (user: UserProfile) => void;
}

const APP_OPTIONS: { id: AppId; label: string }[] = [
  { id: 'ms', label: 'Military & Stability' },
  { id: 'press-test', label: 'Press-Test' },
  { id: 'backup', label: 'Backup Data' },
];

const DIRECT_APP_OPTIONS: { id: DirectAppTarget; label: string }[] = [
  { id: 'ms', label: 'Military & Stability' },
  { id: 'press-test', label: 'Press-Test' },
];

function sanitizeDirectAppForAllowed(
  directApp: DirectAppTarget | null | undefined,
  allowedApps: readonly AppId[]
): DirectAppTarget | null {
  if (directApp === 'ms' && allowedApps.includes('ms')) return 'ms';
  if (directApp === 'press-test' && allowedApps.includes('press-test')) {
    return 'press-test';
  }
  return null;
}

function pickDefaultDirectApp(allowedApps: readonly AppId[]): DirectAppTarget | null {
  if (allowedApps.includes('ms')) return 'ms';
  if (allowedApps.includes('press-test')) return 'press-test';
  return null;
}

function formatRoleLabel(role: UserRole): string {
  if (role === 'admin') return 'Admin';
  if (role === 'supervisor') return 'Supervisor';
  if (role === 'operator') return 'Operator';
  if (role === 'tamu') return 'Tamu';
  return 'Pengawas';
}

export function AdminView({
  currentUser,
  refreshNonce = 0,
  onCurrentUserUpdated,
}: AdminViewProps) {
  const isAdmin = currentUser.role === 'admin';

  const [managedUsers, setManagedUsers] = useState<AdminManagedUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [activeTab, setActiveTab] = useState<'approval' | 'access'>('approval');
  const [approvalFilter, setApprovalFilter] = useState<'pending' | 'rejected'>('pending');
  const [roleFilter, setRoleFilter] = useState<'ALL' | Exclude<UserRole, 'admin'>>('ALL');
  const [accessSearch, setAccessSearch] = useState('');

  const [roleDrafts, setRoleDrafts] = useState<Record<string, UserRole>>({});
  const [appDrafts, setAppDrafts] = useState<Record<string, AppId[]>>({});
  const [directAppDrafts, setDirectAppDrafts] = useState<
    Record<string, DirectAppTarget | null>
  >({});
  const [savingUserId, setSavingUserId] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);

  const [deactivateTarget, setDeactivateTarget] =
    useState<AdminManagedUser | null>(null);
  const [pendingTabSwitch, setPendingTabSwitch] = useState<
    'approval' | 'access' | null
  >(null);

  useEffect(() => {
    resetDocumentScrollPosition();
  }, [activeTab]);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    setLoadingUsers(true);
    setUsersError(null);

    void loadUsersForAdminFirebase(refreshNonce > 0).then((res) => {
      if (cancelled) return;
      setLoadingUsers(false);
      setManagedUsers(res.users);
      if (res.error) {
        setUsersError(res.error);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isAdmin, refreshNonce]);

  const pendingUsers = useMemo(
    () => managedUsers.filter((u) => u.approvalStatus === 'pending'),
    [managedUsers]
  );

  const rejectedUsers = useMemo(
    () => managedUsers.filter((u) => u.approvalStatus === 'rejected'),
    [managedUsers]
  );

  const approvedUsers = useMemo(
    () => managedUsers.filter((u) => u.approvalStatus === 'approved'),
    [managedUsers]
  );

  const approvalList = useMemo(
    () => (approvalFilter === 'pending' ? pendingUsers : rejectedUsers),
    [approvalFilter, pendingUsers, rejectedUsers]
  );

  const roleCounts = useMemo(() => {
    const counts: Record<'ALL' | Exclude<UserRole, 'admin'>, number> = {
      ALL: approvedUsers.length,
      supervisor: 0,
      pengawas: 0,
      operator: 0,
      tamu: 0,
    };
    for (const u of approvedUsers) {
      if (u.role !== 'admin') {
        counts[u.role] += 1;
      }
    }
    return counts;
  }, [approvedUsers]);

  const filteredApprovedUsers = useMemo(() => {
    const q = accessSearch.trim().toLowerCase();
    return approvedUsers.filter((u) => {
      if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        formatRoleLabel(u.role).toLowerCase().includes(q)
      );
    });
  }, [approvedUsers, accessSearch, roleFilter]);

  const dirtyApprovedUsers = useMemo(() => {
    return approvedUsers
      .map((user) => {
        const isLockedAdmin =
          user.email.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL ||
          user.id === currentUser.id ||
          user.role === 'admin';
        const selectedRole: UserRole = isLockedAdmin
          ? 'admin'
          : roleDrafts[user.id] ?? user.role;
        const savedApps = getConfiguredAllowedApps(user);
        const selectedApps = isLockedAdmin
          ? savedApps
          : appDrafts[user.id] ?? savedApps;
        const savedDirectApp = sanitizeDirectAppForAllowed(
          user.directApp,
          savedApps
        );
        const rawDraftDirectApp =
          user.id in directAppDrafts ? directAppDrafts[user.id] : savedDirectApp;
        const selectedDirectApp = sanitizeDirectAppForAllowed(
          rawDraftDirectApp,
          selectedApps
        );
        const isDirty =
          selectedRole !== user.role ||
          !areAllowedAppsEqual(selectedApps, savedApps) ||
          selectedDirectApp !== savedDirectApp;
        if (!isDirty) return null;
        return { user, selectedRole, selectedApps, selectedDirectApp };
      })
      .filter(
        (
          item
        ): item is {
          user: AdminManagedUser;
          selectedRole: UserRole;
          selectedApps: AppId[];
          selectedDirectApp: DirectAppTarget | null;
        } => item !== null
      );
  }, [approvedUsers, currentUser.id, roleDrafts, appDrafts, directAppDrafts]);

  useEffect(() => {
    if (dirtyApprovedUsers.length === 0) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirtyApprovedUsers.length]);

  function clearAllDrafts() {
    setRoleDrafts({});
    setAppDrafts({});
    setDirectAppDrafts({});
  }

  function requestTabSwitch(nextTab: 'approval' | 'access') {
    if (nextTab === activeTab) return;
    if (activeTab === 'access' && dirtyApprovedUsers.length > 0) {
      setPendingTabSwitch(nextTab);
      return;
    }
    setActiveTab(nextTab);
  }

  function handleRoleChange(user: AdminManagedUser, nextRole: UserRole) {
    setRoleDrafts((prev) => ({
      ...prev,
      [user.id]: nextRole,
    }));
    // Jangan reset diam-diam toggle akses aplikasi saat peran diubah:
    // simpan state toggle yang ada (atau biarkan default jika user memang belum aktif & belum diubah).
    if (user.approvalStatus === 'approved' && !(user.id in appDrafts)) {
      const savedApps = getConfiguredAllowedApps(user);
      setAppDrafts((prev) => ({
        ...prev,
        [user.id]: savedApps,
      }));
    }
  }

  function handleApplyDefaultAppsForRole(
    user: AdminManagedUser,
    role: UserRole
  ) {
    const defaultApps = getRoleDefaultAllowedApps(role);
    setAppDrafts((prev) => ({
      ...prev,
      [user.id]: defaultApps,
    }));
    const currentApps = appDrafts[user.id] ?? getConfiguredAllowedApps(user);
    const existingDirect =
      user.id in directAppDrafts
        ? directAppDrafts[user.id]
        : sanitizeDirectAppForAllowed(user.directApp, currentApps);
    if (existingDirect && !defaultApps.includes(existingDirect)) {
      setDirectAppDrafts((prev) => ({
        ...prev,
        [user.id]: pickDefaultDirectApp(defaultApps),
      }));
    }
  }

  function handleToggleAppAccess(
    user: AdminManagedUser,
    currentSelection: AppId[],
    appId: AppId
  ) {
    const exists = currentSelection.includes(appId);
    const nextList = exists
      ? currentSelection.filter((id) => id !== appId)
      : APP_IDS.filter((id) => id === appId || currentSelection.includes(id));

    setAppDrafts((prev) => ({
      ...prev,
      [user.id]: nextList,
    }));

    const existingDirect =
      user.id in directAppDrafts
        ? directAppDrafts[user.id]
        : sanitizeDirectAppForAllowed(user.directApp, currentSelection);
    if (existingDirect && !nextList.includes(existingDirect)) {
      setDirectAppDrafts((prev) => ({
        ...prev,
        [user.id]: pickDefaultDirectApp(nextList),
      }));
    }
  }

  function handleToggleSkipHome(
    user: AdminManagedUser,
    currentDirectApp: DirectAppTarget | null,
    allowedApps: readonly AppId[]
  ) {
    if (currentDirectApp) {
      setDirectAppDrafts((prev) => ({
        ...prev,
        [user.id]: null,
      }));
      return;
    }
    const nextTarget = pickDefaultDirectApp(allowedApps);
    if (!nextTarget) return;
    setDirectAppDrafts((prev) => ({
      ...prev,
      [user.id]: nextTarget,
    }));
  }

  function handleSelectDirectApp(
    user: AdminManagedUser,
    target: DirectAppTarget,
    allowedApps: readonly AppId[]
  ) {
    if (!allowedApps.includes(target)) return;
    setDirectAppDrafts((prev) => ({
      ...prev,
      [user.id]: target,
    }));
  }

  function syncLocalCurrentUserIfNeeded(
    updatedUserId: string,
    nextRole: UserRole,
    nextApps: AppId[],
    nextDirectApp: DirectAppTarget | null
  ) {
    if (updatedUserId !== currentUser.id) return;
    const { directApp: _prevDirect, ...rest } = currentUser;
    const nextProfile: UserProfile = {
      ...rest,
      role: nextRole,
      canEditAll: nextRole === 'admin' || nextRole === 'supervisor',
      allowedApps: nextApps,
      ...(nextDirectApp ? { directApp: nextDirectApp } : {}),
    };
    saveCachedUserProfile(nextProfile);
    onCurrentUserUpdated?.(nextProfile);
  }

  async function handleSaveAllDirtyUsers(): Promise<boolean> {
    if (dirtyApprovedUsers.length === 0 || savingAll) return true;
    setActionMsg(null);
    setSavingAll(true);
    let savedCount = 0;
    let firstError: string | null = null;
    try {
      for (const item of dirtyApprovedUsers) {
        const res = await updateUserApprovalByAdmin(
          item.user.id,
          {
            approvalStatus: 'approved',
            role: item.selectedRole,
            allowedApps: item.selectedApps,
            directApp: item.selectedDirectApp,
          },
          currentUser
        );
        if (!res.ok) {
          firstError =
            res.error || `Gagal menyimpan perubahan untuk ${item.user.fullName}.`;
          continue;
        }
        savedCount += 1;
        setManagedUsers((prev) =>
          prev.map((u) => {
            if (u.id !== item.user.id) return u;
            const { directApp: _prevDirect, ...rest } = u;
            return {
              ...rest,
              approvalStatus: 'approved',
              role: item.selectedRole,
              canEditAll:
                item.selectedRole === 'admin' ||
                item.selectedRole === 'supervisor',
              allowedApps: item.selectedApps,
              ...(item.selectedDirectApp ? { directApp: item.selectedDirectApp } : {}),
              updatedAt: new Date().toISOString(),
            };
          })
        );
        syncLocalCurrentUserIfNeeded(
          item.user.id,
          item.selectedRole,
          item.selectedApps,
          item.selectedDirectApp
        );
        setRoleDrafts((prev) => {
          if (!(item.user.id in prev)) return prev;
          const copy = { ...prev };
          delete copy[item.user.id];
          return copy;
        });
        setAppDrafts((prev) => {
          if (!(item.user.id in prev)) return prev;
          const copy = { ...prev };
          delete copy[item.user.id];
          return copy;
        });
        setDirectAppDrafts((prev) => {
          if (!(item.user.id in prev)) return prev;
          const copy = { ...prev };
          delete copy[item.user.id];
          return copy;
        });
      }
      if (firstError) {
        setActionMsg({
          ok: false,
          text: `${savedCount} disimpan, sebagian gagal: ${firstError}`,
        });
        return false;
      }
      setActionMsg({
        ok: true,
        text: `${savedCount} perubahan peran & akses akun berhasil disimpan.`,
      });
      return true;
    } finally {
      setSavingAll(false);
    }
  }

  async function handleUpdateApproval(
    target: AdminManagedUser,
    nextStatus: ApprovalStatus,
    overrideRole?: UserRole,
    overrideApps?: AppId[],
    overrideDirectApp?: DirectAppTarget | null
  ) {
    setActionMsg(null);
    setSavingUserId(target.id);
    const isLockedAdmin =
      target.email.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL ||
      target.id === currentUser.id ||
      target.role === 'admin';
    const chosenRole = isLockedAdmin
      ? 'admin'
      : overrideRole ?? roleDrafts[target.id] ?? target.role;
    const chosenApps = isLockedAdmin
      ? getConfiguredAllowedApps(target)
      : overrideApps ??
        appDrafts[target.id] ??
        (nextStatus === 'approved' && target.approvalStatus !== 'approved'
          ? getRoleDefaultAllowedApps(chosenRole)
          : getConfiguredAllowedApps(target));
    const rawChosenDirectApp =
      overrideDirectApp !== undefined
        ? overrideDirectApp
        : target.id in directAppDrafts
          ? directAppDrafts[target.id]
          : target.directApp ?? null;
    const chosenDirectApp = sanitizeDirectAppForAllowed(
      rawChosenDirectApp,
      chosenApps
    );

    try {
      const res = await updateUserApprovalByAdmin(
        target.id,
        {
          approvalStatus: nextStatus,
          role: chosenRole,
          allowedApps: chosenApps,
          directApp: chosenDirectApp,
        },
        currentUser
      );
      if (!res.ok) {
        setActionMsg({
          ok: false,
          text: res.error || 'Gagal memperbarui pengaturan akun pengguna.',
        });
        return;
      }

      setManagedUsers((prev) =>
        prev.map((u) => {
          if (u.id !== target.id) return u;
          const { directApp: _prevDirect, ...rest } = u;
          return {
            ...rest,
            approvalStatus: nextStatus,
            role: chosenRole,
            canEditAll: chosenRole === 'admin' || chosenRole === 'supervisor',
            allowedApps: chosenApps,
            ...(chosenDirectApp ? { directApp: chosenDirectApp } : {}),
            updatedAt: new Date().toISOString(),
          };
        })
      );
      if (nextStatus === 'approved') {
        syncLocalCurrentUserIfNeeded(
          target.id,
          chosenRole,
          chosenApps,
          chosenDirectApp
        );
      }
      setRoleDrafts((prev) => {
        if (!(target.id in prev)) return prev;
        const copy = { ...prev };
        delete copy[target.id];
        return copy;
      });
      setAppDrafts((prev) => {
        if (!(target.id in prev)) return prev;
        const copy = { ...prev };
        delete copy[target.id];
        return copy;
      });
      setDirectAppDrafts((prev) => {
        if (!(target.id in prev)) return prev;
        const copy = { ...prev };
        delete copy[target.id];
        return copy;
      });

      const statusText =
        nextStatus === 'approved'
          ? target.approvalStatus === 'approved'
            ? `diperbarui (${formatRoleLabel(chosenRole)})`
            : `disetujui sebagai ${formatRoleLabel(chosenRole)}`
          : 'ditolak';

      setActionMsg({
        ok: true,
        text: `Akun ${target.fullName} berhasil ${statusText}.`,
      });
    } finally {
      setSavingUserId(null);
    }
  }

  if (!isAdmin) {
    return (
      <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 py-6">
        <div className="rounded-2xl border border-line bg-surface p-8 text-center text-sm text-ink-muted">
          Halaman ini hanya dapat diakses oleh Admin.
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 py-5 sm:py-6 space-y-5">
      {/* Main Segmented Switch: Persetujuan vs Akses Aplikasi */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="space-y-0.5">
          <p className="text-sm font-semibold text-ink tabular-nums">
            {approvedUsers.length} akun aktif · {pendingUsers.length} menunggu persetujuan
          </p>
          <p className="text-xs text-ink-muted">
            Kelola pendaftaran akun baru dan hak akses setiap menu aplikasi secara terpisah.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Bagian Admin"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-subtle border border-line shrink-0 self-start sm:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'approval'}
            onClick={() => requestTabSwitch('approval')}
            data-testid="admin-tab-approval"
            className={`h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap tabular-nums ${
              activeTab === 'approval'
                ? 'bg-surface dark:bg-elevated text-accent-text shadow-xs'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5 shrink-0" />
            <span>Persetujuan ({pendingUsers.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'access'}
            onClick={() => requestTabSwitch('access')}
            data-testid="admin-tab-access"
            className={`h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap tabular-nums ${
              activeTab === 'access'
                ? 'bg-surface dark:bg-elevated text-accent-text shadow-xs'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>Akses Aplikasi ({approvedUsers.length})</span>
          </button>
        </div>
      </div>

      {/* Feedback banners */}
      {actionMsg && (
        <div
          role="status"
          className={`px-4 py-3 rounded-xl border text-xs sm:text-sm ${
            actionMsg.ok
              ? 'bg-[#E9F6F0] border-[#B6DFCD] text-[#115E46] dark:bg-[#122921] dark:border-[#224A3B] dark:text-[#8CD9BC]'
              : 'bg-[#FDF0F1] border-[#F0C2C8] text-[#9F2433] dark:bg-[#2B1519] dark:border-[#4D232A] dark:text-[#F2A6B0]'
          }`}
        >
          {actionMsg.text}
        </div>
      )}

      {usersError && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl border bg-[#FDF0F1] border-[#F0C2C8] text-[#9F2433] dark:bg-[#2B1519] dark:border-[#4D232A] dark:text-[#F2A6B0] text-xs sm:text-sm"
        >
          {usersError}
        </div>
      )}

      {/* SECTION 1: PERSETUJUAN AKUN */}
      {activeTab === 'approval' && (
        <section
          aria-label="Daftar Persetujuan Akun"
          className="rounded-2xl border border-line bg-surface overflow-hidden"
        >
          <div className="px-4 sm:px-5 py-3.5 border-b border-line flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-ink">
              Persetujuan Pendaftaran Akun
            </h2>

            <div
              role="group"
              aria-label="Status pendaftaran"
              className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-subtle border border-line"
            >
              <button
                type="button"
                onClick={() => setApprovalFilter('pending')}
                className={`h-7 px-2.5 rounded-md text-xs font-semibold transition-colors tabular-nums ${
                  approvalFilter === 'pending'
                    ? 'bg-surface dark:bg-elevated text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Menunggu ({pendingUsers.length})
              </button>
              <button
                type="button"
                onClick={() => setApprovalFilter('rejected')}
                className={`h-7 px-2.5 rounded-md text-xs font-semibold transition-colors tabular-nums ${
                  approvalFilter === 'rejected'
                    ? 'bg-surface dark:bg-elevated text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Ditolak ({rejectedUsers.length})
              </button>
            </div>
          </div>

          {loadingUsers ? (
            <p className="text-sm text-ink-muted py-12 text-center">
              Memuat daftar pendaftaran...
            </p>
          ) : approvalList.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-2">
              <Clock className="w-5 h-5 text-ink-subtle mx-auto" />
              <p className="text-sm font-medium text-ink">
                {approvalFilter === 'pending'
                  ? 'Tidak ada akun yang menunggu persetujuan'
                  : 'Tidak ada akun yang ditolak'}
              </p>
              <p className="text-xs text-ink-muted">
                {approvalFilter === 'pending'
                  ? 'Semua pendaftaran baru sudah diproses.'
                  : 'Akun yang ditolak akan tampil di sini bila ingin diaktifkan kembali.'}
              </p>
              {approvalFilter === 'pending' && approvedUsers.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('access')}
                  className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-accent-text hover:underline underline-offset-2"
                >
                  Atur Akses Aplikasi Akun Aktif →
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-line">
              {approvalList.map((user) => {
                const selectedRole: UserRole =
                  roleDrafts[user.id] ??
                  (user.role === 'admin' ? 'pengawas' : user.role);
                const defaultAppsForRole = getRoleDefaultAllowedApps(selectedRole);
                const selectedApps: AppId[] =
                  appDrafts[user.id] ?? defaultAppsForRole;
                const rawDraftDirectApp =
                  user.id in directAppDrafts
                    ? directAppDrafts[user.id]
                    : user.directApp ?? null;
                const selectedDirectApp = sanitizeDirectAppForAllowed(
                  rawDraftDirectApp,
                  selectedApps
                );
                const hasDirectAppChoices =
                  selectedApps.includes('ms') || selectedApps.includes('press-test');
                const matchesDefaultApps = areAllowedAppsEqual(
                  selectedApps,
                  defaultAppsForRole
                );
                const isSaving = savingUserId === user.id || savingAll;

                return (
                  <div
                    key={user.id}
                    className="px-4 sm:px-5 py-4 space-y-3 hover:bg-hover/40 transition-colors"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar
                          photoURL={user.photoURL}
                          fullName={user.fullName}
                          email={user.email}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="text-sm font-semibold text-ink truncate">
                            {user.fullName}
                          </p>
                          <p className="text-xs text-ink-muted truncate">
                            <span className="font-mono text-ink/80">{user.email}</span>
                            <span aria-hidden="true"> · </span>
                            <span className="tabular-nums">
                              Daftar {formatDateTimeId(user.createdAt)}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0 pl-11 sm:pl-0">
                        <select
                          aria-label={`Pilih peran untuk ${user.fullName}`}
                          value={selectedRole}
                          disabled={isSaving}
                          onChange={(e) =>
                            handleRoleChange(user, e.target.value as UserRole)
                          }
                          className="h-[38px] min-w-[144px] flex-1 sm:flex-initial px-3 text-xs font-medium border border-line-strong rounded-lg bg-input text-ink focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
                        >
                          <option value="tamu">Tamu</option>
                          <option value="operator">Operator</option>
                          <option value="pengawas">Pengawas</option>
                          <option value="supervisor">Supervisor</option>
                        </select>

                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() =>
                            void handleUpdateApproval(
                              user,
                              'approved',
                              selectedRole,
                              selectedApps,
                              selectedDirectApp
                            )
                          }
                          aria-label={`Setujui akun ${user.fullName}`}
                          className="h-[38px] px-3.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-white active:scale-[0.97] inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors shrink-0"
                        >
                          <Check className="w-3.5 h-3.5 shrink-0" />
                          <span>Setujui</span>
                        </button>

                        {user.approvalStatus !== 'rejected' && (
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() =>
                              void handleUpdateApproval(
                                user,
                                'rejected',
                                selectedRole,
                                selectedApps,
                                selectedDirectApp
                              )
                            }
                            aria-label={`Tolak akun ${user.fullName}`}
                            className="h-[38px] px-3 rounded-lg border border-[#F0C2C8] dark:border-[#4D232A] bg-[#FDF0F1] dark:bg-[#2B1519] hover:bg-[#FAE2E5] dark:hover:bg-[#3A1B21] disabled:opacity-50 text-[#9F2433] dark:text-[#F2A6B0] active:scale-[0.97] inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors shrink-0"
                          >
                            <X className="w-3.5 h-3.5 shrink-0" />
                            <span>Tolak</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="pl-11 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {APP_OPTIONS.map((opt) => {
                          const allowed = selectedApps.includes(opt.id);
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              disabled={isSaving}
                              aria-pressed={allowed}
                              aria-label={`Akses awal ${opt.label} untuk ${user.fullName}`}
                              onClick={() =>
                                handleToggleAppAccess(user, selectedApps, opt.id)
                              }
                              className={`h-[32px] px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
                                allowed
                                  ? 'bg-[#E9F6F0] border-[#B6DFCD] text-[#115E46] dark:bg-[#122921] dark:border-[#224A3B] dark:text-[#8CD9BC]'
                                  : 'bg-subtle border-line text-ink-muted hover:text-ink'
                              }`}
                            >
                              {allowed ? (
                                <Check className="w-3.5 h-3.5 shrink-0" />
                              ) : (
                                <Lock className="w-3 h-3 shrink-0 text-ink-subtle" />
                              )}
                              <span>{opt.label}</span>
                            </button>
                          );
                        })}
                        {!matchesDefaultApps && (
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() =>
                              handleApplyDefaultAppsForRole(user, selectedRole)
                            }
                            className="text-[11px] font-semibold text-accent-text hover:underline underline-offset-2 ml-1"
                          >
                            Gunakan default {formatRoleLabel(selectedRole)}
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isSaving || !hasDirectAppChoices}
                          aria-pressed={Boolean(selectedDirectApp)}
                          aria-label={`Lewati HOME untuk ${user.fullName}`}
                          data-testid={`admin-skip-home-${user.id}`}
                          onClick={() =>
                            handleToggleSkipHome(user, selectedDirectApp, selectedApps)
                          }
                          className={`h-[32px] px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-45 ${
                            selectedDirectApp
                              ? 'bg-accent-soft border-accent-border text-accent-text'
                              : 'bg-subtle border-line text-ink-muted hover:text-ink'
                          }`}
                        >
                          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                          <span>Lewati HOME</span>
                        </button>

                        {selectedDirectApp && (
                          <div
                            role="group"
                            aria-label={`Tujuan langsung untuk ${user.fullName}`}
                            className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-subtle border border-line"
                          >
                            {DIRECT_APP_OPTIONS.map((opt) => {
                              const appAllowed = selectedApps.includes(opt.id);
                              const active = selectedDirectApp === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  disabled={isSaving || !appAllowed}
                                  aria-pressed={active}
                                  data-testid={`admin-direct-app-${user.id}-${opt.id}`}
                                  onClick={() =>
                                    handleSelectDirectApp(user, opt.id, selectedApps)
                                  }
                                  className={`h-[26px] px-2.5 rounded-md text-[11px] font-semibold transition-colors disabled:opacity-40 ${
                                    active
                                      ? 'bg-accent text-white shadow-xs'
                                      : 'text-ink-muted hover:text-ink'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* SECTION 2: PENGATURAN AKSES APLIKASI */}
      {activeTab === 'access' && (
        <section
          aria-label="Pengaturan Akses Aplikasi"
          className="rounded-2xl border border-line bg-surface overflow-hidden"
        >
          <div className="px-4 sm:px-5 py-3.5 border-b border-line space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
              <div>
                <h2 className="text-sm font-bold text-ink">
                  Peran &amp; Akses Menu Aplikasi
                </h2>
                <p className="text-xs text-ink-muted">
                  Aktifkan atau kunci akses Military &amp; Stability, Press-Test, dan Backup Data per akun.
                </p>
              </div>

              <div className="relative w-full sm:w-64 shrink-0">
                <Search
                  aria-hidden="true"
                  className="w-3.5 h-3.5 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                />
                <input
                  type="search"
                  value={accessSearch}
                  onChange={(e) => setAccessSearch(e.target.value)}
                  placeholder="Cari nama atau email..."
                  aria-label="Cari akun aktif"
                  className="w-full h-[36px] pl-8 pr-3 text-xs border border-line-strong rounded-lg bg-input text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
                />
              </div>
            </div>

            {/* Filter Peran */}
            <div
              role="group"
              aria-label="Filter berdasarkan peran"
              className="flex flex-wrap items-center gap-1.5"
            >
              {(
                [
                  { id: 'ALL', label: 'Semua' },
                  { id: 'supervisor', label: 'Supervisor' },
                  { id: 'pengawas', label: 'Pengawas' },
                  { id: 'operator', label: 'Operator' },
                  { id: 'tamu', label: 'Tamu' },
                ] as const
              ).map((item) => {
                const active = roleFilter === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setRoleFilter(item.id)}
                    data-testid={`admin-role-filter-${item.id}`}
                    className={`h-8 px-3 rounded-lg border text-xs font-semibold tabular-nums transition-colors ${
                      active
                        ? 'bg-accent border-accent text-white shadow-xs'
                        : 'bg-subtle border-line text-ink-muted hover:text-ink hover:bg-hover'
                    }`}
                  >
                    {item.label} ({roleCounts[item.id]})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Unsaved Changes Bar */}
          {dirtyApprovedUsers.length > 0 && (
            <div
              role="status"
              data-testid="admin-unsaved-bar"
              className="px-4 sm:px-5 py-2.5 border-b border-[#EED29F] dark:border-[#4A3A20] bg-[#FDF5E6] dark:bg-[#271F12] flex flex-wrap items-center justify-between gap-2"
            >
              <span className="text-xs font-semibold text-[#8A5311] dark:text-[#F0C67F] inline-flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {dirtyApprovedUsers.length} perubahan akun belum disimpan.
                </span>
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={savingAll}
                  onClick={clearAllDrafts}
                  data-testid="admin-discard-changes-btn"
                  className="h-8 px-3 rounded-lg border border-[#EED29F] dark:border-[#4A3A20] bg-surface hover:bg-hover disabled:opacity-50 text-xs font-semibold text-ink"
                >
                  Batalkan
                </button>
                <button
                  type="button"
                  disabled={savingAll}
                  onClick={() => void handleSaveAllDirtyUsers()}
                  data-testid="admin-save-all-btn"
                  className="h-8 px-3 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5 shrink-0" />
                  <span>{savingAll ? 'Menyimpan...' : 'Simpan Semua'}</span>
                </button>
              </div>
            </div>
          )}

          {loadingUsers ? (
            <p className="text-sm text-ink-muted py-12 text-center">
              Memuat daftar akun aktif...
            </p>
          ) : filteredApprovedUsers.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-1.5">
              <p className="text-sm font-medium text-ink">
                {accessSearch.trim() || roleFilter !== 'ALL'
                  ? 'Tidak ada akun yang cocok dengan filter'
                  : 'Belum ada akun aktif'}
              </p>
              <p className="text-xs text-ink-muted">
                {accessSearch.trim() || roleFilter !== 'ALL'
                  ? 'Coba ubah filter peran atau kata kunci pencarian.'
                  : 'Setujui akun baru di tab Persetujuan terlebih dahulu.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-line">
              {filteredApprovedUsers.map((user) => {
                const isLockedAdmin =
                  user.email.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL ||
                  user.id === currentUser.id ||
                  user.role === 'admin';
                const selectedRole: UserRole = isLockedAdmin
                  ? 'admin'
                  : roleDrafts[user.id] ?? user.role;
                const savedApps = getConfiguredAllowedApps(user);
                const selectedApps: AppId[] = isLockedAdmin
                  ? savedApps
                  : appDrafts[user.id] ?? savedApps;
                const savedDirectApp = sanitizeDirectAppForAllowed(
                  user.directApp,
                  savedApps
                );
                const rawDraftDirectApp =
                  user.id in directAppDrafts
                    ? directAppDrafts[user.id]
                    : savedDirectApp;
                const selectedDirectApp = sanitizeDirectAppForAllowed(
                  rawDraftDirectApp,
                  selectedApps
                );
                const hasDirectAppChoices =
                  selectedApps.includes('ms') || selectedApps.includes('press-test');
                const defaultAppsForRole = getRoleDefaultAllowedApps(selectedRole);
                const matchesDefaultApps = areAllowedAppsEqual(
                  selectedApps,
                  defaultAppsForRole
                );

                const isSaving = savingUserId === user.id || savingAll;
                const roleChanged = selectedRole !== user.role;
                const appsChanged = !areAllowedAppsEqual(selectedApps, savedApps);
                const directAppChanged = selectedDirectApp !== savedDirectApp;
                const hasPendingUpdates = roleChanged || appsChanged || directAppChanged;

                return (
                  <div
                    key={user.id}
                    className={`px-4 sm:px-5 py-4 space-y-3 transition-colors ${
                      hasPendingUpdates
                        ? 'bg-[#FDF5E6]/45 dark:bg-[#271F12]/40'
                        : 'hover:bg-hover/40'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar
                          photoURL={user.photoURL}
                          fullName={user.fullName}
                          email={user.email}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="text-sm font-semibold text-ink truncate">
                            {user.fullName}
                          </p>
                          <p className="text-xs text-ink-muted truncate">
                            <span className="font-mono">{user.email}</span>
                            <span aria-hidden="true"> · </span>
                            <span className="font-medium text-ink/80">
                              {formatRoleLabel(user.role)}
                            </span>
                          </p>
                        </div>
                      </div>

                      {isLockedAdmin ? (
                        <div className="flex flex-wrap items-center gap-2 shrink-0 pl-11 sm:pl-0">
                          <span className="text-xs font-semibold text-accent-text sm:text-right">
                            Admin · Semua Akses Terbuka
                          </span>
                          {hasPendingUpdates && (
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() =>
                                void handleUpdateApproval(
                                  user,
                                  'approved',
                                  'admin',
                                  selectedApps,
                                  selectedDirectApp
                                )
                              }
                              aria-label={`Simpan pengaturan untuk ${user.fullName}`}
                              className="h-[36px] px-3 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-white active:scale-[0.97] inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors shrink-0"
                            >
                              <Save className="w-3.5 h-3.5 shrink-0" />
                              <span>Simpan</span>
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2 shrink-0 pl-11 sm:pl-0">
                          <select
                            aria-label={`Ubah peran untuk ${user.fullName}`}
                            value={selectedRole}
                            disabled={isSaving}
                            onChange={(e) =>
                              handleRoleChange(user, e.target.value as UserRole)
                            }
                            className="h-[36px] min-w-[138px] flex-1 sm:flex-initial px-3 text-xs font-medium border border-line-strong rounded-lg bg-input text-ink focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
                          >
                            <option value="tamu">Tamu</option>
                            <option value="operator">Operator</option>
                            <option value="pengawas">Pengawas</option>
                            <option value="supervisor">Supervisor</option>
                          </select>

                          {hasPendingUpdates && (
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() =>
                                void handleUpdateApproval(
                                  user,
                                  'approved',
                                  selectedRole,
                                  selectedApps,
                                  selectedDirectApp
                                )
                              }
                              aria-label={`Simpan pengaturan untuk ${user.fullName}`}
                              className="h-[36px] px-3 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-white active:scale-[0.97] inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors shrink-0"
                            >
                              <Save className="w-3.5 h-3.5 shrink-0" />
                              <span>Simpan</span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => setDeactivateTarget(user)}
                            aria-label={`Nonaktifkan akun ${user.fullName}`}
                            title="Nonaktifkan akun"
                            data-testid={`admin-deactivate-${user.id}`}
                            className="h-[36px] w-[36px] rounded-lg border border-line-strong bg-subtle hover:bg-[#FDF0F1] dark:hover:bg-[#2B1519] hover:border-[#F0C2C8] dark:hover:border-[#4D232A] disabled:opacity-50 text-ink-muted hover:text-[#9F2433] dark:hover:text-[#F2A6B0] active:scale-[0.97] inline-flex items-center justify-center transition-colors shrink-0"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="pl-11 space-y-2">
                      {!isLockedAdmin && (
                        <div className="flex flex-wrap items-center gap-2">
                          {APP_OPTIONS.map((opt) => {
                            const allowed = selectedApps.includes(opt.id);
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                disabled={isSaving}
                                aria-pressed={allowed}
                                aria-label={`Akses ${opt.label} untuk ${user.fullName}`}
                                onClick={() =>
                                  handleToggleAppAccess(user, selectedApps, opt.id)
                                }
                                className={`h-[34px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
                                  allowed
                                    ? 'bg-[#E9F6F0] border-[#B6DFCD] text-[#115E46] dark:bg-[#122921] dark:border-[#224A3B] dark:text-[#8CD9BC]'
                                    : 'bg-subtle border-line text-ink-muted hover:text-ink'
                                }`}
                              >
                                {allowed ? (
                                  <Check className="w-3.5 h-3.5 shrink-0" />
                                ) : (
                                  <Lock className="w-3 h-3 shrink-0 text-ink-subtle" />
                                )}
                                <span>{opt.label}</span>
                              </button>
                            );
                          })}
                          {!matchesDefaultApps && (
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() =>
                                handleApplyDefaultAppsForRole(user, selectedRole)
                              }
                              className="text-[11px] font-semibold text-accent-text hover:underline underline-offset-2 ml-1"
                            >
                              Gunakan default {formatRoleLabel(selectedRole)}
                            </button>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isSaving || !hasDirectAppChoices}
                          aria-pressed={Boolean(selectedDirectApp)}
                          aria-label={`Lewati HOME untuk ${user.fullName}`}
                          data-testid={`admin-skip-home-${user.id}`}
                          onClick={() =>
                            handleToggleSkipHome(user, selectedDirectApp, selectedApps)
                          }
                          className={`h-[34px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-45 ${
                            selectedDirectApp
                              ? 'bg-accent-soft border-accent-border text-accent-text'
                              : 'bg-subtle border-line text-ink-muted hover:text-ink'
                          }`}
                        >
                          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                          <span>Lewati HOME</span>
                        </button>

                        {selectedDirectApp && (
                          <div
                            role="group"
                            aria-label={`Tujuan langsung untuk ${user.fullName}`}
                            className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-subtle border border-line"
                          >
                            {DIRECT_APP_OPTIONS.map((opt) => {
                              const appAllowed = selectedApps.includes(opt.id);
                              const active = selectedDirectApp === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  disabled={isSaving || !appAllowed}
                                  aria-pressed={active}
                                  data-testid={`admin-direct-app-${user.id}-${opt.id}`}
                                  onClick={() =>
                                    handleSelectDirectApp(user, opt.id, selectedApps)
                                  }
                                  className={`h-[28px] px-2.5 rounded-md text-[11px] font-semibold transition-colors disabled:opacity-40 ${
                                    active
                                      ? 'bg-accent text-white shadow-xs'
                                      : 'text-ink-muted hover:text-ink'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {!isLockedAdmin && roleChanged && (
                        <p className="text-[11px] text-[#8A5311] dark:text-[#F0C67F]">
                          Peran diubah — akses aplikasi tetap dipertahankan, klik &ldquo;Gunakan default {formatRoleLabel(selectedRole)}&rdquo; bila ingin mengikuti bawaan peran.
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Confirmation Dialog: Deactivate Account */}
      {deactivateTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-deactivate-title"
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-xl space-y-4 animate-modal-up">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#FDF0F1] dark:bg-[#2B1519] border border-[#F0C2C8] dark:border-[#4D232A] text-[#9F2433] dark:text-[#F2A6B0] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <h3
                  id="admin-deactivate-title"
                  className="font-display text-base font-bold text-ink"
                >
                  Nonaktifkan Akun Ini?
                </h3>
                <p className="text-xs text-ink-muted leading-relaxed">
                  Akun <span className="font-semibold text-ink">{deactivateTarget.fullName}</span>{' '}
                  (<span className="font-mono">{deactivateTarget.email}</span>) akan
                  dinonaktifkan dan tidak dapat masuk aplikasi sampai disetujui kembali
                  dari tab Ditolak.
                </p>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={savingUserId === deactivateTarget.id}
                onClick={() => setDeactivateTarget(null)}
                data-testid="admin-deactivate-cancel-btn"
                className="min-h-[40px] px-4 rounded-xl border border-line-strong bg-surface hover:bg-hover disabled:opacity-50 text-xs sm:text-sm font-semibold text-ink"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={savingUserId === deactivateTarget.id}
                onClick={() => {
                  const target = deactivateTarget;
                  const chosenRole: UserRole =
                    roleDrafts[target.id] ??
                    (target.role === 'admin' ? 'pengawas' : target.role);
                  const chosenApps: AppId[] =
                    appDrafts[target.id] ?? getConfiguredAllowedApps(target);
                  setDeactivateTarget(null);
                  void handleUpdateApproval(
                    target,
                    'rejected',
                    chosenRole,
                    chosenApps
                  );
                }}
                data-testid="admin-deactivate-confirm-btn"
                className="min-h-[40px] px-4 rounded-xl bg-[#9F2433] hover:bg-[#821B28] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold shadow-sm"
              >
                Ya, Nonaktifkan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog: Unsaved Changes on Tab Switch */}
      {pendingTabSwitch && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-unsaved-tab-title"
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-xl space-y-4 animate-modal-up">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#FDF5E6] dark:bg-[#271F12] border border-[#EED29F] dark:border-[#4A3A20] text-[#8A5311] dark:text-[#F0C67F] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <h3
                  id="admin-unsaved-tab-title"
                  className="font-display text-base font-bold text-ink"
                >
                  Perubahan Belum Disimpan
                </h3>
                <p className="text-xs text-ink-muted leading-relaxed">
                  Terdapat {dirtyApprovedUsers.length} perubahan peran atau akses
                  aplikasi yang belum disimpan. Simpan sekarang sebelum berpindah tab?
                </p>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={savingAll}
                onClick={() => setPendingTabSwitch(null)}
                className="min-h-[40px] px-3.5 rounded-xl border border-line-strong bg-surface hover:bg-hover disabled:opacity-50 text-xs font-semibold text-ink"
              >
                Kembali
              </button>
              <button
                type="button"
                disabled={savingAll}
                onClick={() => {
                  const next = pendingTabSwitch;
                  clearAllDrafts();
                  setPendingTabSwitch(null);
                  setActiveTab(next);
                }}
                className="min-h-[40px] px-3.5 rounded-xl border border-[#F0C2C8] dark:border-[#4D232A] bg-[#FDF0F1] dark:bg-[#2B1519] hover:bg-[#FAE2E5] disabled:opacity-50 text-xs font-semibold text-[#9F2433] dark:text-[#F2A6B0]"
              >
                Buang Perubahan
              </button>
              <button
                type="button"
                disabled={savingAll}
                onClick={() => {
                  const next = pendingTabSwitch;
                  void handleSaveAllDirtyUsers().then((ok) => {
                    if (ok) {
                      setPendingTabSwitch(null);
                      setActiveTab(next);
                    }
                  });
                }}
                className="min-h-[40px] px-3.5 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-semibold shadow-sm"
              >
                {savingAll ? 'Menyimpan...' : 'Simpan & Lanjutkan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
