import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Trash2, X } from 'lucide-react';
import { HoldToDeleteButton } from './HoldToDeleteButton';
import { DELETE_HOLD_DURATION_MS } from '../../domain/handover/machineCatalog';

export interface DeleteConfirmSheetProps {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  isDeleting?: boolean;
  holdDurationMs?: number;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
  testId?: string;
}

/**
 * Pop-up konfirmasi hapus yang muncul dari bawah layar (bottom sheet).
 * Tombol konfirmasi hapus wajib ditekan & ditahan selama 2,5 detik.
 */
export function DeleteConfirmSheet({
  open,
  title,
  description,
  confirmLabel = 'Ya, Hapus',
  cancelLabel = 'Batal',
  isDeleting = false,
  holdDurationMs = DELETE_HOLD_DURATION_MS,
  onCancel,
  onConfirm,
  testId = 'delete-confirm-sheet',
}: DeleteConfirmSheetProps) {
  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (!isDeleting) {
          onCancel();
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [open, isDeleting, onCancel]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-[2px] flex items-end justify-center p-0 sm:p-4 animate-fade-in"
      onClick={(e) => {
        e.stopPropagation();
        if (!isDeleting) {
          onCancel();
        }
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-confirm-sheet-title"
        data-testid={testId}
        className="w-full sm:max-w-md bg-surface border-t sm:border border-line rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden animate-sheet-up pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle visual indicator */}
        <div className="pt-2.5 pb-1 flex justify-center" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-line-strong/80" />
        </div>

        <div className="px-5 pt-2 pb-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#FDF0F1] dark:bg-[#2B1519] border border-[#F0C2C8] dark:border-[#4D232A] text-[#9F2433] dark:text-[#F2A6B0] flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h4
                  id="delete-confirm-sheet-title"
                  className="text-base font-bold text-ink leading-snug"
                >
                  {title}
                </h4>
                <p className="mt-1 text-xs sm:text-sm text-ink-muted leading-relaxed">
                  {description}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={isDeleting}
              onClick={onCancel}
              aria-label="Tutup konfirmasi hapus"
              className="w-8 h-8 rounded-lg hover:bg-hover text-ink-muted hover:text-ink disabled:opacity-50 inline-flex items-center justify-center shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="rounded-xl border border-[#F0C2C8]/70 dark:border-[#4D232A] bg-[#FDF0F1]/70 dark:bg-[#2B1519]/70 px-3.5 py-2 text-[11px] sm:text-xs font-medium text-[#9F2433] dark:text-[#F2A6B0]">
            Tekan dan tahan tombol hapus selama {(holdDurationMs / 1000).toFixed(1).replace('.', ',')} detik untuk mengonfirmasi.
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={isDeleting}
              onClick={onCancel}
              className="min-h-[44px] px-5 py-2.5 rounded-full border border-line-strong bg-surface hover:bg-hover text-ink text-sm font-semibold shadow-xs disabled:opacity-50 active:scale-[0.97] transition-all shrink-0"
            >
              {cancelLabel}
            </button>
            <HoldToDeleteButton
              variant="button"
              label={confirmLabel}
              ariaLabel={`Konfirmasi ${title}`}
              holdDurationMs={holdDurationMs}
              isDeleting={isDeleting}
              onDelete={onConfirm}
              testId={`${testId}-confirm-btn`}
              className="min-h-[44px] flex-1"
            />
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
