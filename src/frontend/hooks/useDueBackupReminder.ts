import { useEffect, useMemo, useState } from 'react';
import type { UserProfile } from '../../shared/types/handover';
import {
  loadMonthEndActivitySignal,
  loadMonthlyBackupHistory,
} from '../../backend/services';
import {
  evaluateBackupMenuUnlock,
  getMonthShift3CutoffUtcMs,
  getPendingEndOfMonthActivityTarget,
  isBackupStatusCheckWindowActive,
  type BackupUnlockEvaluation,
  type MonthEndActivitySignal,
  type MonthlyBackupEntry,
  type MonthlyBackupReminder,
} from '../../domain/backup/monthlyBackup';
import { canAccessBackup } from '../../domain/pressTest/pressTestLogic';

export interface DueBackupState {
  allowBackup: boolean;
  backupHistory: Record<string, MonthlyBackupEntry>;
  monthEndActivity: MonthEndActivitySignal | null;
  unlockEval: BackupUnlockEvaluation;
  dueReminder: MonthlyBackupReminder | null;
}

export function useDueBackupReminder(
  currentUser: UserProfile | null,
  backupRefreshNonce = 0
): DueBackupState {
  const allowBackup = Boolean(
    currentUser &&
      currentUser.approvalStatus === 'approved' &&
      canAccessBackup(currentUser)
  );
  const userId = currentUser?.id ?? '';
  const userRole = currentUser?.role ?? 'pengawas';

  const [backupHistory, setBackupHistory] = useState<
    Record<string, MonthlyBackupEntry>
  >({});
  const [monthEndActivity, setMonthEndActivity] =
    useState<MonthEndActivitySignal | null>(null);
  const [clockTick, setClockTick] = useState(() => Date.now());

  useEffect(() => {
    let active = true;

    if (
      !allowBackup ||
      !userId ||
      (userRole !== 'admin' && !isBackupStatusCheckWindowActive())
    ) {
      setBackupHistory({});
      setMonthEndActivity(null);
      return () => {
        active = false;
      };
    }

    void loadMonthlyBackupHistory(userId, false).then((res) => {
      if (!active || res.error) return;
      setBackupHistory(res.entries);

      const targetYm = getPendingEndOfMonthActivityTarget({
        backedUpMonths: new Set(Object.keys(res.entries)),
      });
      if (targetYm) {
        void loadMonthEndActivitySignal(targetYm, backupRefreshNonce > 0).then(
          (actRes) => {
            if (!active) return;
            setMonthEndActivity(actRes.signal);
          }
        );
      } else {
        setMonthEndActivity(null);
      }
    });

    return () => {
      active = false;
    };
  }, [allowBackup, userId, userRole, backupRefreshNonce]);

  useEffect(() => {
    if (!allowBackup || userRole === 'admin' || !monthEndActivity) {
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
  }, [allowBackup, userRole, monthEndActivity]);

  const unlockEval = useMemo(
    () =>
      evaluateBackupMenuUnlock({
        isAdmin: userRole === 'admin',
        backedUpMonths: new Set(Object.keys(backupHistory)),
        now: new Date(clockTick),
        activitySignal: monthEndActivity,
      }),
    [userRole, backupHistory, clockTick, monthEndActivity]
  );

  const dueReminder = allowBackup ? unlockEval.reminder : null;

  return {
    allowBackup,
    backupHistory,
    monthEndActivity,
    unlockEval,
    dueReminder,
  };
}
