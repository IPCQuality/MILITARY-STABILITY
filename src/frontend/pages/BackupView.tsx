import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  DatabaseZap,
  Download,
  ExternalLink,
  HardDriveUpload,
  Loader2,
  Lock,
  Trash2,
} from 'lucide-react';
import type { UserProfile } from '../../shared/types/handover';
import {
  buildPressTestPhotoTargets,
} from '../../backend/services/backupService';
import {
  connectAdminGoogleDriveFirebase,
  deleteMonthlyPressTestPhotosAfterBackup,
  executeMonthlyDriveBackup,
  executeMonthlyOfflineBackup,
  getDriveConnectedEmail,
  hasDriveConnection,
  loadMonthlyBackupHistory,
  loadMonthlyBackupPreview,
  loadMonthlyPressTestPhotoTargets,
  markEmptyMonthBackupComplete,
  type MonthlyBackupPreview,
  type MonthlyBackupProgress,
  type PressTestPhotoTarget,
} from '../../backend/services';
import {
  buildMonthlyBackupFilenames,
  evaluateBackupMenuUnlock,
  formatMonthShift3ReadyLabel,
  getJakartaCalendarParts,
  getMonthDateRange,
  getRecentMonthOptions,
  isBackupMonthUnlockedForUser,
  isMonthOperationalComplete,
  shiftYearMonth,
  type MonthlyBackupEntry,
} from '../../domain/backup/monthlyBackup';
import { canAccessBackup } from '../../domain/pressTest/pressTestLogic';
import { formatDateTimeId } from '../../domain/handover/handoverLogic';

interface BackupViewProps {
  currentUser: UserProfile;
  initialMonth?: string | null;
  refreshNonce?: number;
  onHistoryChanged?: () => void;
}

interface PendingDeletePhotoPrompt {
  yearMonth: string;
  monthLabel: string;
  methodLabel: string;
  downloadedFilename?: string;
  folderUrl?: string;
  photoCount: number;
  photoTargets: PressTestPhotoTarget[];
  isFollowUp?: boolean;
}

