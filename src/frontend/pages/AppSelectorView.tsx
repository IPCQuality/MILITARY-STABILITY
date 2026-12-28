import { ChevronRight, LogOut, Moon, Sun } from 'lucide-react';
import type { ActiveApp, UserProfile } from '../../shared/types/handover';
import { formatRoleDisplayLabel } from '../../domain/pressTest/pressTestLogic';
import { BrandLogo } from '../ui/BrandLogo';
import { PressTestLogo } from '../pressTest/PressTestLogo';

interface AppSelectorViewProps {
  currentUser: UserProfile;
  isDark: boolean;
  onToggleTheme: () => void;
  onSelectApp: (app: Exclude<ActiveApp, 'selector'>) => void;
  onLogout: () => void;
}

export function AppSelectorView({
  currentUser,
  isDark,
  onToggleTheme,
  onSelectApp,
  onLogout,
}: AppSelectorViewProps) {
  const firstName =
    currentUser.fullName.trim().split(/\s+/)[0] || currentUser.fullName;

  return (
    <div className="relative min-h-screen bg-canvas text-ink flex flex-col items-center justify-center px-4 sm:px-6 py-12 overflow-hidden">
      {/* Subtle ambient background wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_70%_50%_at_50%_0%,rgba(15,118,110,0.10),transparent_70%)] dark:bg-[radial-gradient(ellipse_70%_50%_at_50%_0%,rgba(45,212,191,0.08),transparent_70%)]"
      />

      {/* Corner controls (no header bar) */}
      <div className="fixed top-4 right-4 sm:top-5 sm:right-5 z-20 flex items-center gap-2">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDark ? 'Aktifkan Tema Terang' : 'Aktifkan Tema Gelap'}
          title={isDark ? 'Beralih ke Tema Terang' : 'Beralih ke Tema Gelap'}
          className="min-h-[40px] min-w-[40px] rounded-xl border border-line-strong bg-surface/90 backdrop-blur-sm hover:bg-hover text-ink shadow-sm inline-flex items-center justify-center transition-all active:scale-[0.96]"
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
          className="min-h-[40px] min-w-[40px] rounded-xl border border-line-strong bg-surface/90 backdrop-blur-sm hover:bg-[#FDF0F1] dark:hover:bg-[#2B1519] hover:border-[#F0C2C8] dark:hover:border-[#4D232A] text-ink-muted hover:text-[#9F2433] dark:hover:text-[#F2A6B0] shadow-sm inline-flex items-center justify-center transition-all active:scale-[0.96]"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>

      <main className="relative z-10 w-full max-w-lg space-y-7 animate-view-enter">
        {/* Welcome greeting */}
        <div className="space-y-2 text-left px-1">
          <p className="text-xs font-mono font-semibold tracking-wider uppercase text-accent-text">
            {formatRoleDisplayLabel(currentUser.role)}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-ink leading-tight">
            Selamat datang, {firstName}
          </h1>
          <p className="text-sm text-ink-muted leading-relaxed">
            Pilih aplikasi operasional untuk mulai bekerja.
          </p>
        </div>

        {/* App cards — logo on the left */}
        <div className="flex flex-col gap-3.5">
          <button
            type="button"
            onClick={() => onSelectApp('ms')}
            data-testid="select-app-ms"
            className="group w-full rounded-2xl border border-line hover:border-accent bg-surface/95 hover:bg-hover p-4 sm:p-5 shadow-sm hover:shadow-md shadow-[#0D1213]/[0.04] dark:shadow-black/35 transition-all active:scale-[0.99] flex items-center gap-4 text-left"
          >
            <div className="shrink-0 transition-transform duration-200 group-hover:scale-105">
              <BrandLogo size={52} />
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <h2 className="font-display text-base font-bold text-ink tracking-tight leading-snug">
                MILITARY &amp; STABILITY
              </h2>
              <p className="text-xs sm:text-sm text-ink-muted leading-snug">
                Handover shift, kasus aktif &amp; stability
              </p>
            </div>
            <ChevronRight
              aria-hidden="true"
              className="w-5 h-5 shrink-0 text-ink-subtle group-hover:text-accent-text group-hover:translate-x-0.5 transition-all"
            />
          </button>

          <button
            type="button"
            onClick={() => onSelectApp('press-test')}
            data-testid="select-app-press-test"
            className="group w-full rounded-2xl border border-line hover:border-accent bg-surface/95 hover:bg-hover p-4 sm:p-5 shadow-sm hover:shadow-md shadow-[#0D1213]/[0.04] dark:shadow-black/35 transition-all active:scale-[0.99] flex items-center gap-4 text-left"
          >
            <div className="shrink-0 transition-transform duration-200 group-hover:scale-105">
              <PressTestLogo size={52} />
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <h2 className="font-display text-base font-bold text-ink tracking-tight leading-snug">
                PRESS-TEST
              </h2>
              <p className="text-xs sm:text-sm text-ink-muted leading-snug">
                Uji tekan, deteksi bocor &amp; ekspor harian
              </p>
            </div>
            <ChevronRight
              aria-hidden="true"
              className="w-5 h-5 shrink-0 text-ink-subtle group-hover:text-accent-text group-hover:translate-x-0.5 transition-all"
            />
          </button>
        </div>
      </main>
    </div>
  );
}
