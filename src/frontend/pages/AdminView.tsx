import { useEffect, useMemo, useState } from 'react';
import { Check, Clock, Lock, Save, X } from 'lucide-react';
import {
  APP_IDS,
  type AppId,
  type ApprovalStatus,
  type UserProfile,
  type UserRole,
} from '../../shared/types/handover';
import {
  loadUsersForAdminFirebase,
  PRIMARY_ADMIN_EMAIL,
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
import { AdminBackupSection } from '../ui/AdminBackupSection';

export type AdminSection = 'users' | 'backup';

interface AdminViewProps {
  currentUser: UserProfile;
  refreshNonce?: number;
  initialSection?: AdminSection;
}

const APPROVAL_META: Record<ApprovalStatus, { label: string; textClass: string }> = {
  pending: {
    label: 'Menunggu',
    textClass: 'text-[#8A5311] dark:text-[#F0C67F]',
  },
  approved: {
    label: 'Disetujui',
    textClass: 'text-[#115E46] dark:text-[#8CD9BC]',
  },
  rejected: {
    label: 'Ditolak',
    textClass: 'text-[#9F2433] dark:text-[#F2A6B0]',
  },
};

const APP_OPTIONS: { id: AppId; label: string; shortLabel: string }[] = [
  { id: 'ms', label: 'Military & Stability', shortLabel: 'Military & Stability' },
  { id: 'press-test', label: 'Press-Test', shortLabel: 'Press-Test' },
];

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
  initialSection = 'users',
}: AdminViewProps) {
  const isAdmin = currentUser.role === 'admin';

  const [adminSection, setAdminSection] = useState<AdminSection>(initialSection);
  const [managedUsers, setManagedUsers] = useState<AdminManagedUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [activeTab, setActiveTab] = useState<'pending' | 'all'>('pending');
  const [roleDrafts, setRoleDrafts] = useState<Record<string, UserRole>>({});
  const [appDrafts, setAppDrafts] = useState<Record<string, AppId[]>>({});
  const [savingUserId, setSavingUserId] = useState<string | null>(null);

  useEffect(() => {
    setAdminSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    resetDocumentScrollPosition();
  }, [activeTab, adminSection]);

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

  const visibleUsers = useMemo(
    () => (activeTab === 'pending' ? pendingUsers : managedUsers),
    [activeTab, pendingUsers, managedUsers]
  );

  function handleRoleChange(user: AdminManagedUser, nextRole: UserRole) {
    setRoleDrafts((prev) => ({
      ...prev,
      [user.id]: nextRole,
    }));
    setAppDrafts((prev) => ({
      ...prev,
      [user.id]: getRoleDefaultAllowedApps(nextRole),
    }));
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
  }

  async function handleUpdateApproval(
    target: AdminManagedUser,
    nextStatus: ApprovalStatus,
    overrideRole?: UserRole,
    overrideApps?: AppId[]
  ) {
    setActionMsg(null);
    setSavingUserId(target.id);
    const chosenRole =
      overrideRole ??
      roleDrafts[target.id] ??
      (target.role === 'admin' ? 'pengawas' : target.role);
    const chosenApps =
      overrideApps ??
      appDrafts[target.id] ??
      getConfiguredAllowedApps(target);

    try {
      const res = await updateUserApprovalByAdmin(
        target.id,
        {
          approvalStatus: nextStatus,
          role: chosenRole,
          allowedApps: chosenApps,
        },
        currentUser
      );
      if (!res.ok) {
        setActionMsg({
          ok: false,
          text: res.error || 'Gagal memperbarui status akun pengguna.',
        });
        return;
      }
      setManagedUsers((prev) =>
        prev.map((u) =>
          u.id === target.id
            ? {
                ...u,
                approvalStatus: nextStatus,
                role: chosenRole,
                canEditAll: chosenRole === 'admin' || chosenRole === 'supervisor',
                allowedApps: chosenApps,
                updatedAt: new Date().toISOString(),
              }
            : u
        )
      );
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

      const statusText =
        nextStatus === 'approved'
          ? `disimpan sebagai ${formatRoleLabel(chosenRole)}`
          : nextStatus === 'rejected'
            ? 'ditolak'
            : 'dikembalikan ke status menunggu';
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
      <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 py-6">
        <div className="rounded-2xl border border-line bg-surface p-8 text-center text-sm text-ink-muted">
          Halaman ini hanya dapat diakses oleh Admin.
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-4">
      {/* Admin section switcher */}
      <div
        role="tablist"
        aria-label="Bagian Menu Admin"
        className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-subtle border border-line"
      >
        <button
          type="button"
          role="tab"
          aria-selected={adminSection === 'users'}
          onClick={() => setAdminSection('users')}
          className={`h-9 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
            adminSection === 'users'
              ? 'bg-surface dark:bg-elevated text-accent-text shadow-xs'
              : 'text-ink-muted hover:text-ink'
          }`}
        >
          Akun Pengguna{pendingUsers.length > 0 ? ` (${pendingUsers.length})` : ''}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={adminSection === 'backup'}
          onClick={() => setAdminSection('backup')}
          className={`h-9 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
            adminSection === 'backup'
              ? 'bg-surface dark:bg-elevated text-accent-text shadow-xs'
              : 'text-ink-muted hover:text-ink'
          }`}
        >
          Backup Google Drive
        </button>
      </div>

      {adminSection === 'backup' ? (
        <AdminBackupSection currentUser={currentUser} refreshNonce={refreshNonce} />
      ) : (
        <>
          {/* Toolbar: heading & segmented tabs */}
          <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-ink-muted tabular-nums">
          {pendingUsers.length > 0 ? (
            <>
              <span className="font-semibold text-[#8A5311] dark:text-[#F0C67F]">
                {pendingUsers.length} menunggu
              </span>
              <span aria-hidden="true"> · </span>
              <span>{managedUsers.length} total akun</span>
            </>
          ) : (
            <span>{managedUsers.length} total akun terdaftar</span>
          )}
        </p>

        <div
          role="tablist"
          aria-label="Filter status akun"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-subtle border border-line shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'pending'}
            onClick={() => setActiveTab('pending')}
            className={`h-8 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
              activeTab === 'pending'
                ? 'bg-surface dark:bg-elevated text-accent-text shadow-xs'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            Menunggu ({pendingUsers.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'all'}
            onClick={() => setActiveTab('all')}
            className={`h-8 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
              activeTab === 'all'
                ? 'bg-surface dark:bg-elevated text-accent-text shadow-xs'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            Semua ({managedUsers.length})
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

      {/* User list surface */}
      <section className="rounded-2xl border border-line bg-surface overflow-hidden">
        {loadingUsers ? (
          <p className="text-sm text-ink-muted py-12 text-center">
            Memuat daftar pengguna...
          </p>
        ) : visibleUsers.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-1.5">
            <Clock className="w-5 h-5 text-ink-subtle mx-auto" />
            <p className="text-sm font-medium text-ink">
              {activeTab === 'pending'
                ? 'Tidak ada akun yang menunggu'
                : 'Belum ada pengguna terdaftar'}
            </p>
            <p className="text-xs text-ink-muted">
              {activeTab === 'pending'
                ? 'Semua pendaftaran baru sudah diproses.'
                : 'Pengguna yang mendaftar akan muncul di sini.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-line">
            {visibleUsers.map((user) => {
              const isPrimaryAdmin =
                user.email.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL ||
                user.id === currentUser.id;
              const statusMeta = APPROVAL_META[user.approvalStatus];
              const selectedRole: UserRole =
                roleDrafts[user.id] ??
                (user.role === 'admin' ? 'pengawas' : user.role);
              const savedApps = getConfiguredAllowedApps(user);
              const selectedApps: AppId[] =
                appDrafts[user.id] ??
                (roleDrafts[user.id]
                  ? getRoleDefaultAllowedApps(roleDrafts[user.id])
                  : savedApps);

              const isSaving = savingUserId === user.id;
              const roleChanged =
                user.approvalStatus === 'approved' && selectedRole !== user.role;
              const appsChanged =
                user.approvalStatus === 'approved' &&
                !areAllowedAppsEqual(selectedApps, savedApps);
              const hasPendingUpdates = roleChanged || appsChanged;

              return (
                <div
                  key={user.id}
                  className="px-4 py-4 space-y-3 hover:bg-hover/50 transition-colors"
                >
                  {/* Top row: identity + role/approval controls */}
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <UserAvatar
                        photoURL={user.photoURL}
                        fullName={user.fullName}
                        email={user.email}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-sm font-semibold text-ink truncate">
                            {user.fullName}
                          </span>
                          <span
                            className={`text-xs font-semibold shrink-0 ${statusMeta.textClass}`}
                          >
                            {statusMeta.label}
                          </span>
                        </div>
                        <p className="text-xs text-ink-muted truncate">
                          <span className="font-mono text-ink/80">{user.email}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="tabular-nums">
                            {formatDateTimeId(user.createdAt)}
                          </span>
                        </p>
                      </div>
                    </div>

                    {isPrimaryAdmin ? (
                      <span className="text-xs font-semibold text-accent-text shrink-0 sm:text-right pl-11 sm:pl-0">
                        Admin Utama (Semua Aplikasi)
                      </span>
                    ) : (
                      <div className="flex items-center gap-2 shrink-0 pl-11 sm:pl-0">
                        <select
                          aria-label={`Pilih peran untuk ${user.fullName}`}
                          value={selectedRole}
                          disabled={isSaving}
                          onChange={(e) =>
                            handleRoleChange(user, e.target.value as UserRole)
                          }
                          className="h-[38px] min-w-[144px] flex-1 sm:flex-initial px-3 text-xs font-medium border border-line-strong rounded-lg bg-input text-ink focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
                        >
                          <option value="tamu">Tamu (MS)</option>
                          <option value="operator">Operator (PT)</option>
                          <option value="pengawas">Pengawas</option>
                          <option value="supervisor">Supervisor</option>
                        </select>

                        {user.approvalStatus !== 'approved' && (
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() =>
                              handleUpdateApproval(
                                user,
                                'approved',
                                selectedRole,
                                selectedApps
                              )
                            }
                            aria-label={`Setujui akun ${user.fullName}`}
                            title="Setujui akun"
                            className="h-[38px] w-[38px] rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-white active:scale-[0.96] flex items-center justify-center transition-colors shrink-0"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        )}

                        {hasPendingUpdates && (
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() =>
                              handleUpdateApproval(
                                user,
                                'approved',
                                selectedRole,
                                selectedApps
                              )
                            }
                            aria-label={`Simpan pengaturan untuk ${user.fullName}`}
                            title="Simpan perubahan peran dan akses aplikasi"
                            className="h-[38px] px-3 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-white active:scale-[0.96] flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors shrink-0"
                          >
                            <Save className="w-3.5 h-3.5 shrink-0" />
                            <span>Simpan</span>
                          </button>
                        )}

                        {user.approvalStatus !== 'rejected' && (
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() =>
                              handleUpdateApproval(
                                user,
                                'rejected',
                                selectedRole,
                                selectedApps
                              )
                            }
                            aria-label={`Tolak akun ${user.fullName}`}
                            title="Tolak akun"
                            className="h-[38px] w-[38px] rounded-lg border border-[#F0C2C8] dark:border-[#4D232A] bg-[#FDF0F1] dark:bg-[#2B1519] hover:bg-[#FAE2E5] dark:hover:bg-[#3A1B21] disabled:opacity-50 text-[#9F2433] dark:text-[#F2A6B0] active:scale-[0.96] flex items-center justify-center transition-colors shrink-0"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Per-account app access toggles */}
                  {!isPrimaryAdmin && (
                    <div className="pl-11 flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-medium text-ink-muted mr-1">
                        Akses Aplikasi:
                      </span>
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
                            <span>{opt.shortLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
        </>
      )}
    </div>
  );
}
