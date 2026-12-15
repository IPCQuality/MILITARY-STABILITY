import { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'card';
}

export function PWAInstallButton({ variant = 'compact' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isInstalling, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  // Otomatis sembunyikan bila aplikasi sudah dibuka dari layar utama (mode standalone)
  if (isInstalled) {
    return null;
  }

  const guideModal = showGuideModal ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-guide-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      onClick={() => setShowGuideModal(false)}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-line bg-surface p-5 shadow-xl space-y-4 text-left"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-accent-soft border border-accent-border text-accent-text flex items-center justify-center shrink-0">
              {isIOS ? <Share className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
            </div>
            <h3 id="pwa-guide-title" className="text-base font-bold text-ink">
              {isIOS ? 'Instal di iPhone / iPad' : 'Instal Aplikasi ke Layar Utama'}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setShowGuideModal(false)}
            aria-label="Tutup panduan instalasi"
            className="w-8 h-8 rounded-lg hover:bg-hover text-ink-muted hover:text-ink inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isIOS ? (
          <ol className="space-y-2 text-xs sm:text-sm text-ink-muted leading-relaxed list-decimal list-inside">
            <li>
              Buka halaman ini melalui browser <strong className="text-ink">Safari</strong>.
            </li>
            <li>
              Ketuk ikon <strong className="text-ink">Share (Bagikan)</strong> di bilah menu bawah atau atas.
            </li>
            <li>
              Gulir ke bawah lalu pilih{' '}
              <strong className="text-ink">Add to Home Screen / Tambahkan ke Layar Utama</strong>.
            </li>
          </ol>
        ) : (
          <ol className="space-y-2 text-xs sm:text-sm text-ink-muted leading-relaxed list-decimal list-inside">
            <li>
              Buka halaman ini langsung di browser <strong className="text-ink">Chrome / Edge</strong> (bukan di dalam preview aplikasi lain).
            </li>
            <li>
              Ketuk tombol menu <strong className="text-ink">⋮ (titik tiga)</strong> di pojok kanan atas browser.
            </li>
            <li>
              Pilih <strong className="text-ink">Instal aplikasi</strong> atau{' '}
              <strong className="text-ink">Tambahkan ke layar utama</strong>.
            </li>
          </ol>
        )}

        <button
          type="button"
          onClick={() => setShowGuideModal(false)}
          className="w-full min-h-[42px] px-4 py-2 rounded-full bg-accent hover:bg-accent-hover text-white text-sm font-semibold shadow-sm transition-all"
        >
          Mengerti
        </button>
      </div>
    </div>
  ) : null;

  if (variant === 'card') {
    return (
      <>
        <section
          aria-label="Instal Aplikasi"
          className="rounded-2xl border border-line bg-surface shadow-xs dark:shadow-black/25 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-accent-soft border border-accent-border shadow-xs dark:shadow-black/25 text-accent-text flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-ink">
                Instal Aplikasi (Android &amp; Desktop)
              </h3>
              <p className="text-xs text-ink-muted mt-0.5">
                {isInstallable
                  ? 'Pasang langsung ke layar utama agar terbuka penuh seperti aplikasi.'
                  : isIOS
                    ? 'Tambahkan ke layar utama melalui Safari.'
                    : 'Pasang via tombol Instal browser Chrome/Edge untuk akses cepat.'}
              </p>
            </div>
          </div>

          {isInstallable ? (
            <button
              type="button"
              disabled={isInstalling}
              onClick={() => void install()}
              data-testid="pwa-install-btn"
              className="min-h-[40px] px-4 py-2 rounded-full bg-accent hover:bg-accent-hover disabled:opacity-60 text-white text-xs sm:text-sm font-semibold shadow-sm shadow-accent/25 active:scale-[0.97] inline-flex items-center gap-1.5 transition-all shrink-0 whitespace-nowrap"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>{isInstalling ? 'Memasang...' : 'Instal Aplikasi'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowGuideModal(true)}
              data-testid="pwa-guide-btn"
              className="min-h-[40px] px-4 py-2 rounded-full border border-line-strong bg-subtle hover:bg-hover text-ink text-xs sm:text-sm font-semibold shadow-xs active:scale-[0.97] inline-flex items-center gap-1.5 transition-all shrink-0 whitespace-nowrap"
            >
              <Download className="w-4 h-4 text-accent-text shrink-0" />
              <span>{isIOS ? 'Panduan iOS' : 'Cara Instal'}</span>
            </button>
          )}
        </section>
        {guideModal}
      </>
    );
  }

  // Compact header / AuthView variant
  if (isInstallable) {
    return (
      <button
        type="button"
        disabled={isInstalling}
        onClick={() => void install()}
        aria-label="Instal Aplikasi"
        title="Instal Aplikasi ke Layar Utama"
        data-testid="pwa-install-btn"
        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-60 text-white text-xs sm:text-sm font-semibold shadow-xs shadow-accent/25 active:scale-[0.97] inline-flex items-center gap-1.5 whitespace-nowrap transition-all shrink-0"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>{isInstalling ? 'Memasang...' : 'Instal'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuideModal(true)}
          aria-label="Instal di iOS"
          title="Tambahkan ke Layar Utama"
          data-testid="pwa-guide-btn"
          className="min-h-[38px] px-3 py-1.5 rounded-xl border border-line-strong bg-surface hover:bg-hover text-ink text-xs sm:text-sm font-semibold shadow-xs active:scale-[0.97] inline-flex items-center gap-1.5 whitespace-nowrap transition-all shrink-0"
        >
          <Download className="w-3.5 h-3.5 text-accent-text shrink-0" />
          <span>Instal</span>
        </button>
        {guideModal}
      </>
    );
  }

  return null;
}
