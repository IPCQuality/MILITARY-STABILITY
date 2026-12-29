import { useEffect, useState } from 'react';
import { CalendarClock, ChevronRight, Lock, LogOut, Moon, ShieldCheck, Sun } from 'lucide-react';
import type { ActiveApp, UserProfile } from '../../shared/types/handover';
import {
  getPendingUsersCountForAdmin,
  loadMonthlyBackupHistoryAdmin,
} from '../../backend/services';
import {
  getEndOfMonthBackupReminder,
  type MonthlyBackupReminder,
} from '../../domain/backup/monthlyBackup';
import {
  canAccessMilitaryStability,
  canAccessPressTest,
  formatRoleDisplayLabel,
} from '../../domain/pressTest/pressTestLogic';
import { BrandLogo } from '../ui/BrandLogo';
import { QualityOneLogo } from '../ui/QualityOneLogo';
import { PressTestLogo } from '../pressTest/PressTestLogo';
import { PWAInstallButton } from '../ui/PWAInstallButton';

interface AppSelectorViewProps {
  currentUser: UserProfile;
  isDark: boolean;
  onToggleTheme: () => void;
  onSelectApp: (app: Exclude<ActiveApp, 'selector'>) => void;
  onOpenAdmin?: (section?: 'users' | 'backup') => void;
  onLogout: () => void;
}

