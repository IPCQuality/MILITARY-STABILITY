import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Moon,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sun,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { UserProfile } from '../../shared/types/handover';
import {
  PRESS_TEST_CATEGORIES,
  type PressTestCategory,
  type PressTestFormInput,
  type PressTestNavSection,
  type PressTestRecord,
} from '../../shared/types/pressTest';
import {
  createPressTestFirebase,
  deletePressTestFirebase,
  flushOfflineQueue,
  getPendingPressTestsLocal,
  loadPressTestsByDateRangeFirebase,
  subscribeOfflineSync,
  subscribePressTestsByDateRangeFirebase,
  syncGoogleProfilePhotoFirebase,
  updatePressTestFirebase,
} from '../../backend/services';
import {
  canAccessMilitaryStability,
  canEditOrDeletePressTest,
  computePressTestSummary,
  filterPressTests,
  filterPressTestsForOperationalDay,
  formatPressTestLeaksSummary,
  formatRoleDisplayLabel,
  formatShortDateId,
} from '../../domain/pressTest/pressTestLogic';
import {
  formatDateTimeId,
  getCurrentShiftStatus,
  getOperationalDateString,
} from '../../domain/handover/handoverLogic';
import { getExportDefaultDateRange } from '../../domain/handover/queryWindow';
import { mergePressTestsWithPending } from '../../domain/offline/offlineQueue';
import { AdminView } from '../pages/AdminView';
import { DeleteConfirmSheet } from '../ui/DeleteConfirmSheet';
import { OfflineIndicator } from '../ui/OfflineIndicator';
import { PWAInstallButton } from '../ui/PWAInstallButton';
import { SyncStatusBadge } from '../ui/SyncStatusBadge';
import { UserAvatar } from '../ui/UserAvatar';
import { PressTestFormSheet } from './PressTestFormSheet';
import { PressTestLogo } from './PressTestLogo';

const PT_TABS: {
  id: Exclude<PressTestNavSection, 'admin'>;
  label: string;
  icon: typeof LayoutDashboard;
}[] = [
  { id: 'home', label: 'Beranda', icon: LayoutDashboard },
  { id: 'export', label: 'Ekspor', icon: FileSpreadsheet },
  { id: 'profile', label: 'Profil', icon: User },
];

interface PressTestAppProps {
  currentUser: UserProfile;
  customMachines: readonly string[];
  isDark: boolean;
  onToggleTheme: () => void;
  onLogout: () => void;
  onUserUpdated: (user: UserProfile) => void;
  onSwitchToSelector?: () => void;
}

