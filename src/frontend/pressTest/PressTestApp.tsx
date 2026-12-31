import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Home,
  LayoutDashboard,
  LogOut,
  Moon,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Sun,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type {
  MachineItem,
  ProductVariant,
  UserProfile,
} from '../../shared/types/handover';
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
  updatePressTestFirebase,
} from '../../backend/services';
import {
  canEditOrDeletePressTest,
  computePressTestSummary,
  filterPressTests,
  filterPressTestsForOperationalDay,
  formatRoleDisplayLabel,
  formatShortDateId,
} from '../../domain/pressTest/pressTestLogic';
import {
  formatDateTimeId,
  formatDisplayDate,
  getCurrentShiftStatus,
  getOperationalDateString,
} from '../../domain/handover/handoverLogic';
import { getExportDefaultDateRange } from '../../domain/handover/queryWindow';
import { mergePressTestsWithPending } from '../../domain/offline/offlineQueue';
import type { MonthlyBackupReminder } from '../../domain/backup/monthlyBackup';
import { SettingsView } from '../pages/SettingsView';
import { BackupReminderBanner } from '../ui/BackupReminderBanner';
import { DeleteConfirmSheet } from '../ui/DeleteConfirmSheet';
import { OfflineIndicator } from '../ui/OfflineIndicator';
import { SyncStatusBadge } from '../ui/SyncStatusBadge';
import { UserAvatar } from '../ui/UserAvatar';
import { PressTestFormSheet } from './PressTestFormSheet';
import { PressTestLogo } from './PressTestLogo';

interface PressTestExportWindow {
  startDate: string;
  endDate: string;
  machine: string;
  category: PressTestCategory | 'ALL';
  status: 'ALL' | 'OK' | 'LEAK';
}

function arePressTestExportWindowsEqual(
  a: PressTestExportWindow,
  b: PressTestExportWindow | null
): boolean {
  if (!b) return false;
  return (
    a.startDate === b.startDate &&
    a.endDate === b.endDate &&
    a.machine === b.machine &&
    a.category === b.category &&
    a.status === b.status
  );
}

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
  variants?: readonly ProductVariant[];
  machines?: readonly MachineItem[];
  variantsLoaded?: boolean;
  machinesLoaded?: boolean;
  onRequestLoadVariants?: () => Promise<void> | void;
  onRequestLoadMachines?: () => Promise<void> | void;
  isDark: boolean;
  onToggleTheme: () => void;
  onLogout: () => void;
  onUserUpdated: (user: UserProfile) => void;
  onVariantsChanged?: () => void;
  onMachinesChanged?: () => void;
  onSwitchToSelector?: () => void;
  dueBackupReminder?: MonthlyBackupReminder | null;
  onOpenBackup?: (targetMonth: string) => void;
}

