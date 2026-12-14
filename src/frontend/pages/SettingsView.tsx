import { useEffect, useState } from 'react';
import { ChevronRight, LogOut, RefreshCw, ShieldCheck } from 'lucide-react';
import type { UserProfile, UserRole } from '../../shared/types/handover';
import {
  subscribeUsersForAdmin,
  syncGoogleProfilePhotoFirebase,
} from '../../backend/services';
import { UserAvatar } from '../ui/UserAvatar';

interface SettingsViewProps {
  currentUser: UserProfile;
  onLogout: () => void;
  onOpenAdmin?: () => void;
  onUserUpdated?: (user: UserProfile) => void;
}

function formatRoleLabel(role: UserRole): string {
  if (role === 'admin') return 'Admin';
  if (role === 'supervisor') return 'Supervisor';
  return 'Pengawas';
}

export function SettingsView({
  currentUser,
  onLogout,
  onOpenAdmin,
  onUserUpdated,
}: SettingsViewProps) {
  const hasFullAccess = currentUser.canEditAll || currentUser.role !== 'pengawas';
  const isAdmin = currentUser.role === 'admin';

  const [pendingCount, setPendingCount] = useState(0);
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const [syncingPhoto, setSyncingPhoto] = useState(false);
  const [photoMsg, setPhotoMsg] = useState<{ ok: boolean; text: string } | null>(null);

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

  async function handleSyncGooglePhoto() {
    setPhotoMsg(null);
    setSyncingPhoto(true);
    try {
      const res = await syncGoogleProfilePhotoFirebase();
      if (res.error || !res.user) {
        setPhotoMsg({
          ok: false,
          text: res.error || 'Gagal menyinkronkan foto profil Google.',
        });
        return;
      }
      onUserUpdated?.(res.user);
      setPhotoMsg({
        ok: true,
        text: 'Foto profil Google berhasil disinkronkan.',
      });
    } finally {
      setSyncingPhoto(false);
    }
  }

  return (
    <div className="w-full max-w-7xl mx-auto px-2 sm:px-4 py-3 sm:py-4 space-y-4">
      {/* Menu Profil Sederhana (Foto Google, Nama, Email) */}
      <section className="rounded-2xl border border-line bg-surface shadow-xs dark:shadow-black/25 overflow-hidden px-4 py-4 space-y-3">
        <div className="flex items-center gap-4">
          <div className="rounded-full shadow-sm dark:shadow-black/35 shrink-0">
            <UserAvatar
              photoURL={currentUser.photoURL}
              fullName={currentUser.fullName}
              email={currentUser.email}
              size="lg"
            />
          </div>

          <div className="min-w-0 flex-1">
            <h2 className="text-sm sm:text-base font-bold text-ink truncate">
              {currentUser.fullName}
            </h2>
            <p className="text-xs font-mono text-ink-muted break-all mt-0.5">
              {currentUser.email}
            </p>
            {!currentUser.photoURL && (
              <button
                type="button"
                disabled={syncingPhoto}
                onClick={handleSyncGooglePhoto}
                className="mt-2 min-h-[34px] px-3 py-1 rounded-full border border-accent-border bg-accent-soft hover:bg-elevated disabled:opacity-50 text-xs font-semibold text-accent-text shadow-xs dark:shadow-black/25 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${syncingPhoto ? 'animate-spin' : ''}`}
                />
                <span>{syncingPhoto ? 'Menyinkronkan...' : 'Sinkronkan Foto Google'}</span>
              </button>
            )}
          </div>
        </div>

        {photoMsg && (
          <div
            role="status"
            className={`animate-toast-enter p-3 rounded-xl border text-xs sm:text-sm ${
              photoMsg.ok
                ? 'bg-[#E9F6F0] border-[#B6DFCD] text-[#115E46] dark:bg-[#122921] dark:border-[#224A3B] dark:text-[#8CD9BC]'
                : 'bg-[#FDF0F1] border-[#F0C2C8] text-[#9F2433] dark:bg-[#2B1519] dark:border-[#4D232A] dark:text-[#F2A6B0]'
            }`}
          >
            {photoMsg.text}
          </div>
        )}
      </section>

      {/* Detail Profil */}
      <section className="rounded-2xl border border-line bg-surface shadow-xs dark:shadow-black/25 overflow-hidden">
        <div className="px-4 py-2.5 sm:py-3 border-b border-line flex items-center justify-between gap-4 bg-subtle">
          <h3 className="text-sm font-bold text-ink">
            Detail Profil
          </h3>
          <span className="text-xs font-semibold text-accent-text">
            {formatRoleLabel(currentUser.role)}
          </span>
        </div>

        <dl className="divide-y divide-line text-sm">
          <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
            <dt className="text-xs font-medium text-ink-muted">
              Nama Lengkap
            </dt>
            <dd className="font-semibold text-ink">
              {currentUser.fullName}
            </dd>
          </div>
          <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
            <dt className="text-xs font-medium text-ink-muted">Email</dt>
            <dd className="font-mono text-xs sm:text-sm text-ink break-all">
              {currentUser.email}
            </dd>
          </div>
          <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
            <dt className="text-xs font-medium text-ink-muted">Peran Akun</dt>
            <dd className="font-semibold text-ink">
              {formatRoleLabel(currentUser.role)}
            </dd>
          </div>
          <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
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
          className="w-full rounded-2xl border border-line bg-surface hover:bg-hover shadow-xs dark:shadow-black/25 hover:border-line-strong px-4 py-3.5 flex items-center justify-between gap-3 text-left transition-all active:scale-[0.99]"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-accent-soft border border-accent-border shadow-xs dark:shadow-black/25 text-accent-text flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-ink">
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
      <div className="rounded-2xl border border-line bg-surface shadow-xs dark:shadow-black/25 overflow-hidden px-4 py-3.5">
        {!confirmingLogout ? (
          <button
            type="button"
            onClick={() => setConfirmingLogout(true)}
            className="w-full min-h-[44px] px-5 py-2.5 rounded-full border border-[#F0C2C8] dark:border-[#4D232A] bg-[#FDF0F1] dark:bg-[#2B1519] hover:bg-[#FAE2E5] dark:hover:bg-[#3A1B21] text-[#9F2433] dark:text-[#F2A6B0] text-sm font-semibold shadow-xs dark:shadow-black/30 hover:shadow-sm active:scale-[0.98] inline-flex items-center justify-center gap-2 transition-all"
          >
            <LogOut className="w-4 h-4" />
            <span>Keluar dari Akun</span>
          </button>
        ) : (
          <div className="rounded-xl border border-[#F0C2C8] dark:border-[#4D232A] bg-[#FDF0F1] dark:bg-[#2B1519] shadow-sm dark:shadow-black/40 p-4 space-y-3">
            <p className="text-xs sm:text-sm font-semibold text-[#9F2433] dark:text-[#F2A6B0] text-center">
              Yakin ingin keluar dari akun {currentUser.fullName}?
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmingLogout(false)}
                className="min-h-[42px] px-4 py-2 rounded-full border border-line-strong bg-surface hover:bg-hover text-xs sm:text-sm font-semibold text-ink shadow-xs dark:shadow-black/25 transition-all"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="min-h-[42px] px-4 py-2 rounded-full bg-[#B42334] hover:bg-[#961B29] text-white text-xs sm:text-sm font-semibold shadow-sm shadow-[#B42334]/25 dark:shadow-black/40 inline-flex items-center justify-center gap-1.5 transition-all"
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
