import { useEffect, useMemo, useState } from 'react';
import { Check, Clock, Save, ShieldCheck, X } from 'lucide-react';
import type { ApprovalStatus, UserProfile, UserRole } from '../../shared/types/handover';
import {
  loadUsersForAdminFirebase,
  PRIMARY_ADMIN_EMAIL,
  updateUserApprovalByAdmin,
  type AdminManagedUser,
} from '../../backend/services';
import { resetDocumentScrollPosition } from '../hooks/useBodyScrollLock';
import { formatDateTimeId } from '../../domain/handover/handoverLogic';

interface AdminViewProps {
  currentUser: UserProfile;
  refreshNonce?: number;
}

const APPROVAL_BADGE: Record<ApprovalStatus, { label: string; className: string }> = {
  pending: {
    label: 'Menunggu',
    className:
      'bg-[#FDF5E6] text-[#8A5311] border-[#EED29F] dark:bg-[#271F12] dark:text-[#F0C67F] dark:border-[#4A3A20]',
  },
  approved: {
    label: 'Disetujui',
    className:
      'bg-[#E9F6F0] text-[#115E46] border-[#B6DFCD] dark:bg-[#122921] dark:text-[#8CD9BC] dark:border-[#224A3B]',
  },
  rejected: {
    label: 'Ditolak',
    className:
      'bg-[#FDF0F1] text-[#9F2433] border-[#F0C2C8] dark:bg-[#2B1519] dark:text-[#F2A6B0] dark:border-[#4D232A]',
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
        text: `Akun ${target.fullName} (${target.email}) berhasil ${statusText}.`,
      });
    } finally {
      setSavingUserId(null);
    }
  }

  if (!isAdmin) {
    return (
      <div className="w-full px-3 sm:px-5 lg:px-6 py-3 sm:py-4">
        <div className="rounded-2xl border border-line bg-surface p-6 text-center text-sm text-ink-muted shadow-xs dark:shadow-black/25">
          Halaman ini hanya dapat diakses oleh Admin.
        </div>
      </div>
    );
  }

  return (
    <div className="w-full px-3 sm:px-5 lg:px-6 py-3 sm:py-4">
      <section className="rounded-2xl border border-line bg-surface shadow-xs dark:shadow-black/25 overflow-hidden">
        <div className="px-4 py-2.5 sm:py-3 border-b border-line flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm sm:text-base font-bold text-ink">
            Persetujuan Pengguna
          </span>

          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-subtle border border-line shadow-xs dark:shadow-black/25">
            <button
              type="button"
              onClick={() => setActiveTab('pending')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap tabular-nums ${
                activeTab === 'pending'
                  ? 'bg-surface dark:bg-elevated text-accent-text shadow-sm dark:shadow-black/40'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Menunggu ({pendingUsers.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap tabular-nums ${
                activeTab === 'all'
                  ? 'bg-surface dark:bg-elevated text-accent-text shadow-sm dark:shadow-black/40'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Semua ({managedUsers.length})
            </button>
          </div>
        </div>

        <div className="space-y-4">
          {actionMsg && (
            <div
              role="status"
              className={`px-4 py-3 border-b text-xs sm:text-sm ${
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
              className="px-4 py-3 border-b bg-[#FDF0F1] border-[#F0C2C8] text-[#9F2433] dark:bg-[#2B1519] dark:border-[#4D232A] dark:text-[#F2A6B0] text-xs sm:text-sm"
            >
              {usersError}
            </div>
          )}

          {loadingUsers ? (
            <p className="text-sm text-ink-muted py-10 text-center">
              Memuat daftar pengguna...
            </p>
          ) : visibleUsers.length === 0 ? (
            <div className="py-12 px-4 text-center">
              <Clock className="w-6 h-6 text-ink-subtle mx-auto mb-2" />
              <p className="text-sm font-medium text-ink-muted">
                {activeTab === 'pending'
                  ? 'Tidak ada pendaftaran yang menunggu konfirmasi.'
                  : 'Belum ada pengguna terdaftar.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-line">
              {visibleUsers.map((user) => {
                const isPrimaryAdmin =
                  user.email.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL ||
                  user.id === currentUser.id;
                const badge = APPROVAL_BADGE[user.approvalStatus];
                const selectedRole: UserRole =
                  roleDrafts[user.id] ??
                  (user.role === 'admin' ? 'pengawas' : user.role);
                const isSaving = savingUserId === user.id;

                return (
                  <div
                    key={user.id}
                    className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-hover transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm sm:text-[15px] font-bold text-ink truncate">
                          {user.fullName}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-lg border text-[11px] font-semibold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        {isPrimaryAdmin && (
                          <span className="text-[11px] font-semibold text-accent-text inline-flex items-center gap-1">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Admin Utama
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted">
                        <span className="font-mono text-ink break-all">
                          {user.email}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatRoleLabel(user.role)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          Daftar {formatDateTimeId(user.createdAt)}
                        </span>
                      </div>
                    </div>

                    {!isPrimaryAdmin && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                          className="min-h-[38px] px-2.5 py-1.5 text-xs font-medium border border-line-strong rounded-lg bg-input text-ink shadow-xs dark:shadow-black/25 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
                        >
                          <option value="tamu">Tamu (MS · Lihat Saja)</option>
                          <option value="operator">Operator (Press-Test)</option>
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
                            title="Setujui"
                            className="min-w-[38px] min-h-[38px] rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white shadow-sm shadow-accent/25 dark:shadow-black/40 hover:shadow-md active:scale-[0.95] flex items-center justify-center transition-all shrink-0"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        )}

                        {user.approvalStatus === 'approved' &&
                          selectedRole !== user.role && (
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() =>
                                handleUpdateApproval(user, 'approved', selectedRole)
                              }
                              aria-label={`Simpan peran untuk ${user.fullName}`}
                              title="Simpan Peran"
                              className="min-w-[38px] min-h-[38px] rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white shadow-sm shadow-accent/25 dark:shadow-black/40 hover:shadow-md active:scale-[0.95] flex items-center justify-center transition-all shrink-0"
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
                            title="Tolak"
                            className="min-w-[38px] min-h-[38px] rounded-xl border border-[#F0C2C8] dark:border-[#4D232A] bg-[#FDF0F1] dark:bg-[#2B1519] hover:bg-[#FAE2E5] dark:hover:bg-[#3A1B21] disabled:opacity-50 text-[#9F2433] dark:text-[#F2A6B0] shadow-xs dark:shadow-black/30 hover:shadow-sm active:scale-[0.95] flex items-center justify-center transition-all shrink-0"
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
        </div>
      </section>
    </div>
  );
}
