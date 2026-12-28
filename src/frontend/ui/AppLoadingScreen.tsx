import { BrandLogo } from './BrandLogo';
import { PressTestLogo } from '../pressTest/PressTestLogo';

export type AppLoadingVariant = 'portal' | 'ms' | 'press-test';

interface AppLoadingScreenProps {
  variant: AppLoadingVariant;
  message?: string;
}

const LOADING_META: Record<
  AppLoadingVariant,
  {
    eyebrow: string;
    title: string;
    defaultMessage: string;
    testId: string;
  }
> = {
  portal: {
    eyebrow: 'Portal Operasional',
    title: 'MILITARY & PRESS-TEST',
    defaultMessage: 'Memeriksa sesi akun...',
    testId: 'loading-screen-portal',
  },
  ms: {
    eyebrow: 'Shift Handover Log',
    title: 'MILITARY & STABILITY',
    defaultMessage: 'Menyiapkan log handover & kasus aktif...',
    testId: 'loading-screen-ms',
  },
  'press-test': {
    eyebrow: 'Uji Tekan & Bocor',
    title: 'PRESS-TEST',
    defaultMessage: 'Menyiapkan lembar uji tekan...',
    testId: 'loading-screen-press-test',
  },
};

export function AppLoadingScreen({ variant, message }: AppLoadingScreenProps) {
  const meta = LOADING_META[variant];

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid={meta.testId}
      className="min-h-screen bg-canvas text-ink flex items-center justify-center p-6"
    >
      <div className="w-full max-w-xs text-center flex flex-col items-center gap-5 animate-fade-in">
        <div className="animate-logo-breathe flex items-center justify-center gap-3">
          {variant === 'press-test' ? (
            <PressTestLogo size={56} />
          ) : variant === 'ms' ? (
            <BrandLogo size={56} />
          ) : (
            <>
              <BrandLogo size={42} />
              <PressTestLogo size={42} />
            </>
          )}
        </div>

        <div className="space-y-1">
          <p className="text-[10px] font-mono font-bold tracking-[0.22em] text-accent-text uppercase">
            {meta.eyebrow}
          </p>
          <h1 className="font-display text-lg font-extrabold tracking-tight text-ink">
            {meta.title}
          </h1>
        </div>

        <div
          aria-hidden="true"
          className="w-40 h-1.5 rounded-full overflow-hidden bg-accent-soft border border-accent-border/60"
        >
          <div className="h-full w-2/5 rounded-full bg-accent animate-loading-sweep" />
        </div>

        <p className="text-xs font-medium text-ink-muted">
          {message ?? meta.defaultMessage}
        </p>
      </div>
    </div>
  );
}