export function BackupView({
  currentUser,
  initialMonth = null,
  refreshNonce = 0,
  onHistoryChanged,
}: BackupViewProps) {
  const isAdmin = currentUser.role === 'admin';
  const canDeletePressTest =
    currentUser.role === 'admin' || currentUser.role === 'supervisor';
  const canBackup = canAccessBackup(currentUser);

  const monthOptions = useMemo(() => getRecentMonthOptions(new Date(), 12), []);

  const [history, setHistory] = useState<Record<string, MonthlyBackupEntry>>({});
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [selectedMonth, setSelectedMonth] = useState<string>(
    () => initialMonth ?? monthOptions[0]?.yearMonth ?? '2026-12'
  );
  const [hasAppliedInitialMonth, setHasAppliedInitialMonth] = useState(
    Boolean(initialMonth)
  );

  // Cache pratinjau per bulan agar tidak membaca ulang koleksi Firestore saat ganti bulan
  const [previewsByMonth, setPreviewsByMonth] = useState<
    Record<string, MonthlyBackupPreview>
  >({});
  const [loadingPreview, setLoadingPreview] = useState(false);

  const [driveConnected, setDriveConnected] = useState(() => hasDriveConnection());
  const [driveEmail, setDriveEmail] = useState<string | null>(() =>
    getDriveConnectedEmail()
  );
  const [connectingDrive, setConnectingDrive] = useState(false);

  const [runningBackup, setRunningBackup] = useState(false);
  const [progress, setProgress] = useState<MonthlyBackupProgress | null>(null);
  const [statusMsg, setStatusMsg] = useState<{
    ok: boolean;
    text: string;
    folderUrl?: string;
  } | null>(null);

  const [deletePrompt, setDeletePrompt] =
    useState<PendingDeletePhotoPrompt | null>(null);
  const [deletingPhotos, setDeletingPhotos] = useState(false);
  const [loadingPhotoTargetsMonth, setLoadingPhotoTargetsMonth] = useState<
    string | null
  >(null);
  const [earlyBackupConfirm, setEarlyBackupConfirm] = useState<
    'offline' | 'gdrive' | null
  >(null);

  useEffect(() => {
    if (initialMonth) {
      setSelectedMonth(initialMonth);
      setHasAppliedInitialMonth(true);
    }
  }, [initialMonth]);

  // Hanya baca log status backup (cache-first 6 jam, tidak auto-scan koleksi laporan bulanan)
  useEffect(() => {
    if (!canBackup) {
      setLoadingHistory(false);
      return;
    }
    let active = true;
    setLoadingHistory(true);
    if (refreshNonce > 0) {
      setPreviewsByMonth({});
    }
    void loadMonthlyBackupHistory(refreshNonce > 0).then((res) => {
      if (!active) return;
      setLoadingHistory(false);
      if (!res.error) {
        setHistory(res.entries);
        if (!hasAppliedInitialMonth) {
          const evalResult = evaluateBackupMenuUnlock({
            isAdmin,
            backedUpMonths: new Set(Object.keys(res.entries)),
          });
          if (evalResult.reminder) {
            setSelectedMonth(evalResult.reminder.yearMonth);
          } else {
            const { yearMonth: nowYm } = getJakartaCalendarParts();
            const prevYm = shiftYearMonth(nowYm, -1);
            if (!isMonthOperationalComplete(prevYm) && !res.entries[prevYm]) {
              setSelectedMonth(prevYm);
            }
          }
          setHasAppliedInitialMonth(true);
        }
      }
    });
    return () => {
      active = false;
    };
  }, [refreshNonce, isAdmin, canBackup, hasAppliedInitialMonth]);

  const backedUpSet = useMemo(
    () => new Set(Object.keys(history)),
    [history]
  );

  const isMonthUnlocked = useMemo(
    () =>
      isBackupMonthUnlockedForUser({
        targetYearMonth: selectedMonth,
        isAdmin,
        backedUpMonths: backedUpSet,
      }),
    [selectedMonth, isAdmin, backedUpSet]
  );

  const selectedReadyLabel = useMemo(
    () => formatMonthShift3ReadyLabel(selectedMonth),
    [selectedMonth]
  );
  const isSelectedMonthComplete = useMemo(
    () => isMonthOperationalComplete(selectedMonth),
    [selectedMonth]
  );

  const selectedRange = useMemo(
    () => getMonthDateRange(selectedMonth),
    [selectedMonth]
  );
  const targetFilenames = useMemo(
    () => buildMonthlyBackupFilenames(selectedMonth),
    [selectedMonth]
  );

  const currentPreview = previewsByMonth[selectedMonth] ?? null;
  const selectedMonthEntry = history[selectedMonth] ?? null;

  const sortedHistoryEntries = useMemo(
    () =>
      Object.values(history).sort((a, b) =>
        b.yearMonth.localeCompare(a.yearMonth)
      ),
    [history]
  );

  const isEmptyDueMonth = Boolean(
    currentPreview &&
      currentPreview.msReports.length === 0 &&
      currentPreview.pressTestRecords.length === 0 &&
      isMonthUnlocked &&
      !selectedMonthEntry
  );

  const hasCheckedNoData = Boolean(
    currentPreview &&
      currentPreview.msReports.length === 0 &&
      currentPreview.pressTestRecords.length === 0
  );

  async function handleCheckMonthCount() {
    if (!canBackup || loadingPreview || runningBackup) return;
    setStatusMsg(null);
    setLoadingPreview(true);
    try {
      const res = await loadMonthlyBackupPreview(selectedMonth, currentUser);
      if (res.error) {
        setStatusMsg({ ok: false, text: res.error });
        return;
      }
      if (res.preview) {
        setPreviewsByMonth((prev) => ({
          ...prev,
          [selectedMonth]: res.preview!,
        }));
      }
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleConnectDrive() {
    setStatusMsg(null);
    setConnectingDrive(true);
    try {
      const res = await connectAdminGoogleDriveFirebase(currentUser.email);
      setDriveConnected(hasDriveConnection());
      setDriveEmail(getDriveConnectedEmail());
      if (!res.ok) {
        setStatusMsg({
          ok: false,
          text: res.error || 'Gagal menghubungkan akun Google Drive.',
        });
        return;
      }
      setStatusMsg({
        ok: true,
        text: `Google Drive terhubung ke akun ${res.email || currentUser.email}.`,
      });
    } finally {
      setConnectingDrive(false);
    }
  }

  function recordEmptyPreviewForSelectedMonth() {
    setPreviewsByMonth((prev) => ({
      ...prev,
      [selectedMonth]: {
        yearMonth: selectedRange.yearMonth,
        label: selectedRange.label,
        startDate: selectedRange.startDate,
        endDate: selectedRange.endDate,
        msReports: [],
        pressTestRecords: [],
        photoCount: 0,
        canAccessMs: true,
        canAccessPt: true,
      },
    }));
  }

  function requestOfflineDownloadBackup() {
    if (!isMonthUnlocked || !canBackup || runningBackup) return;
    if (isAdmin && !isSelectedMonthComplete) {
      setEarlyBackupConfirm('offline');
      return;
    }
    void handleOfflineDownloadBackup();
  }

  function requestDriveUploadBackup() {
    if (!isAdmin || runningBackup) return;
    if (!hasDriveConnection()) {
      setStatusMsg({
        ok: false,
        text: 'Hubungkan akun Google Drive Admin terlebih dahulu.',
      });
      return;
    }
    if (!isSelectedMonthComplete) {
      setEarlyBackupConfirm('gdrive');
      return;
    }
    void handleDriveUploadBackup();
  }

  async function handleOfflineDownloadBackup() {
    if (!isMonthUnlocked || !canBackup) return;
    setStatusMsg(null);
    setRunningBackup(true);
    setProgress({
      phase: 'preparing',
      message: `Menyiapkan unduhan offline ${selectedRange.label}...`,
      completedUnits: 0,
      totalUnits: 3,
    });

    try {
      const res = await executeMonthlyOfflineBackup({
        yearMonth: selectedMonth,
        actorUser: currentUser,
        existingHistory: history,
        preview: currentPreview ?? undefined,
        onProgress: setProgress,
      });

      if (!res.ok || !res.entry) {
        if (res.emptyMonth) {
          recordEmptyPreviewForSelectedMonth();
        }
        setStatusMsg({
          ok: false,
          text: res.error || 'Gagal membuat backup offline.',
        });
        return;
      }

      const nextHistory = {
        ...history,
        [res.entry.yearMonth]: res.entry,
      };
      setHistory(nextHistory);
      onHistoryChanged?.();

      const actualPhotos = res.photoCount ?? res.entry.photoCount;
      setStatusMsg({
        ok: true,
        text: `File ${res.downloadedFilename || targetFilenames.offlineZipFilename} berhasil diunduh (${res.entry.msReportCount} M&S, ${res.entry.pressTestRecordCount} Press-Test, ${actualPhotos} foto).`,
      });

      if (res.photoTargets && res.photoTargets.length > 0 && actualPhotos > 0) {
        setDeletePrompt({
          yearMonth: res.entry.yearMonth,
          monthLabel: selectedRange.label,
          methodLabel: 'Download Offline (PC)',
          downloadedFilename: res.downloadedFilename,
          photoCount: actualPhotos,
          photoTargets: res.photoTargets,
        });
      }
    } finally {
      setRunningBackup(false);
    }
  }

  async function handleDriveUploadBackup() {
    if (!isAdmin) return;
    if (!hasDriveConnection()) {
      setStatusMsg({
        ok: false,
        text: 'Hubungkan akun Google Drive Admin terlebih dahulu.',
      });
      return;
    }

    setStatusMsg(null);
    setRunningBackup(true);
    setProgress({
      phase: 'preparing',
      message: `Menyiapkan backup Google Drive ${selectedRange.label}...`,
      completedUnits: 0,
      totalUnits: 1,
    });

    try {
      const res = await executeMonthlyDriveBackup({
        yearMonth: selectedMonth,
        adminUser: currentUser,
        existingHistory: history,
        preview: currentPreview ?? undefined,
        onProgress: setProgress,
      });

      setDriveConnected(hasDriveConnection());
      setDriveEmail(getDriveConnectedEmail());

      if (!res.ok || !res.entry) {
        if (res.emptyMonth) {
          recordEmptyPreviewForSelectedMonth();
        }
        setStatusMsg({
          ok: false,
          text: res.error || 'Backup ke Google Drive gagal.',
        });
        return;
      }

      const nextHistory = {
        ...history,
        [res.entry.yearMonth]: res.entry,
      };
      setHistory(nextHistory);
      onHistoryChanged?.();

      const actualPhotos = res.photoCount ?? res.entry.photoCount;
      setStatusMsg({
        ok: true,
        text: `Backup ${selectedRange.label} berhasil diunggah ke Google Drive (${res.entry.msReportCount} M&S, ${res.entry.pressTestRecordCount} Press-Test, ${actualPhotos} foto).`,
        folderUrl: res.entry.folderUrl,
      });

      if (res.photoTargets && res.photoTargets.length > 0 && actualPhotos > 0) {
        setDeletePrompt({
          yearMonth: res.entry.yearMonth,
          monthLabel: selectedRange.label,
          methodLabel: 'Google Drive',
          folderUrl: res.entry.folderUrl,
          photoCount: actualPhotos,
          photoTargets: res.photoTargets,
        });
      }
    } finally {
      setRunningBackup(false);
    }
  }

  async function handleConfirmMarkEmptyComplete() {
    if (!isMonthUnlocked || !canBackup) return;
    setStatusMsg(null);
    setRunningBackup(true);
    try {
      const res = await markEmptyMonthBackupComplete({
        yearMonth: selectedMonth,
        actorUser: currentUser,
        existingHistory: history,
      });
      if (!res.ok || !res.entry) {
        setStatusMsg({
          ok: false,
          text: res.error || 'Gagal menandai bulan kosong selesai.',
        });
        return;
      }
      setHistory((prev) => ({
        ...prev,
        [res.entry!.yearMonth]: res.entry!,
      }));
      onHistoryChanged?.();
      setStatusMsg({
        ok: true,
        text: `Status bulan ${selectedRange.label} dicatat selesai (tidak ada data untuk diarsipkan).`,
      });
    } finally {
      setRunningBackup(false);
    }
  }

  async function handleOpenFollowUpDeletePhotos(entry: MonthlyBackupEntry) {
    if (!canDeletePressTest || deletingPhotos || loadingPhotoTargetsMonth) return;
    setStatusMsg(null);
    const label = getMonthDateRange(entry.yearMonth).label;
    const cachedPreview = previewsByMonth[entry.yearMonth];

    if (cachedPreview) {
      const targets = buildPressTestPhotoTargets(cachedPreview.pressTestRecords);
      const totalPhotos = targets.reduce((sum, t) => sum + t.photoCount, 0);
      if (totalPhotos === 0) {
        setStatusMsg({
          ok: true,
          text: `Tidak ada foto Press-Test yang tersisa di Firebase untuk bulan ${label}.`,
        });
        return;
      }
      setDeletePrompt({
        yearMonth: entry.yearMonth,
        monthLabel: label,
        methodLabel:
          entry.backupMethod === 'offline' ? 'Download Offline (PC)' : 'Google Drive',
        folderUrl: entry.folderUrl,
        photoCount: totalPhotos,
        photoTargets: targets,
        isFollowUp: true,
      });
      return;
    }

    setLoadingPhotoTargetsMonth(entry.yearMonth);
    try {
      const res = await loadMonthlyPressTestPhotoTargets(entry.yearMonth);
      if (res.error) {
        setStatusMsg({ ok: false, text: res.error });
        return;
      }
      if (res.totalPhotos === 0 || res.targets.length === 0) {
        setStatusMsg({
          ok: true,
          text: `Tidak ada foto Press-Test yang tersisa di Firebase untuk bulan ${label}.`,
        });
        return;
      }
      setDeletePrompt({
        yearMonth: entry.yearMonth,
        monthLabel: label,
        methodLabel:
          entry.backupMethod === 'offline' ? 'Download Offline (PC)' : 'Google Drive',
        folderUrl: entry.folderUrl,
        photoCount: res.totalPhotos,
        photoTargets: res.targets,
        isFollowUp: true,
      });
    } finally {
      setLoadingPhotoTargetsMonth(null);
    }
  }

  async function handleConfirmDeletePhotos() {
    if (!deletePrompt || deletingPhotos) return;
    setDeletingPhotos(true);
    try {
      const res = await deleteMonthlyPressTestPhotosAfterBackup({
        yearMonth: deletePrompt.yearMonth,
        photoTargets: deletePrompt.photoTargets,
        actorUser: currentUser,
        existingHistory: history,
      });
      if (!res.ok) {
        setStatusMsg({
          ok: false,
          text:
            res.error ||
            'Gagal menghapus foto Press-Test bulan tersebut di Firebase.',
        });
        setDeletePrompt(null);
        return;
      }
      if (res.entry) {
        setHistory((prev) => ({
          ...prev,
          [res.entry!.yearMonth]: res.entry!,
        }));
      }
      // Pertahankan seluruh dokumen Press-Test di preview, hanya kosongkan lampiran foto
      setPreviewsByMonth((prev) => {
        const existing = prev[deletePrompt.yearMonth];
        if (!existing) return prev;
        return {
          ...prev,
          [deletePrompt.yearMonth]: {
            ...existing,
            pressTestRecords: existing.pressTestRecords.map((rec) => ({
              ...rec,
              leaks: rec.leaks.map((item) => ({
                leakType: item.leakType,
                lineNozzle: item.lineNozzle,
              })),
            })),
            photoCount: 0,
          },
        };
      });
      onHistoryChanged?.();
      setStatusMsg({
        ok: true,
        text: `${res.deletedPhotoCount} foto Press-Test bulan ${deletePrompt.monthLabel} telah dihapus dari Firebase. Seluruh data laporan tetap aman.`,
        folderUrl: deletePrompt.folderUrl,
      });
      setDeletePrompt(null);
    } finally {
      setDeletingPhotos(false);
    }
  }

  function handleKeepPhotos() {
    if (!deletePrompt) return;
    setStatusMsg((prev) => ({
      ok: true,
      text: `${prev?.text ? `${prev.text} ` : ''}Foto Press-Test bulan ${deletePrompt.monthLabel} dibiarkan tersimpan di Firebase. Anda dapat menghapusnya nanti dari Riwayat Backup.`,
      folderUrl: deletePrompt.folderUrl ?? prev?.folderUrl,
    }));
    setDeletePrompt(null);
  }

  const progressPct =
    progress && progress.totalUnits > 0
      ? Math.min(
          100,
          Math.round((progress.completedUnits / progress.totalUnits) * 100)
        )
      : 0;

  const actionsDisabled =
    runningBackup ||
    loadingPreview ||
    connectingDrive ||
    !canBackup ||
    !isMonthUnlocked ||
    hasCheckedNoData;

  return (
    <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 py-5 sm:py-6 space-y-5">
      {/* Main Backup Card */}
      <section className="rounded-2xl border border-line bg-surface p-4 sm:p-6 space-y-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="backup-month-select"
              className="text-xs font-semibold text-ink"
            >
              Bulan Backup
            </label>
            <span className="text-xs text-ink-muted">
              {selectedMonthEntry ? (
                <span className="font-semibold text-[#115E46] dark:text-[#8CD9BC]">
                  Sudah di-backup ·{' '}
                  {selectedMonthEntry.backupMethod === 'offline'
                    ? 'Offline PC'
                    : 'Google Drive'}
                </span>
              ) : !isMonthUnlocked && !isAdmin ? (
                `Terkunci s/d ${selectedReadyLabel}`
              ) : !isSelectedMonthComplete ? (
                `Shift 3 tutup ${selectedReadyLabel}`
              ) : (
                'Siap di-backup'
              )}
            </span>
          </div>

          <select
            id="backup-month-select"
            value={selectedMonth}
            disabled={runningBackup || loadingPreview}
            onChange={(e) => {
              setSelectedMonth(e.target.value);
              setStatusMsg(null);
            }}
            className="w-full h-[42px] px-3 text-sm font-medium border border-line-strong rounded-xl bg-input text-ink focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
          >
            {monthOptions.map((opt) => {
              const alreadyDone = Boolean(history[opt.yearMonth]);
              const optUnlocked = isBackupMonthUnlockedForUser({
                targetYearMonth: opt.yearMonth,
                isAdmin,
                backedUpMonths: backedUpSet,
              });
              return (
                <option key={opt.yearMonth} value={opt.yearMonth}>
                  {opt.label}
                  {alreadyDone ? ' — Selesai' : !optUnlocked ? ' (Terkunci)' : ''}
                </option>
              );
            })}
          </select>
        </div>

        {/* On-demand preview summary (hanya tampil setelah Cek Jumlah Data / selesai cek) */}
        {currentPreview && (
          <div className="grid grid-cols-3 divide-x divide-line rounded-xl border border-line bg-subtle/50 text-center">
            <div className="py-2.5 px-2">
              <p className="text-base font-bold text-ink tabular-nums">
                {currentPreview.msReports.length}
              </p>
              <p className="text-[11px] text-ink-muted">Military &amp; Stability</p>
            </div>
            <div className="py-2.5 px-2">
              <p className="text-base font-bold text-ink tabular-nums">
                {currentPreview.pressTestRecords.length}
              </p>
              <p className="text-[11px] text-ink-muted">Press-Test</p>
            </div>
            <div className="py-2.5 px-2">
              <p className="text-base font-bold text-ink tabular-nums">
                {currentPreview.photoCount}
              </p>
              <p className="text-[11px] text-ink-muted">Foto Bocor</p>
            </div>
          </div>
        )}

        {/* Locked notice for non-admin before schedule */}
        {!isAdmin && !isMonthUnlocked && canBackup && (
          <div
            role="status"
            data-testid="backup-locked-notice"
            className="rounded-xl border border-line bg-subtle px-3.5 py-2.5 flex items-center gap-2 text-xs text-ink-muted"
          >
            <Lock className="w-4 h-4 text-ink-subtle shrink-0" />
            <span>
              Terkunci hingga Shift 3 tgl {selectedRange.daysInMonth} selesai ({selectedReadyLabel})
            </span>
          </div>
        )}

        {isAdmin && !isSelectedMonthComplete && !selectedMonthEntry && canBackup && (
          <div
            role="status"
            data-testid="backup-shift3-incomplete-notice"
            className="rounded-xl border border-[#EED29F] dark:border-[#4A3A20] bg-[#FDF5E6] dark:bg-[#271F12] px-3.5 py-2.5 text-xs text-[#8A5311] dark:text-[#F0C67F]"
          >
            Shift 3 akhir bulan {selectedRange.label} belum selesai ({selectedReadyLabel}).
          </div>
        )}

        {!canBackup && (
          <div
            role="status"
            className="rounded-xl border border-line bg-subtle px-3.5 py-3 text-xs text-ink-muted"
          >
            Akun ini belum diizinkan mengakses menu Backup Data.
          </div>
        )}

        {/* Live Progress */}
        {runningBackup && progress && (
          <div
            role="status"
            className="rounded-xl border border-accent-border bg-accent-soft/60 p-3.5 space-y-2"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-accent-text">
              <span className="inline-flex items-center gap-2 min-w-0 truncate">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span className="truncate">{progress.message}</span>
              </span>
              <span className="tabular-nums shrink-0">{progressPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-surface overflow-hidden border border-line">
              <div
                className="h-full bg-accent transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Feedback banner */}
        {statusMsg && (
          <div
            role={statusMsg.ok ? 'status' : 'alert'}
            className={`px-3.5 py-3 rounded-xl border text-xs sm:text-sm space-y-2 ${
              statusMsg.ok
                ? 'bg-[#E9F6F0] border-[#B6DFCD] text-[#115E46] dark:bg-[#122921] dark:border-[#224A3B] dark:text-[#8CD9BC]'
                : 'bg-[#FDF0F1] border-[#F0C2C8] text-[#9F2433] dark:bg-[#2B1519] dark:border-[#4D232A] dark:text-[#F2A6B0]'
            }`}
          >
            <p className="leading-relaxed">{statusMsg.text}</p>
            {statusMsg.folderUrl && (
              <a
                href={statusMsg.folderUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold underline underline-offset-2"
              >
                <span>Buka Folder Google Drive</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        )}

        {/* Action buttons: balanced left-right grid layout */}
        <div className="space-y-2.5 pt-1">
          {isAdmin ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={!canBackup || loadingPreview || runningBackup}
                  onClick={() => void handleCheckMonthCount()}
                  data-testid="backup-check-preview-btn"
                  className="min-h-[42px] px-4 rounded-xl border border-line-strong bg-subtle hover:bg-hover disabled:opacity-50 text-xs sm:text-sm font-semibold text-ink inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  {loadingPreview ? (
                    <Loader2 className="w-4 h-4 animate-spin text-accent-text shrink-0" />
                  ) : (
                    <DatabaseZap className="w-4 h-4 text-accent-text shrink-0" />
                  )}
                  <span>
                    {loadingPreview
                      ? 'Memeriksa...'
                      : currentPreview
                        ? 'Perbarui Hitungan'
                        : 'Cek Jumlah Data'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={connectingDrive || runningBackup}
                  onClick={() => void handleConnectDrive()}
                  data-testid="backup-connect-drive-btn"
                  className={`min-h-[42px] px-4 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-50 truncate ${
                    driveConnected
                      ? 'border-[#B6DFCD] bg-[#E9F6F0] text-[#115E46] dark:border-[#224A3B] dark:bg-[#122921] dark:text-[#8CD9BC]'
                      : 'border-line-strong bg-subtle hover:bg-hover text-ink'
                  }`}
                >
                  <span className="truncate">
                    {connectingDrive
                      ? 'Menghubungkan...'
                      : driveConnected
                        ? `Drive: ${driveEmail || 'Terhubung'}`
                        : 'Hubungkan Google Drive'}
                  </span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={actionsDisabled}
                  onClick={requestOfflineDownloadBackup}
                  data-testid="backup-offline-download-btn"
                  className="min-h-[44px] px-4 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold shadow-sm shadow-accent/20 active:scale-[0.99] inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Download Offline (ZIP)</span>
                </button>

                <button
                  type="button"
                  disabled={actionsDisabled}
                  onClick={requestDriveUploadBackup}
                  data-testid="backup-gdrive-upload-btn"
                  className="min-h-[44px] px-4 rounded-xl border border-line-strong bg-surface hover:bg-hover disabled:opacity-45 disabled:cursor-not-allowed text-ink text-xs sm:text-sm font-semibold active:scale-[0.99] inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap"
                >
                  <HardDriveUpload className="w-4 h-4 text-accent-text shrink-0" />
                  <span>Upload ke Google Drive</span>
                </button>
              </div>

              {isEmptyDueMonth && canBackup && (
                <button
                  type="button"
                  disabled={runningBackup}
                  onClick={() => void handleConfirmMarkEmptyComplete()}
                  data-testid="backup-mark-empty-btn"
                  className="w-full min-h-[42px] px-4 rounded-xl border border-line-strong bg-subtle hover:bg-hover text-xs sm:text-sm font-semibold text-ink transition-colors"
                >
                  Tandai Bulan Ini Kosong (Selesai)
                </button>
              )}
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={!canBackup || !isMonthUnlocked || loadingPreview || runningBackup}
                  onClick={() => void handleCheckMonthCount()}
                  data-testid="backup-check-preview-btn"
                  className="min-h-[44px] px-4 rounded-xl border border-line-strong bg-subtle hover:bg-hover disabled:opacity-50 text-xs sm:text-sm font-semibold text-ink inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  {loadingPreview ? (
                    <Loader2 className="w-4 h-4 animate-spin text-accent-text shrink-0" />
                  ) : (
                    <DatabaseZap className="w-4 h-4 text-accent-text shrink-0" />
                  )}
                  <span>
                    {loadingPreview
                      ? 'Memeriksa...'
                      : currentPreview
                        ? 'Perbarui Hitungan'
                        : 'Cek Jumlah Data'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={actionsDisabled}
                  onClick={requestOfflineDownloadBackup}
                  data-testid="backup-offline-download-btn"
                  className="min-h-[44px] px-4 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold shadow-sm shadow-accent/20 active:scale-[0.99] inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Download Offline (ZIP)</span>
                </button>
              </div>

              {isEmptyDueMonth && canBackup && (
                <button
                  type="button"
                  disabled={runningBackup}
                  onClick={() => void handleConfirmMarkEmptyComplete()}
                  data-testid="backup-mark-empty-btn"
                  className="w-full min-h-[42px] px-4 rounded-xl border border-line-strong bg-subtle hover:bg-hover text-xs sm:text-sm font-semibold text-ink transition-colors"
                >
                  Tandai Bulan Ini Kosong (Selesai)
                </button>
              )}
            </>
          )}
        </div>
      </section>

      {/* Compact History Surface */}
      <section className="rounded-2xl border border-line bg-surface overflow-hidden">
        <div className="px-4 sm:px-5 py-3 border-b border-line flex items-center justify-between gap-2">
          <h2 className="text-xs sm:text-sm font-bold text-ink">
            Riwayat Backup Data
          </h2>
          {loadingHistory && (
            <span className="text-xs text-ink-muted">Memuat...</span>
          )}
        </div>
        {sortedHistoryEntries.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-ink-muted">
            Belum ada riwayat backup tercatat.
          </p>
        ) : (
          <div className="divide-y divide-line">
            {sortedHistoryEntries.map((entry) => {
              const label = getMonthDateRange(entry.yearMonth).label;
              const methodText =
                entry.backupMethod === 'offline' ? 'Offline PC' : 'Google Drive';
              const deletedPhotos = entry.deletedPhotoCount ?? 0;
              const legacyDeletedDocs = entry.deletedPressTestCount ?? 0;
              const hasUndeletedPhotos =
                entry.photoCount > 0 &&
                deletedPhotos < entry.photoCount &&
                legacyDeletedDocs === 0;
              const isLoadingTargets =
                loadingPhotoTargetsMonth === entry.yearMonth;

              let photoStatusText = 'Tanpa foto Press-Test';
              let photoStatusClass = 'text-ink-subtle';
              if (legacyDeletedDocs > 0 && deletedPhotos === 0) {
                photoStatusText = `Data Press-Test lama sudah dihapus (${legacyDeletedDocs})`;
                photoStatusClass = 'text-[#115E46] dark:text-[#8CD9BC]';
              } else if (entry.photoCount > 0 && deletedPhotos >= entry.photoCount) {
                photoStatusText = `Foto sudah dihapus (${deletedPhotos}/${entry.photoCount})`;
                photoStatusClass = 'text-[#115E46] dark:text-[#8CD9BC]';
              } else if (entry.photoCount > 0 && deletedPhotos > 0) {
                photoStatusText = `Foto dihapus sebagian (${deletedPhotos}/${entry.photoCount})`;
                photoStatusClass = 'text-[#8A5311] dark:text-[#F0C67F]';
              } else if (entry.photoCount > 0) {
                photoStatusText = `Foto masih tersimpan di Firebase (${entry.photoCount})`;
                photoStatusClass = 'text-[#8A5311] dark:text-[#F0C67F]';
              }

              return (
                <div
                  key={entry.yearMonth}
                  className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs sm:text-sm font-semibold text-ink flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-[#115E46] dark:text-[#8CD9BC] shrink-0" />
                      <span>{label}</span>
                      <span aria-hidden="true" className="text-ink-subtle">
                        ·
                      </span>
                      <span className="text-xs font-medium text-ink-muted">
                        {methodText}
                      </span>
                    </p>
                    <p className="text-xs text-ink-muted tabular-nums">
                      {entry.msReportCount} M&amp;S · {entry.pressTestRecordCount}{' '}
                      Press-Test ({entry.photoCount} foto)
                    </p>
                    <p className={`text-xs font-semibold tabular-nums ${photoStatusClass}`}>
                      {photoStatusText}
                    </p>
                    <p className="text-[11px] text-ink-subtle truncate">
                      {formatDateTimeId(entry.backedUpAt)} ·{' '}
                      {entry.backedUpByName || entry.backedUpByEmail}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-center">
                    {canDeletePressTest && hasUndeletedPhotos && (
                      <button
                        type="button"
                        disabled={deletingPhotos || Boolean(loadingPhotoTargetsMonth)}
                        onClick={() => void handleOpenFollowUpDeletePhotos(entry)}
                        data-testid={`history-delete-photos-${entry.yearMonth}`}
                        className="min-h-[34px] px-3 rounded-lg border border-[#F0C2C8] dark:border-[#4D232A] bg-[#FDF0F1] dark:bg-[#2B1519] hover:bg-[#FAE2E5] dark:hover:bg-[#3A1B21] disabled:opacity-50 text-xs font-semibold text-[#9F2433] dark:text-[#F2A6B0] inline-flex items-center justify-center gap-1.5"
                      >
                        {isLoadingTargets ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>Hapus Foto</span>
                      </button>
                    )}
                    {entry.folderUrl && (
                      <a
                        href={entry.folderUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[34px] px-3 rounded-lg border border-line-strong bg-subtle hover:bg-hover text-xs font-semibold text-ink inline-flex items-center justify-center gap-1.5"
                      >
                        <span>Buka Drive</span>
                        <ExternalLink className="w-3.5 h-3.5 text-accent-text" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Early Backup Confirmation Modal (Admin before Shift 3 completes) */}
      {earlyBackupConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="early-backup-confirm-title"
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-xl space-y-4 animate-modal-up">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#FDF5E6] dark:bg-[#271F12] border border-[#EED29F] dark:border-[#4A3A20] text-[#8A5311] dark:text-[#F0C67F] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <h3
                  id="early-backup-confirm-title"
                  className="font-display text-base font-bold text-ink"
                >
                  Shift 3 Akhir Bulan Belum Selesai
                </h3>
                <p className="text-xs text-ink-muted leading-relaxed">
                  Bulan {selectedRange.label} baru lengkap setelah Shift 3 tgl{' '}
                  {selectedRange.daysInMonth} selesai ({selectedReadyLabel}). Input yang masuk
                  setelah backup ini tidak akan ikut di file arsip sekarang.
                </p>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setEarlyBackupConfirm(null)}
                data-testid="early-backup-cancel-btn"
                className="min-h-[40px] px-4 rounded-xl border border-line-strong bg-surface hover:bg-hover text-xs sm:text-sm font-semibold text-ink"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  const mode = earlyBackupConfirm;
                  setEarlyBackupConfirm(null);
                  if (mode === 'offline') {
                    void handleOfflineDownloadBackup();
                  } else {
                    void handleDriveUploadBackup();
                  }
                }}
                data-testid="early-backup-confirm-btn"
                className="min-h-[40px] px-4 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs sm:text-sm font-semibold shadow-sm"
              >
                Ya, Tetap Backup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Post-Backup / Follow-Up Delete Press-Test Photos Modal */}
      {deletePrompt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="post-backup-delete-title"
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-xl space-y-4 animate-modal-up">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#FDF5E6] dark:bg-[#271F12] border border-[#EED29F] dark:border-[#4A3A20] text-[#8A5311] dark:text-[#F0C67F] flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <h3
                  id="post-backup-delete-title"
                  className="font-display text-base font-bold text-ink"
                >
                  {deletePrompt.isFollowUp
                    ? `Hapus Foto Press-Test ${deletePrompt.monthLabel}?`
                    : 'Backup Selesai — Hapus Foto Press-Test?'}
                </h3>
                <p className="text-xs text-ink-muted leading-relaxed">
                  {deletePrompt.isFollowUp
                    ? `Backup ${deletePrompt.monthLabel} (${deletePrompt.methodLabel}) sudah tercatat.`
                    : `Backup ${deletePrompt.monthLabel} melalui ${deletePrompt.methodLabel} telah selesai.`}{' '}
                  {canDeletePressTest
                    ? `Apakah Anda ingin menghapus ${deletePrompt.photoCount} foto bukti Press-Test bulan ini dari Firebase atau membiarkannya tetap tersimpan?`
                    : `${deletePrompt.photoCount} foto bukti Press-Test di Firebase dibiarkan tersimpan (penghapusan hanya untuk Supervisor atau Admin).`}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-subtle border border-line p-3 text-xs text-ink-muted leading-relaxed">
              Seluruh data laporan Press-Test dan Military &amp; Stability tetap aman
              tersimpan di Firebase. Hanya lampiran foto bukti yang dihapus.
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-1">
              {canDeletePressTest ? (
                <>
                  <button
                    type="button"
                    disabled={deletingPhotos}
                    onClick={handleKeepPhotos}
                    data-testid="post-backup-keep-btn"
                    className="min-h-[40px] px-4 rounded-xl border border-line-strong bg-surface hover:bg-hover disabled:opacity-50 text-xs sm:text-sm font-semibold text-ink"
                  >
                    Biarkan Tidak Dihapus
                  </button>
                  <button
                    type="button"
                    disabled={deletingPhotos}
                    onClick={() => void handleConfirmDeletePhotos()}
                    data-testid="post-backup-delete-btn"
                    className="min-h-[40px] px-4 rounded-xl bg-[#9F2433] hover:bg-[#821B28] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm"
                  >
                    {deletingPhotos && (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    )}
                    <span>
                      {deletingPhotos
                        ? 'Menghapus...'
                        : 'Ya, Hapus Foto Bulan Ini'}
                    </span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleKeepPhotos}
                  data-testid="post-backup-keep-btn"
                  className="min-h-[40px] px-4 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs sm:text-sm font-semibold"
                >
                  Selesai (Biarkan Tersimpan)
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
