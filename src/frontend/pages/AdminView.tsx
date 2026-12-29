import { useEffect, useMemo, useState } from 'react';
import {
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

interface AdminViewProps {
  currentUser: UserProfile;
  refreshNonce?: number;
}

const APP_OPTIONS: { id: AppId; label: string }[] = [
  { id: 'ms', label: 'Military & Stability' },
  { id: 'press-test', label: 'Press-Test' },
  { id: 'backup', label: 'Backup Bulanan' },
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
}: AdminViewProps) {
  const isAdmin = currentUser.role === 'admin';

  const [managedUsers, setManagedUsers] = useState<AdminManagedUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [activeTab, setActiveTab] = useState<'approval' | 'access'>('approval');
  const [approvalFilter, setApprovalFilter] = useState<'pending' | 'rejected'>('pending');
  const [accessSearch, setAccessSearch] = useState('');

  const [roleDrafts, setRoleDrafts] = useState<Record<string, UserRole>>({});
  const [appDrafts, setAppDrafts] = useState<Record<string, AppId[]>>({});
  const [savingUserId, setSavingUserId] = useState<string | null>(null);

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

  const filteredApprovedUsers = useMemo(() => {
    const q = accessSearch.trim().toLowerCase();
    if (!q) return approvedUsers;
    return approvedUsers.filter(
      (u) =>
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        formatRoleLabel(u.role).toLowerCase().includes(q)
    );
  }, [approvedUsers, accessSearch]);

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
      (nextStatus === 'approved' && target.approvalStatus !== 'approved'
        ? getRoleDefaultAllowedApps(chosenRole)
        : getConfiguredAllowedApps(target));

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
          text: res.error || 'Gagal memperbarui pengaturan akun pengguna.',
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
          aria-label="Bagian Menu Admin"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-subtle border border-line shrink-0 self-start sm:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'approval'}
            onClick={() => setActiveTab('approval')}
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
            onClick={() => setActiveTab('access')}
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
                const isSaving = savingUserId === user.id;

                return (
                  <div
                    key={user.id}
                    className="px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-hover/40 transition-colors"
                  >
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
                            defaultAppsForRole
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
                              defaultAppsForRole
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
          <div className="px-4 sm:px-5 py-3.5 border-b border-line flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div>
              <h2 className="text-sm font-bold text-ink">
                Peran &amp; Akses Menu Aplikasi
              </h2>
              <p className="text-xs text-ink-muted">
                Aktifkan atau kunci akses Military &amp; Stability, Press-Test, dan Backup Bulanan per akun.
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

          {loadingUsers ? (
            <p className="text-sm text-ink-muted py-12 text-center">
              Memuat daftar akun aktif...
            </p>
          ) : filteredApprovedUsers.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-1.5">
              <p className="text-sm font-medium text-ink">
                {accessSearch.trim()
                  ? 'Tidak ada akun yang cocok dengan pencarian'
                  : 'Belum ada akun aktif'}
              </p>
              <p className="text-xs text-ink-muted">
                {accessSearch.trim()
                  ? 'Coba kata kunci nama atau email lain.'
                  : 'Setujui akun baru di tab Persetujuan terlebih dahulu.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-line">
              {filteredApprovedUsers.map((user) => {
                const isPrimaryAdmin =
                  user.email.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL ||
                  user.id === currentUser.id;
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
                const roleChanged = selectedRole !== user.role;
                const appsChanged = !areAllowedAppsEqual(selectedApps, savedApps);
                const hasPendingUpdates = roleChanged || appsChanged;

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
                          <p className="text-xs text-ink-muted truncate font-mono">
                            {user.email}
                          </p>
                        </div>
                      </div>

                      {isPrimaryAdmin ? (
                        <span className="text-xs font-semibold text-accent-text shrink-0 sm:text-right pl-11 sm:pl-0">
                          Admin Utama · Semua Akses Terbuka
                        </span>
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
                                  selectedApps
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
                            onClick={() =>
                              void handleUpdateApproval(
                                user,
                                'rejected',
                                selectedRole,
                                selectedApps
                              )
                            }
                            aria-label={`Nonaktifkan akun ${user.fullName}`}
                            title="Nonaktifkan akun"
                            className="h-[36px] w-[36px] rounded-lg border border-line-strong bg-subtle hover:bg-[#FDF0F1] dark:hover:bg-[#2B1519] hover:border-[#F0C2C8] dark:hover:border-[#4D232A] disabled:opacity-50 text-ink-muted hover:text-[#9F2433] dark:hover:text-[#F2A6B0] active:scale-[0.97] inline-flex items-center justify-center transition-colors shrink-0"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>

                    {!isPrimaryAdmin && (
                      <div className="pl-11 flex flex-wrap items-center gap-2">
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
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
