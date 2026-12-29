import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  FolderArchive,
  HardDriveUpload,
  Loader2,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { UserProfile } from '../../shared/types/handover';
import {
  connectAdminGoogleDriveFirebase,
  executeMonthlyDriveBackupAndCleanup,
  getDriveConnectedEmail,
  hasDriveConnection,
  loadMonthlyBackupHistoryAdmin,
  loadMonthlyBackupPreview,
  type MonthlyBackupPreview,
  type MonthlyBackupProgress,
} from '../../backend/services';
import {
  buildMonthlyBackupFilenames,
  getEndOfMonthBackupReminder,
  getMonthDateRange,
  getRecentMonthOptions,
  type MonthlyBackupEntry,
} from '../../domain/backup/monthlyBackup';
import { formatDateTimeId } from '../../domain/handover/handoverLogic';

interface AdminBackupSectionProps {
  currentUser: UserProfile;
  refreshNonce?: number;
  onHistoryLoaded?: (entries: Record<string, MonthlyBackupEntry>) => void;
}

export function AdminBackupSection({
  currentUser,
  refreshNonce = 0,
  onHistoryLoaded,
}: AdminBackupSectionProps) {
  const monthOptions = useMemo(() => getRecentMonthOptions(new Date(), 12), []);

  const [history, setHistory] = useState<Record<string, MonthlyBackupEntry>>({});
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState<string>(
    () => monthOptions[0]?.yearMonth ?? '2026-12'
  );

  const [driveConnected, setDriveConnected] = useState(() => hasDriveConnection());
  const [driveEmail, setDriveEmail] = useState<string | null>(() =>
    getDriveConnectedEmail()
  );
  const [connectingDrive, setConnectingDrive] = useState(false);

  const [preview, setPreview] = useState<MonthlyBackupPreview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [runningBackup, setRunningBackup] = useState(false);
  const [progress, setProgress] = useState<MonthlyBackupProgress | null>(null);
  const [statusMsg, setStatusMsg] = useState<{
    ok: boolean;
    text: string;
    folderUrl?: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingHistory(true);
    void loadMonthlyBackupHistoryAdmin().then((res) => {
      if (!active) return;
      setLoadingHistory(false);
      if (!res.error) {
        setHistory(res.entries);
        onHistoryLoaded?.(res.entries);
        const reminder = getEndOfMonthBackupReminder({
          backedUpMonths: new Set(Object.keys(res.entries)),
        });
        if (reminder) {
          setSelectedMonth(reminder.yearMonth);
        }
      }
    });
    return () => {
      active = false;
    };
  }, [refreshNonce]);

  useEffect(() => {
    setPreview(null);
    setStatusMsg(null);
  }, [selectedMonth]);

  const reminder = useMemo(
    () =>
      getEndOfMonthBackupReminder({
        backedUpMonths: new Set(Object.keys(history)),
      }),
    [history]
  );

  const selectedRange = useMemo(
    () => getMonthDateRange(selectedMonth),
    [selectedMonth]
  );
  const targetFilenames = useMemo(
    () => buildMonthlyBackupFilenames(selectedMonth),
    [selectedMonth]
  );

  const sortedHistoryEntries = useMemo(
    () =>
      Object.values(history).sort((a, b) =>
        b.yearMonth.localeCompare(a.yearMonth)
      ),
    [history]
  );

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

  async function handleCheckMonthData(): Promise<MonthlyBackupPreview | null> {
    setStatusMsg(null);
    setLoadingPreview(true);
    try {
      const res = await loadMonthlyBackupPreview(selectedMonth);
      if (res.error || !res.preview) {
        setStatusMsg({
          ok: false,
          text: res.error || 'Gagal memeriksa data bulanan.',
        });
        return null;
      }
      setPreview(res.preview);
      return res.preview;
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handlePrepareConfirmModal() {
    if (!hasDriveConnection()) {
      setStatusMsg({
        ok: false,
        text: 'Hubungkan akun Google Drive Admin terlebih dahulu sebelum memulai backup.',
      });
      return;
    }
    const loadedPreview =
      preview?.yearMonth === selectedMonth
        ? preview
        : await handleCheckMonthData();
    if (!loadedPreview) return;

    if (
      loadedPreview.msReports.length === 0 &&
      loadedPreview.pressTestRecords.length === 0
    ) {
      setStatusMsg({
        ok: false,
        text: `Tidak ada data Military & Stability maupun Press-Test pada bulan ${loadedPreview.label}.`,
      });
      return;
    }

    setConfirmOpen(true);
  }

  async function handleExecuteBackupConfirmed() {
    setConfirmOpen(false);
    setStatusMsg(null);
    setRunningBackup(true);
    setProgress({
      phase: 'preparing',
      message: `Memulai backup ${selectedRange.label}...`,
      completedUnits: 0,
      totalUnits: 1,
    });

    try {
      const res = await executeMonthlyDriveBackupAndCleanup({
        yearMonth: selectedMonth,
        adminUser: currentUser,
        existingHistory: history,
        preview: preview ?? undefined,
        onProgress: setProgress,
      });

      setDriveConnected(hasDriveConnection());
      setDriveEmail(getDriveConnectedEmail());

      if (!res.ok || !res.entry) {
        setStatusMsg({
          ok: false,
          text:
            res.error ||
            'Backup gagal diselesaikan. Data Press-Test di Firebase tidak dihapus.',
        });
        return;
      }

      const nextHistory = {
        ...history,
        [res.entry.yearMonth]: res.entry,
      };
      setHistory(nextHistory);
      onHistoryLoaded?.(nextHistory);
      setPreview((prev) =>
        prev
          ? {
              ...prev,
              pressTestRecords: [],
              photoCount: 0,
            }
          : null
      );

      setStatusMsg({
        ok: true,
        text: `Backup ${selectedRange.label} berhasil (${res.entry.msReportCount} Military & Stability, ${res.entry.pressTestRecordCount} Press-Test, ${res.entry.photoCount} foto). ${res.entry.deletedPressTestCount} data Press-Test telah dibersihkan dari Firebase.`,
        folderUrl: res.entry.folderUrl,
      });
    } finally {
      setRunningBackup(false);
    }
  }

  const progressPct =
    progress && progress.totalUnits > 0
      ? Math.min(
          100,
          Math.round((progress.completedUnits / progress.totalUnits) * 100)
        )
      : 0;

  return (
    <div className="space-y-4">
      {/* Reminder Banner if due */}
      {reminder && (
        <div
          role="status"
          className="rounded-2xl border border-[#E7C98F] dark:border-[#4A3B1E] bg-[#FDF6E7] dark:bg-[#261E11] px-4 py-3.5 flex items-start gap-3"
        >
          <CalendarClock className="w-5 h-5 text-[#8A5311] dark:text-[#F0C67F] shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-xs sm:text-sm font-semibold text-[#8A5311] dark:text-[#F0C67F]">
              Pengingat Backup Akhir Bulan: {reminder.label}
            </p>
            <p className="text-xs text-[#8A5311]/90 dark:text-[#F0C67F]/85 leading-relaxed">
              {reminder.reason === 'new_month'
                ? `Bulan ${reminder.label} belum di-backup ke Google Drive Admin. Lakukan backup & pembersihan Press-Test untuk menjaga kapasitas Firebase.`
                : `Sudah memasuki akhir bulan ${reminder.label}. Backup Excel 1 bulan penuh + foto ke Google Drive Admin sekarang atau setelah pergantian bulan.`}
            </p>
          </div>
        </div>
      )}

      {/* Main Backup Card */}
      <section className="rounded-2xl border border-line bg-surface p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-line">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-accent-soft border border-accent-border text-accent-text flex items-center justify-center shrink-0">
              <FolderArchive className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-ink leading-snug">
                Backup Bulanan Google Drive
              </h2>
              <p className="text-xs text-ink-muted leading-relaxed">
                Khusus akun Admin · Excel 1 bulan penuh + foto bocor terstruktur
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={connectingDrive || runningBackup}
            onClick={() => void handleConnectDrive()}
            className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-50 shrink-0 ${
              driveConnected
                ? 'border-[#B6DFCD] bg-[#E9F6F0] text-[#115E46] dark:border-[#224A3B] dark:bg-[#122921] dark:text-[#8CD9BC]'
                : 'border-line-strong bg-surface hover:bg-hover text-ink shadow-xs'
            }`}
          >
            <svg
              aria-hidden="true"
              className="w-4 h-4 shrink-0"
              viewBox="0 0 24 24"
            >
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            <span>
              {connectingDrive
                ? 'Menghubungkan...'
                : driveConnected
                  ? 'Drive Terhubung'
                  : 'Hubungkan Google Drive'}
            </span>
          </button>
        </div>

        {driveConnected && driveEmail && (
          <p className="text-xs text-ink-muted">
            Tujuan upload:{' '}
            <span className="font-mono font-semibold text-ink">{driveEmail}</span>
            <span aria-hidden="true"> · </span>
            <span>
              {targetFilenames.rootFolderName} / {targetFilenames.monthFolderName}
            </span>
          </p>
        )}

        {/* Controls: month picker + inspect data button */}
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2.5 items-end">
          <div className="space-y-1.5">
            <label
              htmlFor="backup-month-select"
              className="block text-xs font-semibold text-ink"
            >
              Pilih Bulan Backup
            </label>
            <select
              id="backup-month-select"
              value={selectedMonth}
              disabled={runningBackup}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="w-full h-[42px] px-3 text-sm font-medium border border-line-strong rounded-xl bg-input text-ink focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
            >
              {monthOptions.map((opt) => {
                const alreadyBackedUp = Boolean(history[opt.yearMonth]);
                return (
                  <option key={opt.yearMonth} value={opt.yearMonth}>
                    {opt.label}
                    {opt.isCurrentMonth ? ' (Bulan Ini)' : ''}
                    {alreadyBackedUp ? ' — Sudah Backup' : ''}
                  </option>
                );
              })}
            </select>
          </div>

          <button
            type="button"
            disabled={loadingPreview || runningBackup}
            onClick={() => void handleCheckMonthData()}
            className="h-[42px] px-4 rounded-xl border border-line-strong bg-subtle hover:bg-hover disabled:opacity-50 text-xs sm:text-sm font-semibold text-ink inline-flex items-center justify-center gap-2 transition-colors"
          >
            <RefreshCw
              className={`w-4 h-4 text-accent-text ${
                loadingPreview ? 'animate-spin' : ''
              }`}
            />
            <span>Periksa Data</span>
          </button>
        </div>

        {/* Preview Summary */}
        {preview && preview.yearMonth === selectedMonth && (
          <div className="rounded-xl border border-line bg-subtle/70 p-3.5 space-y-2.5">
            <p className="text-xs font-semibold text-ink">
              Ringkasan Data {preview.label} ({preview.startDate} s/d {preview.endDate})
            </p>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-surface border border-line p-2.5">
                <p className="text-base sm:text-lg font-bold text-ink tabular-nums">
                  {preview.msReports.length}
                </p>
                <p className="text-[11px] text-ink-muted leading-tight">
                  Military &amp; Stability
                </p>
              </div>
              <div className="rounded-lg bg-surface border border-line p-2.5">
                <p className="text-base sm:text-lg font-bold text-ink tabular-nums">
                  {preview.pressTestRecords.length}
                </p>
                <p className="text-[11px] text-ink-muted leading-tight">
                  Data Press-Test
                </p>
              </div>
              <div className="rounded-lg bg-surface border border-line p-2.5">
                <p className="text-base sm:text-lg font-bold text-ink tabular-nums">
                  {preview.photoCount}
                </p>
                <p className="text-[11px] text-ink-muted leading-tight">
                  Foto Terstruktur
                </p>
              </div>
            </div>
            <p className="text-[11px] text-ink-muted leading-relaxed">
              Setelah upload berhasil,{' '}
              <span className="font-semibold text-ink">
                {preview.pressTestRecords.length} data Press-Test
              </span>{' '}
              akan otomatis dihapus dari Firebase. Data Military &amp; Stability tetap aman di database.
            </p>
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

        {/* Status Message */}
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

        {/* Execute Button */}
        <button
          type="button"
          disabled={runningBackup || loadingPreview || connectingDrive}
          onClick={() => void handlePrepareConfirmModal()}
          className="w-full min-h-[44px] px-4 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-sm font-semibold shadow-sm shadow-accent/20 active:scale-[0.99] inline-flex items-center justify-center gap-2 transition-all"
        >
          <HardDriveUpload className="w-4 h-4 shrink-0" />
          <span>
            {runningBackup
              ? 'Sedang Memproses Backup...'
              : `Backup & Bersihkan ${selectedRange.label}`}
          </span>
        </button>
      </section>

      {/* Backup History Surface */}
      <section className="rounded-2xl border border-line bg-surface overflow-hidden">
        <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-2">
          <h3 className="text-xs sm:text-sm font-bold text-ink">
            Riwayat Backup Bulanan
          </h3>
          {loadingHistory && (
            <span className="text-xs text-ink-muted">Memuat...</span>
          )}
        </div>
        {sortedHistoryEntries.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-ink-muted">
            Belum ada riwayat backup Google Drive tercatat.
          </p>
        ) : (
          <div className="divide-y divide-line">
            {sortedHistoryEntries.map((entry) => {
              const label = getMonthDateRange(entry.yearMonth).label;
              return (
                <div
                  key={entry.yearMonth}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs sm:text-sm font-semibold text-ink flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-[#115E46] dark:text-[#8CD9BC] shrink-0" />
                      <span>{label}</span>
                    </p>
                    <p className="text-xs text-ink-muted tabular-nums">
                      {entry.msReportCount} M&amp;S · {entry.pressTestRecordCount}{' '}
                      Press-Test ({entry.photoCount} foto) ·{' '}
                      {entry.deletedPressTestCount} dihapus
                    </p>
                    <p className="text-[11px] text-ink-subtle truncate">
                      {formatDateTimeId(entry.backedUpAt)} · {entry.backedUpByEmail}
                    </p>
                  </div>
                  {entry.folderUrl && (
                    <a
                      href={entry.folderUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[34px] px-3 rounded-lg border border-line-strong bg-subtle hover:bg-hover text-xs font-semibold text-ink inline-flex items-center justify-center gap-1.5 shrink-0 self-start sm:self-center"
                    >
                      <span>Buka Drive</span>
                      <ExternalLink className="w-3.5 h-3.5 text-accent-text" />
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Mandatory Explicit Confirmation Modal */}
      {confirmOpen && preview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="backup-confirm-title"
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-xl space-y-4 animate-modal-up">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#FDF5E6] dark:bg-[#271F12] border border-[#EED29F] dark:border-[#4A3A20] text-[#8A5311] dark:text-[#F0C67F] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <h3
                  id="backup-confirm-title"
                  className="font-display text-base font-bold text-ink"
                >
                  Konfirmasi Backup &amp; Hapus Press-Test
                </h3>
                <p className="text-xs text-ink-muted leading-relaxed">
                  Tindakan ini akan mengunggah arsip {preview.label} ke Google Drive Admin lalu menghapus data Press-Test bulan tersebut di Firebase.
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-subtle border border-line p-3.5 space-y-1.5 text-xs">
              <p className="font-semibold text-ink">
                Folder Tujuan: {targetFilenames.rootFolderName} /{' '}
                {targetFilenames.monthFolderName}
              </p>
              <ul className="space-y-1 text-ink-muted list-disc pl-4">
                <li>
                  {targetFilenames.msExcelFilename} ({preview.msReports.length} laporan)
                </li>
                <li>
                  {targetFilenames.pressTestExcelFilename} (
                  {preview.pressTestRecords.length} data)
                </li>
                <li>
                  Folder {targetFilenames.photoFolderName}: {preview.photoCount} foto bernama terstruktur
                </li>
              </ul>
            </div>

            <div className="rounded-xl bg-[#FDF0F1] dark:bg-[#2B1519] border border-[#F0C2C8] dark:border-[#4D232A] p-3 flex items-start gap-2.5 text-xs text-[#9F2433] dark:text-[#F2A6B0]">
              <Trash2 className="w-4 h-4 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                <strong>{preview.pressTestRecords.length} data Press-Test</strong>{' '}
                bulan {preview.label} akan{' '}
                <strong>dihapus permanen dari Firebase</strong> setelah seluruh file &amp; foto sukses tersimpan di Google Drive.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="min-h-[40px] px-4 rounded-xl border border-line-strong bg-surface hover:bg-hover text-xs sm:text-sm font-semibold text-ink"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleExecuteBackupConfirmed()}
                className="min-h-[40px] px-4 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs sm:text-sm font-semibold shadow-sm"
              >
                Ya, Backup &amp; Hapus Press-Test
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