export function PressTestApp({
  currentUser,
  customMachines,
  variants = [],
  machines,
  variantsLoaded = true,
  machinesLoaded = true,
  onRequestLoadVariants,
  onRequestLoadMachines,
  isDark,
  onToggleTheme,
  onLogout,
  onUserUpdated,
  onVariantsChanged,
  onMachinesChanged,
  onSwitchToSelector,
  dueBackupReminder = null,
  onOpenBackup,
}: PressTestAppProps) {
  const canSwitchApp = Boolean(onSwitchToSelector);
  const canExport = currentUser.role !== 'operator' && currentUser.role !== 'tamu';
  const visibleTabs = useMemo(
    () => (canExport ? PT_TABS : PT_TABS.filter((t) => t.id !== 'export')),
    [canExport]
  );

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

  // Export state (mirrors Military ExportView — explicit Apply gate, zero auto-fetch flicker)
  const [expStartDate, setExpStartDate] = useState(defaultMonth.startDate);
  const [expEndDate, setExpEndDate] = useState(defaultMonth.endDate);
  const [expMachine, setExpMachine] = useState('ALL');
  const [expCategory, setExpCategory] = useState<PressTestCategory | 'ALL'>('ALL');
  const [expStatus, setExpStatus] = useState<'ALL' | 'OK' | 'LEAK'>('ALL');
  const [appliedExportWindow, setAppliedExportWindow] =
    useState<PressTestExportWindow | null>(null);
  const [loadedExportRange, setLoadedExportRange] = useState<{
    startDate: string;
    endDate: string;
  } | null>(null);
  const [expRecords, setExpRecords] = useState<PressTestRecord[]>([]);
  const [loadingExport, setLoadingExport] = useState(false);
  const [exportingXlsx, setExportingXlsx] = useState(false);
  const [exportStatusMsg, setExportStatusMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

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

  // Guard: Operator/Tamu tidak boleh mengakses tab Ekspor
  useEffect(() => {
    if (!canExport && activeNav === 'export') {
      setActiveNav('home');
    }
  }, [canExport, activeNav]);

  // Lazy-load machine catalog only when Export tab opens (no auto-querying monthly records)
  useEffect(() => {
    if (activeNav !== 'export' || !canExport) return;
    if (!machinesLoaded && onRequestLoadMachines) {
      void onRequestLoadMachines();
    }
  }, [activeNav, canExport, machinesLoaded, onRequestLoadMachines]);

  // Lazy-load machine catalog only when the input form is opened
  useEffect(() => {
    if (!formOpen || machinesLoaded || !onRequestLoadMachines) return;
    void onRequestLoadMachines();
  }, [formOpen, machinesLoaded, onRequestLoadMachines]);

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

  async function handleApplyExportFilters(forceReload = false) {
    if (loadingExport || exportingXlsx) return;
    setExportStatusMsg(null);

    if (expStartDate && expEndDate && expStartDate > expEndDate) {
      setExportStatusMsg({
        ok: false,
        text: 'Rentang tanggal tidak valid: tanggal mulai tidak boleh melebihi tanggal akhir.',
      });
      return;
    }

    const nextWindow: PressTestExportWindow = {
      startDate: expStartDate,
      endDate: expEndDate,
      machine: expMachine,
      category: expCategory,
      status: expStatus,
    };

    const rangeMatchesCache =
      !forceReload &&
      loadedExportRange !== null &&
      loadedExportRange.startDate === expStartDate &&
      loadedExportRange.endDate === expEndDate;

    if (rangeMatchesCache) {
      setAppliedExportWindow(nextWindow);
      return;
    }

    setLoadingExport(true);
    try {
      const res = await loadPressTestsByDateRangeFirebase(expStartDate, expEndDate);
      if (res.error) {
        setExportStatusMsg({ ok: false, text: res.error });
        return;
      }
      setExpRecords(res.records);
      setLoadedExportRange({ startDate: expStartDate, endDate: expEndDate });
      setAppliedExportWindow(nextWindow);
    } finally {
      setLoadingExport(false);
    }
  }

  function handleResetExportFilters() {
    setExportStatusMsg(null);
    setExpStartDate(defaultMonth.startDate);
    setExpEndDate(defaultMonth.endDate);
    setExpMachine('ALL');
    setExpCategory('ALL');
    setExpStatus('ALL');
    setAppliedExportWindow(null);
  }

  function handleOpenExportDatePicker(target: HTMLInputElement) {
    try {
      (target as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
    } catch {
      // Abaikan jika browser tidak mendukung showPicker()
    }
  }

  async function handleExportExcel() {
    if (!isExportFilterApplied || loadingExport || exportingXlsx) return;
    setExportStatusMsg(null);
    const filtered = filteredExportRecords;
    if (filtered.length === 0) {
      setExportStatusMsg({
        ok: false,
        text: 'Tidak ada data Press-Test yang sesuai filter untuk diekspor.',
      });
      return;
    }
    setExportingXlsx(true);
    try {
      const { downloadPressTestExcel } = await import(
        '../../domain/pressTest/pressTestExcelExport'
      );
      const filename = downloadPressTestExcel(filtered, expStartDate, expEndDate);
      setExportStatusMsg({
        ok: true,
        text: `File "${filename}" berhasil diunduh (${filtered.length} baris pengujian).`,
      });
    } catch {
      setExportStatusMsg({
        ok: false,
        text: 'Gagal mengunduh file Excel Press-Test (.xlsx).',
      });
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

  const currentExportWindow: PressTestExportWindow = useMemo(
    () => ({
      startDate: expStartDate,
      endDate: expEndDate,
      machine: expMachine,
      category: expCategory,
      status: expStatus,
    }),
    [expStartDate, expEndDate, expMachine, expCategory, expStatus]
  );

  const isExportFilterApplied = useMemo(
    () => arePressTestExportWindowsEqual(currentExportWindow, appliedExportWindow),
    [currentExportWindow, appliedExportWindow]
  );

  const mergedExportRecords = useMemo(() => {
    const matchingPending = pendingRecords.filter(
      (r) =>
        (!expStartDate || r.reportDate >= expStartDate) &&
        (!expEndDate || r.reportDate <= expEndDate)
    );
    return mergePressTestsWithPending(expRecords, matchingPending);
  }, [expRecords, pendingRecords, expStartDate, expEndDate]);

  const filteredExportRecords = useMemo(() => {
    if (!isExportFilterApplied) return [];
    return filterPressTests(mergedExportRecords, {
      machine: expMachine,
      category: expCategory,
      status: expStatus,
    });
  }, [isExportFilterApplied, mergedExportRecords, expMachine, expCategory, expStatus]);

  const exportSummary = useMemo(
    () => computePressTestSummary(filteredExportRecords),
    [filteredExportRecords]
  );

  const exportMachineOptions = useMemo(() => {
    const names = new Set<string>(customMachines);
    for (const r of mergedExportRecords) names.add(r.machine);
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [customMachines, mergedExportRecords]);

  const hasActiveExportFilters =
    expStartDate !== defaultMonth.startDate ||
    expEndDate !== defaultMonth.endDate ||
    expMachine !== 'ALL' ||
    expCategory !== 'ALL' ||
    expStatus !== 'ALL';

  const rawPrimaryIndex = visibleTabs.findIndex((t) => activeNav === t.id);
  const activePrimaryIndex = Math.max(0, rawPrimaryIndex);
  const activeLabel =
    visibleTabs.find((t) => t.id === activeNav)?.label ?? 'Beranda';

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
            {visibleTabs.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (formOpen && !saving) {
                      setFormOpen(false);
                      setEditingRecord(null);
                    }
                    setActiveNav(item.id);
                  }}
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
              <Home className="w-4 h-4 text-accent-text" />
              <span>HOME</span>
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
            {formOpen ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setFormOpen(false);
                  setEditingRecord(null);
                }}
                aria-label="Kembali ke Beranda"
                title="Kembali"
                className="w-9 h-9 -ml-1.5 rounded-xl hover:bg-hover active:scale-[0.96] disabled:opacity-50 text-ink flex items-center justify-center shrink-0 transition-all"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : (
              <PressTestLogo size={38} className="md:hidden" />
            )}
            <div className="min-w-0 leading-tight">
              <h1 className="text-sm sm:text-base font-bold tracking-tight truncate text-ink">
                {formOpen ? (
                  editingRecord ? 'Edit Press Test' : 'Input Press Test'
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
            {canSwitchApp && (
              <button
                type="button"
                onClick={onSwitchToSelector}
                aria-label="HOME"
                title="HOME"
                data-testid="pt-switch-app-btn"
                className="min-h-[38px] min-w-[38px] rounded-xl border border-line-strong bg-surface hover:bg-hover text-ink shadow-xs inline-flex items-center justify-center transition-all active:scale-[0.96]"
              >
                <Home className="w-4 h-4 text-accent-text" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (activeNav === 'export') {
                  void handleApplyExportFilters(true);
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
          {dueBackupReminder && onOpenBackup && (
            <BackupReminderBanner
              variant="inline"
              reminder={dueBackupReminder}
              onOpenBackup={onOpenBackup}
              testId="pt-backup-reminder-banner"
            />
          )}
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
                  className="rounded-2xl border border-[#B6DBD4] dark:border-[#224B47] bg-surface min-h-[220px] p-10 flex flex-col items-center justify-center gap-3 text-center"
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
                    Data hari sebelumnya dapat dilihat di menu Ekspor.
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

          {/* TAB 2: EKSPOR (disembunyikan untuk Operator & Tamu — identik dengan mekanik & tampilan Ekspor Military) */}
          {activeNav === 'export' && canExport && (
            <div className="w-full animate-view-enter">
              {/* Uniform Filter Bar */}
              <div className="bg-surface border-b border-line shadow-xs dark:shadow-black/25">
                <div className="w-full px-3 sm:px-5 lg:px-6 py-3 space-y-2.5">
                  {/* Row 1: Dari | S/d */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="relative min-w-0">
                      <input
                        id="pt-exp-start"
                        aria-label="Dari Tanggal"
                        type="date"
                        value={expStartDate}
                        onClick={(e) => handleOpenExportDatePicker(e.currentTarget)}
                        onChange={(e) => {
                          setExportStatusMsg(null);
                          setExpStartDate(e.target.value);
                        }}
                        className="peer absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                      />
                      <div className="min-h-[40px] px-3 py-1.5 rounded-xl border border-line-strong bg-surface shadow-xs dark:shadow-black/25 peer-focus-visible:ring-2 peer-focus-visible:ring-accent/25 peer-focus-visible:border-accent flex items-center justify-between gap-2 transition-colors">
                        <span
                          className={`text-xs sm:text-sm truncate ${
                            expStartDate
                              ? 'font-mono font-semibold text-ink'
                              : 'text-ink-subtle font-medium'
                          }`}
                        >
                          {expStartDate ? formatDisplayDate(expStartDate) : 'Dari'}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {expStartDate && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExportStatusMsg(null);
                                setExpStartDate('');
                              }}
                              aria-label="Hapus tanggal mulai"
                              className="relative z-20 w-5 h-5 rounded-full text-ink-subtle hover:text-ink hover:bg-hover inline-flex items-center justify-center"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                          <ChevronDown
                            className="w-4 h-4 text-ink-muted pointer-events-none"
                            aria-hidden="true"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="relative min-w-0">
                      <input
                        id="pt-exp-end"
                        aria-label="Sampai Tanggal"
                        type="date"
                        value={expEndDate}
                        onClick={(e) => handleOpenExportDatePicker(e.currentTarget)}
                        onChange={(e) => {
                          setExportStatusMsg(null);
                          setExpEndDate(e.target.value);
                        }}
                        className="peer absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                      />
                      <div className="min-h-[40px] px-3 py-1.5 rounded-xl border border-line-strong bg-surface shadow-xs dark:shadow-black/25 peer-focus-visible:ring-2 peer-focus-visible:ring-accent/25 peer-focus-visible:border-accent flex items-center justify-between gap-2 transition-colors">
                        <span
                          className={`text-xs sm:text-sm truncate ${
                            expEndDate
                              ? 'font-mono font-semibold text-ink'
                              : 'text-ink-subtle font-medium'
                          }`}
                        >
                          {expEndDate ? formatDisplayDate(expEndDate) : 'S/d'}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {expEndDate && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExportStatusMsg(null);
                                setExpEndDate('');
                              }}
                              aria-label="Hapus tanggal akhir"
                              className="relative z-20 w-5 h-5 rounded-full text-ink-subtle hover:text-ink hover:bg-hover inline-flex items-center justify-center"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                          <ChevronDown
                            className="w-4 h-4 text-ink-muted pointer-events-none"
                            aria-hidden="true"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Row 2: Mesin | Kat | Status */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    <div className="relative min-w-0 flex items-center min-h-[40px] px-3 rounded-xl border border-line-strong bg-surface shadow-xs dark:shadow-black/25 focus-within:ring-2 focus-within:ring-accent/25 focus-within:border-accent transition-colors">
                      <span className="text-xs sm:text-sm text-ink-subtle mr-1.5 shrink-0 select-none">
                        Mesin:
                      </span>
                      <select
                        id="pt-exp-machine"
                        aria-label="Filter Mesin"
                        value={expMachine}
                        onChange={(e) => {
                          setExportStatusMsg(null);
                          setExpMachine(e.target.value);
                        }}
                        className="w-full min-w-0 appearance-none bg-transparent pr-5 py-1.5 text-xs sm:text-sm font-medium text-ink focus:outline-none truncate cursor-pointer"
                      >
                        <option value="ALL">Semua Mesin</option>
                        {exportMachineOptions.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        className="w-4 h-4 text-ink-muted pointer-events-none shrink-0 -ml-4"
                        aria-hidden="true"
                      />
                    </div>

                    <div className="relative min-w-0 flex items-center min-h-[40px] px-3 rounded-xl border border-line-strong bg-surface shadow-xs dark:shadow-black/25 focus-within:ring-2 focus-within:ring-accent/25 focus-within:border-accent transition-colors">
                      <span className="text-xs sm:text-sm text-ink-subtle mr-1.5 shrink-0 select-none">
                        Kat:
                      </span>
                      <select
                        id="pt-exp-cat"
                        aria-label="Filter Kategori"
                        value={expCategory}
                        onChange={(e) => {
                          setExportStatusMsg(null);
                          setExpCategory(e.target.value as PressTestCategory | 'ALL');
                        }}
                        className="w-full min-w-0 appearance-none bg-transparent pr-5 py-1.5 text-xs sm:text-sm font-medium text-ink focus:outline-none truncate cursor-pointer"
                      >
                        <option value="ALL">Semua Kategori</option>
                        {PRESS_TEST_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        className="w-4 h-4 text-ink-muted pointer-events-none shrink-0 -ml-4"
                        aria-hidden="true"
                      />
                    </div>

                    <div className="col-span-2 sm:col-span-1 relative min-w-0 flex items-center min-h-[40px] px-3 rounded-xl border border-line-strong bg-surface shadow-xs dark:shadow-black/25 focus-within:ring-2 focus-within:ring-accent/25 focus-within:border-accent transition-colors">
                      <span className="text-xs sm:text-sm text-ink-subtle mr-1.5 shrink-0 select-none">
                        Status:
                      </span>
                      <select
                        id="pt-exp-status"
                        aria-label="Filter Status"
                        value={expStatus}
                        onChange={(e) => {
                          setExportStatusMsg(null);
                          setExpStatus(e.target.value as 'ALL' | 'OK' | 'LEAK');
                        }}
                        className="w-full min-w-0 appearance-none bg-transparent pr-5 py-1.5 text-xs sm:text-sm font-medium text-ink focus:outline-none truncate cursor-pointer"
                      >
                        <option value="ALL">Semua Status</option>
                        <option value="OK">OK (Nihil)</option>
                        <option value="LEAK">Ada Bocor</option>
                      </select>
                      <ChevronDown
                        className="w-4 h-4 text-ink-muted pointer-events-none shrink-0 -ml-4"
                        aria-hidden="true"
                      />
                    </div>
                  </div>

                  {/* Row 3: Count Indicator | Reset & Apply Button */}
                  <div className="pt-2 border-t border-line flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        aria-hidden="true"
                        className="w-2 h-2 rounded-full bg-accent shrink-0"
                      />
                      <p className="text-xs text-ink-muted tabular-nums truncate">
                        {loadingExport ? (
                          <span>Memuat data ekspor...</span>
                        ) : !isExportFilterApplied ? (
                          <span>Filter belum diterapkan</span>
                        ) : (
                          <>
                            <span className="font-bold text-ink">
                              {filteredExportRecords.length}
                            </span>{' '}
                            siap ekspor
                          </>
                        )}
                      </p>
                      {hasActiveExportFilters && (
                        <button
                          type="button"
                          onClick={handleResetExportFilters}
                          aria-label="Reset Filter"
                          title="Reset Filter"
                          className="w-7 h-7 rounded-full border border-line-strong bg-subtle hover:bg-hover text-ink-muted hover:text-accent-text active:scale-[0.95] inline-flex items-center justify-center shrink-0 transition-all"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {(!isExportFilterApplied || loadingExport) && (
                      <button
                        type="button"
                        disabled={loadingExport || exportingXlsx}
                        onClick={() => void handleApplyExportFilters()}
                        data-testid="pt-export-apply-filters-btn"
                        className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-semibold shadow-xs active:scale-[0.97] transition-all whitespace-nowrap shrink-0"
                      >
                        {loadingExport ? 'Memuat...' : 'Terapkan Filter'}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Export Summary Card (tanpa preview tabel) */}
              <div className="w-full px-3 sm:px-5 lg:px-6 py-3 sm:py-4 space-y-4">
                {exportStatusMsg && (
                  <div
                    role="status"
                    className={`animate-toast-enter p-3.5 rounded-2xl border shadow-xs text-xs sm:text-sm ${
                      exportStatusMsg.ok
                        ? 'bg-[#E9F6F0] border-[#B6DFCD] text-[#115E46] dark:bg-[#122921] dark:border-[#224A3B] dark:text-[#8CD9BC]'
                        : 'bg-[#FDF0F1] border-[#F0C2C8] text-[#9F2433] dark:bg-[#2B1519] dark:border-[#4D232A] dark:text-[#F2A6B0]'
                    }`}
                  >
                    {exportStatusMsg.text}
                  </div>
                )}

                <section className="rounded-2xl border border-line bg-surface shadow-xs dark:shadow-black/25 overflow-hidden">
                  <div className="px-4 py-2.5 sm:py-3 border-b border-line flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-ink text-sm">
                      Ringkasan Ekspor Excel (.xlsx)
                    </span>
                    <span className="font-mono text-xs text-ink-muted tabular-nums shrink-0">
                      {loadingExport
                        ? 'Menyinkronkan...'
                        : !isExportFilterApplied
                          ? 'Menunggu filter'
                          : `${filteredExportRecords.length} baris`}
                    </span>
                  </div>

                  {/* Summary Metrics Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-line bg-surface">
                    <div className="px-4 py-3.5">
                      <p className="text-xs font-medium text-ink-muted">Total Pengujian</p>
                      <p
                        className={`mt-1 font-mono text-lg sm:text-xl font-bold tabular-nums ${
                          isExportFilterApplied ? 'text-ink' : 'text-ink-subtle'
                        }`}
                      >
                        {isExportFilterApplied ? exportSummary.totalTests : '-'}
                      </p>
                    </div>
                    <div className="px-4 py-3.5">
                      <p className="text-xs font-medium text-ink-muted">OK (Nihil)</p>
                      <p
                        className={`mt-1 font-mono text-lg sm:text-xl font-bold tabular-nums ${
                          isExportFilterApplied
                            ? 'text-[#115E46] dark:text-[#8CD9BC]'
                            : 'text-ink-subtle'
                        }`}
                      >
                        {isExportFilterApplied ? exportSummary.okCount : '-'}
                      </p>
                    </div>
                    <div className="px-4 py-3.5">
                      <p className="text-xs font-medium text-ink-muted">Ada Bocor</p>
                      <p
                        className={`mt-1 font-mono text-lg sm:text-xl font-bold tabular-nums ${
                          isExportFilterApplied
                            ? 'text-[#9F2433] dark:text-[#F2A6B0]'
                            : 'text-ink-subtle'
                        }`}
                      >
                        {isExportFilterApplied ? exportSummary.leakCount : '-'}
                      </p>
                    </div>
                    <div className="px-4 py-3.5">
                      <p className="text-xs font-medium text-ink-muted">Total Turunan</p>
                      <p
                        className={`mt-1 font-mono text-lg sm:text-xl font-bold tabular-nums ${
                          isExportFilterApplied ? 'text-accent-text' : 'text-ink-subtle'
                        }`}
                      >
                        {isExportFilterApplied ? exportSummary.totalTurunan : '-'}
                      </p>
                    </div>
                  </div>

                  {/* Excel (.xlsx) Export Footer */}
                  <div className="px-4 py-3 border-t border-line bg-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    {!isExportFilterApplied ? (
                      <p className="text-xs text-ink-muted">
                        Wajib klik <span className="font-semibold text-ink">Terapkan Filter</span> terlebih dahulu untuk mengaktifkan tombol Unduh Excel.
                      </p>
                    ) : filteredExportRecords.length === 0 ? (
                      <p className="text-xs text-ink-muted">
                        Tidak ada data Press-Test yang sesuai filter untuk diekspor.
                      </p>
                    ) : (
                      <span className="hidden sm:block" aria-hidden="true" />
                    )}
                    <button
                      type="button"
                      disabled={
                        !isExportFilterApplied ||
                        loadingExport ||
                        exportingXlsx ||
                        filteredExportRecords.length === 0
                      }
                      onClick={() => void handleExportExcel()}
                      data-testid="pt-export-xlsx-btn"
                      className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-full bg-accent hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold shadow-md shadow-accent/25 dark:shadow-black/45 hover:shadow-lg active:scale-[0.98] inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap shrink-0"
                    >
                      {exportingXlsx ? (
                        <RefreshCw className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                      <span>
                        {exportingXlsx ? 'Menyiapkan File...' : 'Unduh Excel (.xlsx)'}
                      </span>
                    </button>
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* TAB 3: PROFIL (sama persis dengan halaman Profil Military & Stability) */}
          {activeNav === 'profile' && (
            <div className="animate-view-enter">
              <SettingsView
                currentUser={currentUser}
                variants={variants}
                machines={machines}
                variantsLoaded={variantsLoaded}
                machinesLoaded={machinesLoaded}
                onRequestLoadVariants={onRequestLoadVariants}
                onRequestLoadMachines={onRequestLoadMachines}
                onLogout={onLogout}
                onSwitchToSelector={canSwitchApp ? onSwitchToSelector : undefined}
                onUserUpdated={onUserUpdated}
                onVariantsChanged={onVariantsChanged}
                onMachinesChanged={onMachinesChanged}
              />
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

      {/* Mobile Bottom Nav — 3 tab untuk Admin/Supervisor/Pengawas, 2 tab (tanpa Ekspor) untuk Operator */}
      <nav
        aria-label="Navigasi Mobile Press-Test"
        className={`md:hidden fixed bottom-0 left-0 right-0 z-30 bg-surface/95 backdrop-blur-md border-t border-line shadow-[0_-4px_16px_rgba(13,18,19,0.06)] dark:shadow-[0_-4px_20px_rgba(0,0,0,0.45)] grid ${
          canExport ? 'grid-cols-3' : 'grid-cols-2'
        } items-center overflow-hidden`}
      >
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 left-0 ${
            canExport ? 'w-1/3' : 'w-1/2'
          } transition-transform duration-250 ease-[cubic-bezier(0.16,1,0.3,1)]`}
          style={{ transform: `translateX(${activePrimaryIndex * 100}%)` }}
        >
          <div className="h-full w-full bg-accent-soft relative">
            <span className="absolute top-0 left-4 right-4 h-[2.5px] rounded-b-full bg-accent" />
          </div>
        </div>

        {visibleTabs.map((item) => {
          const Icon = item.icon;
          const active = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (formOpen && !saving) {
                  setFormOpen(false);
                  setEditingRecord(null);
                }
                setActiveNav(item.id);
              }}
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

      {/* Full-Page Input / Edit Overlay (identik dengan form Military menutupi Beranda) */}
      {formOpen && (
        <div className="fixed inset-x-0 top-[60px] bottom-0 md:left-60 z-20 bg-canvas overflow-y-auto overscroll-contain px-0 pt-0 pb-24 md:pb-8">
          <div className="w-full animate-view-enter">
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
          </div>
        </div>
      )}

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
