import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import {
  DELETE_HOLD_DURATION_MS,
  isDeleteHoldComplete,
} from '../../domain/handover/machineCatalog';

export interface HoldToDeleteButtonProps {
  onDelete: () => void | Promise<void>;
  disabled?: boolean;
  isDeleting?: boolean;
  holdDurationMs?: number;
  label?: string;
  ariaLabel: string;
  title?: string;
  variant?: 'button' | 'icon';
  size?: 'sm' | 'md';
  className?: string;
  testId?: string;
}

export function HoldToDeleteButton({
  onDelete,
  disabled = false,
  isDeleting = false,
  holdDurationMs = DELETE_HOLD_DURATION_MS,
  label = 'Hapus Laporan',
  ariaLabel,
  title,
  variant = 'button',
  size = 'md',
  className = '',
  testId,
}: HoldToDeleteButtonProps) {
  const [isHolding, setIsHolding] = useState(false);
  const [progress, setProgress] = useState(0); // 0 to 1
  const [remainingSeconds, setRemainingSeconds] = useState(holdDurationMs / 1000);

  const startTimeRef = useRef<number | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const isHoldingRef = useRef(false);
  const completedRef = useRef(false);

  const cancelHold = useCallback(() => {
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    startTimeRef.current = null;
    isHoldingRef.current = false;
    setIsHolding(false);
    setProgress(0);
    setRemainingSeconds(holdDurationMs / 1000);
  }, [holdDurationMs]);

  const handleHoldSuccess = useCallback(() => {
    cancelHold();
    completedRef.current = true;
    try {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(40);
      }
    } catch {
      // Abaikan jika tidak didukung
    }
    void onDelete();
  }, [cancelHold, onDelete]);

  const startHold = useCallback(() => {
    if (disabled || isDeleting) return;
    completedRef.current = false;
    startTimeRef.current = performance.now();
    isHoldingRef.current = true;
    setIsHolding(true);
    setProgress(0);
    setRemainingSeconds(holdDurationMs / 1000);

    const step = (now: number) => {
      if (!isHoldingRef.current || startTimeRef.current === null) return;
      const elapsed = now - startTimeRef.current;
      const currentProgress = Math.min(1, Math.max(0, elapsed / holdDurationMs));
      setProgress(currentProgress);
      const remaining = Math.max(0, (holdDurationMs - elapsed) / 1000);
      setRemainingSeconds(remaining);

      if (isDeleteHoldComplete(elapsed, holdDurationMs)) {
        handleHoldSuccess();
      } else {
        animFrameRef.current = requestAnimationFrame(step);
      }
    };

    animFrameRef.current = requestAnimationFrame(step);
  }, [disabled, isDeleting, holdDurationMs, handleHoldSuccess]);

  useEffect(() => {
    return () => {
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, []);

  function handlePointerDown(e: PointerEvent<HTMLButtonElement>) {
    if (e.button !== 0) return; // Hanya klik kiri / sentuhan utama
    startHold();
  }

  function handlePointerUp() {
    cancelHold();
  }

  function handlePointerLeave() {
    cancelHold();
  }

  function handlePointerCancel() {
    cancelHold();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
      e.preventDefault();
      startHold();
    }
  }

  function handleKeyUp(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      cancelHold();
    }
  }

  const defaultTitle =
    title ||
    (ariaLabel
      ? `${ariaLabel} (tekan dan tahan ${(holdDurationMs / 1000).toFixed(1)} detik)`
      : `Tekan dan tahan ${(holdDurationMs / 1000).toFixed(1)} detik untuk menghapus`);

  // 1. Icon variant (Digunakan di baris tabel / daftar modal)
  if (variant === 'icon') {
    const radius = 12;
    const circumference = 2 * Math.PI * radius;
    const strokeDashoffset = circumference * (1 - progress);

    return (
      <div className="relative inline-flex items-center justify-center select-none">
        <button
          type="button"
          disabled={disabled || isDeleting}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerLeave}
          onPointerCancel={handlePointerCancel}
          onKeyDown={handleKeyDown}
          onKeyUp={handleKeyUp}
          onContextMenu={(e) => e.preventDefault()}
          aria-label={defaultTitle}
          title={defaultTitle}
          data-testid={testId}
          className={`relative w-8 h-8 rounded-lg flex items-center justify-center transition-all touch-none select-none active:scale-95 disabled:opacity-50 ${
            isHolding
              ? 'bg-[#FDF0F1] dark:bg-[#2B1519] border border-[#B42334] shadow-sm'
              : 'border border-line bg-subtle hover:bg-[#FDF0F1] dark:hover:bg-[#2B1519] text-ink-subtle hover:text-[#9F2433] dark:hover:text-[#F2A6B0]'
          } ${className}`}
        >
          {/* Progress Ring saat tombol ditekan */}
          {isHolding && (
            <svg
              className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
              viewBox="0 0 32 32"
            >
              <circle
                cx="16"
                cy="16"
                r={radius}
                className="stroke-line dark:stroke-line-strong fill-none opacity-40"
                strokeWidth="2.5"
              />
              <circle
                cx="16"
                cy="16"
                r={radius}
                className="stroke-[#B42334] fill-none transition-[stroke-dashoffset] ease-linear"
                strokeWidth="2.5"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                strokeLinecap="round"
              />
            </svg>
          )}

          {isDeleting ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#B42334]" />
          ) : (
            <Trash2
              className={`w-3.5 h-3.5 transition-transform ${
                isHolding ? 'text-[#B42334] scale-110' : ''
              }`}
            />
          )}
        </button>

        {/* Floating Tooltip Countdown saat tombol ditahan */}
        {isHolding && (
          <div
            role="status"
            aria-live="polite"
            className="absolute -top-7 right-0 px-2 py-0.5 rounded-md bg-[#B42334] text-white text-[10px] font-mono font-bold whitespace-nowrap shadow-md pointer-events-none z-30 animate-fade-in"
          >
            Tahan {remainingSeconds.toFixed(1)}s
          </div>
        )}
      </div>
    );
  }

  // 2. Full button variant (Digunakan di modal detail laporan)
  return (
    <button
      type="button"
      disabled={disabled || isDeleting}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerLeave}
      onPointerCancel={handlePointerCancel}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={defaultTitle}
      title={defaultTitle}
      data-testid={testId}
      className={`min-h-[40px] px-4 py-2 rounded-full border relative overflow-hidden transition-all touch-none select-none active:scale-[0.98] disabled:opacity-50 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 ${
        isHolding
          ? 'border-[#B42334] bg-[#9F2433] text-white shadow-md'
          : 'border-[#F0C2C8] dark:border-[#4D232A] bg-[#FDF0F1] dark:bg-[#2B1519] hover:bg-[#F8D5D8] text-[#9F2433] dark:text-[#F2A6B0]'
      } ${className}`}
    >
      {/* Background Fill Progress Bar saat ditekan */}
      {isHolding && (
        <div
          className="absolute inset-y-0 left-0 bg-[#B42334] pointer-events-none"
          style={{ width: `${(progress * 100).toFixed(2)}%` }}
        />
      )}

      <span className="relative z-10 flex items-center gap-1.5 whitespace-nowrap">
        {isDeleting ? (
          <>
            <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
            <span>Menghapus...</span>
          </>
        ) : isHolding ? (
          <>
            <Trash2 className="w-4 h-4 animate-pulse shrink-0" />
            <span>Tahan... {remainingSeconds.toFixed(1)}s</span>
          </>
        ) : (
          <>
            <Trash2 className="w-4 h-4 shrink-0" />
            <span>
              {label} <span className="font-mono text-xs opacity-80">(Tahan 2,5s)</span>
            </span>
          </>
        )}
      </span>
    </button>
  );
}