export function AppSelectorView({
  currentUser,
  isDark,
  onToggleTheme,
  onSelectApp,
  onOpenAdmin,
  onLogout,
}: AppSelectorViewProps) {
  const firstName =
    currentUser.fullName.trim().split(/\s+/)[0] || currentUser.fullName;
  const isAdmin = currentUser.role === 'admin' && Boolean(onOpenAdmin);
  const allowMs = canAccessMilitaryStability(currentUser);
  const allowPt = canAccessPressTest(currentUser);
  const [pendingCount, setPendingCount] = useState(0);
  const [backupReminder, setBackupReminder] =
    useState<MonthlyBackupReminder | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    void getPendingUsersCountForAdmin(false).then((count) => {
      if (active) setPendingCount(count);
    });
    void loadMonthlyBackupHistoryAdmin().then((res) => {
      if (!active || res.error) return;
      const reminder = getEndOfMonthBackupReminder({
        backedUpMonths: new Set(Object.keys(res.entries)),
      });
      setBackupReminder(reminder);
    });
    return () => {
      active = false;
    };
  }, [isAdmin]);

  return (
    <div className="relative min-h-screen bg-canvas text-ink flex flex-col justify-center px-4 sm:px-6 lg:px-8 py-6 sm:py-10 overflow-x-hidden">
      {/* Subtle ambient background wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_75%_55%_at_50%_0%,rgba(15,118,110,0.10),transparent_70%)] dark:bg-[radial-gradient(ellipse_75%_55%_at_50%_0%,rgba(45,212,191,0.08),transparent_70%)]"
      />

      <main className="relative z-10 w-full max-w-lg md:max-w-3xl lg:max-w-4xl mx-auto space-y-6 sm:space-y-8 animate-view-enter">
        {/* Top identity & utility bar (tanpa header bar penuh) */}
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <QualityOneLogo size={42} />
            <div className="min-w-0">
              <p className="font-display text-sm sm:text-base font-bold tracking-tight text-ink leading-tight truncate">
                Quality One
              </p>
              <p className="text-xs text-ink-muted leading-tight truncate">
                {formatRoleDisplayLabel(currentUser.role)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Aktifkan Tema Terang' : 'Aktifkan Tema Gelap'}
              title={isDark ? 'Beralih ke Tema Terang' : 'Beralih ke Tema Gelap'}
              className="min-h-[42px] min-w-[42px] rounded-xl border border-line-strong bg-surface/90 hover:bg-hover text-ink shadow-xs dark:shadow-black/30 inline-flex items-center justify-center transition-all active:scale-[0.96]"
            >
              {isDark ? (
                <Sun className="w-4 h-4 text-accent-text" />
              ) : (
                <Moon className="w-4 h-4 text-accent-text" />
              )}
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Keluar dari akun"
              title="Keluar dari akun"
              className="min-h-[42px] min-w-[42px] sm:px-3.5 rounded-xl border border-line-strong bg-surface/90 hover:bg-[#FDF0F1] dark:hover:bg-[#2B1519] hover:border-[#F0C2C8] dark:hover:border-[#4D232A] text-ink-muted hover:text-[#9F2433] dark:hover:text-[#F2A6B0] shadow-xs dark:shadow-black/30 inline-flex items-center justify-center gap-2 transition-all active:scale-[0.96]"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline text-xs font-semibold">Keluar</span>
            </button>
          </div>
        </div>

        {/* Welcome greeting */}
        <div className="space-y-1.5">
          <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-ink leading-tight">
            Selamat datang, {firstName}
          </h1>
          <p className="text-sm sm:text-base text-ink-muted leading-relaxed">
            Pilih aplikasi operasional untuk mulai bekerja.
          </p>
        </div>

        {!allowMs && !allowPt && (
          <div
            role="status"
            className="rounded-2xl border border-[#E7C98F] dark:border-[#4A3B1E] bg-[#FDF6E7] dark:bg-[#261E11] px-4 py-3 text-xs sm:text-sm text-[#8A5311] dark:text-[#F0C67F]"
          >
            Akun Anda belum memiliki izin untuk membuka aplikasi operasional. Hubungi Admin untuk membuka akses.
          </div>
        )}

        {/* Responsive app cards grid (1 col mobile, 2 cols tablet/desktop) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
          <button
            type="button"
            disabled={!allowMs}
            onClick={() => {
              if (allowMs) onSelectApp('ms');
            }}
            data-testid="select-app-ms"
            aria-disabled={!allowMs}
            className={
              allowMs
                ? 'group w-full rounded-2xl border border-line hover:border-accent bg-surface/95 hover:bg-hover p-4 sm:p-5 lg:p-6 shadow-sm hover:shadow-md shadow-[#0D1213]/[0.04] dark:shadow-black/35 transition-all active:scale-[0.99] flex items-center gap-4 text-left'
                : 'w-full rounded-2xl border border-line bg-subtle/75 p-4 sm:p-5 lg:p-6 cursor-not-allowed flex items-center gap-4 text-left'
            }
          >
            <div
              className={`shrink-0 transition-transform duration-200 ${
                allowMs ? 'group-hover:scale-105' : 'grayscale'
              }`}
            >
              <BrandLogo size={54} disabled={!allowMs} />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <h2
                className={`font-display text-base sm:text-lg font-bold tracking-tight leading-snug ${
                  allowMs ? 'text-ink' : 'text-ink-muted'
                }`}
              >
                MILITARY &amp; STABILITY
              </h2>
              <p className="text-xs sm:text-sm text-ink-muted leading-snug">
                {allowMs
                  ? 'Handover shift, kasus aktif & stability'
                  : 'Akses belum diizinkan untuk akun ini'}
              </p>
            </div>
            {allowMs ? (
              <ChevronRight
                aria-hidden="true"
                className="w-5 h-5 shrink-0 text-ink-subtle group-hover:text-accent-text group-hover:translate-x-0.5 transition-all"
              />
            ) : (
              <Lock
                aria-hidden="true"
                className="w-4 h-4 shrink-0 text-ink-subtle"
              />
            )}
          </button>

          <button
            type="button"
            disabled={!allowPt}
            onClick={() => {
              if (allowPt) onSelectApp('press-test');
            }}
            data-testid="select-app-press-test"
            aria-disabled={!allowPt}
            className={
              allowPt
                ? 'group w-full rounded-2xl border border-line hover:border-accent bg-surface/95 hover:bg-hover p-4 sm:p-5 lg:p-6 shadow-sm hover:shadow-md shadow-[#0D1213]/[0.04] dark:shadow-black/35 transition-all active:scale-[0.99] flex items-center gap-4 text-left'
                : 'w-full rounded-2xl border border-line bg-subtle/75 p-4 sm:p-5 lg:p-6 cursor-not-allowed flex items-center gap-4 text-left'
            }
          >
            <div
              className={`shrink-0 transition-transform duration-200 ${
                allowPt ? 'group-hover:scale-105' : 'grayscale'
              }`}
            >
              <PressTestLogo size={54} disabled={!allowPt} />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <h2
                className={`font-display text-base sm:text-lg font-bold tracking-tight leading-snug ${
                  allowPt ? 'text-ink' : 'text-ink-muted'
                }`}
              >
                PRESS-TEST
              </h2>
              <p className="text-xs sm:text-sm text-ink-muted leading-snug">
                {allowPt
                  ? 'Uji tekan, deteksi bocor & ekspor harian'
                  : 'Akses belum diizinkan untuk akun ini'}
              </p>
            </div>
            {allowPt ? (
              <ChevronRight
                aria-hidden="true"
                className="w-5 h-5 shrink-0 text-ink-subtle group-hover:text-accent-text group-hover:translate-x-0.5 transition-all"
              />
            ) : (
              <Lock
                aria-hidden="true"
                className="w-4 h-4 shrink-0 text-ink-subtle"
              />
            )}
          </button>
        </div>

        {/* Admin & install actions */}
        <div className="space-y-3.5">
          {isAdmin && backupReminder && (
            <button
              type="button"
              onClick={() => onOpenAdmin?.('backup')}
              data-testid="select-app-backup-reminder"
              className="group w-full rounded-2xl border border-[#E7C98F] dark:border-[#4A3B1E] bg-[#FDF6E7] dark:bg-[#261E11] hover:border-[#C79A4B] p-4 sm:p-5 shadow-xs transition-all active:scale-[0.99] flex items-center gap-4 text-left"
            >
              <div className="w-[48px] h-[48px] rounded-2xl bg-[#F8E7C4] dark:bg-[#3A2D15] text-[#8A5311] dark:text-[#F0C67F] flex items-center justify-center shrink-0">
                <CalendarClock className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <h2 className="font-display text-sm sm:text-base font-bold text-[#8A5311] dark:text-[#F0C67F] tracking-tight leading-snug">
                  Pengingat Backup Bulanan ({backupReminder.label})
                </h2>
                <p className="text-xs text-[#8A5311]/90 dark:text-[#F0C67F]/85 leading-snug">
                  Backup rekap Excel 1 bulan + foto Press-Test ke Google Drive Admin
                </p>
              </div>
              <ChevronRight
                aria-hidden="true"
                className="w-5 h-5 shrink-0 text-[#8A5311] dark:text-[#F0C67F] group-hover:translate-x-0.5 transition-transform"
              />
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={() => onOpenAdmin?.('users')}
              data-testid="select-app-admin"
              className="group w-full rounded-2xl border border-line hover:border-accent bg-surface/95 hover:bg-hover p-4 sm:p-5 shadow-sm hover:shadow-md shadow-[#0D1213]/[0.04] dark:shadow-black/35 transition-all active:scale-[0.99] flex items-center gap-4 text-left"
            >
              <div className="w-[52px] h-[52px] rounded-2xl bg-accent-soft border border-accent-border text-accent-text flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <h2 className="font-display text-base font-bold text-ink tracking-tight leading-snug">
                  MENU ADMIN
                </h2>
                <p className="text-xs sm:text-sm text-ink-muted leading-snug">
                  Persetujuan akun, peran, akses aplikasi &amp; backup Drive
                  {pendingCount > 0 && (
                    <span className="font-semibold text-[#8A5311] dark:text-[#F0C67F] tabular-nums">
                      {' '}
                      · {pendingCount} menunggu
                    </span>
                  )}
                </p>
              </div>
              <ChevronRight
                aria-hidden="true"
                className="w-5 h-5 shrink-0 text-ink-subtle group-hover:text-accent-text group-hover:translate-x-0.5 transition-all"
              />
            </button>
          )}

          {/* Menu instal aplikasi (hanya satu, di halaman pemilihan aplikasi) */}
          <PWAInstallButton variant="card" />
        </div>
      </main>
    </div>
  );
}
