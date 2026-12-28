import { useEffect, useMemo, useState } from 'react';
import { Check, Clock, Save, X } from 'lucide-react';
import type { ApprovalStatus, UserProfile, UserRole } from '../../shared/types/handover';
import {
  loadUsersForAdminFirebase,
  PRIMARY_ADMIN_EMAIL,
  updateUserApprovalByAdmin,
  type AdminManagedUser,
} from '../../backend/services';
import { resetDocumentScrollPosition } from '../hooks/useBodyScrollLock';
import { formatDateTimeId } from '../../domain/handover/handoverLogic';
import { UserAvatar } from '../ui/UserAvatar';

interface AdminViewProps {
  currentUser: UserProfile;
  refreshNonce?: number;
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

function formatRoleLabel(role: UserRole): string {
  if (role === 'admin') return 'Admin';
  if (role === 'supervisor') return 'Supervisor';
  if (role === 'operator') return 'Operator';
  if (role === 'tamu') return 'Tamu';
  return 'Pengawas';
}

export function AdminView({ currentUser, refreshNonce = 0 }: AdminViewProps) {
  const isAdmin = currentUser.role === 'admin';

  const [managedUsers, setManagedUsers] = useState<AdminManagedUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [activeTab, setActiveTab] = useState<'pending' | 'all'>('pending');
  const [roleDrafts, setRoleDrafts] = useState<Record<string, UserRole>>({});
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

  const visibleUsers = useMemo(
    () => (activeTab === 'pending' ? pendingUsers : managedUsers),
    [activeTab, pendingUsers, managedUsers]
  );

  async function handleUpdateApproval(
    target: AdminManagedUser,
    nextStatus: ApprovalStatus,
    overrideRole?: UserRole
  ) {
    setActionMsg(null);
    setSavingUserId(target.id);
    const chosenRole =
      overrideRole ??
      roleDrafts[target.id] ??
      (target.role === 'admin' ? 'pengawas' : target.role);

    try {
      const res = await updateUserApprovalByAdmin(
        target.id,
        { approvalStatus: nextStatus, role: chosenRole },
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
                updatedAt: new Date().toISOString(),
              }
            : u
        )
      );
      const statusText =
        nextStatus === 'approved'
          ? `disetujui sebagai ${formatRoleLabel(chosenRole)}`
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
              const isSaving = savingUserId === user.id;
              const roleChanged =
                user.approvalStatus === 'approved' && selectedRole !== user.role;

              return (
                <div
                  key={user.id}
                  className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-hover/60 transition-colors"
                >
                  {/* Identity block */}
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

                  {/* Action block — single horizontal baseline */}
                  {isPrimaryAdmin ? (
                    <span className="text-xs font-semibold text-accent-text shrink-0 sm:text-right pl-11 sm:pl-0">
                      Admin Utama
                    </span>
                  ) : (
                    <div className="flex items-center gap-2 shrink-0 pl-11 sm:pl-0">
                      <select
                        aria-label={`Pilih peran untuk ${user.fullName}`}
                        value={selectedRole}
                        disabled={isSaving}
                        onChange={(e) =>
                          setRoleDrafts((prev) => ({
                            ...prev,
                            [user.id]: e.target.value as UserRole,
                          }))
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
                            handleUpdateApproval(user, 'approved', selectedRole)
                          }
                          aria-label={`Setujui akun ${user.fullName}`}
                          title="Setujui akun"
                          className="h-[38px] w-[38px] rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-white active:scale-[0.96] flex items-center justify-center transition-colors shrink-0"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                      )}

                      {roleChanged && (
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() =>
                            handleUpdateApproval(user, 'approved', selectedRole)
                          }
                          aria-label={`Simpan peran untuk ${user.fullName}`}
                          title="Simpan perubahan peran"
                          className="h-[38px] w-[38px] rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-white active:scale-[0.96] flex items-center justify-center transition-colors shrink-0"
                        >
                          <Save className="w-4 h-4" />
                        </button>
                      )}

                      {user.approvalStatus !== 'rejected' && (
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() =>
                            handleUpdateApproval(user, 'rejected', selectedRole)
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
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
