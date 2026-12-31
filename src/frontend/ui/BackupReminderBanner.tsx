import { BellRing } from 'lucide-react';
import type { MonthlyBackupReminder } from '../../domain/backup/monthlyBackup';

interface BackupReminderBannerProps {
  reminder: MonthlyBackupReminder;
  onOpenBackup: (targetMonth: string) => void;
  variant?: 'floating' | 'inline';
  testId?: string;
}

export function BackupReminderBanner({
  reminder,
  onOpenBackup,
  variant = 'inline',
  testId = 'backup-top-popup',
}: BackupReminderBannerProps) {
  if (variant === 'floating') {
    return (
      <div
        role="alert"
        aria-live="assertive"
        data-testid={testId}
        className="fixed top-3 inset-x-4 z-40 max-w-lg md:max-w-3xl lg:max-w-4xl mx-auto rounded-2xl border border-[#E7C98F] dark:border-[#4A3B1E] bg-[#FDF6E7]/95 dark:bg-[#261E11]/95 backdrop-blur-md shadow-lg shadow-[#0D1213]/10 dark:shadow-black/50 px-3.5 py-2.5 sm:px-4 sm:py-3 flex items-center justify-between gap-3 animate-modal-up"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#F8E7C4] dark:bg-[#3A2D15] text-[#8A5311] dark:text-[#F0C67F] flex items-center justify-center shrink-0">
            <BellRing className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold text-[#8A5311] dark:text-[#F0C67F] truncate">
              Waktunya Backup Data ({reminder.label})
            </p>
            <p className="text-[11px] sm:text-xs text-[#8A5311]/90 dark:text-[#F0C67F]/85 truncate">
              Segera lakukan backup untuk menghilangkan pengingat ini.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onOpenBackup(reminder.yearMonth)}
          data-testid="backup-top-popup-action"
          className="min-h-[36px] px-3 sm:px-3.5 rounded-xl bg-[#8A5311] hover:bg-[#72440D] dark:bg-[#D99B38] dark:hover:bg-[#E5AA4B] text-white dark:text-[#1A140B] text-xs font-semibold shrink-0 transition-colors active:scale-[0.97]"
        >
          Backup Sekarang
        </button>
      </div>
    );
  }

  return (
    <div
      role="alert"
      aria-live="assertive"
      data-testid={testId}
      className="w-full border-b border-[#E7C98F] dark:border-[#4A3B1E] bg-[#FDF6E7] dark:bg-[#261E11] px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 animate-toast-enter"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-xl bg-[#F8E7C4] dark:bg-[#3A2D15] text-[#8A5311] dark:text-[#F0C67F] flex items-center justify-center shrink-0">
          <BellRing className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <p className="text-xs sm:text-sm font-bold text-[#8A5311] dark:text-[#F0C67F] truncate">
            Waktunya Backup Data ({reminder.label})
          </p>
          <p className="text-[11px] sm:text-xs text-[#8A5311]/90 dark:text-[#F0C67F]/85 truncate">
            Segera lakukan backup untuk menghilangkan pengingat ini.
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={() => onOpenBackup(reminder.yearMonth)}
        data-testid={`${testId}-action`}
        className="min-h-[36px] px-3 sm:px-3.5 rounded-xl bg-[#8A5311] hover:bg-[#72440D] dark:bg-[#D99B38] dark:hover:bg-[#E5AA4B] text-white dark:text-[#1A140B] text-xs font-semibold shrink-0 transition-colors active:scale-[0.97]"
      >
        Backup Sekarang
      </button>
    </div>
  );
}