export function PressTestApp({
  currentUser,
  customMachines,
  isDark,
  onToggleTheme,
  onLogout,
  onUserUpdated,
  onSwitchToSelector,
}: PressTestAppProps) {
  const canSwitchApp =
    Boolean(onSwitchToSelector) &&
    canAccessMilitaryStability(currentUser) &&
    currentUser.role !== 'tamu';
  const isAdmin = currentUser.role === 'admin';

  const defaultMonth = useMemo(() => getExportDefaultDateRange(), []);

  const [activeNav, setActiveNav] = useState<PressTestNavSection>('home');
  const [records, setRecords] = useState<PressTestRecord[]>([]);
  const [pendingRecords, setPendingRecords] = useState<PressTestRecord[]>(() =>
    getPendingPressTestsLocal(currentUser.id)
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<PressTestRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<PressTestRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OK' | 'LEAK'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<PressTestCategory | 'ALL'>('ALL');

  // Export state
  const [expStartDate, setExpStartDate] = useState(defaultMonth.startDate);
  const [expEndDate, setExpEndDate] = useState(defaultMonth.endDate);
  const [expMachine, setExpMachine] = useState('ALL');
  const [expCategory, setExpCategory] = useState<PressTestCategory | 'ALL'>('ALL');
  const [expStatus, setExpStatus] = useState<'ALL' | 'OK' | 'LEAK'>('ALL');
  const [expRecords, setExpRecords] = useState<PressTestRecord[]>([]);
  const [loadingExport, setLoadingExport] = useState(false);
  const [exportingXlsx, setExportingXlsx] = useState(false);

  // Profile photo sync
  const [syncingPhoto, setSyncingPhoto] = useState(false);
  const [confirmingLogout, setConfirmingLogout] = useState(false);

  const [nowTick, setNowTick] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const operationalToday = getOperationalDateString(nowTick);
  const headerStatus = getCurrentShiftStatus(nowTick);
  const headerShiftLabel =
    headerStatus.activeShifts.length > 0
      ? headerStatus.primaryShift
      : 'Di luar jam shift';

  const showToast = useCallback((ok: boolean, text: string) => {
    setToast({ ok, text });
  }, []);

  const handleRetryOfflineSync = useCallback(
    async (silentIfEmpty = false) => {
      const res = await flushOfflineQueue(currentUser);
      setPendingRecords(getPendingPressTestsLocal(currentUser.id));
      if (res.uploadedPtRecords.length > 0) {
        setRecords((prev) =>
          mergePressTestsWithPending(
            [
              ...prev.filter(
                (item) => !res.uploadedPtRecords.some((up) => up.id === item.id)
              ),
              ...res.uploadedPtRecords,
            ],
            getPendingPressTestsLocal(currentUser.id)
          )
        );
      }
      if (res.uploadedCount > 0) {
        showToast(
          true,
          `${res.uploadedCount} laporan tertunda berhasil diunggah ke database.`
        );
      } else if (!silentIfEmpty && res.failedCount > 0) {
        showToast(
          false,
          res.error || 'Sebagian laporan belum dapat diunggah. Periksa sinyal internet.'
        );
      }
    },
    [currentUser, showToast]
  );

  useEffect(() => {
    setPendingRecords(getPendingPressTestsLocal(currentUser.id));
    return subscribeOfflineSync(() => {
      setPendingRecords(getPendingPressTestsLocal(currentUser.id));
    }, currentUser.id);
  }, [currentUser.id]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (navigator.onLine) {
      void handleRetryOfflineSync(true);
    }
    const handleOnline = () => {
      void handleRetryOfflineSync(true);
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [handleRetryOfflineSync]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Real-time khusus hari operasional berjalan — saat berganti hari (06:00), data kemarin otomatis hilang dari Beranda
  useEffect(() => {
    setLoading(true);
    setRecords([]);
    const unsub = subscribePressTestsByDateRangeFirebase(
      operationalToday,
      operationalToday,
      (nextRecords) => {
        setRecords(filterPressTestsForOperationalDay(nextRecords, operationalToday));
        setLoading(false);
      },
      (msg) => {
        setLoading(false);
        showToast(false, msg);
      }
    );
    return () => unsub();
  }, [operationalToday, showToast]);

  // Load export data when export tab opens
  useEffect(() => {
    if (activeNav !== 'export') return;
    void handleLoadExport();
  }, [activeNav]);

  async function handleRefreshHome() {
    setRefreshing(true);
    try {
      const res = await loadPressTestsByDateRangeFirebase(
        operationalToday,
        operationalToday
      );
      if (res.error) {
        showToast(false, res.error);
      } else {
        setRecords(filterPressTestsForOperationalDay(res.records, operationalToday));
        showToast(true, 'Data Press-Test hari ini berhasil diperbarui.');
      }
    } finally {
      setRefreshing(false);
    }
  }

  async function handleLoadExport() {
    setLoadingExport(true);
    try {
      const res = await loadPressTestsByDateRangeFirebase(expStartDate, expEndDate);
      if (res.error) {
        showToast(false, res.error);
      } else {
        setExpRecords(res.records);
      }
    } finally {
      setLoadingExport(false);
    }
  }

  async function handleExportExcel() {
    const filtered = filteredExportRecords;
    if (filtered.length === 0) {
      showToast(false, 'Tidak ada data Press-Test pada filter ini untuk diekspor.');
      return;
    }
    setExportingXlsx(true);
    try {
      const { downloadPressTestExcel } = await import(
        '../../domain/pressTest/pressTestExcelExport'
      );
      const filename = downloadPressTestExcel(filtered, expStartDate, expEndDate);
      showToast(true, `File Excel berhasil diunduh: ${filename}`);
    } catch {
      showToast(false, 'Gagal membuat file Excel Press-Test.');
    } finally {
      setExportingXlsx(false);
    }
  }

  async function handleSaveRecord(
    input: PressTestFormInput,
    target: PressTestRecord | null
  ): Promise<{ ok: boolean; error?: string }> {
    setSaving(true);
    try {
      const res = target
        ? await updatePressTestFirebase(target, input, currentUser)
        : await createPressTestFirebase(input, currentUser);
      if (res.error || !res.record) {
        return { ok: false, error: res.error || 'Gagal menyimpan data.' };
      }
      setPendingRecords(getPendingPressTestsLocal(currentUser.id));
      if (res.queuedOffline) {
        showToast(
          true,
          'Data Press-Test disimpan lokal (Belum Terupload). Akan diunggah otomatis saat sinyal normal.'
        );
      } else {
        setRecords((prev) =>
          filterPressTestsForOperationalDay(
            mergePressTestsWithPending(
              [...prev.filter((item) => item.id !== res.record!.id), res.record!],
              getPendingPressTestsLocal(currentUser.id)
            ),
            operationalToday
          )
        );
        showToast(
          true,
          target
            ? 'Data Press-Test berhasil diperbarui & terupload.'
            : 'Data Press-Test berhasil disimpan & terupload.'
        );
      }
      setEditingRecord(null);
      return { ok: true };
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      const res = await deletePressTestFirebase(pendingDelete.id);
      if (!res.ok) {
        showToast(false, res.error || 'Gagal menghapus data Press-Test.');
        return;
      }
      setRecords((prev) => prev.filter((r) => r.id !== pendingDelete.id));
      setExpRecords((prev) => prev.filter((r) => r.id !== pendingDelete.id));
      showToast(true, 'Data Press-Test berhasil dihapus.');
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  }

  async function handleSyncPhoto() {
    setSyncingPhoto(true);
    try {
      const res = await syncGoogleProfilePhotoFirebase();
      if (res.error || !res.user) {
        showToast(false, res.error || 'Gagal menyinkronkan foto profil Google.');
        return;
      }
      onUserUpdated(res.user);
      showToast(true, 'Foto profil Google berhasil disinkronkan.');
    } finally {
      setSyncingPhoto(false);
    }
  }

  const todayRecords = useMemo(
    () =>
      filterPressTestsForOperationalDay(
        mergePressTestsWithPending(records, pendingRecords),
        operationalToday
      ),
    [records, pendingRecords, operationalToday]
  );

  const summary = useMemo(() => computePressTestSummary(todayRecords), [todayRecords]);

  const filteredHomeRecords = useMemo(
    () =>
      filterPressTests(todayRecords, {
        status: statusFilter,
        category: categoryFilter,
      }),
    [todayRecords, statusFilter, categoryFilter]
  );

  const mergedExportRecords = useMemo(() => {
    const matchingPending = pendingRecords.filter(
      (r) =>
        (!expStartDate || r.reportDate >= expStartDate) &&
        (!expEndDate || r.reportDate <= expEndDate)
    );
    return mergePressTestsWithPending(expRecords, matchingPending);
  }, [expRecords, pendingRecords, expStartDate, expEndDate]);

  const filteredExportRecords = useMemo(
    () =>
      filterPressTests(mergedExportRecords, {
        machine: expMachine,
        category: expCategory,
        status: expStatus,
      }),
    [mergedExportRecords, expMachine, expCategory, expStatus]
  );

  const exportMachineOptions = useMemo(() => {
    const names = new Set<string>(customMachines);
    for (const r of mergedExportRecords) names.add(r.machine);
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [customMachines, mergedExportRecords]);

  const rawPrimaryIndex = PT_TABS.findIndex(
    (t) => activeNav === t.id || (t.id === 'profile' && activeNav === 'admin')
  );
  const activePrimaryIndex = Math.max(0, rawPrimaryIndex);
  const activeLabel =
    activeNav === 'admin'
      ? 'Menu Admin'
      : PT_TABS.find((t) => t.id === activeNav)?.label ?? 'Beranda';

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-60 md:flex-col md:fixed md:inset-y-0 bg-surface border-r border-line shadow-[2px_0_16px_rgba(13,18,19,0.04)] dark:shadow-[2px_0_24px_rgba(0,0,0,0.35)] z-40">
        <div className="h-[60px] px-4 border-b border-line flex items-center gap-3 shrink-0">
          <PressTestLogo size={36} />
          <div className="min-w-0 leading-tight">
            <p className="text-[10px] font-mono tracking-wider text-ink-muted uppercase truncate">
              Uji Tekan &amp; Bocor
            </p>
            <span className="font-display block text-sm font-bold tracking-tight text-ink truncate">
              PRESS-TEST
            </span>
          </div>
        </div>

        <nav aria-label="Navigasi Press-Test" className="flex-1 px-3 py-4 space-y-4">
          <div className="relative flex flex-col gap-1.5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[44px] rounded-xl bg-accent shadow-md shadow-accent/25 dark:shadow-black/45 transition-transform duration-250 ease-[cubic-bezier(0.16,1,0.3,1)]"
              style={{ transform: `translateY(${activePrimaryIndex * 50}px)` }}
            />
            {PT_TABS.map((item) => {
              const Icon = item.icon;
              const active =
                activeNav === item.id ||
                (item.id === 'profile' && activeNav === 'admin');
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveNav(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative z-10 w-full h-[44px] px-4 rounded-xl text-left text-sm flex items-center gap-3 transition-[color,transform] duration-200 active:scale-[0.98] whitespace-nowrap ${
                    active
                      ? 'text-white font-semibold'
                      : 'text-ink-muted font-medium hover:bg-hover hover:text-ink'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {canSwitchApp && (
            <button
              type="button"
              onClick={onSwitchToSelector}
              className="w-full h-[42px] px-4 rounded-xl border border-line-strong bg-subtle hover:bg-elevated text-xs font-semibold text-ink inline-flex items-center gap-2.5 transition-colors"
            >
              <LayoutGrid className="w-4 h-4 text-accent-text" />
              <span>Pilih Aplikasi</span>
            </button>
          )}
        </nav>

        <div className="px-3.5 py-3.5 border-t border-line flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <UserAvatar
              photoURL={currentUser.photoURL}
              fullName={currentUser.fullName}
              email={currentUser.email}
              size="sm"
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink truncate">
                {currentUser.fullName}
              </p>
              <p className="text-xs text-ink-muted">
                {formatRoleDisplayLabel(currentUser.role)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            aria-label="Keluar dari akun"
            className="min-w-[38px] min-h-[38px] rounded-xl border border-line-strong bg-subtle hover:bg-[#FDF0F1] dark:hover:bg-[#2B1519] text-ink-muted hover:text-[#9F2433] dark:hover:text-[#F2A6B0] inline-flex items-center justify-center transition-all"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 md:pl-60 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="fixed top-0 left-0 right-0 md:left-60 z-30 h-[60px] bg-surface/95 backdrop-blur-md border-b border-line shadow-sm shadow-[#0D1213]/[0.05] dark:shadow-black/35 px-4 sm:px-6 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            {activeNav === 'admin' ? (
              <button
                type="button"
                onClick={() => setActiveNav('profile')}
                aria-label="Kembali ke Profil"
                className="w-9 h-9 -ml-1.5 rounded-xl hover:bg-hover text-ink flex items-center justify-center shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : (
              <PressTestLogo size={38} className="md:hidden" />
            )}
            <div className="min-w-0 leading-tight">
              <h1 className="text-sm sm:text-base font-bold tracking-tight truncate text-ink">
                {activeNav === 'admin' ? (
                  'Menu Admin'
                ) : (
                  <>
                    <span className="md:hidden text-accent-text">PRESS-TEST</span>
                    <span className="hidden md:inline">{activeLabel}</span>
                  </>
                )}
              </h1>
              <p className="text-[11px] sm:text-xs text-ink-muted truncate mt-0.5">
                <span>{headerStatus.dateFormatted}</span>
                <span className="font-semibold text-accent-text">
                  {' '}
                  · {headerShiftLabel}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton variant="compact" />
            {canSwitchApp && (
              <button
                type="button"
                onClick={onSwitchToSelector}
                aria-label="Pilih Aplikasi"
                title="Ganti Aplikasi"
                data-testid="pt-switch-app-btn"
                className="md:hidden min-h-[38px] min-w-[38px] rounded-xl border border-line-strong bg-surface hover:bg-hover text-ink shadow-xs inline-flex items-center justify-center transition-all active:scale-[0.96]"
              >
                <LayoutGrid className="w-4 h-4 text-accent-text" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (activeNav === 'export') {
                  void handleLoadExport();
                } else {
                  void handleRefreshHome();
                }
              }}
              disabled={refreshing || loadingExport}
              aria-label="Muat ulang data Press-Test"
              className="min-h-[38px] min-w-[38px] rounded-xl border border-line-strong bg-surface hover:bg-hover disabled:opacity-60 text-ink shadow-xs inline-flex items-center justify-center transition-all active:scale-[0.96]"
            >
              <RefreshCw
                className={`w-4 h-4 text-accent-text ${
                  refreshing || loadingExport ? 'animate-spin' : ''
                }`}
              />
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Aktifkan Tema Terang' : 'Aktifkan Tema Gelap'}
              className="min-h-[38px] min-w-[38px] rounded-xl border border-line-strong bg-surface hover:bg-hover text-ink shadow-xs inline-flex items-center justify-center transition-all active:scale-[0.96]"
            >
              {isDark ? (
                <Sun className="w-4 h-4 text-accent-text" />
              ) : (
                <Moon className="w-4 h-4 text-accent-text" />
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 pt-[60px] pb-20 md:pb-8 w-full min-w-0">
          {toast && (
            <div
              role="status"
              className={`animate-toast-enter px-4 sm:px-6 py-3 border-b shadow-sm text-sm flex items-center justify-between gap-3 ${
                toast.ok
                  ? 'bg-[#E9F6F0] border-[#B6DFCD] text-[#115E46] dark:bg-[#122921] dark:border-[#224A3B] dark:text-[#8CD9BC]'
                  : 'bg-[#FDF0F1] border-[#F0C2C8] text-[#9F2433] dark:bg-[#2B1519] dark:border-[#4D232A] dark:text-[#F2A6B0]'
              }`}
            >
              <span>{toast.text}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="Tutup notifikasi"
                className="w-8 h-8 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 inline-flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* TAB 1: BERANDA */}
          {activeNav === 'home' && (
            <div className="px-3 sm:px-5 lg:px-6 py-4 space-y-4 animate-view-enter">
              {/* Summary KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-2xl border border-line bg-surface p-3.5 shadow-xs">
                  <p className="text-[11px] font-semibold text-ink-muted">
                    Total Uji Hari Ini
                  </p>
                  <p className="mt-1 text-2xl font-bold font-mono text-ink tabular-nums">
                    {summary.totalTests}
                  </p>
                  <p className="text-[11px] text-ink-subtle font-mono">
                    {summary.totalTurunan} turunan
                  </p>
                </div>

                <div className="rounded-2xl border border-[#B6DFCD] dark:border-[#224A3B] bg-[#E9F6F0] dark:bg-[#122921] p-3.5 shadow-xs">
                  <p className="text-[11px] font-semibold text-[#115E46] dark:text-[#8CD9BC]">
                    OK (Nihil)
                  </p>
                  <p className="mt-1 text-2xl font-bold font-mono text-[#0C5F41] dark:text-[#8CD9BC] tabular-nums">
                    {summary.okCount}
                  </p>
                  <p className="text-[11px] font-mono text-[#115E46]/80 dark:text-[#8CD9BC]/80">
                    {summary.okRatePercent}% lolos
                  </p>
                </div>

                <div className="rounded-2xl border border-[#F0C2C8] dark:border-[#4D232A] bg-[#FDF0F1] dark:bg-[#2B1519] p-3.5 shadow-xs">
                  <p className="text-[11px] font-semibold text-[#9F2433] dark:text-[#F2A6B0]">
                    Ada Bocor
                  </p>
                  <p className="mt-1 text-2xl font-bold font-mono text-[#9F2433] dark:text-[#F2A6B0] tabular-nums">
                    {summary.leakCount}
                  </p>
                  <p className="text-[11px] text-[#9F2433]/80 dark:text-[#F2A6B0]/80">
                    Perlu perhatian
                  </p>
                </div>

                <div className="rounded-2xl border border-line bg-surface p-3.5 shadow-xs flex flex-col justify-between">
                  <p className="text-[11px] font-semibold text-ink-muted">
                    Input Baru
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingRecord(null);
                      setFormOpen(true);
                    }}
                    className="mt-2 w-full min-h-[38px] rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm transition-all active:scale-[0.97]"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Press Test</span>
                  </button>
                </div>
              </div>

              {/* Filters */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-subtle border border-line">
                  {(
                    [
                      { id: 'ALL', label: 'Semua' },
                      { id: 'OK', label: 'OK (Nihil)' },
                      { id: 'LEAK', label: 'Ada Bocor' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setStatusFilter(opt.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                        statusFilter === opt.id
                          ? 'bg-surface dark:bg-elevated text-accent-text shadow-sm'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <select
                  aria-label="Filter kategori Press-Test"
                  value={categoryFilter}
                  onChange={(e) =>
                    setCategoryFilter(e.target.value as PressTestCategory | 'ALL')
                  }
                  className="min-h-[36px] px-3 py-1.5 text-xs font-medium border border-line-strong rounded-xl bg-input text-ink focus:outline-none focus:ring-2 focus:ring-accent/25"
                >
                  <option value="ALL">Semua Kategori</option>
                  {PRESS_TEST_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              {/* Records List */}
              {loading ? (
                <div
                  role="status"
                  className="rounded-2xl border border-[#B6DBD4] dark:border-[#224B47] bg-surface p-10 flex flex-col items-center justify-center gap-3 text-center"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#0E9A8A] dark:bg-[#2DD4BF] animate-pulse" />
                    <span
                      className="w-2.5 h-2.5 rounded-full bg-[#0E9A8A]/75 dark:bg-[#2DD4BF]/75 animate-pulse"
                      style={{ animationDelay: '150ms' }}
                    />
                    <span
                      className="w-2.5 h-2.5 rounded-full bg-[#0E9A8A]/50 dark:bg-[#2DD4BF]/50 animate-pulse"
                      style={{ animationDelay: '300ms' }}
                    />
                  </div>
                  <p className="text-xs sm:text-sm font-medium text-ink-muted">
                    Memuat hasil Press-Test hari ini...
                  </p>
                </div>
              ) : filteredHomeRecords.length === 0 ? (
                <div className="rounded-2xl border border-line bg-surface p-10 text-center space-y-2">
                  <p className="text-sm font-semibold text-ink">
                    Belum ada data Press-Test hari ini ({formatShortDateId(operationalToday)})
                  </p>
                  <p className="text-xs text-ink-muted">
                    Beranda hanya menampilkan hasil hari operasional berjalan. Data hari sebelumnya tetap tersimpan dan bisa dilihat di tab Ekspor.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {filteredHomeRecords.map((rec) => {
                    const canMutate = canEditOrDeletePressTest(rec, currentUser);
                    return (
                      <article
                        key={rec.id}
                        className="rounded-2xl border border-line bg-surface p-4 shadow-xs space-y-3 hover:border-line-strong transition-colors"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm sm:text-base font-bold font-mono text-ink">
                                {rec.machine}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-bold ${
                                  rec.hasLeak
                                    ? 'bg-[#FDF0F1] border-[#F0C2C8] text-[#9F2433] dark:bg-[#2B1519] dark:border-[#4D232A] dark:text-[#F2A6B0]'
                                    : 'bg-[#E9F6F0] border-[#B6DFCD] text-[#115E46] dark:bg-[#122921] dark:border-[#224A3B] dark:text-[#8CD9BC]'
                                }`}
                              >
                                {rec.hasLeak ? (
                                  <AlertTriangle className="w-3 h-3" />
                                ) : (
                                  <CheckCircle2 className="w-3 h-3" />
                                )}
                                <span>
                                  {rec.hasLeak ? 'Ada Bocor' : 'OK (Nihil)'}
                                </span>
                              </span>
                              <SyncStatusBadge status={rec.syncStatus} compact />
                            </div>
                            <p className="mt-1 text-xs text-ink-muted">
                              {formatShortDateId(rec.reportDate)} · {rec.shift} ·{' '}
                              <span className="font-semibold text-ink">
                                {rec.category}
                              </span>{' '}
                              · <span className="font-mono">{rec.turunanCount} turunan</span>
                            </p>
                          </div>

                          {canMutate && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingRecord(rec);
                                  setFormOpen(true);
                                }}
                                aria-label={`Edit Press-Test ${rec.machine}`}
                                className="w-8 h-8 rounded-lg border border-line hover:bg-hover text-ink-muted hover:text-ink inline-flex items-center justify-center"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingDelete(rec)}
                                aria-label={`Hapus Press-Test ${rec.machine}`}
                                className="w-8 h-8 rounded-lg border border-[#F0C2C8]/80 dark:border-[#4D232A] hover:bg-[#FDF0F1] dark:hover:bg-[#2B1519] text-[#9F2433] dark:text-[#F2A6B0] inline-flex items-center justify-center"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        <p className="text-xs sm:text-sm font-medium text-ink">
                          Varian: <span className="font-semibold">{rec.variant}</span>
                        </p>

                        {rec.hasLeak && rec.leaks.length > 0 && (
                          <div className="space-y-2 pt-1">
                            {rec.leaks.map((lk, idx) => (
                              <div
                                key={`${rec.id}-lk-${idx}`}
                                className="flex items-center gap-3 px-3 py-2 rounded-xl border border-[#F0C2C8]/70 dark:border-[#4D232A] bg-[#FDF5F6] dark:bg-[#2B1519]/60"
                              >
                                {lk.photoDataUrl && (
                                  <button
                                    type="button"
                                    onClick={() => setPreviewPhoto(lk.photoDataUrl!)}
                                    className="shrink-0 rounded-lg overflow-hidden border border-line hover:opacity-90"
                                    title="Lihat foto bukti"
                                  >
                                    <img
                                      src={lk.photoDataUrl}
                                      alt={`Foto ${lk.leakType} ${lk.lineNozzle}`}
                                      className="w-11 h-11 object-cover"
                                    />
                                  </button>
                                )}
                                <div className="min-w-0 text-xs">
                                  <span className="font-bold text-[#9F2433] dark:text-[#F2A6B0]">
                                    {lk.leakType}
                                  </span>
                                  <span className="mx-1.5 text-ink-subtle">·</span>
                                  <span className="font-mono font-semibold text-ink">
                                    {lk.lineNozzle}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {rec.notes && (
                          <p className="text-xs text-ink-muted bg-subtle rounded-xl px-3 py-2">
                            {rec.notes}
                          </p>
                        )}

                        <div className="pt-2 border-t border-line/70 flex items-center justify-between text-[11px] text-ink-subtle">
                          <span className="truncate">{rec.createdByName}</span>
                          <span className="font-mono shrink-0">
                            {formatDateTimeId(rec.createdAt)}
                          </span>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: EKSPOR */}
          {activeNav === 'export' && (
            <div className="px-3 sm:px-5 lg:px-6 py-4 space-y-4 animate-view-enter">
              <section className="rounded-2xl border border-line bg-surface p-4 sm:p-5 shadow-xs space-y-4">
                <div>
                  <h2 className="text-base font-bold text-ink">
                    Ekspor Excel Press-Test
                  </h2>
                  <p className="text-xs text-ink-muted mt-0.5">
                    Pilih rentang tanggal dan filter, lalu unduh laporan dalam format `.xlsx`.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  <div>
                    <label
                      htmlFor="pt-exp-start"
                      className="block text-[11px] font-semibold text-ink-muted mb-1"
                    >
                      Dari Tanggal
                    </label>
                    <input
                      id="pt-exp-start"
                      type="date"
                      value={expStartDate}
                      onChange={(e) => setExpStartDate(e.target.value)}
                      className="w-full min-h-[40px] px-3 text-xs font-mono border border-line-strong rounded-xl bg-input text-ink"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="pt-exp-end"
                      className="block text-[11px] font-semibold text-ink-muted mb-1"
                    >
                      Sampai Tanggal
                    </label>
                    <input
                      id="pt-exp-end"
                      type="date"
                      value={expEndDate}
                      onChange={(e) => setExpEndDate(e.target.value)}
                      className="w-full min-h-[40px] px-3 text-xs font-mono border border-line-strong rounded-xl bg-input text-ink"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="pt-exp-machine"
                      className="block text-[11px] font-semibold text-ink-muted mb-1"
                    >
                      Mesin
                    </label>
                    <select
                      id="pt-exp-machine"
                      value={expMachine}
                      onChange={(e) => setExpMachine(e.target.value)}
                      className="w-full min-h-[40px] px-3 text-xs border border-line-strong rounded-xl bg-input text-ink"
                    >
                      <option value="ALL">Semua Mesin</option>
                      {exportMachineOptions.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="pt-exp-cat"
                      className="block text-[11px] font-semibold text-ink-muted mb-1"
                    >
                      Kategori
                    </label>
                    <select
                      id="pt-exp-cat"
                      value={expCategory}
                      onChange={(e) =>
                        setExpCategory(e.target.value as PressTestCategory | 'ALL')
                      }
                      className="w-full min-h-[40px] px-3 text-xs border border-line-strong rounded-xl bg-input text-ink"
                    >
                      <option value="ALL">Semua Kategori</option>
                      {PRESS_TEST_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="pt-exp-status"
                      className="block text-[11px] font-semibold text-ink-muted mb-1"
                    >
                      Status
                    </label>
                    <select
                      id="pt-exp-status"
                      value={expStatus}
                      onChange={(e) =>
                        setExpStatus(e.target.value as 'ALL' | 'OK' | 'LEAK')
                      }
                      className="w-full min-h-[40px] px-3 text-xs border border-line-strong rounded-xl bg-input text-ink"
                    >
                      <option value="ALL">Semua Status</option>
                      <option value="OK">OK (Nihil)</option>
                      <option value="LEAK">Ada Bocor</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={loadingExport}
                    onClick={() => void handleLoadExport()}
                    className="min-h-[42px] px-4 rounded-xl border border-line-strong bg-subtle hover:bg-elevated text-xs sm:text-sm font-semibold text-ink transition-all active:scale-[0.97]"
                  >
                    {loadingExport ? 'Memuat...' : 'Terapkan Filter'}
                  </button>
                  <button
                    type="button"
                    disabled={exportingXlsx || filteredExportRecords.length === 0}
                    onClick={() => void handleExportExcel()}
                    className="min-h-[42px] px-5 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-sm transition-all active:scale-[0.97]"
                  >
                    <Download className="w-4 h-4" />
                    <span>
                      {exportingXlsx
                        ? 'Menyiapkan...'
                        : `Unduh Excel (${filteredExportRecords.length})`}
                    </span>
                  </button>
                </div>
              </section>

              <section className="rounded-2xl border border-line bg-surface shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-subtle border-b border-line text-ink-muted">
                      <tr>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Tanggal</th>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Shift</th>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Mesin</th>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Varian</th>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Kategori</th>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Turunan</th>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Status</th>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Detail Bocor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {loadingExport ? (
                        <tr>
                          <td colSpan={8} className="px-4 py-8 text-center text-ink-muted">
                            Memuat pratinjau...
                          </td>
                        </tr>
                      ) : filteredExportRecords.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="px-4 py-8 text-center text-ink-muted">
                            Tidak ada data pada rentang filter ini.
                          </td>
                        </tr>
                      ) : (
                        filteredExportRecords.map((r) => (
                          <tr key={r.id} className="hover:bg-hover">
                            <td className="px-3 py-2.5 font-mono whitespace-nowrap">
                              {r.reportDate}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">{r.shift}</td>
                            <td className="px-3 py-2.5 font-mono font-semibold whitespace-nowrap">
                              {r.machine}
                            </td>
                            <td className="px-3 py-2.5 min-w-[160px]">{r.variant}</td>
                            <td className="px-3 py-2.5 whitespace-nowrap">{r.category}</td>
                            <td className="px-3 py-2.5 font-mono text-center">
                              {r.turunanCount}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <span
                                  className={`font-semibold ${
                                    r.hasLeak
                                      ? 'text-[#9F2433] dark:text-[#F2A6B0]'
                                      : 'text-[#115E46] dark:text-[#8CD9BC]'
                                  }`}
                                >
                                  {r.hasLeak ? 'Ada Bocor' : 'OK (Nihil)'}
                                </span>
                                <SyncStatusBadge status={r.syncStatus} compact />
                              </div>
                            </td>
                            <td className="px-3 py-2.5 min-w-[160px] font-mono">
                              {r.hasLeak ? formatPressTestLeaksSummary(r) : '-'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* TAB 3: PROFIL */}
          {activeNav === 'profile' && (
            <div className="px-3 sm:px-5 lg:px-6 py-4 space-y-4 max-w-2xl animate-view-enter">
              <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs space-y-4">
                <div className="flex items-center gap-3.5">
                  <UserAvatar
                    photoURL={currentUser.photoURL}
                    fullName={currentUser.fullName}
                    email={currentUser.email}
                    size="lg"
                  />
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-ink truncate">
                      {currentUser.fullName}
                    </h2>
                    <p className="text-xs font-mono text-ink-muted truncate">
                      {currentUser.email}
                    </p>
                    <p className="mt-1 inline-flex items-center px-2 py-0.5 rounded-lg bg-accent-soft text-accent-text text-[11px] font-bold">
                      {formatRoleDisplayLabel(currentUser.role)}
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-line flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={syncingPhoto}
                    onClick={() => void handleSyncPhoto()}
                    className="min-h-[40px] px-4 rounded-xl border border-line-strong bg-subtle hover:bg-elevated text-xs font-semibold text-ink inline-flex items-center gap-2 transition-all"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${syncingPhoto ? 'animate-spin' : ''}`}
                    />
                    <span>
                      {syncingPhoto ? 'Menyinkronkan...' : 'Sinkronkan Foto Google'}
                    </span>
                  </button>
                </div>
              </section>

              {canSwitchApp && (
                <button
                  type="button"
                  onClick={onSwitchToSelector}
                  className="w-full rounded-2xl border border-line bg-surface hover:bg-hover p-4 shadow-xs flex items-center justify-between gap-3 text-left transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-accent-soft text-accent-text inline-flex items-center justify-center">
                      <LayoutGrid className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-ink">
                        Ganti Aplikasi
                      </p>
                      <p className="text-xs text-ink-muted">
                        Kembali ke halaman Pilih Aplikasi (Military &amp; Stability / Press-Test).
                      </p>
                    </div>
                  </div>
                </button>
              )}

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setActiveNav('admin')}
                  className="w-full rounded-2xl border border-line bg-surface hover:bg-hover p-4 shadow-xs flex items-center justify-between gap-3 text-left transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-accent-soft text-accent-text inline-flex items-center justify-center">
                      <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-ink">
                        Persetujuan Pengguna (Admin)
                      </p>
                      <p className="text-xs text-ink-muted">
                        Setujui akun dan atur peran Operator, Pengawas, atau Supervisor.
                      </p>
                    </div>
                  </div>
                </button>
              )}

              <section className="rounded-2xl border border-line bg-surface p-4 shadow-xs">
                {!confirmingLogout ? (
                  <button
                    type="button"
                    onClick={() => setConfirmingLogout(true)}
                    className="w-full min-h-[44px] rounded-xl border border-[#F0C2C8] dark:border-[#4D232A] bg-[#FDF0F1] dark:bg-[#2B1519] text-[#9F2433] dark:text-[#F2A6B0] text-sm font-bold inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Keluar dari Akun</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setConfirmingLogout(false)}
                      className="min-h-[44px] px-4 rounded-xl border border-line-strong bg-surface text-sm font-semibold text-ink"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={onLogout}
                      className="min-h-[44px] flex-1 rounded-xl bg-[#BE123C] text-white text-sm font-bold"
                    >
                      Ya, Keluar Sekarang
                    </button>
                  </div>
                )}
              </section>
            </div>
          )}

          {activeNav === 'admin' && isAdmin && (
            <div className="animate-view-enter">
              <AdminView currentUser={currentUser} />
            </div>
          )}
        </main>
      </div>

      {/* Floating Input Button (Beranda only) */}
      {activeNav === 'home' && !formOpen && (
        <button
          type="button"
          onClick={() => {
            setEditingRecord(null);
            setFormOpen(true);
          }}
          aria-label="Input Press Test Baru"
          title="Input Press Test Baru"
          data-testid="pt-fab-input"
          className="animate-modal-up fixed bottom-[72px] right-4 md:bottom-6 md:right-6 z-30 w-13 h-13 rounded-full bg-accent hover:bg-accent-hover hover:scale-[1.04] active:scale-[0.95] text-white shadow-lg shadow-accent/30 dark:shadow-black/60 flex items-center justify-center transition-transform duration-200"
        >
          <Plus className="w-6 h-6 stroke-[2.5]" />
        </button>
      )}

      {/* Mobile Bottom Nav — EXACTLY 3 TABS: Beranda, Ekspor, Profil */}
      <nav
        aria-label="Navigasi Mobile Press-Test"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-surface/95 backdrop-blur-md border-t border-line shadow-[0_-4px_16px_rgba(13,18,19,0.06)] dark:shadow-[0_-4px_20px_rgba(0,0,0,0.45)] grid grid-cols-3 items-center overflow-hidden"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-1/3 transition-transform duration-250 ease-[cubic-bezier(0.16,1,0.3,1)]"
          style={{ transform: `translateX(${activePrimaryIndex * 100}%)` }}
        >
          <div className="h-full w-full bg-accent-soft relative">
            <span className="absolute top-0 left-4 right-4 h-[2.5px] rounded-b-full bg-accent" />
          </div>
        </div>

        {PT_TABS.map((item) => {
          const Icon = item.icon;
          const active =
            activeNav === item.id ||
            (item.id === 'profile' && activeNav === 'admin');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveNav(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative z-10 min-h-[54px] flex flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] transition-colors active:scale-[0.96] ${
                active
                  ? 'text-accent-text font-bold'
                  : 'text-ink-muted font-medium hover:text-ink'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 transition-transform ${
                  active ? '-translate-y-0.5 scale-110' : ''
                }`}
              />
              <span className="truncate max-w-full leading-tight">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Input / Edit Bottom Sheet */}
      <PressTestFormSheet
        open={formOpen}
        editingRecord={editingRecord}
        customMachines={customMachines}
        saving={saving}
        onClose={() => {
          setFormOpen(false);
          setEditingRecord(null);
        }}
        onSubmit={handleSaveRecord}
      />

      {/* Delete Confirm Sheet (2.5s Hold) */}
      <DeleteConfirmSheet
        open={Boolean(pendingDelete)}
        title="Hapus Data Press-Test?"
        description={
          pendingDelete
            ? `Data ${pendingDelete.machine} (${pendingDelete.reportDate} · ${pendingDelete.shift}) akan dihapus permanen.`
            : ''
        }
        isDeleting={deleting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={handleConfirmDelete}
      />

      {/* Fullscreen Photo Preview */}
      {previewPhoto &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] bg-black/85 flex items-center justify-center p-4"
            onClick={() => setPreviewPhoto(null)}
          >
            <button
              type="button"
              onClick={() => setPreviewPhoto(null)}
              aria-label="Tutup pratinjau foto"
              className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white inline-flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={previewPhoto}
              alt="Pratinjau foto bukti kebocoran"
              className="max-w-full max-h-[85vh] rounded-xl object-contain"
              onClick={(e) => e.stopPropagation()}
            />
          </div>,
          document.body
        )}

      <OfflineIndicator
        userId={currentUser.id}
        onRetrySync={() => void handleRetryOfflineSync(false)}
      />
    </div>
  );
}
