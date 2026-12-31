import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  doc,
  onSnapshot,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Clock,
  FileSpreadsheet,
  Filter,
  History,
  Home,
  LayoutDashboard,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sun,
  User,
  X,
} from 'lucide-react';
import type {
  ActiveApp,
  HandoverFormInput,
  HandoverReport,
  HistoryFilters,
  MachineItem,
  NavSection,
  ProductVariant,
  UserProfile,
} from '../shared/types/handover';
import { auth, db } from '../backend/config/firebase';
import {
  attemptFirestoreClientRecovery,
  backfillActiveCasesIfNeeded,
  clearCachedUserProfile,
  clearDriveSession,
  clearLegacyDemoStorage,
  createBatchReportsFirebase,
  createReportFirebase,
  deleteReportFirebase,
  ensureFirebaseUserProfile,
  extractPhotoUrlFromFirebaseUser,
  flushOfflineQueue,
  getPendingMsReportsLocal,
  invalidateMachinesCache,
  invalidateProductVariantsCache,
  isFirestoreInternalAssertionError,
  loadDashboardReportsFirebase,
  loadExportReportsCacheFirstFirebase,
  loadHistoryReportsCacheFirstFirebase,
  loadMachinesFirebase,
  loadProductVariantsFirebase,
  normalizeApprovalStatus,
  normalizePhotoUrl,
  normalizeUserRole,
  PRIMARY_ADMIN_EMAIL,
  queryHistoryReportsFirebase,
  saveRoutineEscalationFirebase,
  signOutFirebase,
  subscribeActiveCasesFirebase,
  subscribeOfflineSync,
  subscribeRecentDashboardDeltaFirebase,
  updateReportFirebase,
} from '../backend/services';
import { AuthView } from './pages/AuthView';
import {
  extractMachineNames,
  mergeMachines,
} from '../domain/handover/machineCatalog';
import { canManageProductVariants } from '../domain/handover/variantCatalog';
import { DashboardView } from './pages/DashboardView';
import { HandoverFormView } from './pages/HandoverFormView';
import { HistoryView } from './pages/HistoryView';
import { SettingsView } from './pages/SettingsView';
import { AdminView } from './pages/AdminView';
import { AppSelectorView } from './pages/AppSelectorView';
import { BackupView } from './pages/BackupView';
import {
  canAccessBackup,
  canAccessMilitaryStability,
  canAccessPressTest,
  canUseAppSelector,
  getDefaultActiveApp,
  LAST_ACTIVE_APP_STORAGE_KEY,
  normalizeAllowedApps,
  normalizeDirectApp,
  resolveRestoredActiveApp,
} from '../domain/pressTest/pressTestLogic';
import { mergeReportsWithPending } from '../domain/offline/offlineQueue';

const ExportView = lazy(() =>
  import('./pages/ExportView').then((mod) => ({ default: mod.ExportView }))
);
const PressTestApp = lazy(() =>
  import('./pressTest/PressTestApp').then((mod) => ({ default: mod.PressTestApp }))
);
import { AppLoadingScreen } from './ui/AppLoadingScreen';
import { BackupReminderBanner } from './ui/BackupReminderBanner';
import { BrandLogo } from './ui/BrandLogo';
import { QualityOneLogo } from './ui/QualityOneLogo';
import { OfflineIndicator } from './ui/OfflineIndicator';
import { ReportDetailModal } from './ui/ReportDetailModal';
import { UserAvatar } from './ui/UserAvatar';
import {
  getCurrentDocumentScrollY,
  resetDocumentScrollPosition,
  setDocumentScrollPosition,
  useBodyScrollLock,
} from './hooks/useBodyScrollLock';
import { useDueBackupReminder } from './hooks/useDueBackupReminder';
import { useTheme } from './hooks/useTheme';
import {
  canDeleteReport,
  findMatchingEscalatedRoutineReport,
  formatDisplayDate,
  getCurrentShiftStatus,
  getOperationalDateString,
  isReadOnlyUser,
  mapAuthErrorMessage,
} from '../domain/handover/handoverLogic';
import {
  areReportListsEquivalent,
  buildHistoryQueryPlan,
  createDefaultHistoryFilters,
  getDashboardWindowStartDate,
  getExportDefaultDateRange,
  getRecentDashboardSyncStartDate,
  isExportFilterCoveredByFetchedRange,
  isReportInExportWindow,
  mergeReportsById,
  reconcileRecentDashboardDelta,
  type ExportQueryWindow,
} from '../domain/handover/queryWindow';
import {
  clearAllPersistentCaches,
  clearExportCache,
  doesReportMatchCachedHistoryKey,
  getBrowserLocalStorage,
  readActiveCasesCache,
  removeReportFromPersistentCaches,
  upsertReportsInPersistentCaches,
  writeDashboardCache,
} from '../domain/handover/reportCache';
import {
  createHistoryEntry,
  isAppHistoryEntry,
  updateHistoryEntryScroll,
  type AppHistoryEntry,
} from '../domain/handover/navigationHistory';
import type { BulkConflictMode } from '../domain/handover/dailyBulkParser';

const PRIMARY_TABS: {
  id: Exclude<NavSection, 'input' | 'admin'>;
  label: string;
  icon: typeof LayoutDashboard;
}[] = [
  { id: 'dashboard', label: 'Beranda', icon: LayoutDashboard },
  { id: 'history', label: 'Riwayat', icon: History },
  { id: 'export', label: 'Ekspor', icon: FileSpreadsheet },
  { id: 'settings', label: 'Profil', icon: User },
];

function readLastActiveApp(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(LAST_ACTIVE_APP_STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveLastActiveApp(app: ActiveApp): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAST_ACTIVE_APP_STORAGE_KEY, app);
  } catch {
    // Abaikan jika penyimpanan lokal dibatasi
  }
}

function clearLastActiveApp(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LAST_ACTIVE_APP_STORAGE_KEY);
  } catch {
    // Abaikan jika penyimpanan lokal dibatasi
  }
}

