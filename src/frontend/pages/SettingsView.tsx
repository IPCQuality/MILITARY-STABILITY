import { useEffect, useState } from 'react';
import { ChevronRight, LogOut, ShieldCheck } from 'lucide-react';
import type { UserProfile, UserRole } from '../../shared/types/handover';
import { subscribeUsersForAdmin } from '../../backend/services';

interface SettingsViewProps {
  currentUser: UserProfile;
  onLogout: () => void;
  onOpenAdmin?: () => void;
}

function formatRoleLabel(role: UserRole): string {
  if (role === 'admin') return 'Admin';
  if (role === 'supervisor') return 'Supervisor';
  return 'Pengawas';
}

function getInitials(name: string, email: string): string {
  const source = name.trim() || email.trim() || 'U';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function SettingsView({
  currentUser,
  onLogout,
  onOpenAdmin,
}: SettingsViewProps) {
  const hasFullAccess = currentUser.canEditAll || currentUser.role !== 'pengawas';
  const isAdmin = currentUser.role === 'admin';

  const [avatarFailed, setAvatarFailed] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [confirmingLogout, setConfirmingLogout] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [currentUser.photoURL]);

  useEffect(() => {
    if (!isAdmin) return;
    const unsubscribe = subscribeUsersForAdmin(
      (list) => {
        setPendingCount(list.filter((u) => u.approvalStatus === 'pending').length);
      },
      () => {
        // Abaikan error transient saat menghitung badge pending
      }
    );
    return () => {
      unsubscribe();
    };
  }, [isAdmin]);

  const showGooglePhoto = Boolean(currentUser.photoURL) && !avatarFailed;
  const initials = getInitials(currentUser.fullName, currentUser.email);

  return (
    <div className="w-full bg-surface divide-y divide-line">
      {/* Menu Profil Sederhana (Foto Google, Nama, Email) */}
      <section className="px-4 sm:px-5 py-5 flex items-center gap-4">
        {showGooglePhoto ? (
          <img
            src={currentUser.photoURL as string}
            alt={`Foto profil ${currentUser.fullName}`}
            referrerPolicy="no-referrer"
            onError={() => setAvatarFailed(true)}
            className="w-14 h-14 rounded-full object-cover border border-line-strong shrink-0"
          />
        ) : (
          <div
            aria-hidden="true"
            className="w-14 h-14 rounded-full bg-accent text-white font-bold text-base flex items-center justify-center shrink-0 tracking-wide"
          >
            {initials}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <h2 className="text-base font-bold text-ink truncate">
            {currentUser.fullName}
          </h2>
          <p className="text-xs sm:text-sm font-mono text-ink-muted break-all mt-0.5">
            {currentUser.email}
          </p>
        </div>
      </section>

      {/* Detail Profil */}
      <section>
        <div className="px-4 sm:px-5 py-3.5 border-b border-line flex items-center justify-between gap-4 bg-subtle">
          <h3 className="text-sm font-semibold text-ink">
            Detail Profil
          </h3>
          <span className="text-xs font-semibold text-accent-text">
            {formatRoleLabel(currentUser.role)}
          </span>
        </div>

        <dl className="divide-y divide-line text-sm">
          <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
            <dt className="text-xs font-medium text-ink-muted">
              Nama Lengkap
            </dt>
            <dd className="font-semibold text-ink">
              {currentUser.fullName}
            </dd>
          </div>
          <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
            <dt className="text-xs font-medium text-ink-muted">Email</dt>
            <dd className="font-mono text-xs sm:text-sm text-ink break-all">
              {currentUser.email}
            </dd>
          </div>
          <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
            <dt className="text-xs font-medium text-ink-muted">Peran Akun</dt>
            <dd className="font-semibold text-ink">
              {formatRoleLabel(currentUser.role)}
            </dd>
          </div>
          <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
            <dt className="text-xs font-medium text-ink-muted">Hak Akses</dt>
            <dd className="font-semibold text-ink">
              {hasFullAccess ? 'Akses Penuh' : 'Akses Terbatas'}
            </dd>
          </div>
        </dl>
      </section>

      {/* Tombol Menu Admin (Hanya Admin) */}
      {isAdmin && onOpenAdmin && (
        <button
          type="button"
          onClick={onOpenAdmin}
          className="w-full bg-surface hover:bg-hover px-4 sm:px-5 py-4 flex items-center justify-between gap-3 text-left transition-colors active:scale-[0.99]"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-accent-soft border border-accent-border text-accent-text flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink">
                Menu Admin
              </p>
              <p className="text-xs text-ink-muted mt-0.5 truncate">
                Persetujuan akun &amp; peran pengguna
                {pendingCount > 0 && (
                  <span className="font-semibold text-[#8A5311] dark:text-[#F0C67F] tabular-nums">
                    {' '}
                    · {pendingCount} menunggu
                  </span>
                )}
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-ink-subtle shrink-0" />
        </button>
      )}

      {/* Tombol Keluar dengan Konfirmasi Inline */}
      <div className="px-4 sm:px-5 py-4">
        {!confirmingLogout ? (
          <button
            type="button"
            onClick={() => setConfirmingLogout(true)}
            className="w-full min-h-[46px] px-5 py-2.5 rounded-xl border border-[#F0C2C8] dark:border-[#4D232A] bg-[#FDF0F1] dark:bg-[#2B1519] hover:bg-[#FAE2E5] dark:hover:bg-[#3A1B21] text-[#9F2433] dark:text-[#F2A6B0] text-sm font-semibold active:scale-[0.98] inline-flex items-center justify-center gap-2 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Keluar dari Akun</span>
          </button>
        ) : (
          <div className="rounded-xl border border-[#F0C2C8] dark:border-[#4D232A] bg-[#FDF0F1] dark:bg-[#2B1519] p-4 space-y-3">
            <p className="text-xs sm:text-sm font-semibold text-[#9F2433] dark:text-[#F2A6B0] text-center">
              Yakin ingin keluar dari akun {currentUser.fullName}?
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmingLogout(false)}
                className="min-h-[42px] px-4 py-2 rounded-full border border-line-strong bg-surface hover:bg-hover text-xs sm:text-sm font-semibold text-ink transition-all"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="min-h-[42px] px-4 py-2 rounded-full bg-[#B42334] hover:bg-[#961B29] text-white text-xs sm:text-sm font-semibold shadow-sm inline-flex items-center justify-center gap-1.5 transition-all"
              >
                <LogOut className="w-4 h-4" />
                <span>Ya, Keluar</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
