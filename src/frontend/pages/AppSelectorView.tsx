import { useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  ChevronRight,
  FolderArchive,
  Lock,
  LogOut,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import type { ActiveApp, UserProfile } from '../../shared/types/handover';
import {
  getPendingUsersCountForAdmin,
  loadMonthEndActivitySignal,
  loadMonthlyBackupHistory,
} from '../../backend/services';
import {
  evaluateBackupMenuUnlock,
  getMonthShift3CutoffUtcMs,
  getPendingEndOfMonthActivityTarget,
  isBackupStatusCheckWindowActive,
  type MonthEndActivitySignal,
  type MonthlyBackupEntry,
} from '../../domain/backup/monthlyBackup';
import {
  canAccessBackup,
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
  backupRefreshNonce?: number;
  onToggleTheme: () => void;
  onSelectApp: (app: Exclude<ActiveApp, 'selector'>) => void;
  onOpenBackup: (targetMonth?: string) => void;
  onOpenAdmin?: () => void;
  onLogout: () => void;
}

export function AppSelectorView({
  currentUser,
  isDark,
  backupRefreshNonce = 0,
  onToggleTheme,
  onSelectApp,
  onOpenBackup,
  onOpenAdmin,
  onLogout,
}: AppSelectorViewProps) {
  const firstName =
    currentUser.fullName.trim().split(/\s+/)[0] || currentUser.fullName;
  const isAdmin = currentUser.role === 'admin' && Boolean(onOpenAdmin);
  const allowMs = canAccessMilitaryStability(currentUser);
  const allowPt = canAccessPressTest(currentUser);
  const allowBackup = canAccessBackup(currentUser);

  const [pendingCount, setPendingCount] = useState(0);
  const [backupHistory, setBackupHistory] = useState<
    Record<string, MonthlyBackupEntry>
  >({});
  const [monthEndActivity, setMonthEndActivity] =
    useState<MonthEndActivitySignal | null>(null);
  const [clockTick, setClockTick] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    if (isAdmin) {
      void getPendingUsersCountForAdmin(false).then((count) => {
        if (active) setPendingCount(count);
      });
    }

    // Hemat kuota: hanya baca status log backup bila akun memiliki izin backup DAN (Admin atau memasuki jendela cek akhir/awal bulan)
    if (
      allowBackup &&
      (currentUser.role === 'admin' || isBackupStatusCheckWindowActive())
    ) {
      void loadMonthlyBackupHistory(false).then((res) => {
        if (!active || res.error) return;
        setBackupHistory(res.entries);

        const targetYm = getPendingEndOfMonthActivityTarget({
          backedUpMonths: new Set(Object.keys(res.entries)),
        });
        if (targetYm) {
          void loadMonthEndActivitySignal(
            targetYm,
            backupRefreshNonce > 0
          ).then((actRes) => {
            if (!active) return;
            setMonthEndActivity(actRes.signal);
          });
        } else {
          setMonthEndActivity(null);
        }
      });
    } else {
      setBackupHistory({});
      setMonthEndActivity(null);
    }

    return () => {
      active = false;
    };
  }, [isAdmin, allowBackup, currentUser.role, currentUser.id, backupRefreshNonce]);

  useEffect(() => {
    if (!allowBackup || currentUser.role === 'admin' || !monthEndActivity) {
      return;
    }
    const cutoffMs = getMonthShift3CutoffUtcMs(
      monthEndActivity.yearMonth,
      monthEndActivity
    );
    const delayMs = cutoffMs - Date.now();
    if (delayMs > 0 && delayMs <= 12 * 60 * 60 * 1000) {
      const timer = window.setTimeout(() => {
        setClockTick(Date.now());
      }, delayMs + 500);
      return () => window.clearTimeout(timer);
    }
  }, [allowBackup, currentUser.role, monthEndActivity]);

  const unlockEval = useMemo(
    () =>
      evaluateBackupMenuUnlock({
        isAdmin: currentUser.role === 'admin',
        backedUpMonths: new Set(Object.keys(backupHistory)),
        now: new Date(clockTick),
        activitySignal: monthEndActivity,
      }),
    [currentUser.role, backupHistory, clockTick, monthEndActivity]
  );

  const dueReminder = allowBackup ? unlockEval.reminder : null;
  const canOpenBackup = allowBackup && unlockEval.unlocked;

  return (
    <div className="relative min-h-screen bg-canvas text-ink flex flex-col justify-center px-4 sm:px-6 lg:px-8 py-6 sm:py-10 overflow-x-hidden">
      {/* Persistent non-dismissible top notification popup when monthly backup is due */}
      {dueReminder && (
        <div
          role="alert"
          aria-live="assertive"
          data-testid="backup-top-popup"
          className="fixed top-3 inset-x-4 z-40 max-w-lg md:max-w-3xl lg:max-w-4xl mx-auto rounded-2xl border border-[#E7C98F] dark:border-[#4A3B1E] bg-[#FDF6E7]/95 dark:bg-[#261E11]/95 backdrop-blur-md shadow-lg shadow-[#0D1213]/10 dark:shadow-black/50 px-3.5 py-2.5 sm:px-4 sm:py-3 flex items-center justify-between gap-3 animate-modal-up"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#F8E7C4] dark:bg-[#3A2D15] text-[#8A5311] dark:text-[#F0C67F] flex items-center justify-center shrink-0">
              <BellRing className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-[#8A5311] dark:text-[#F0C67F] truncate">
                Waktunya Backup Data ({dueReminder.label})
              </p>
              <p className="text-[11px] sm:text-xs text-[#8A5311]/90 dark:text-[#F0C67F]/85 truncate">
                Segera lakukan backup offline atau ke Google Drive untuk menghilangkan pengingat ini.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenBackup(dueReminder.yearMonth)}
            data-testid="backup-top-popup-action"
            className="min-h-[36px] px-3 sm:px-3.5 rounded-xl bg-[#8A5311] hover:bg-[#72440D] dark:bg-[#D99B38] dark:hover:bg-[#E5AA4B] text-white dark:text-[#1A140B] text-xs font-semibold shrink-0 transition-colors active:scale-[0.97]"
          >
            Backup Sekarang
          </button>
        </div>
      )}

      {/* Subtle ambient background wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_75%_55%_at_50%_0%,rgba(15,118,110,0.10),transparent_70%)] dark:bg-[radial-gradient(ellipse_75%_55%_at_50%_0%,rgba(45,212,191,0.08),transparent_70%)]"
      />

      <main
        className={`relative z-10 w-full max-w-lg md:max-w-3xl lg:max-w-4xl mx-auto space-y-6 sm:space-y-8 animate-view-enter ${
          dueReminder ? 'pt-20 sm:pt-16' : ''
        }`}
      >
        {/* Top identity & utility bar */}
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

        {!allowMs && !allowPt && !allowBackup && (
          <div
            role="status"
            className="rounded-2xl border border-[#E7C98F] dark:border-[#4A3B1E] bg-[#FDF6E7] dark:bg-[#261E11] px-4 py-3 text-xs sm:text-sm text-[#8A5311] dark:text-[#F0C67F]"
          >
            Akun Anda belum memiliki izin untuk membuka menu operasional. Hubungi Admin untuk membuka akses.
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
                : 'w-full rounded-2xl border border-line bg-subtle/75 p-4 sm:p-5 lg:p-6 cursor-not-allowed opacity-80 flex items-center gap-4 text-left'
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
                : 'w-full rounded-2xl border border-line bg-subtle/75 p-4 sm:p-5 lg:p-6 cursor-not-allowed opacity-80 flex items-center gap-4 text-left'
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
                  : 'Aplikasi ini sedang dalam perbaikan'}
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

        {/* Standalone Backup menu (above Menu Admin), Menu Admin (visible to all accounts, disabled for non-admin), & PWA install */}
        <div className="space-y-3.5">
          <button
            type="button"
            disabled={!canOpenBackup}
            aria-disabled={!canOpenBackup}
            onClick={() => {
              if (canOpenBackup) {
                onOpenBackup(dueReminder?.yearMonth);
              }
            }}
            data-testid="select-app-backup"
            className={
              canOpenBackup
                ? 'group w-full rounded-2xl border border-line hover:border-accent bg-surface/95 hover:bg-hover p-4 sm:p-5 shadow-sm hover:shadow-md shadow-[#0D1213]/[0.04] dark:shadow-black/35 transition-all active:scale-[0.99] flex items-center gap-4 text-left'
                : 'w-full rounded-2xl border border-line bg-subtle/75 p-4 sm:p-5 cursor-not-allowed opacity-80 flex items-center gap-4 text-left'
            }
          >
            <div
              className={`w-[52px] h-[52px] rounded-2xl flex items-center justify-center shrink-0 transition-transform duration-200 ${
                canOpenBackup
                  ? 'bg-accent-soft border border-accent-border text-accent-text group-hover:scale-105'
                  : 'bg-subtle border border-line text-ink-subtle grayscale'
              }`}
            >
              <FolderArchive className="w-6 h-6" />
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <h2
                className={`font-display text-base font-bold tracking-tight leading-snug ${
                  canOpenBackup ? 'text-ink' : 'text-ink-muted'
                }`}
              >
                BACKUP DATA
              </h2>
              {allowBackup && (
                <p className="text-xs sm:text-sm text-ink-muted leading-snug">
                  {canOpenBackup
                    ? currentUser.role === 'admin'
                      ? 'Unduh arsip ZIP offline atau backup ke Google Drive Admin'
                      : 'Unduh arsip ZIP offline Excel 1 bulan + foto ke PC'
                    : `Terkunci hingga ${unlockEval.unlockDateLabel}`}
                </p>
              )}
            </div>
            {canOpenBackup ? (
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
            disabled={!isAdmin}
            aria-disabled={!isAdmin}
            onClick={() => {
              if (isAdmin) onOpenAdmin?.();
            }}
            data-testid="select-app-admin"
            className={
              isAdmin
                ? 'group w-full rounded-2xl border border-line hover:border-accent bg-surface/95 hover:bg-hover p-4 sm:p-5 shadow-sm hover:shadow-md shadow-[#0D1213]/[0.04] dark:shadow-black/35 transition-all active:scale-[0.99] flex items-center gap-4 text-left'
                : 'w-full rounded-2xl border border-line bg-subtle/75 p-4 sm:p-5 cursor-not-allowed opacity-80 flex items-center gap-4 text-left'
            }
          >
            <div
              className={`w-[52px] h-[52px] rounded-2xl flex items-center justify-center shrink-0 transition-transform duration-200 ${
                isAdmin
                  ? 'bg-accent-soft border border-accent-border text-accent-text group-hover:scale-105'
                  : 'bg-subtle border border-line text-ink-subtle grayscale'
              }`}
            >
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <h2
                className={`font-display text-base font-bold tracking-tight leading-snug ${
                  isAdmin ? 'text-ink' : 'text-ink-muted'
                }`}
              >
                ADMIN
              </h2>
              {isAdmin && (
                <p className="text-xs sm:text-sm text-ink-muted leading-snug">
                  Persetujuan akun, peran &amp; akses aplikasi
                  {pendingCount > 0 && (
                    <span className="font-semibold text-[#8A5311] dark:text-[#F0C67F] tabular-nums">
                      {' '}
                      · {pendingCount} menunggu
                    </span>
                  )}
                </p>
              )}
            </div>
            {isAdmin ? (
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

          {/* Menu instal aplikasi (hanya satu, di halaman pemilihan aplikasi) */}
          <PWAInstallButton variant="card" />
        </div>
      </main>
    </div>
  );
}