export default function App() {
  const { isDark, toggleTheme } = useTheme();
  const [initializing, setInitializing] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const [activeApp, setActiveApp] = useState<ActiveApp>('selector');
  const [selectorAdminOpen, setSelectorAdminOpen] = useState(false);
  const [selectorBackupOpen, setSelectorBackupOpen] = useState(false);
  const [backupTargetMonth, setBackupTargetMonth] = useState<string | null>(null);
  const [backupRefreshNonce, setBackupRefreshNonce] = useState(0);
  const [switchingApp, setSwitchingApp] = useState<ActiveApp | null>(null);
  const switchingTimerRef = useRef<number | null>(null);
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [dashboardWindowReports, setDashboardWindowReports] = useState<HandoverReport[]>([]);
  const [activeCaseReports, setActiveCaseReports] = useState<HandoverReport[]>([]);
  const [pendingMsReports, setPendingMsReports] = useState<HandoverReport[]>([]);
  const dashboardReports = useMemo(
    () =>
      mergeReportsWithPending(
        mergeReportsById(dashboardWindowReports, activeCaseReports),
        pendingMsReports
      ),
    [dashboardWindowReports, activeCaseReports, pendingMsReports]
  );
  const [historyReports, setHistoryReports] = useState<HandoverReport[]>([]);
  const [masterVariants, setMasterVariants] = useState<ProductVariant[]>([]);
  const [customMachines, setCustomMachines] = useState<MachineItem[]>([]);
  const mergedMachines = useMemo(
    () => mergeMachines(customMachines),
    [customMachines]
  );
  const allMachineNames = useMemo(
    () => extractMachineNames(mergedMachines),
    [mergedMachines]
  );
  const customMachineNames = useMemo(
    () => extractMachineNames(customMachines),
    [customMachines]
  );
  const [loadingDashboard, setLoadingDashboard] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [loadingMoreHistory, setLoadingMoreHistory] = useState(false);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [historyCursor, setHistoryCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [selectedReport, setSelectedReport] = useState<HandoverReport | null>(null);
  const [editingReport, setEditingReport] = useState<HandoverReport | null>(null);
  const [formPreset, setFormPreset] = useState<Partial<HandoverFormInput> | null>(null);

  const [historyFilters, setHistoryFilters] = useState<HistoryFilters>(() =>
    createDefaultHistoryFilters()
  );
  const [appliedHistoryFilters, setAppliedHistoryFilters] = useState<HistoryFilters>(() =>
    createDefaultHistoryFilters()
  );
  const [exportFilters, setExportFilters] = useState<ExportQueryWindow>(() => ({
    ...getExportDefaultDateRange(),
    machine: 'ALL',
    category: 'ALL',
  }));
  const [exportAppliedWindow, setExportAppliedWindow] = useState<ExportQueryWindow | null>(
    null
  );
  const [exportSnapshot, setExportSnapshot] = useState<{
    window: ExportQueryWindow;
    reports: HandoverReport[];
  } | null>(null);
  const [loadingExport, setLoadingExport] = useState(false);
  const [exportStatusMsg, setExportStatusMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [headerNow, setHeaderNow] = useState(() => new Date());
  const [checkingApproval, setCheckingApproval] = useState(false);
  const [refreshingHeader, setRefreshingHeader] = useState(false);
  const [viewRefreshNonce, setViewRefreshNonce] = useState(0);
  const [filterPanelOpen, setFilterPanelOpen] = useState(true);
  const inputScrollRef = useRef<HTMLDivElement | null>(null);
  const historySeqRef = useRef(0);
  const historyInitializedRef = useRef(false);
  const currentHistoryEntryRef = useRef<AppHistoryEntry>(
    createHistoryEntry('dashboard', 0)
  );
  const inAppStackRef = useRef<AppHistoryEntry[]>([createHistoryEntry('dashboard', 0)]);
  const pendingScrollRestoreRef = useRef<{ nav: NavSection; scrollY: number } | null>(null);
  const allKnownReports = useMemo(
    () => mergeReportsWithPending(mergeReportsById(dashboardReports, historyReports), pendingMsReports),
    [dashboardReports, historyReports, pendingMsReports]
  );
  const reportsRef = useRef<HandoverReport[]>(allKnownReports);
  reportsRef.current = allKnownReports;
  const activeNavRef = useRef<NavSection>(activeNav);
  activeNavRef.current = activeNav;
  const variantsLoadedRef = useRef(false);
  const machinesLoadedRef = useRef(false);
  const [variantsLoaded, setVariantsLoaded] = useState(false);
  const [machinesLoaded, setMachinesLoaded] = useState(false);
  const historyCacheRef = useRef<
    Map<
      string,
      {
        reports: HandoverReport[];
        lastDoc: QueryDocumentSnapshot<DocumentData> | null;
        hasMore: boolean;
      }
    >
  >(new Map());

  const isReadOnly = isReadOnlyUser(currentUser);
  const canAccessMs = Boolean(
    currentUser &&
      currentUser.approvalStatus === 'approved' &&
      canAccessMilitaryStability(currentUser)
  );
  const canAccessPt = Boolean(
    currentUser &&
      currentUser.approvalStatus === 'approved' &&
      canAccessPressTest(currentUser)
  );
  const canSwitchApps = Boolean(
    currentUser &&
      currentUser.approvalStatus === 'approved' &&
      canUseAppSelector(currentUser)
  );
  const isMsActive =
    canAccessMs && (activeApp === 'ms' || (!canAccessPt && !canSwitchApps));
  const canManageCatalog = canManageProductVariants(currentUser);
  const { dueReminder } = useDueBackupReminder(currentUser, backupRefreshNonce);
  const visibleMsTabs = useMemo(
    () => (isReadOnly ? PRIMARY_TABS.filter((t) => t.id !== 'export') : PRIMARY_TABS),
    [isReadOnly]
  );

  useBodyScrollLock(isMsActive && activeNav === 'input', { restoreScroll: false });

  useEffect(() => {
    if (activeNav === 'admin' || (isReadOnly && activeNav === 'export')) {
      setActiveNav('dashboard');
    }
  }, [isReadOnly, activeNav]);

  useEffect(() => {
    if (!currentUser || currentUser.approvalStatus !== 'approved') return;
    if (selectorBackupOpen && !canAccessBackup(currentUser)) {
      setSelectorBackupOpen(false);
    }
    if (activeApp === 'ms' && !canAccessMs) {
      const next = resolveRestoredActiveApp(currentUser, 'selector');
      saveLastActiveApp(next);
      setActiveApp(next);
    } else if (activeApp === 'press-test' && !canAccessPt) {
      const next = resolveRestoredActiveApp(currentUser, 'selector');
      saveLastActiveApp(next);
      setActiveApp(next);
    } else if (activeApp === 'selector' && !canSwitchApps) {
      const next = resolveRestoredActiveApp(currentUser, 'selector');
      if (next !== 'selector') {
        setSelectorAdminOpen(false);
        setSelectorBackupOpen(false);
        saveLastActiveApp(next);
        setActiveApp(next);
      }
    }
  }, [currentUser, activeApp, selectorBackupOpen, canAccessMs, canAccessPt, canSwitchApps]);

  const readActiveScrollY = useCallback((nav: NavSection = activeNavRef.current): number => {
    if (nav === 'input' && inputScrollRef.current) {
      return Math.max(0, Math.round(inputScrollRef.current.scrollTop));
    }
    return getCurrentDocumentScrollY();
  }, []);

  const syncCurrentHistoryScroll = useCallback((scrollY: number) => {
    const updated = updateHistoryEntryScroll(currentHistoryEntryRef.current, scrollY);
    if (updated === currentHistoryEntryRef.current) return;
    currentHistoryEntryRef.current = updated;
    const idx = inAppStackRef.current.findIndex((e) => e.seq === updated.seq);
    if (idx >= 0) {
      inAppStackRef.current[idx] = updated;
    }
    try {
      window.history.replaceState(updated, '');
    } catch {
      // Abaikan jika browser membatasi replaceState
    }
  }, []);

  const pushHistoryNavigation = useCallback(
    (
      nextNav: NavSection,
      options?: { modalReportId?: string | null; replace?: boolean }
    ) => {
      const currentY = readActiveScrollY(activeNavRef.current);
      syncCurrentHistoryScroll(currentY);

      if (options?.replace) {
        const replaced = createHistoryEntry(nextNav, currentHistoryEntryRef.current.seq, {
          modalReportId: options?.modalReportId ?? null,
          scrollY: nextNav === currentHistoryEntryRef.current.nav ? currentY : 0,
        });
        currentHistoryEntryRef.current = replaced;
        const idx = inAppStackRef.current.findIndex((e) => e.seq === replaced.seq);
        if (idx >= 0) {
          inAppStackRef.current[idx] = replaced;
        } else {
          inAppStackRef.current = [replaced];
        }
        try {
          window.history.replaceState(replaced, '');
        } catch {
          // Abaikan
        }
        return;
      }

      const nextSeq = historySeqRef.current + 1;
      historySeqRef.current = nextSeq;
      const nextEntry = createHistoryEntry(nextNav, nextSeq, {
        modalReportId: options?.modalReportId ?? null,
        scrollY: options?.modalReportId ? currentY : 0,
      });

      const currentIdx = inAppStackRef.current.findIndex(
        (e) => e.seq === currentHistoryEntryRef.current.seq
      );
      const baseStack =
        currentIdx >= 0 ? inAppStackRef.current.slice(0, currentIdx + 1) : inAppStackRef.current;
      inAppStackRef.current = [...baseStack, nextEntry];
      currentHistoryEntryRef.current = nextEntry;

      try {
        window.history.pushState(nextEntry, '');
      } catch {
        // Abaikan jika browser membatasi pushState
      }
    },
    [readActiveScrollY, syncCurrentHistoryScroll]
  );

  const scrollToPageTop = useCallback(() => {
    if (inputScrollRef.current) {
      inputScrollRef.current.scrollTop = 0;
      inputScrollRef.current.scrollLeft = 0;
    }
    resetDocumentScrollPosition();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prevRestoration =
      'scrollRestoration' in window.history ? window.history.scrollRestoration : null;
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    return () => {
      if (prevRestoration && 'scrollRestoration' in window.history) {
        window.history.scrollRestoration = prevRestoration;
      }
    };
  }, []);

  useEffect(() => {
    if (!isMsActive) {
      historyInitializedRef.current = false;
      return;
    }
    if (historyInitializedRef.current) return;
    historyInitializedRef.current = true;

    const existing = window.history.state;
    if (isAppHistoryEntry(existing)) {
      currentHistoryEntryRef.current = existing;
      inAppStackRef.current = [existing];
      historySeqRef.current = Math.max(historySeqRef.current, existing.seq);
      if (existing.scrollY > 0) {
        pendingScrollRestoreRef.current = { nav: existing.nav, scrollY: existing.scrollY };
      }
      setActiveNav(existing.nav);
      return;
    }

    const initial = createHistoryEntry(activeNavRef.current, 0, { scrollY: 0 });
    currentHistoryEntryRef.current = initial;
    inAppStackRef.current = [initial];
    try {
      window.history.replaceState(initial, '');
    } catch {
      // Abaikan
    }
  }, [isMsActive]);

  useEffect(() => {
    if (!isMsActive) return;

    const handlePopState = (event: PopStateEvent) => {
      const raw = event.state;
      if (!isAppHistoryEntry(raw)) return;

      currentHistoryEntryRef.current = raw;
      const existingIdx = inAppStackRef.current.findIndex((e) => e.seq === raw.seq);
      if (existingIdx === -1) {
        inAppStackRef.current = [...inAppStackRef.current, raw];
      }

      const matchedModal = raw.modalReportId
        ? reportsRef.current.find((r) => r.id === raw.modalReportId) ?? null
        : null;

      pendingScrollRestoreRef.current = {
        nav: raw.nav,
        scrollY: raw.scrollY,
      };

      setSelectedReport(matchedModal);
      setEditingReport(null);
      setFormPreset(null);
      setActiveNav(raw.nav);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [isMsActive]);

  useEffect(() => {
    if (!isMsActive) return;
    let timer: number | null = null;
    const handleScroll = () => {
      if (pendingScrollRestoreRef.current) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        if (pendingScrollRestoreRef.current) return;
        syncCurrentHistoryScroll(readActiveScrollY());
      }, 120);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    const inputEl = inputScrollRef.current;
    inputEl?.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener('scroll', handleScroll);
      inputEl?.removeEventListener('scroll', handleScroll);
    };
  }, [isMsActive, activeNav, readActiveScrollY, syncCurrentHistoryScroll]);

  useEffect(() => {
    const pending = pendingScrollRestoreRef.current;
    if (pending && pending.nav === activeNav) {
      pendingScrollRestoreRef.current = null;
      const targetY = pending.scrollY;
      const applyScroll = () => {
        if (activeNav === 'input' && inputScrollRef.current) {
          inputScrollRef.current.scrollTop = targetY;
          return;
        }
        setDocumentScrollPosition(targetY);
      };
      applyScroll();
      const raf1 = window.requestAnimationFrame(applyScroll);
      const raf2 = window.requestAnimationFrame(() => {
        window.requestAnimationFrame(applyScroll);
      });
      const timerId = window.setTimeout(applyScroll, 60);
      return () => {
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
        window.clearTimeout(timerId);
      };
    }

    if (selectedReport) return;
    scrollToPageTop();
    const rafId = window.requestAnimationFrame(() => {
      scrollToPageTop();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [
    activeNav,
    selectedReport?.id,
    currentUser?.id,
    currentUser?.approvalStatus,
    editingReport?.id,
    formPreset,
    scrollToPageTop,
  ]);

  useEffect(() => {
    const timer = window.setInterval(() => setHeaderNow(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const showToast = useCallback((ok: boolean, text: string) => {
    setToast({ ok, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!currentUser?.id) {
      setPendingMsReports([]);
      return;
    }
    setPendingMsReports(getPendingMsReportsLocal(currentUser.id));
    return subscribeOfflineSync(() => {
      setPendingMsReports(getPendingMsReportsLocal(currentUser.id));
    }, currentUser.id);
  }, [currentUser?.id]);

  // Pemulihan otomatis jika SDK Firestore mengalami Internal Assertion Failed (ca9/b815)
  useEffect(() => {
    const handleAssertionError = (candidate: unknown) => {
      if (!isFirestoreInternalAssertionError(candidate)) return;
      const reloaded = attemptFirestoreClientRecovery(candidate);
      if (!reloaded) {
        showToast(
          false,
          'Sinkronisasi database lokal perlu disegarkan. Silakan muat ulang halaman.'
        );
      }
    };
    const onWindowError = (event: ErrorEvent) => {
      handleAssertionError(event.error ?? event.message);
    };
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      handleAssertionError(event.reason);
    };
    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    return () => {
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, [showToast]);

  const resetNavigationToBeranda = useCallback(() => {
    const initial = createHistoryEntry('dashboard', 0, { scrollY: 0 });
    pendingScrollRestoreRef.current = null;
    historyInitializedRef.current = false;
    historySeqRef.current = 0;
    currentHistoryEntryRef.current = initial;
    inAppStackRef.current = [initial];
    try {
      window.history.replaceState(initial, '');
    } catch {
      // Abaikan jika browser membatasi replaceState
    }
    setSelectedReport(null);
    setEditingReport(null);
    setFormPreset(null);
    setActiveNav('dashboard');
    setDocumentScrollPosition(0);
  }, []);

  const handleSwitchToSelector = useCallback(() => {
    if (switchingTimerRef.current !== null) {
      window.clearTimeout(switchingTimerRef.current);
      switchingTimerRef.current = null;
    }
    if (typeof window !== 'undefined') {
      window.scrollTo(0, 0);
    }
    setSelectorAdminOpen(false);
    setSelectorBackupOpen(false);
    setBackupTargetMonth(null);
    resetNavigationToBeranda();
    saveLastActiveApp('selector');
    setActiveApp('selector');
    setSwitchingApp('selector');
    switchingTimerRef.current = window.setTimeout(() => {
      switchingTimerRef.current = null;
      setSwitchingApp(null);
    }, 500);
  }, [resetNavigationToBeranda]);

  const handleSelectAppWithTransition = useCallback(
    (app: Exclude<ActiveApp, 'selector'>) => {
      if (app === 'ms' && !canAccessMilitaryStability(currentUser)) return;
      if (app === 'press-test' && !canAccessPressTest(currentUser)) return;
      if (switchingTimerRef.current !== null) {
        window.clearTimeout(switchingTimerRef.current);
        switchingTimerRef.current = null;
      }
      if (typeof window !== 'undefined') {
        window.scrollTo(0, 0);
      }
      setSelectorAdminOpen(false);
      setSelectorBackupOpen(false);
      setBackupTargetMonth(null);
      resetNavigationToBeranda();
      saveLastActiveApp(app);
      setActiveApp(app);
      setSwitchingApp(app);
      switchingTimerRef.current = window.setTimeout(() => {
        switchingTimerRef.current = null;
        setSwitchingApp(null);
      }, 550);
    },
    [currentUser, resetNavigationToBeranda]
  );

  const handleOpenBackupScreen = useCallback(
    (targetMonth?: string) => {
      if (!canAccessBackup(currentUser)) return;
      setBackupTargetMonth(targetMonth ?? null);
      setSelectorAdminOpen(false);
      setSelectorBackupOpen(true);
    },
    [currentUser]
  );

  useEffect(() => {
    return () => {
      if (switchingTimerRef.current !== null) {
        window.clearTimeout(switchingTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    clearLegacyDemoStorage();

    const initFallbackTimer = window.setTimeout(() => {
      if (!active) return;
      setAuthReady(true);
      setInitializing(false);
    }, 10000);

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!active) return;
      window.clearTimeout(initFallbackTimer);

      if (!firebaseUser) {
        clearDriveSession();
        clearCachedUserProfile();
        invalidateMachinesCache();
        invalidateProductVariantsCache();
        clearAllPersistentCaches(getBrowserLocalStorage());
        setCurrentUser(null);
        clearLastActiveApp();
        setSelectorAdminOpen(false);
        setSelectorBackupOpen(false);
        setBackupTargetMonth(null);
        setActiveApp('selector');
        setDashboardWindowReports([]);
        setActiveCaseReports([]);
        setHistoryReports([]);
        historyCacheRef.current.clear();
        setHistoryCursor(null);
        setHistoryHasMore(false);
        variantsLoadedRef.current = false;
        setVariantsLoaded(false);
        setMasterVariants([]);
        machinesLoadedRef.current = false;
        setMachinesLoaded(false);
        setCustomMachines([]);
        setAuthReady(true);
        setInitializing(false);
        return;
      }

      if (!firebaseUser.emailVerified) {
        setCurrentUser(null);
        setSelectorAdminOpen(false);
        setSelectorBackupOpen(false);
        setBackupTargetMonth(null);
        setActiveApp('selector');
        setDashboardWindowReports([]);
        setActiveCaseReports([]);
        setHistoryReports([]);
        historyCacheRef.current.clear();
        setHistoryCursor(null);
        setHistoryHasMore(false);
        variantsLoadedRef.current = false;
        setVariantsLoaded(false);
        setSessionNotice(
          'Email akun Anda belum diverifikasi. Cek inbox email Anda untuk mengaktifkan akun.'
        );
        setAuthReady(true);
        setInitializing(false);
        return;
      }

      try {
        const profile = await ensureFirebaseUserProfile(firebaseUser);
        if (!active) return;
        setCurrentUser(profile);
        const restoredApp = resolveRestoredActiveApp(profile, readLastActiveApp());
        saveLastActiveApp(restoredApp);
        setActiveApp(restoredApp);
        setPendingMsReports(getPendingMsReportsLocal(profile.id));
        setSessionNotice(null);
      } catch (err) {
        if (!active) return;
        const msg =
          err instanceof Error
            ? mapAuthErrorMessage(err.message)
            : 'Gagal memuat profil pengguna dari Master Data.';
        setSessionNotice(msg);
        setCurrentUser(null);
        setActiveApp('selector');
      } finally {
        if (active) {
          setAuthReady(true);
          setInitializing(false);
        }
      }
    });

    return () => {
      active = false;
      window.clearTimeout(initFallbackTimer);
      unsubscribe();
    };
  }, []);

  // Dengarkan perubahan status persetujuan hanya saat akun belum approved (hemat kuota baca setelah approved)
  useEffect(() => {
    if (!authReady || !currentUser?.id || currentUser.approvalStatus === 'approved') {
      return;
    }

    const userRef = doc(db, 'users', currentUser.id);
    const unsubscribe = onSnapshot(
      userRef,
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        const email = String(data.email || currentUser.email || '');
        const isPrimaryAdmin = email.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL;
        const nextRole = isPrimaryAdmin
          ? 'admin'
          : normalizeUserRole(typeof data.role === 'string' ? data.role : undefined);
        const nextApproval = normalizeApprovalStatus(
          typeof data.approvalStatus === 'string' ? data.approvalStatus : undefined,
          isPrimaryAdmin
        );
        const nextCanEditAll =
          Boolean(data.canEditAll) ||
          isPrimaryAdmin ||
          nextRole === 'admin' ||
          nextRole === 'supervisor';
        const nextAllowedApps = isPrimaryAdmin
          ? (['ms', 'press-test', 'backup'] as UserProfile['allowedApps'])
          : normalizeAllowedApps(data.allowedApps);
        const nextDirectApp = normalizeDirectApp(data.directApp);
        const nextName = String(data.fullName || currentUser.fullName);

        if (nextApproval === 'approved' && currentUser.approvalStatus !== 'approved') {
          const restoredApp = resolveRestoredActiveApp(
            {
              role: nextRole,
              approvalStatus: nextApproval,
              allowedApps: nextAllowedApps,
              directApp: nextDirectApp,
            },
            readLastActiveApp()
          );
          saveLastActiveApp(restoredApp);
          setActiveApp(restoredApp);
        }

        setCurrentUser((prev) => {
          if (!prev) return prev;
          const nextPhoto =
            normalizePhotoUrl(data.photoURL) ??
            extractPhotoUrlFromFirebaseUser(auth.currentUser) ??
            prev.photoURL ??
            null;
          const prevAppsKey = prev.allowedApps ? prev.allowedApps.join(',') : 'undefined';
          const nextAppsKey = nextAllowedApps ? nextAllowedApps.join(',') : 'undefined';
          if (
            prev.role === nextRole &&
            prev.approvalStatus === nextApproval &&
            prev.canEditAll === nextCanEditAll &&
            prev.fullName === nextName &&
            prev.photoURL === nextPhoto &&
            prevAppsKey === nextAppsKey &&
            prev.directApp === nextDirectApp
          ) {
            return prev;
          }
          const { directApp: _prevDirect, ...restPrev } = prev;
          return {
            ...restPrev,
            fullName: nextName,
            role: nextRole,
            canEditAll: nextCanEditAll,
            approvalStatus: nextApproval,
            ...(nextAllowedApps !== undefined ? { allowedApps: nextAllowedApps } : {}),
            ...(nextDirectApp ? { directApp: nextDirectApp } : {}),
            photoURL: nextPhoto,
          };
        });
      },
      () => {
        // Abaikan error listener profil transient
      }
    );

    return () => {
      unsubscribe();
    };
  }, [
    authReady,
    currentUser?.id,
    currentUser?.approvalStatus,
    currentUser?.email,
    currentUser?.fullName,
  ]);

  const refreshDashboard = useCallback(
    async (forceRefresh = false): Promise<boolean> => {
      if (!authReady || !isMsActive) {
        setDashboardWindowReports([]);
        setActiveCaseReports([]);
        setLoadingDashboard(false);
        return false;
      }

      setLoadingDashboard(true);
      const windowStartDate = getDashboardWindowStartDate();
      const res = await loadDashboardReportsFirebase({
        windowStartDate,
        forceRefresh,
      });
      setDashboardWindowReports(res.reports);
      setLoadingDashboard(false);
      if (res.error) {
        showToast(false, res.error);
        return false;
      }
      return true;
    },
    [authReady, isMsActive, showToast]
  );

  const operationalToday = getOperationalDateString(headerNow);

  // Beranda: cache-first 2 menit untuk jendela 7 hari operasional terakhir
  useEffect(() => {
    if (!isMsActive) return;
    void refreshDashboard(false);
  }, [isMsActive, refreshDashboard, operationalToday]);

  // Sinkronisasi real-time ringan khusus 2 hari operasional terakhir (kemarin & hari ini) agar semua user melihat data Beranda yang sama
  useEffect(() => {
    if (!authReady || !isMsActive) {
      return;
    }

    const recentStartDate = getRecentDashboardSyncStartDate();
    const windowStartDate = getDashboardWindowStartDate();
    const unsubscribe = subscribeRecentDashboardDeltaFirebase(
      recentStartDate,
      ({ reports: deltaReports, canReconcileDeletions }) => {
        setDashboardWindowReports((prev) => {
          const next = reconcileRecentDashboardDelta(prev, {
            deltaReports,
            recentStartDate,
            windowStartDate,
            canReconcileDeletions,
          });
          if (areReportListsEquivalent(prev, next)) {
            return prev;
          }
          writeDashboardCache(getBrowserLocalStorage(), windowStartDate, next);
          return next;
        });
      },
      (msg) => {
        showToast(false, msg);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [authReady, isMsActive, operationalToday]);

  // Kasus aktif belum selesai (lintas hari / 30+ hari): sinkron real-time sampai OK (Selesai)
  useEffect(() => {
    if (!authReady || !isMsActive || !currentUser) {
      setActiveCaseReports([]);
      return;
    }

    const cachedActive = readActiveCasesCache(getBrowserLocalStorage());
    if (cachedActive && cachedActive.length > 0) {
      setActiveCaseReports((prev) => (prev.length > 0 ? prev : cachedActive));
    }

    void backfillActiveCasesIfNeeded(currentUser);

    const unsubscribe = subscribeActiveCasesFirebase(
      (reports) => {
        setActiveCaseReports((prev) =>
          areReportListsEquivalent(prev, reports) ? prev : reports
        );
      },
      (msg) => {
        showToast(false, msg);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [authReady, isMsActive, currentUser?.id]);

  // Perbarui jendela 7 hari Beranda saat tab dibuka kembali jika cache 2 menit sudah kedaluwarsa
  useEffect(() => {
    if (!authReady || !isMsActive) {
      return;
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && activeNavRef.current === 'dashboard') {
        void refreshDashboard(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [authReady, isMsActive, refreshDashboard]);

  const historyQueryPlan = useMemo(
    () => buildHistoryQueryPlan(appliedHistoryFilters),
    [appliedHistoryFilters]
  );

  const displayedHistoryReports = useMemo(() => {
    const matchingPending = pendingMsReports.filter((rep) => {
      if (historyQueryPlan.exactDate && rep.reportDate !== historyQueryPlan.exactDate) return false;
      if (historyQueryPlan.startDate && rep.reportDate < historyQueryPlan.startDate) return false;
      if (historyQueryPlan.endDate && rep.reportDate > historyQueryPlan.endDate) return false;
      if (historyQueryPlan.machine && rep.machine !== historyQueryPlan.machine) return false;
      if (historyQueryPlan.category && rep.category !== historyQueryPlan.category) return false;
      return true;
    });
    return mergeReportsWithPending(historyReports, matchingPending).sort((a, b) => {
      const d = b.reportDate.localeCompare(a.reportDate);
      if (d !== 0) return d;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [historyReports, pendingMsReports, historyQueryPlan]);

  const hasPendingHistoryServerQuery = useMemo(() => {
    const draftPlan = buildHistoryQueryPlan(historyFilters);
    return draftPlan.cacheKey !== historyQueryPlan.cacheKey;
  }, [historyFilters, historyQueryPlan]);

  const historyRangeLabel = useMemo(() => {
    if (historyQueryPlan.mode === 'targeted_search') {
      return historyQueryPlan.machine || historyQueryPlan.category || historyQueryPlan.shift
        ? 'Pencarian terarah'
        : 'Pencarian cepat';
    }
    if (historyQueryPlan.mode === 'date_range') {
      if (historyQueryPlan.exactDate) {
        return formatDisplayDate(historyQueryPlan.exactDate);
      }
      if (historyQueryPlan.startDate && historyQueryPlan.endDate) {
        return `${formatDisplayDate(historyQueryPlan.startDate)} – ${formatDisplayDate(historyQueryPlan.endDate)}`;
      }
      if (historyQueryPlan.startDate) {
        return `Dari ${formatDisplayDate(historyQueryPlan.startDate)}`;
      }
      if (historyQueryPlan.endDate) {
        return `S/d ${formatDisplayDate(historyQueryPlan.endDate)}`;
      }
    }
    return '7 hari terakhir';
  }, [historyQueryPlan]);

  // Riwayat: cache-first (in-memory + localStorage 6 jam) sebelum membaca Firebase (default 7 hari terakhir, pencarian terarah, atau rentang filter)
  useEffect(() => {
    if (!authReady || !isMsActive || activeNav !== 'history') {
      return;
    }

    const cached = historyCacheRef.current.get(historyQueryPlan.cacheKey);
    if (cached) {
      setHistoryReports(cached.reports);
      setHistoryCursor(cached.lastDoc);
      setHistoryHasMore(cached.hasMore);
      setLoadingHistory(false);
      return;
    }

    let cancelled = false;
    setLoadingHistory(true);
    void loadHistoryReportsCacheFirstFirebase({
      cacheKey: historyQueryPlan.cacheKey,
      startDate: historyQueryPlan.startDate,
      endDate: historyQueryPlan.endDate,
      exactDate: historyQueryPlan.exactDate,
      machine: historyQueryPlan.machine,
      category: historyQueryPlan.category,
      limitCount: historyQueryPlan.limitCount,
      forceRefresh: false,
    }).then((res) => {
      if (cancelled) return;
      setLoadingHistory(false);
      if (res.error) {
        showToast(false, res.error);
      }
      setHistoryReports(res.reports);
      setHistoryCursor(res.lastDoc);
      setHistoryHasMore(res.hasMore);
      if (!res.error) {
        historyCacheRef.current.set(historyQueryPlan.cacheKey, {
          reports: res.reports,
          lastDoc: res.lastDoc,
          hasMore: res.hasMore,
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    authReady,
    currentUser?.id,
    currentUser?.approvalStatus,
    activeNav,
    historyQueryPlan,
    showToast,
  ]);

  const refreshVariants = useCallback(
    async (forceRefresh = false) => {
      const allowed =
        isMsActive || (activeApp === 'press-test' && canManageProductVariants(currentUser));
      if (!authReady || !currentUser || currentUser.approvalStatus !== 'approved' || !allowed) {
        return;
      }
      const res = await loadProductVariantsFirebase(forceRefresh, currentUser);
      variantsLoadedRef.current = true;
      setVariantsLoaded(true);
      setMasterVariants(res.variants);
      if (res.error) {
        showToast(false, res.error);
      }
    },
    [authReady, currentUser, isMsActive, activeApp, showToast]
  );

  const refreshMachines = useCallback(
    async (forceRefresh = false) => {
      if (!authReady || !currentUser || currentUser.approvalStatus !== 'approved') {
        return;
      }
      const res = await loadMachinesFirebase(forceRefresh, currentUser);
      machinesLoadedRef.current = true;
      setMachinesLoaded(true);
      setCustomMachines(res.machines);
      if (res.error) {
        showToast(false, res.error);
      }
    },
    [authReady, currentUser, showToast]
  );

  // Katalog varian (MID & Deskripsi): otomatis hanya saat membuka Input M&S.
  // Di halaman Profil (M&S & Press-Test), katalog baru dibaca saat tombol folder diklik.
  useEffect(() => {
    if (
      !authReady ||
      !currentUser ||
      currentUser.approvalStatus !== 'approved' ||
      (!canAccessMs && !canManageCatalog)
    ) {
      variantsLoadedRef.current = false;
      setVariantsLoaded(false);
      setMasterVariants([]);
      return;
    }
    const needsVariants = isMsActive && activeNav === 'input';
    if (!needsVariants) {
      return;
    }
    if (variantsLoadedRef.current) {
      return;
    }
    void refreshVariants(false);
  }, [
    authReady,
    currentUser?.id,
    currentUser?.approvalStatus,
    canAccessMs,
    canManageCatalog,
    isMsActive,
    activeNav,
    refreshVariants,
  ]);

  // Katalog mesin kustom: otomatis hanya saat membuka Input/Riwayat/Ekspor M&S.
  // Di halaman Profil (M&S & Press-Test), katalog baru dibaca saat tombol folder diklik.
  useEffect(() => {
    if (!authReady || !currentUser || currentUser.approvalStatus !== 'approved') {
      machinesLoadedRef.current = false;
      setMachinesLoaded(false);
      setCustomMachines([]);
      return;
    }
    const needsMachines =
      isMsActive &&
      (activeNav === 'input' || activeNav === 'history' || activeNav === 'export');
    if (!needsMachines) {
      return;
    }
    if (machinesLoadedRef.current) {
      return;
    }
    void refreshMachines(false);
  }, [authReady, currentUser?.id, currentUser?.approvalStatus, isMsActive, activeNav, refreshMachines]);

  function handleAuthenticated(user: UserProfile) {
    setSessionNotice(null);
    setCurrentUser(user);
    const nextApp = getDefaultActiveApp(user);
    clearLastActiveApp();
    saveLastActiveApp(nextApp);
    setActiveApp(nextApp);
    setAuthReady(true);
    const initial = createHistoryEntry('dashboard', 0, { scrollY: 0 });
    historySeqRef.current = 0;
    historyInitializedRef.current = false;
    currentHistoryEntryRef.current = initial;
    inAppStackRef.current = [initial];
    setActiveNav('dashboard');
  }

  async function handleRefreshApprovalStatus() {
    if (!auth.currentUser) return;
    setCheckingApproval(true);
    try {
      const updated = await ensureFirebaseUserProfile(auth.currentUser);
      setCurrentUser(updated);
      if (updated.approvalStatus === 'pending') {
        showToast(false, 'Akun Anda masih menunggu konfirmasi Admin.');
      } else if (updated.approvalStatus === 'rejected') {
        showToast(false, 'Pendaftaran akun Anda ditolak oleh Admin.');
      } else {
        const restoredApp = resolveRestoredActiveApp(updated, readLastActiveApp());
        saveLastActiveApp(restoredApp);
        setActiveApp(restoredApp);
        showToast(true, 'Akun telah disetujui. Selamat datang!');
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? mapAuthErrorMessage(err.message)
          : 'Gagal memeriksa status persetujuan akun.';
      showToast(false, msg);
    } finally {
      setCheckingApproval(false);
    }
  }

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await Promise.all([
        signOutFirebase(),
        new Promise<void>((resolve) => window.setTimeout(resolve, 450)),
      ]);
      clearCachedUserProfile();
      invalidateMachinesCache();
      invalidateProductVariantsCache();
      clearAllPersistentCaches(getBrowserLocalStorage());
      if (switchingTimerRef.current !== null) {
        window.clearTimeout(switchingTimerRef.current);
        switchingTimerRef.current = null;
      }
      setSwitchingApp(null);
      setSelectorAdminOpen(false);
      setSelectorBackupOpen(false);
      setBackupTargetMonth(null);
      setCurrentUser(null);
      clearLastActiveApp();
      setActiveApp('selector');
      setPendingMsReports([]);
      setDashboardWindowReports([]);
      setActiveCaseReports([]);
      setHistoryReports([]);
      historyCacheRef.current.clear();
      setHistoryCursor(null);
      setHistoryHasMore(false);
      setExportSnapshot(null);
      setExportAppliedWindow(null);
      setExportStatusMsg(null);
      variantsLoadedRef.current = false;
      setVariantsLoaded(false);
      setMasterVariants([]);
      machinesLoadedRef.current = false;
      setMachinesLoaded(false);
      setCustomMachines([]);
      resetNavigationToBeranda();
    } finally {
      setLoggingOut(false);
    }
  }

  async function handleLoadMoreHistory() {
    if (loadingMoreHistory || !historyHasMore) return;
    setLoadingMoreHistory(true);
    try {
      const oldestLoadedDate = historyReports[historyReports.length - 1]?.reportDate;
      const newestLoadedDate = historyReports[0]?.reportDate;
      const canPageByDate =
        !historyCursor &&
        Boolean(oldestLoadedDate) &&
        Boolean(newestLoadedDate) &&
        oldestLoadedDate < newestLoadedDate;

      const pagedEndDate = canPageByDate
        ? historyQueryPlan.endDate && historyQueryPlan.endDate < oldestLoadedDate
          ? historyQueryPlan.endDate
          : oldestLoadedDate
        : historyQueryPlan.endDate;

      const res = await queryHistoryReportsFirebase({
        startDate: historyQueryPlan.startDate,
        endDate: pagedEndDate,
        exactDate: historyQueryPlan.exactDate,
        machine: historyQueryPlan.machine,
        category: historyQueryPlan.category,
        limitCount:
          historyCursor || canPageByDate
            ? historyQueryPlan.limitCount
            : historyReports.length + historyQueryPlan.limitCount,
        cursor: historyCursor,
      });
      if (res.error) {
        showToast(false, res.error);
        return;
      }
      setHistoryReports((prev) => {
        const merged = mergeReportsById(prev, res.reports);
        historyCacheRef.current.set(historyQueryPlan.cacheKey, {
          reports: merged,
          lastDoc: res.lastDoc,
          hasMore: res.hasMore,
        });
        return merged;
      });
      setHistoryCursor(res.lastDoc);
      setHistoryHasMore(res.hasMore);
    } finally {
      setLoadingMoreHistory(false);
    }
  }

  function handleResetHistoryFilters() {
    const defaults = createDefaultHistoryFilters();
    setHistoryFilters(defaults);
    setAppliedHistoryFilters(defaults);
  }

  async function handleApplyExportFilters(forceRefresh = false): Promise<boolean> {
    if (!authReady || !currentUser || currentUser.approvalStatus !== 'approved' || isReadOnly) {
      return false;
    }
    const targetWindow = { ...exportFilters };

    if (
      !forceRefresh &&
      exportSnapshot &&
      isExportFilterCoveredByFetchedRange(
        targetWindow,
        exportSnapshot.window,
        exportSnapshot.reports.length
      )
    ) {
      setExportAppliedWindow(targetWindow);
      setExportStatusMsg(null);
      return true;
    }

    setLoadingExport(true);
    setExportStatusMsg(null);
    try {
      const res = await loadExportReportsCacheFirstFirebase({
        window: targetWindow,
        forceRefresh,
      });
      if (res.error) {
        setExportStatusMsg({ ok: false, text: res.error });
        return false;
      }
      setExportSnapshot({ window: res.fetchedWindow, reports: res.reports });
      setExportAppliedWindow(targetWindow);
      if (forceRefresh) {
        setExportStatusMsg({
          ok: true,
          text: 'Data ekspor terbaru berhasil dimuat dari server.',
        });
      }
      return true;
    } finally {
      setLoadingExport(false);
    }
  }

  function handleResetExportFilters() {
    const defaultRange = getExportDefaultDateRange();
    setExportFilters({
      ...defaultRange,
      machine: 'ALL',
      category: 'ALL',
    });
    setExportAppliedWindow(null);
    setExportStatusMsg(null);
  }

  function syncSavedReportsLocally(savedReports: readonly HandoverReport[]) {
    if (savedReports.length === 0) return;
    const windowStartDate = getDashboardWindowStartDate();
    upsertReportsInPersistentCaches(
      getBrowserLocalStorage(),
      savedReports,
      windowStartDate
    );
    const relevantDash = savedReports.filter((r) => r.reportDate >= windowStartDate);
    if (relevantDash.length > 0) {
      setDashboardWindowReports((prev) => mergeReportsById(prev, relevantDash));
    }
    historyCacheRef.current.forEach((cachedEntry, cacheKey) => {
      const updatedExisting = cachedEntry.reports.map((rep) => {
        const replacement = savedReports.find((inc) => inc.id === rep.id);
        return replacement ?? rep;
      });
      const matchingNew = savedReports.filter((inc) =>
        doesReportMatchCachedHistoryKey(cacheKey, inc)
      );
      const changed =
        matchingNew.length > 0 ||
        updatedExisting.some((rep, idx) => rep !== cachedEntry.reports[idx]);
      if (changed) {
        historyCacheRef.current.set(cacheKey, {
          ...cachedEntry,
          reports: mergeReportsById(updatedExisting, matchingNew),
        });
      }
    });
    setHistoryReports((prev) =>
      prev.length > 0 ? mergeReportsById(prev, savedReports) : prev
    );
    setExportSnapshot((prev) => {
      if (!prev) return prev;
      const updatedExisting = prev.reports.map((rep) => {
        const replacement = savedReports.find((inc) => inc.id === rep.id);
        return replacement ?? rep;
      });
      const matchingNew = savedReports.filter((inc) =>
        isReportInExportWindow(inc, prev.window)
      );
      const changed =
        matchingNew.length > 0 ||
        updatedExisting.some((rep, idx) => rep !== prev.reports[idx]);
      if (!changed) return prev;
      return {
        ...prev,
        reports: mergeReportsById(updatedExisting, matchingNew),
      };
    });
  }

  const handleManualOfflineSync = useCallback(
    async (silentIfEmpty = false) => {
      if (!currentUser || isReadOnlyUser(currentUser)) return;
      const res = await flushOfflineQueue(currentUser);
      setPendingMsReports(getPendingMsReportsLocal(currentUser.id));
      if (res.uploadedMsReports.length > 0) {
        syncSavedReportsLocally(res.uploadedMsReports);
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
    if (!authReady || !currentUser || currentUser.approvalStatus !== 'approved' || isReadOnlyUser(currentUser)) {
      return;
    }
    if (typeof window === 'undefined') return;
    if (navigator.onLine) {
      void handleManualOfflineSync(true);
    }
    const handleOnline = () => {
      void handleManualOfflineSync(true);
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [authReady, currentUser, handleManualOfflineSync]);

  async function handleSubmitReport(
    input: HandoverFormInput,
    editingId: string | null,
    options?: { escalatedInput?: HandoverFormInput | null }
  ): Promise<{ ok: boolean; error?: string }> {
    if (!currentUser) {
      return { ok: false, error: 'Sesi pengguna tidak ditemukan.' };
    }
    if (isReadOnlyUser(currentUser)) {
      return { ok: false, error: 'Akun Tamu hanya memiliki akses baca (tidak dapat menyimpan laporan).' };
    }

    if (options?.escalatedInput) {
      const existingIds = new Set(allKnownReports.map((r) => r.id));
      const existingEscalatedReport = editingId
        ? findMatchingEscalatedRoutineReport(allKnownReports, {
            reportDate: input.reportDate,
            shift: input.shift,
            machine: input.machine,
            excludeId: editingId,
          })
        : null;

      const res = await saveRoutineEscalationFirebase({
        routineInput: input,
        escalatedInput: options.escalatedInput,
        user: currentUser,
        editingReport: editingId ? editingReport : null,
        existingEscalatedReport,
        existingIds,
      });
      if (res.error || !res.reports || res.reports.length === 0) {
        showToast(false, res.error || 'Gagal menyimpan laporan Stability Rutin & Stability Tinggi.');
        return { ok: false, error: res.error };
      }

      setPendingMsReports(getPendingMsReportsLocal(currentUser.id));
      if (!res.queuedOffline) {
        syncSavedReportsLocally(res.reports);
      }
      setEditingReport(null);
      setFormPreset(null);
      navigateBack('dashboard');
      showToast(
        true,
        res.queuedOffline
          ? 'Tersimpan lokal (Belum Terupload). Akan diunggah otomatis saat sinyal normal.'
          : 'Laporan STABILITY RUTIN & salinan STABILITY TINGGI berhasil disimpan & terupload.'
      );
      return { ok: true };
    }

    if (editingId) {
      const res = await updateReportFirebase(
        editingId,
        input,
        currentUser,
        editingReport ?? undefined
      );
      if (res.error || !res.report) {
        showToast(false, res.error || 'Gagal memperbarui laporan.');
        return { ok: false, error: res.error };
      }
      setPendingMsReports(getPendingMsReportsLocal(currentUser.id));
      if (!res.queuedOffline) {
        syncSavedReportsLocally([res.report]);
      }
      setEditingReport(null);
      setFormPreset(null);
      navigateBack('dashboard');
      showToast(
        true,
        res.queuedOffline
          ? 'Perubahan disimpan lokal (Belum Terupload). Akan diunggah otomatis saat sinyal normal.'
          : 'Laporan berhasil diperbarui & terupload.'
      );
      return { ok: true };
    }

    const existingIds = new Set(allKnownReports.map((r) => r.id));
    const res = await createReportFirebase(input, currentUser, existingIds);
    if (res.error || !res.report) {
      showToast(false, res.error || 'Gagal menyimpan laporan.');
      return { ok: false, error: res.error };
    }

    setPendingMsReports(getPendingMsReportsLocal(currentUser.id));
    if (!res.queuedOffline) {
      syncSavedReportsLocally([res.report]);
    }
    setFormPreset(null);
    navigateBack('dashboard');
    showToast(
      true,
      res.queuedOffline
        ? 'Laporan disimpan lokal (Belum Terupload). Akan diunggah otomatis saat sinyal normal.'
        : 'Laporan handover berhasil disimpan & terupload.'
    );
    return { ok: true };
  }

  async function handleDeleteReport(reportId: string) {
    if (!currentUser) {
      showToast(false, 'Anda harus masuk untuk menghapus laporan.');
      return;
    }
    if (isReadOnlyUser(currentUser)) {
      showToast(false, 'Akun Tamu tidak memiliki akses untuk menghapus laporan.');
      return;
    }
    const targetReport =
      (selectedReport?.id === reportId ? selectedReport : null) ??
      allKnownReports.find((r) => r.id === reportId) ??
      null;
    const allowed = targetReport
      ? canDeleteReport(targetReport, currentUser)
      : currentUser.role === 'admin' || currentUser.role === 'supervisor';
    if (!allowed) {
      showToast(
        false,
        'Anda hanya dapat menghapus laporan yang Anda buat sendiri (kecuali Admin atau Supervisor).'
      );
      return;
    }
    const res = await deleteReportFirebase(reportId, currentUser, targetReport);
    if (!res.ok) {
      showToast(false, res.error || 'Gagal menghapus laporan.');
      return;
    }
    const windowStartDate = getDashboardWindowStartDate();
    removeReportFromPersistentCaches(getBrowserLocalStorage(), reportId, windowStartDate);
    historyCacheRef.current.forEach((cachedEntry, cacheKey) => {
      const filtered = cachedEntry.reports.filter((r) => r.id !== reportId);
      if (filtered.length !== cachedEntry.reports.length) {
        historyCacheRef.current.set(cacheKey, {
          ...cachedEntry,
          reports: filtered,
        });
      }
    });
    setDashboardWindowReports((prev) => prev.filter((r) => r.id !== reportId));
    setActiveCaseReports((prev) => prev.filter((r) => r.id !== reportId));
    setHistoryReports((prev) => prev.filter((r) => r.id !== reportId));
    setExportSnapshot((prev) =>
      prev ? { ...prev, reports: prev.reports.filter((r) => r.id !== reportId) } : prev
    );
    setSelectedReport(null);
    showToast(true, 'Laporan berhasil dihapus.');
  }

  async function handleSubmitBulkReports(
    inputs: HandoverFormInput[],
    options?: { conflictMode?: BulkConflictMode; targetDate?: string }
  ): Promise<{ ok: boolean; error?: string }> {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'Hanya Admin yang dapat merilis input 1 hari full.' };
    }

    const res = await createBatchReportsFirebase(inputs, currentUser, {
      conflictMode: options?.conflictMode ?? 'replace_slots',
      existingReports: allKnownReports,
      targetDate: options?.targetDate,
    });
    if (res.error || !res.reports) {
      showToast(false, res.error || 'Gagal merilis laporan harian.');
      return { ok: false, error: res.error };
    }

    syncSavedReportsLocally(res.reports);
    if ((res.summary?.deletedCount ?? 0) > 0) {
      void refreshDashboard(true);
    }
    const summary = res.summary;
    const summaryParts: string[] = [];
    if (summary) {
      if (summary.createdCount > 0) {
        summaryParts.push(`${summary.createdCount} dibuat baru`);
      }
      if (summary.updatedCount > 0) {
        summaryParts.push(`${summary.updatedCount} diperbarui`);
      }
      if (summary.deletedCount > 0) {
        summaryParts.push(`${summary.deletedCount} laporan lama diganti`);
      }
    }

    setEditingReport(null);
    setFormPreset(null);
    navigateBack('dashboard');
    showToast(
      true,
      summaryParts.length > 0
        ? `Rilis harian selesai: ${summaryParts.join(', ')}.`
        : `${res.reports.length} laporan harian berhasil dirilis dan disinkronkan.`
    );
    return { ok: true };
  }

  async function handleHeaderRefresh() {
    if (refreshingHeader || !currentUser || currentUser.approvalStatus !== 'approved') {
      return;
    }
    setRefreshingHeader(true);
    try {
      let ok = true;
      if (auth.currentUser && (activeNav === 'settings' || activeNav === 'admin')) {
        try {
          const freshProfile = await ensureFirebaseUserProfile(
            auth.currentUser,
            undefined,
            undefined,
            { forceRefresh: true }
          );
          setCurrentUser(freshProfile);
        } catch {
          // Abaikan error sync profil jika offline; fokus pada data halaman aktif
        }
      }

      if (activeNav === 'dashboard') {
        ok = await refreshDashboard(true);
      } else if (activeNav === 'history') {
        historyCacheRef.current.delete(historyQueryPlan.cacheKey);
        const res = await loadHistoryReportsCacheFirstFirebase({
          cacheKey: historyQueryPlan.cacheKey,
          startDate: historyQueryPlan.startDate,
          endDate: historyQueryPlan.endDate,
          exactDate: historyQueryPlan.exactDate,
          machine: historyQueryPlan.machine,
          category: historyQueryPlan.category,
          limitCount: historyQueryPlan.limitCount,
          forceRefresh: true,
        });
        if (res.error) {
          ok = false;
          showToast(false, res.error);
        } else {
          setHistoryReports(res.reports);
          setHistoryCursor(res.lastDoc);
          setHistoryHasMore(res.hasMore);
          historyCacheRef.current.set(historyQueryPlan.cacheKey, {
            reports: res.reports,
            lastDoc: res.lastDoc,
            hasMore: res.hasMore,
          });
        }
      } else if (activeNav === 'input') {
        const [dashOk] = await Promise.all([
          refreshDashboard(true),
          refreshVariants(true),
          refreshMachines(true),
        ]);
        ok = dashOk;
      } else if (activeNav === 'export') {
        if (exportAppliedWindow) {
          ok = await handleApplyExportFilters(true);
        } else {
          setExportSnapshot(null);
          clearExportCache(getBrowserLocalStorage());
          showToast(
            true,
            'Cache ekspor dibersihkan. Klik Terapkan Filter untuk memuat data terbaru dari server.'
          );
        }
      } else if (activeNav === 'settings') {
        const tasks: Promise<void>[] = [];
        if (variantsLoadedRef.current) tasks.push(refreshVariants(true));
        if (machinesLoadedRef.current) tasks.push(refreshMachines(true));
        if (tasks.length > 0) await Promise.all(tasks);
        setViewRefreshNonce((prev) => prev + 1);
      } else if (activeNav === 'admin') {
        setViewRefreshNonce((prev) => prev + 1);
      }

      if (ok && activeNav !== 'export') {
        showToast(true, 'Data terbaru berhasil dimuat dari server.');
      }
    } finally {
      setRefreshingHeader(false);
    }
  }

  const navigateBack = useCallback((fallbackNav: NavSection = 'dashboard') => {
    const stack = inAppStackRef.current;
    const currentIdx = stack.findIndex((e) => e.seq === currentHistoryEntryRef.current.seq);
    if (currentIdx > 0) {
      window.history.back();
      return;
    }
    setSelectedReport(null);
    setEditingReport(null);
    setFormPreset(null);
    const fallbackEntry = createHistoryEntry(fallbackNav, currentHistoryEntryRef.current.seq);
    currentHistoryEntryRef.current = fallbackEntry;
    inAppStackRef.current = [fallbackEntry];
    try {
      window.history.replaceState(fallbackEntry, '');
    } catch {
      // Abaikan
    }
    setActiveNav(fallbackNav);
  }, []);

  function navigateToPrimaryTab(tab: Exclude<NavSection, 'input' | 'admin'>) {
    if (selectedReport) {
      setSelectedReport(null);
    }
    if (activeNav === tab && currentHistoryEntryRef.current.modalReportId === null) {
      scrollToPageTop();
      syncCurrentHistoryScroll(0);
      return;
    }
    pushHistoryNavigation(tab);
    setEditingReport(null);
    setFormPreset(null);
    setActiveNav(tab);
  }

  function handleOpenReportDetail(report: HandoverReport) {
    pushHistoryNavigation(activeNavRef.current, { modalReportId: report.id });
    setSelectedReport(report);
  }

  function handleCloseReportDetail() {
    if (currentHistoryEntryRef.current.modalReportId !== null) {
      const currentIdx = inAppStackRef.current.findIndex(
        (e) => e.seq === currentHistoryEntryRef.current.seq
      );
      if (currentIdx > 0) {
        window.history.back();
        return;
      }
    }
    setSelectedReport(null);
  }

  function handleStartEdit(report: HandoverReport) {
    if (isReadOnly) return;
    const wasModalOpen = currentHistoryEntryRef.current.modalReportId !== null;
    pushHistoryNavigation('input', { replace: wasModalOpen });
    setSelectedReport(null);
    setFormPreset(null);
    setEditingReport(report);
    setActiveNav('input');
  }

  function handleCreatePreset(preset: Partial<HandoverFormInput>) {
    if (isReadOnly) return;
    pushHistoryNavigation('input');
    setEditingReport(null);
    setFormPreset(preset);
    setActiveNav('input');
  }

  function openFloatingInput() {
    if (isReadOnly) return;
    pushHistoryNavigation('input');
    setEditingReport(null);
    setFormPreset(null);
    setActiveNav('input');
  }

  if (loggingOut) {
    return (
      <AppLoadingScreen
        variant="portal"
        message="Keluar dari akun..."
      />
    );
  }

  if (initializing) {
    const savedApp = readLastActiveApp();
    const initialBootVariant =
      savedApp === 'press-test'
        ? 'press-test'
        : savedApp === 'ms'
          ? 'ms'
          : 'portal';
    return <AppLoadingScreen variant={initialBootVariant} />;
  }

  if (!currentUser) {
    return (
      <>
        <AuthView onAuthenticated={handleAuthenticated} sessionNotice={sessionNotice} />
        <OfflineIndicator />
      </>
    );
  }

  if (currentUser.approvalStatus !== 'approved') {
    const isRejected = currentUser.approvalStatus === 'rejected';
    return (
      <div className="min-h-screen bg-canvas text-ink flex flex-col justify-center py-8 px-4 sm:px-6">
        <div className="max-w-md w-full mx-auto space-y-4">
          <div className="bg-surface text-ink rounded-2xl px-5 py-5 sm:px-6 border border-line shadow-md shadow-[#0D1213]/[0.06] dark:shadow-black/45 flex items-center justify-between gap-2.5 sm:gap-3">
            <div className="flex items-center gap-3 sm:gap-3.5 min-w-0">
              <QualityOneLogo size={48} />
              <div className="min-w-0">
                <p className="text-[11px] font-mono font-semibold tracking-wider text-accent-text uppercase leading-tight">
                  Portal Operasional
                </p>
                <h1 className="mt-0.5 font-display text-lg sm:text-xl font-bold tracking-tight text-ink leading-tight">
                  Quality One
                </h1>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? 'Aktifkan Tema Terang' : 'Aktifkan Tema Gelap'}
                title={isDark ? 'Beralih ke Tema Terang' : 'Beralih ke Tema Gelap'}
                data-testid="theme-toggle-btn"
                className="min-h-[38px] min-w-[38px] rounded-xl border border-line-strong bg-subtle hover:bg-elevated text-ink shadow-xs dark:shadow-black/30 inline-flex items-center justify-center shrink-0 transition-all active:scale-[0.96]"
              >
                {isDark ? <Sun className="w-4 h-4 text-accent-text" /> : <Moon className="w-4 h-4 text-accent-text" />}
              </button>
            </div>
          </div>

          <div className="bg-surface rounded-2xl border border-line p-6 space-y-5 shadow-md shadow-[#0D1213]/[0.06] dark:shadow-black/45">
            <div className="flex items-start gap-3">
              <div
                className={`p-2.5 rounded-lg border shrink-0 ${
                  isRejected
                    ? 'bg-[#FDF0F1] border-[#F0C2C8] text-[#9F2433] dark:bg-[#2B1519] dark:border-[#4D232A] dark:text-[#F2A6B0]'
                    : 'bg-[#FDF5E6] border-[#EED29F] text-[#8A5311] dark:bg-[#271F12] dark:border-[#4A3A20] dark:text-[#F0C67F]'
                }`}
              >
                {isRejected ? (
                  <ShieldAlert className="w-5 h-5" />
                ) : (
                  <Clock className="w-5 h-5" />
                )}
              </div>
              <div>
                <h2 className="text-base font-bold text-ink">
                  {isRejected
                    ? 'Pendaftaran Akun Ditolak'
                    : 'Menunggu Konfirmasi Admin'}
                </h2>
                <p className="mt-1 text-sm text-ink-muted leading-relaxed">
                  {isRejected
                    ? 'Permintaan pendaftaran akun Anda tidak disetujui oleh Admin. Hubungi Admin jika ini adalah kekeliruan.'
                    : 'Pendaftaran akun Anda berhasil dicatat, namun akses ke data Shift Handover menunggu persetujuan Admin terlebih dahulu.'}
                </p>
              </div>
            </div>

            {toast && (
              <div
                role="status"
                className={`p-3 rounded-lg border text-xs sm:text-sm ${
                  toast.ok
                    ? 'bg-[#E9F6F0] border-[#B6DFCD] text-[#115E46] dark:bg-[#122921] dark:border-[#224A3B] dark:text-[#8CD9BC]'
                    : 'bg-[#FDF5E6] border-[#EED29F] text-[#8A5311] dark:bg-[#271F12] dark:border-[#4A3A20] dark:text-[#F0C67F]'
                }`}
              >
                {toast.text}
              </div>
            )}

            <dl className="p-4 rounded-lg bg-subtle border border-line space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-muted">Nama</dt>
                <dd className="font-semibold text-ink">
                  {currentUser.fullName}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-muted">Email</dt>
                <dd className="font-mono text-ink break-all text-right">
                  {currentUser.email}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-muted">Status</dt>
                <dd
                  className={`font-semibold ${
                    isRejected
                      ? 'text-[#9F2433] dark:text-[#F2A6B0]'
                      : 'text-[#8A5311] dark:text-[#F0C67F]'
                  }`}
                >
                  {isRejected ? 'Ditolak Admin' : 'Menunggu Persetujuan'}
                </dd>
              </div>
            </dl>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                disabled={checkingApproval}
                onClick={handleRefreshApprovalStatus}
                className="flex-1 min-h-[44px] px-5 py-2.5 rounded-full bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-sm font-semibold shadow-md shadow-accent/25 dark:shadow-black/45 hover:shadow-lg active:scale-[0.98] inline-flex items-center justify-center gap-2 transition-all"
              >
                <RefreshCw
                  className={`w-4 h-4 ${checkingApproval ? 'animate-spin' : ''}`}
                />
                Periksa Status
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="min-h-[44px] px-5 py-2.5 rounded-full border border-line-strong bg-surface hover:bg-hover text-ink text-sm font-semibold shadow-xs dark:shadow-black/30 hover:shadow-sm active:scale-[0.98] inline-flex items-center justify-center gap-2 transition-all"
              >
                <LogOut className="w-4 h-4" />
                Keluar
              </button>
            </div>
          </div>
        </div>
        <OfflineIndicator />
      </div>
    );
  }

  // Transisi layar loading seragam saat berpindah aplikasi atau kembali ke Pilih Aplikasi
  if (switchingApp === 'selector' && canSwitchApps) {
    return <AppLoadingScreen variant="portal" />;
  }
  if (switchingApp === 'press-test' && canAccessPt) {
    return <AppLoadingScreen variant="press-test" />;
  }
  if (switchingApp === 'ms' && canAccessMs) {
    return <AppLoadingScreen variant="ms" />;
  }

  if (selectorBackupOpen && canAccessBackup(currentUser)) {
    return (
      <div className="min-h-screen bg-canvas text-ink flex flex-col">
        <header className="fixed top-0 left-0 right-0 z-30 h-[60px] bg-surface/95 backdrop-blur-md border-b border-line px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="w-full flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setSelectorBackupOpen(false);
                  setBackupTargetMonth(null);
                }}
                aria-label={activeApp === 'selector' ? 'HOME' : 'Kembali'}
                title={activeApp === 'selector' ? 'HOME' : 'Kembali'}
                data-testid="selector-backup-back-btn"
                className="w-9 h-9 -ml-1.5 rounded-xl hover:bg-hover active:scale-[0.96] text-ink flex items-center justify-center shrink-0 transition-all"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <h1 className="font-display text-base font-bold tracking-tight truncate text-ink">
                Backup Data
              </h1>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setBackupRefreshNonce((prev) => prev + 1)}
                aria-label="Muat ulang data backup"
                title="Muat ulang data backup"
                className="min-h-[38px] min-w-[38px] rounded-xl border border-line-strong bg-surface hover:bg-hover text-ink shadow-xs dark:shadow-black/30 active:scale-[0.97] inline-flex items-center justify-center transition-all"
              >
                <RefreshCw className="w-4 h-4 text-accent-text" />
              </button>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? 'Aktifkan Tema Terang' : 'Aktifkan Tema Gelap'}
                title={isDark ? 'Beralih ke Tema Terang' : 'Beralih ke Tema Gelap'}
                className="min-h-[38px] min-w-[38px] rounded-xl border border-line-strong bg-surface hover:bg-hover text-ink shadow-xs dark:shadow-black/30 active:scale-[0.97] inline-flex items-center justify-center transition-all"
              >
                {isDark ? (
                  <Sun className="w-4 h-4 text-accent-text" />
                ) : (
                  <Moon className="w-4 h-4 text-accent-text" />
                )}
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 pt-[60px] pb-8 w-full min-w-0 animate-view-enter">
          <BackupView
            currentUser={currentUser}
            initialMonth={backupTargetMonth}
            refreshNonce={backupRefreshNonce}
            onHistoryChanged={() => setBackupRefreshNonce((prev) => prev + 1)}
          />
        </main>

        <OfflineIndicator
          userId={currentUser.id}
          onRetrySync={() => void handleManualOfflineSync(false)}
        />
      </div>
    );
  }

  // Masuk ke Press-Test bila diizinkan dan sedang aktif (atau terkunci khusus Press-Test)
  if (canAccessPt && (activeApp === 'press-test' || (!canAccessMs && !canSwitchApps))) {
    return (
      <Suspense fallback={<AppLoadingScreen variant="press-test" />}>
        <PressTestApp
          currentUser={currentUser}
          customMachines={customMachineNames}
          variants={masterVariants}
          machines={mergedMachines}
          variantsLoaded={variantsLoaded}
          machinesLoaded={machinesLoaded}
          onRequestLoadVariants={() => refreshVariants(false)}
          onRequestLoadMachines={() => refreshMachines(false)}
          isDark={isDark}
          onToggleTheme={toggleTheme}
          onLogout={handleLogout}
          onUserUpdated={setCurrentUser}
          onVariantsChanged={() => {
            void refreshVariants(true);
          }}
          onMachinesChanged={() => {
            void refreshMachines(true);
          }}
          onSwitchToSelector={canSwitchApps ? handleSwitchToSelector : undefined}
          dueBackupReminder={dueReminder}
          onOpenBackup={handleOpenBackupScreen}
        />
      </Suspense>
    );
  }

  // Halaman Pilih Aplikasi untuk peran multi-aplikasi atau akun tanpa aplikasi aktif
  if (
    (activeApp === 'selector' && canSwitchApps) ||
    !canAccessMs
  ) {
    if (selectorAdminOpen && currentUser.role === 'admin') {
      return (
        <div className="min-h-screen bg-canvas text-ink flex flex-col">
          <header className="fixed top-0 left-0 right-0 z-30 h-[60px] bg-surface/95 backdrop-blur-md border-b border-line px-4 sm:px-6 flex items-center justify-between gap-3">
            <div className="w-full max-w-5xl mx-auto flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectorAdminOpen(false)}
                  aria-label="HOME"
                  title="HOME"
                  data-testid="selector-admin-back-btn"
                  className="w-9 h-9 -ml-1.5 rounded-xl hover:bg-hover active:scale-[0.96] text-ink flex items-center justify-center shrink-0 transition-all"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <h1 className="font-display text-base font-bold tracking-tight truncate text-ink">
                  Admin
                </h1>
              </div>

              <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setViewRefreshNonce((prev) => prev + 1)}
                aria-label="Muat ulang daftar akun"
                title="Muat ulang daftar akun"
                className="min-h-[38px] min-w-[38px] rounded-xl border border-line-strong bg-surface hover:bg-hover text-ink shadow-xs dark:shadow-black/30 active:scale-[0.97] inline-flex items-center justify-center transition-all"
              >
                <RefreshCw className="w-4 h-4 text-accent-text" />
              </button>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? 'Aktifkan Tema Terang' : 'Aktifkan Tema Gelap'}
                title={isDark ? 'Beralih ke Tema Terang' : 'Beralih ke Tema Gelap'}
                className="min-h-[38px] min-w-[38px] rounded-xl border border-line-strong bg-surface hover:bg-hover text-ink shadow-xs dark:shadow-black/30 active:scale-[0.97] inline-flex items-center justify-center transition-all"
              >
                {isDark ? (
                  <Sun className="w-4 h-4 text-accent-text" />
                ) : (
                  <Moon className="w-4 h-4 text-accent-text" />
                )}
              </button>
              </div>
            </div>
          </header>

          <main className="flex-1 pt-[60px] pb-8 w-full min-w-0 animate-view-enter">
            <AdminView
              currentUser={currentUser}
              refreshNonce={viewRefreshNonce}
              onCurrentUserUpdated={setCurrentUser}
            />
          </main>

          <OfflineIndicator
            userId={currentUser.id}
            onRetrySync={() => void handleManualOfflineSync(false)}
          />
        </div>
      );
    }

    return (
      <>
        <AppSelectorView
          currentUser={currentUser}
          isDark={isDark}
          backupRefreshNonce={backupRefreshNonce}
          onToggleTheme={toggleTheme}
          onSelectApp={handleSelectAppWithTransition}
          onOpenBackup={handleOpenBackupScreen}
          onOpenAdmin={
            currentUser.role === 'admin'
              ? () => {
                  setSelectorBackupOpen(false);
                  setSelectorAdminOpen(true);
                }
              : undefined
          }
          onLogout={handleLogout}
        />
        <OfflineIndicator
          userId={currentUser.id}
          onRetrySync={() => void handleManualOfflineSync(false)}
        />
      </>
    );
  }

  const activeLabel =
    activeNav === 'admin'
      ? 'Admin'
      : activeNav === 'input'
        ? editingReport
          ? 'Edit Laporan'
          : 'Input Laporan'
        : visibleMsTabs.find((t) => t.id === activeNav)?.label ?? 'Beranda';

  const isSubPage = activeNav === 'input' || activeNav === 'admin';
  const rawPrimaryIndex = visibleMsTabs.findIndex(
    (item) => activeNav === item.id || (item.id === 'settings' && activeNav === 'admin')
  );
  const hasPrimaryActive = rawPrimaryIndex >= 0;
  const activePrimaryIndex = Math.max(0, rawPrimaryIndex);

  function handleHeaderBack() {
    navigateBack(activeNav === 'admin' ? 'settings' : 'dashboard');
  }

  const headerShiftStatus = getCurrentShiftStatus(headerNow);
  const headerShiftLabel =
    headerShiftStatus.activeShifts.length > 0
      ? headerShiftStatus.primaryShift
      : headerShiftStatus.statusText.includes('Masa input')
        ? 'Shift 3 (Tenggang s/d 01:00)'
        : headerShiftStatus.statusText.includes('Minggu')
          ? 'Libur Operasional'
          : 'Di luar jam shift';

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-60 md:flex-col md:fixed md:inset-y-0 bg-surface border-r border-line shadow-[2px_0_16px_rgba(13,18,19,0.04)] dark:shadow-[2px_0_24px_rgba(0,0,0,0.35)] z-40">
        <div className="h-[60px] px-4 border-b border-line flex items-center gap-3 shrink-0">
          <BrandLogo size={36} />
          <div className="min-w-0 leading-tight">
            <p className="text-[10px] font-mono tracking-wider text-ink-muted uppercase truncate">
              Shift Handover
            </p>
            <span className="font-display block text-sm font-bold tracking-tight text-ink truncate">
              MILITARY &amp; STABILITY
            </span>
          </div>
        </div>

        <nav aria-label="Navigasi Utama" className="flex-1 px-3 py-4">
          <div className="relative flex flex-col gap-1.5">
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-x-0 top-0 h-[44px] rounded-xl bg-accent shadow-md shadow-accent/25 dark:shadow-black/45 transition-[transform,opacity] duration-250 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                hasPrimaryActive ? 'opacity-100' : 'opacity-0'
              }`}
              style={{ transform: `translateY(${activePrimaryIndex * 50}px)` }}
            />
            {visibleMsTabs.map((item) => {
              const Icon = item.icon;
              const active =
                activeNav === item.id ||
                (item.id === 'settings' && activeNav === 'admin');
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateToPrimaryTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative z-10 w-full h-[44px] px-4 rounded-xl text-left text-sm flex items-center gap-3 transition-[color,transform] duration-200 active:scale-[0.98] whitespace-nowrap ${
                    active
                      ? 'text-white font-semibold'
                      : 'text-ink-muted font-medium hover:bg-hover hover:text-ink'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                      active ? 'scale-105' : ''
                    }`}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {canSwitchApps && (
            <div className="mt-4 pt-3 border-t border-line">
              <button
                type="button"
                onClick={handleSwitchToSelector}
                data-testid="ms-sidebar-switch-app-btn"
                className="w-full h-[40px] px-3.5 rounded-xl text-left text-xs font-semibold text-ink-muted hover:text-accent-text hover:bg-hover flex items-center gap-2.5 transition-colors active:scale-[0.98]"
              >
                <Home className="w-4 h-4 shrink-0" />
                <span>HOME</span>
              </button>
            </div>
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
              <p className="text-xs text-ink-muted capitalize">
                {currentUser.role}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Keluar dari akun"
            title="Keluar dari akun"
            className="min-w-[38px] min-h-[38px] rounded-xl border border-line-strong bg-subtle hover:bg-[#FDF0F1] dark:hover:bg-[#2B1519] hover:border-[#F0C2C8] dark:hover:border-[#4D232A] text-ink-muted hover:text-[#9F2433] dark:hover:text-[#F2A6B0] shadow-xs dark:shadow-black/30 active:scale-[0.95] inline-flex items-center justify-center shrink-0 transition-all"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 md:pl-60 flex flex-col min-w-0">
        {/* Fixed Uniform Top Header (Never Scrolls) */}
        <header className="fixed top-0 left-0 right-0 md:left-60 z-30 h-[60px] bg-surface/95 backdrop-blur-md border-b border-line shadow-sm shadow-[#0D1213]/[0.05] dark:shadow-black/35 px-4 sm:px-6 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            {isSubPage ? (
              <button
                type="button"
                onClick={handleHeaderBack}
                aria-label="Kembali"
                title="Kembali"
                className="w-9 h-9 -ml-1.5 rounded-xl hover:bg-hover active:scale-[0.96] text-ink flex items-center justify-center shrink-0 transition-all"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : (
              <BrandLogo size={38} className="md:hidden" />
            )}
            <div className="min-w-0 leading-tight">
              <h1 className="text-sm sm:text-base font-bold tracking-tight truncate text-ink">
                {isSubPage ? (
                  activeLabel
                ) : (
                  <>
                    <span className="md:hidden text-accent-text">
                      MILITARY &amp; STABILITY
                    </span>
                    <span className="hidden md:inline">{activeLabel}</span>
                  </>
                )}
              </h1>
              <p className="text-[11px] sm:text-xs text-ink-muted truncate mt-0.5">
                <span>{headerShiftStatus.dateFormatted}</span>
                <span className="font-semibold text-accent-text">
                  {' '}
                  · {headerShiftLabel}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canSwitchApps && (
              <button
                type="button"
                onClick={handleSwitchToSelector}
                aria-label="HOME"
                title="HOME"
                data-testid="ms-header-switch-app-btn"
                className="min-h-[38px] min-w-[38px] rounded-xl border border-line-strong bg-surface hover:bg-hover text-ink shadow-xs dark:shadow-black/30 hover:shadow-sm active:scale-[0.97] inline-flex items-center justify-center whitespace-nowrap transition-all"
              >
                <Home className="w-4 h-4 text-accent-text" />
              </button>
            )}
            {(activeNav === 'history' || (activeNav === 'export' && !isReadOnly)) && (
              <button
                type="button"
                onClick={() => setFilterPanelOpen((prev) => !prev)}
                aria-expanded={filterPanelOpen}
                aria-label={filterPanelOpen ? 'Sembunyikan panel filter' : 'Tampilkan panel filter'}
                data-testid="header-filter-toggle-btn"
                className={`min-h-[38px] px-3 py-1.5 rounded-xl border shadow-xs dark:shadow-black/30 hover:shadow-sm active:scale-[0.97] inline-flex items-center gap-1.5 text-xs sm:text-sm whitespace-nowrap transition-all ${
                  filterPanelOpen
                    ? 'bg-accent hover:bg-accent-hover border-accent text-white font-semibold shadow-sm shadow-accent/25 dark:shadow-black/40'
                    : 'border-line-strong bg-surface hover:bg-hover text-ink font-medium'
                }`}
              >
                <Filter className="w-3.5 h-3.5" />
                <span>Filter</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleHeaderRefresh()}
              disabled={refreshingHeader}
              aria-label="Muat ulang data terbaru"
              title="Muat ulang data terbaru dari server"
              data-testid="header-refresh-btn"
              className="min-h-[38px] min-w-[38px] rounded-xl border border-line-strong bg-surface hover:bg-hover disabled:opacity-60 text-ink shadow-xs dark:shadow-black/30 hover:shadow-sm active:scale-[0.97] inline-flex items-center justify-center whitespace-nowrap transition-all"
            >
              <RefreshCw
                className={`w-4 h-4 text-accent-text ${
                  refreshingHeader ? 'animate-spin' : ''
                }`}
              />
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Aktifkan Tema Terang' : 'Aktifkan Tema Gelap'}
              title={isDark ? 'Beralih ke Tema Terang' : 'Beralih ke Tema Gelap'}
              data-testid="theme-toggle-btn"
              className="min-h-[38px] min-w-[38px] rounded-xl border border-line-strong bg-surface hover:bg-hover text-ink shadow-xs dark:shadow-black/30 hover:shadow-sm active:scale-[0.97] inline-flex items-center justify-center whitespace-nowrap transition-all"
            >
              {isDark ? (
                <Sun className="w-4 h-4 text-accent-text" />
              ) : (
                <Moon className="w-4 h-4 text-accent-text" />
              )}
            </button>
          </div>
        </header>

        {/* Active View — edge-to-edge full bleed without horizontal margins */}
        <main className="flex-1 px-0 pt-[60px] pb-16 md:pb-6 w-full min-w-0">
          {/* Backup Reminder Notification */}
          {dueReminder && (
            <BackupReminderBanner
              variant="inline"
              reminder={dueReminder}
              onOpenBackup={handleOpenBackupScreen}
              testId="ms-backup-reminder-banner"
            />
          )}

          {/* Feedback Toast */}
          {toast && (
            <div
              role="status"
              className={`animate-toast-enter px-4 sm:px-5 py-3 border-b shadow-sm text-sm flex items-center justify-between gap-3 ${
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
                title="Tutup"
                className="min-w-[32px] min-h-[32px] rounded-lg hover:bg-black/5 dark:hover:bg-white/10 inline-flex items-center justify-center shrink-0 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activeNav === 'dashboard' && (
            <div key="view-dashboard" className="animate-view-enter">
              <DashboardView
                reports={dashboardReports}
                loading={loadingDashboard}
                currentUser={currentUser}
                onSelectReport={handleOpenReportDetail}
                onCreatePreset={handleCreatePreset}
              />
            </div>
          )}

          {activeNav === 'input' && (
            <div
              ref={inputScrollRef}
              className="fixed inset-x-0 top-[60px] bottom-0 md:left-60 z-20 bg-canvas overflow-y-auto overscroll-contain px-0 pt-0 pb-24 md:pb-8"
            >
              <div className="w-full animate-view-enter">
                {toast && (
                  <div
                    role="status"
                    className={`animate-toast-enter px-4 sm:px-5 py-3 border-b shadow-sm text-sm flex items-center justify-between gap-3 ${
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
                      title="Tutup"
                      className="min-w-[32px] min-h-[32px] rounded-lg hover:bg-black/5 dark:hover:bg-white/10 inline-flex items-center justify-center shrink-0 transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}
                <HandoverFormView
                  currentUser={currentUser}
                  reports={allKnownReports}
                  variants={masterVariants}
                  customMachines={customMachineNames}
                  editingReport={editingReport}
                  presetValues={formPreset}
                  onSubmitReport={handleSubmitReport}
                  onSubmitBulkReports={
                    currentUser.role === 'admin' ? handleSubmitBulkReports : undefined
                  }
                  onCancel={() => navigateBack('dashboard')}
                />
              </div>
            </div>
          )}

          {activeNav === 'history' && (
            <div key="view-history" className="animate-view-enter">
              <HistoryView
                reports={displayedHistoryReports}
                loading={loadingHistory}
                loadingMore={loadingMoreHistory}
                hasMore={historyHasMore}
                hasPendingServerQuery={hasPendingHistoryServerQuery}
                rangeLabel={historyRangeLabel}
                currentUser={currentUser}
                filters={historyFilters}
                machineOptions={allMachineNames}
                showFilterFields={filterPanelOpen}
                onChangeFilters={setHistoryFilters}
                onApplyFilters={() => setAppliedHistoryFilters(historyFilters)}
                onResetFilters={handleResetHistoryFilters}
                onLoadMore={() => {
                  void handleLoadMoreHistory();
                }}
                onSelectReport={handleOpenReportDetail}
                onEditReport={handleStartEdit}
              />
            </div>
          )}

          {activeNav === 'export' && !isReadOnly && (
            <div key="view-export" className="animate-view-enter">
              <Suspense
                fallback={
                  <div className="w-full px-3 sm:px-5 lg:px-6 py-4">
                    <div className="rounded-2xl border border-line bg-surface min-h-[220px] py-12 px-4 flex flex-col items-center justify-center gap-3 text-center text-sm text-ink-muted shadow-xs">
                      <div
                        aria-hidden="true"
                        className="w-36 h-1 rounded-full overflow-hidden bg-accent-soft border border-accent-border/40"
                      >
                        <div className="h-full w-2/5 rounded-full bg-accent animate-loading-sweep" />
                      </div>
                      <span>Menyiapkan modul Ekspor Excel...</span>
                    </div>
                  </div>
                }
              >
                <ExportView
                  filters={exportFilters}
                  appliedWindow={exportAppliedWindow}
                  exportReports={exportSnapshot?.reports ?? []}
                  durationContextReports={allKnownReports}
                  loading={loadingExport}
                  statusMsg={exportStatusMsg}
                  machineOptions={allMachineNames}
                  showFilterFields={filterPanelOpen}
                  onChangeFilters={setExportFilters}
                  onApplyFilters={() => {
                    void handleApplyExportFilters(false);
                  }}
                  onResetFilters={handleResetExportFilters}
                  onSetStatusMsg={setExportStatusMsg}
                />
              </Suspense>
            </div>
          )}

          {activeNav === 'settings' && (
            <div key="view-settings" className="animate-view-enter">
              <SettingsView
                currentUser={currentUser}
                variants={masterVariants}
                machines={mergedMachines}
                variantsLoaded={variantsLoaded}
                machinesLoaded={machinesLoaded}
                onRequestLoadVariants={() => refreshVariants(false)}
                onRequestLoadMachines={() => refreshMachines(false)}
                onLogout={handleLogout}
                onUserUpdated={setCurrentUser}
                onVariantsChanged={() => {
                  void refreshVariants(true);
                }}
                onMachinesChanged={() => {
                  void refreshMachines(true);
                }}
                onSwitchToSelector={canSwitchApps ? handleSwitchToSelector : undefined}
              />
            </div>
          )}
        </main>
      </div>

      {/* Floating Input Button (Dashboard only, hidden for read-only Tamu) */}
      {activeNav === 'dashboard' && !selectedReport && !isReadOnly && (
        <button
          type="button"
          onClick={openFloatingInput}
          aria-label="Input Laporan Baru"
          title="Input Laporan Baru"
          className="animate-modal-up fixed bottom-[72px] right-4 md:bottom-6 md:right-6 z-30 w-13 h-13 rounded-full bg-accent hover:bg-accent-hover hover:scale-[1.04] active:scale-[0.95] text-white shadow-lg shadow-accent/30 dark:shadow-black/60 flex items-center justify-center transition-transform duration-200"
        >
          <Plus className="w-6 h-6 stroke-[2.5]" />
        </button>
      )}

      {/* Mobile Full-Width Docked Bottom Navigation Bar with Sliding Dock Indicator */}
      <nav
        aria-label="Navigasi Mobile"
        className={`md:hidden fixed bottom-0 left-0 right-0 z-30 bg-surface/95 backdrop-blur-md border-t border-line shadow-[0_-4px_16px_rgba(13,18,19,0.06)] dark:shadow-[0_-4px_20px_rgba(0,0,0,0.45)] grid ${
          isReadOnly ? 'grid-cols-3' : 'grid-cols-4'
        } items-center overflow-hidden`}
      >
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 left-0 ${
            isReadOnly ? 'w-1/3' : 'w-1/4'
          } transition-[transform,opacity] duration-250 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            hasPrimaryActive ? 'opacity-100' : 'opacity-0'
          }`}
          style={{ transform: `translateX(${activePrimaryIndex * 100}%)` }}
        >
          <div className="h-full w-full bg-accent-soft relative">
            <span className="absolute top-0 left-3 right-3 h-[2.5px] rounded-b-full bg-accent" />
          </div>
        </div>

        {visibleMsTabs.map((item) => {
          const Icon = item.icon;
          const active =
            activeNav === item.id ||
            (item.id === 'settings' && activeNav === 'admin');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateToPrimaryTab(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative z-10 min-h-[54px] flex flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] transition-colors duration-200 active:scale-[0.96] ${
                active
                  ? 'text-accent-text font-bold'
                  : 'text-ink-muted font-medium hover:text-ink'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                  active ? '-translate-y-0.5 scale-110' : ''
                }`}
              />
              <span className="truncate max-w-full leading-tight">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Detail Modal */}
      <ReportDetailModal
        report={
          selectedReport
            ? allKnownReports.find((r) => r.id === selectedReport.id) ?? selectedReport
            : null
        }
        currentUser={currentUser}
        reports={allKnownReports}
        onClose={handleCloseReportDetail}
        onEdit={handleStartEdit}
        onDelete={handleDeleteReport}
      />

      <OfflineIndicator
        userId={currentUser.id}
        onRetrySync={() => void handleManualOfflineSync(false)}
      />
    </div>
  );
}
