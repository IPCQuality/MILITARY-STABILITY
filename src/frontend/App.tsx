import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  ArrowLeft,
  Clock,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  Settings,
  ShieldAlert,
  Sun,
} from 'lucide-react';
import type {
  HandoverFormInput,
  HandoverReport,
  HistoryFilters,
  NavSection,
  UserProfile,
} from '../shared/types/handover';
import { auth, db } from '../backend/config/firebase';
import {
  clearLegacyDemoStorage,
  createBatchReportsFirebase,
  createReportFirebase,
  ensureFirebaseUserProfile,
  normalizeApprovalStatus,
  normalizeUserRole,
  PRIMARY_ADMIN_EMAIL,
  signOutFirebase,
  subscribeReportsFirebase,
  updateReportFirebase,
} from '../backend/services';
import { AuthView } from './pages/AuthView';
import { DashboardView } from './pages/DashboardView';
import { HandoverFormView } from './pages/HandoverFormView';
import { HistoryView } from './pages/HistoryView';
import { ExportView } from './pages/ExportView';
import { SettingsView } from './pages/SettingsView';
import { AdminView } from './pages/AdminView';
import { BrandLogo } from './ui/BrandLogo';
import { OfflineIndicator } from './ui/OfflineIndicator';
import { ReportDetailModal } from './ui/ReportDetailModal';
import {
  getCurrentDocumentScrollY,
  resetDocumentScrollPosition,
  setDocumentScrollPosition,
  useBodyScrollLock,
} from './hooks/useBodyScrollLock';
import { useTheme } from './hooks/useTheme';
import { getCurrentShiftStatus, mapAuthErrorMessage } from '../domain/handover/handoverLogic';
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
  { id: 'settings', label: 'Pengaturan', icon: Settings },
];

export default function App() {
  const { isDark, toggleTheme } = useTheme();
  const [initializing, setInitializing] = useState(true);
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [reports, setReports] = useState<HandoverReport[]>([]);
  const [loadingReports, setLoadingReports] = useState(false);
  const [selectedReport, setSelectedReport] = useState<HandoverReport | null>(null);
  const [editingReport, setEditingReport] = useState<HandoverReport | null>(null);
  const [formPreset, setFormPreset] = useState<Partial<HandoverFormInput> | null>(null);

  const [historyFilters, setHistoryFilters] = useState<HistoryFilters>({
    date: '',
    startDate: '',
    endDate: '',
    shift: 'ALL',
    category: 'ALL',
    status: 'ALL',
    keyword: '',
  });

  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [headerNow, setHeaderNow] = useState(() => new Date());
  const [checkingApproval, setCheckingApproval] = useState(false);
  const inputScrollRef = useRef<HTMLDivElement | null>(null);
  const historySeqRef = useRef(0);
  const historyInitializedRef = useRef(false);
  const currentHistoryEntryRef = useRef<AppHistoryEntry>(
    createHistoryEntry('dashboard', 0)
  );
  const inAppStackRef = useRef<AppHistoryEntry[]>([createHistoryEntry('dashboard', 0)]);
  const pendingScrollRestoreRef = useRef<{ nav: NavSection; scrollY: number } | null>(null);
  const reportsRef = useRef<HandoverReport[]>(reports);
  reportsRef.current = reports;
  const activeNavRef = useRef<NavSection>(activeNav);
  activeNavRef.current = activeNav;

  useBodyScrollLock(
    Boolean(currentUser) && currentUser?.approvalStatus === 'approved' && activeNav === 'input',
    { restoreScroll: false }
  );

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
    if (!currentUser || currentUser.approvalStatus !== 'approved') {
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
  }, [currentUser?.id, currentUser?.approvalStatus]);

  useEffect(() => {
    if (!currentUser || currentUser.approvalStatus !== 'approved') return;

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
  }, [currentUser?.id, currentUser?.approvalStatus]);

  useEffect(() => {
    if (!currentUser || currentUser.approvalStatus !== 'approved') return;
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
  }, [
    currentUser?.id,
    currentUser?.approvalStatus,
    activeNav,
    readActiveScrollY,
    syncCurrentHistoryScroll,
  ]);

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
        setCurrentUser(null);
        setReports([]);
        setAuthReady(true);
        setInitializing(false);
        return;
      }

      if (!firebaseUser.emailVerified) {
        setCurrentUser(null);
        setReports([]);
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
        setSessionNotice(null);
      } catch (err) {
        if (!active) return;
        const msg =
          err instanceof Error
            ? mapAuthErrorMessage(err.message)
            : 'Gagal memuat profil pengguna dari Firestore.';
        setSessionNotice(msg);
        setCurrentUser(null);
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

  // Dengarkan perubahan status persetujuan & role akun secara real-time
  useEffect(() => {
    if (!authReady || !currentUser?.id) {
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
          Boolean(data.canEditAll) || isPrimaryAdmin || nextRole !== 'pengawas';
        const nextName = String(data.fullName || currentUser.fullName);

        setCurrentUser((prev) => {
          if (!prev) return prev;
          const nextPhoto = auth.currentUser?.photoURL ?? prev.photoURL ?? null;
          if (
            prev.role === nextRole &&
            prev.approvalStatus === nextApproval &&
            prev.canEditAll === nextCanEditAll &&
            prev.fullName === nextName &&
            prev.photoURL === nextPhoto
          ) {
            return prev;
          }
          return {
            ...prev,
            fullName: nextName,
            role: nextRole,
            canEditAll: nextCanEditAll,
            approvalStatus: nextApproval,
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
  }, [authReady, currentUser?.id, currentUser?.email, currentUser?.fullName]);

  // Pasang real-time listener Firestore hanya setelah auth siap & user disetujui Admin
  useEffect(() => {
    if (!authReady || !currentUser || currentUser.approvalStatus !== 'approved') {
      setReports([]);
      setLoadingReports(false);
      return;
    }

    setLoadingReports(true);
    const unsubscribe = subscribeReportsFirebase(
      (nextReports) => {
        setReports(nextReports);
        setLoadingReports(false);
      },
      (errMessage) => {
        setLoadingReports(false);
        showToast(false, errMessage);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [authReady, currentUser?.id, currentUser?.approvalStatus, showToast]);

  function handleAuthenticated(user: UserProfile) {
    setSessionNotice(null);
    setCurrentUser(user);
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
    await signOutFirebase();
    setCurrentUser(null);
    setReports([]);
    setEditingReport(null);
    setSelectedReport(null);
    historyInitializedRef.current = false;
    historySeqRef.current = 0;
    const initial = createHistoryEntry('dashboard', 0, { scrollY: 0 });
    currentHistoryEntryRef.current = initial;
    inAppStackRef.current = [initial];
    setActiveNav('dashboard');
  }

  async function handleSubmitReport(
    input: HandoverFormInput,
    editingId: string | null
  ): Promise<{ ok: boolean; error?: string }> {
    if (!currentUser) {
      return { ok: false, error: 'Sesi pengguna tidak ditemukan.' };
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
      setEditingReport(null);
      setFormPreset(null);
      navigateBack('dashboard');
      showToast(true, 'Laporan berhasil diperbarui dan disinkronkan.');
      return { ok: true };
    }

    const res = await createReportFirebase(input, currentUser);
    if (res.error || !res.report) {
      showToast(false, res.error || 'Gagal menyimpan laporan.');
      return { ok: false, error: res.error };
    }

    setFormPreset(null);
    navigateBack('dashboard');
    showToast(true, 'Laporan handover berhasil disimpan.');
    return { ok: true };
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
      existingReports: reports,
      targetDate: options?.targetDate,
    });
    if (res.error || !res.reports) {
      showToast(false, res.error || 'Gagal merilis laporan harian.');
      return { ok: false, error: res.error };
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
    const wasModalOpen = currentHistoryEntryRef.current.modalReportId !== null;
    pushHistoryNavigation('input', { replace: wasModalOpen });
    setSelectedReport(null);
    setFormPreset(null);
    setEditingReport(report);
    setActiveNav('input');
  }

  function handleCreatePreset(preset: Partial<HandoverFormInput>) {
    pushHistoryNavigation('input');
    setEditingReport(null);
    setFormPreset(preset);
    setActiveNav('input');
  }

  function openFloatingInput() {
    pushHistoryNavigation('input');
    setEditingReport(null);
    setFormPreset(null);
    setActiveNav('input');
  }

  if (initializing) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#0F1115] flex items-center justify-center p-6">
        <div className="text-center flex flex-col items-center gap-2.5">
          <BrandLogo size={44} />
          <p className="text-sm font-bold text-slate-900 dark:text-zinc-100 tracking-tight">
            MILITARY &amp; STABILITY
          </p>
          <p className="text-xs text-slate-500 dark:text-zinc-400">Memuat sesi aplikasi...</p>
        </div>
      </div>
    );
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
      <div className="min-h-screen bg-slate-50 dark:bg-[#0F1115] text-slate-900 dark:text-zinc-100 flex flex-col justify-center py-8 px-4 sm:px-6">
        <div className="max-w-md w-full mx-auto space-y-4">
          <div className="bg-white dark:bg-[#161920] text-slate-900 dark:text-white rounded-2xl px-5 py-5 sm:px-6 border border-slate-200/90 dark:border-zinc-800 shadow-xs flex items-center justify-between gap-2.5 sm:gap-3">
            <div className="flex items-center gap-3 sm:gap-3.5 min-w-0">
              <BrandLogo size={46} />
              <div className="min-w-0">
                <p className="text-[11px] font-mono font-semibold tracking-wider text-teal-700 dark:text-dark-accent uppercase leading-tight">
                  Shift Handover Log
                </p>
                <h1 className="mt-1 text-[17px] sm:text-xl font-bold tracking-tight text-slate-900 dark:text-zinc-100 leading-tight">
                  MILITARY &amp; STABILITY
                </h1>
              </div>
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Aktifkan Tema Terang' : 'Aktifkan Tema Gelap'}
              title={isDark ? 'Beralih ke Tema Terang' : 'Beralih ke Tema Gelap'}
              data-testid="theme-toggle-btn"
              className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#1D212A] hover:bg-slate-100 dark:hover:bg-[#252A35] text-slate-700 dark:text-zinc-200 inline-flex items-center justify-center shrink-0 transition-all active:scale-[0.96]"
            >
              {isDark ? <Sun className="w-4 h-4 text-dark-accent" /> : <Moon className="w-4 h-4 text-teal-700" />}
            </button>
          </div>

          <div className="bg-white dark:bg-[#161920] rounded-2xl border border-slate-200/90 dark:border-zinc-800 p-6 space-y-5 shadow-xs">
            <div className="flex items-start gap-3">
              <div
                className={`p-2.5 rounded-lg border shrink-0 ${
                  isRejected
                    ? 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-900/25 dark:border-rose-800/50 dark:text-rose-300'
                    : 'bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-900/25 dark:border-amber-800/50 dark:text-amber-200/90'
                }`}
              >
                {isRejected ? (
                  <ShieldAlert className="w-5 h-5" />
                ) : (
                  <Clock className="w-5 h-5" />
                )}
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-zinc-100">
                  {isRejected
                    ? 'Pendaftaran Akun Ditolak'
                    : 'Menunggu Konfirmasi Admin'}
                </h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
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
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-800/50 dark:text-emerald-200'
                    : 'bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-950/40 dark:border-amber-800/50 dark:text-amber-200'
                }`}
              >
                {toast.text}
              </div>
            )}

            <dl className="p-4 rounded-lg bg-slate-50 dark:bg-[#1D212A] border border-slate-200 dark:border-zinc-800 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500 dark:text-zinc-400">Nama</dt>
                <dd className="font-semibold text-slate-900 dark:text-zinc-100">
                  {currentUser.fullName}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500 dark:text-zinc-400">Email</dt>
                <dd className="font-mono text-slate-800 dark:text-zinc-200 break-all text-right">
                  {currentUser.email}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500 dark:text-zinc-400">Status</dt>
                <dd
                  className={`font-semibold ${
                    isRejected
                      ? 'text-rose-700 dark:text-rose-300'
                      : 'text-amber-700 dark:text-amber-300/90'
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
                className="flex-1 min-h-[44px] px-5 py-2.5 rounded-full bg-teal-700 hover:bg-teal-800 dark:bg-teal-700 dark:hover:bg-teal-600 disabled:opacity-50 text-white text-sm font-semibold shadow-sm shadow-teal-700/20 dark:shadow-none hover:shadow-md active:scale-[0.98] inline-flex items-center justify-center gap-2 transition-all"
              >
                <RefreshCw
                  className={`w-4 h-4 ${checkingApproval ? 'animate-spin' : ''}`}
                />
                Periksa Status
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="min-h-[44px] px-5 py-2.5 rounded-full border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#1D212A] hover:bg-slate-50 dark:hover:bg-[#252A35] text-slate-700 dark:text-zinc-200 text-sm font-semibold shadow-xs hover:shadow-sm active:scale-[0.98] inline-flex items-center justify-center gap-2 transition-all"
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

  const activeLabel =
    activeNav === 'admin'
      ? 'Menu Admin'
      : activeNav === 'input'
        ? editingReport
          ? 'Edit Handover'
          : 'Input Handover'
        : PRIMARY_TABS.find((t) => t.id === activeNav)?.label ?? 'Beranda';

  const isSubPage = activeNav === 'input' || activeNav === 'admin';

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
    <div className="min-h-screen bg-slate-50 dark:bg-[#0F1115] text-slate-900 dark:text-zinc-100 flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-60 md:flex-col md:fixed md:inset-y-0 bg-white dark:bg-[#161920] border-r border-slate-200 dark:border-zinc-800/90 z-40">
        <div className="h-[60px] px-4 border-b border-slate-200 dark:border-zinc-800/90 flex items-center gap-3 shrink-0">
          <BrandLogo size={36} />
          <div className="min-w-0 leading-tight">
            <p className="text-[10px] font-mono tracking-wider text-slate-500 dark:text-zinc-400 uppercase truncate">
              Shift Handover
            </p>
            <span className="block text-sm font-bold tracking-tight text-slate-900 dark:text-zinc-100 truncate">
              MILITARY &amp; STABILITY
            </span>
          </div>
        </div>

        <nav aria-label="Navigasi Utama" className="flex-1 px-3 py-4 space-y-1.5">
          {PRIMARY_TABS.map((item) => {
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
                className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl text-left text-sm font-medium flex items-center gap-3 transition-all active:scale-[0.98] whitespace-nowrap ${
                  active
                    ? 'bg-teal-700 dark:bg-teal-700 text-white font-semibold shadow-sm shadow-teal-700/20 dark:shadow-none'
                    : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-[#1D212A] hover:text-slate-900 dark:hover:text-zinc-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-zinc-800/90 space-y-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
              {currentUser.fullName}
            </p>
            <p className="text-xs text-slate-500 dark:text-zinc-400 capitalize">
              {currentUser.role}
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[40px] px-4 py-2 rounded-full border border-slate-200 dark:border-zinc-700/80 bg-white dark:bg-[#1D212A] hover:bg-slate-50 dark:hover:bg-[#252A35] text-xs font-semibold text-slate-700 dark:text-zinc-200 shadow-xs hover:shadow-sm active:scale-[0.98] inline-flex items-center justify-center gap-2 transition-all"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 md:pl-60 flex flex-col min-w-0">
        {/* Fixed Uniform Top Header (Never Scrolls) */}
        <header className="fixed top-0 left-0 right-0 md:left-60 z-30 h-[60px] bg-white/95 dark:bg-[#13161C]/95 backdrop-blur-md border-b border-slate-200 dark:border-zinc-800/90 px-4 sm:px-6 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            {isSubPage ? (
              <button
                type="button"
                onClick={handleHeaderBack}
                aria-label="Kembali"
                className="w-9 h-9 -ml-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#1D212A] active:scale-[0.96] text-slate-700 dark:text-zinc-200 flex items-center justify-center shrink-0 transition-all"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : (
              <BrandLogo size={38} className="md:hidden" />
            )}
            <div className="min-w-0 leading-tight">
              <h1 className="text-sm sm:text-base font-bold tracking-tight truncate text-slate-900 dark:text-zinc-100">
                {isSubPage ? (
                  activeLabel
                ) : (
                  <>
                    <span className="md:hidden text-teal-700 dark:text-dark-accent">
                      MILITARY &amp; STABILITY
                    </span>
                    <span className="hidden md:inline">{activeLabel}</span>
                  </>
                )}
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                <span>{headerShiftStatus.dateFormatted}</span>
                <span className="font-semibold text-teal-700 dark:text-dark-accent">
                  {' '}
                  · {headerShiftLabel}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Aktifkan Tema Terang' : 'Aktifkan Tema Gelap'}
              title={isDark ? 'Beralih ke Tema Terang' : 'Beralih ke Tema Gelap'}
              data-testid="theme-toggle-btn"
              className="min-h-[38px] min-w-[38px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700/80 bg-white dark:bg-[#1D212A] hover:bg-slate-50 dark:hover:bg-[#252A35] text-xs font-semibold text-slate-700 dark:text-zinc-200 shadow-xs hover:shadow-sm active:scale-[0.97] inline-flex items-center justify-center whitespace-nowrap transition-all"
            >
              {isDark ? (
                <Sun className="w-4 h-4 text-dark-accent" />
              ) : (
                <Moon className="w-4 h-4 text-teal-700" />
              )}
            </button>
          </div>
        </header>

        {/* Active View — edge-to-edge full bleed without horizontal margins */}
        <main className="flex-1 px-0 pt-[60px] pb-16 md:pb-6 w-full min-w-0">
          {/* Feedback Toast */}
          {toast && (
            <div
              role="status"
              className={`px-4 sm:px-5 py-3 border-b text-sm flex items-center justify-between gap-3 ${
                toast.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-800/50 dark:text-emerald-200'
                  : 'bg-rose-50 border-rose-200 text-rose-900 dark:bg-rose-950/40 dark:border-rose-800/50 dark:text-rose-200'
              }`}
            >
              <span>{toast.text}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="text-xs font-semibold underline shrink-0"
              >
                Tutup
              </button>
            </div>
          )}

          {activeNav === 'dashboard' && (
            <DashboardView
              reports={reports}
              loading={loadingReports}
              currentUser={currentUser}
              onSelectReport={handleOpenReportDetail}
              onCreatePreset={handleCreatePreset}
            />
          )}

          {activeNav === 'input' && (
            <div
              ref={inputScrollRef}
              className="fixed inset-x-0 top-[60px] bottom-0 md:left-60 z-20 bg-white dark:bg-[#161920] overflow-y-auto overscroll-contain px-0 pt-0 pb-16 md:pb-6"
            >
              <div className="w-full">
                {toast && (
                  <div
                    role="status"
                    className={`px-4 sm:px-5 py-3 border-b text-sm flex items-center justify-between gap-3 ${
                      toast.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-950/60 dark:border-emerald-800/60 dark:text-emerald-200'
                        : 'bg-rose-50 border-rose-200 text-rose-900 dark:bg-rose-950/60 dark:border-rose-800/60 dark:text-rose-200'
                    }`}
                  >
                    <span>{toast.text}</span>
                    <button
                      type="button"
                      onClick={() => setToast(null)}
                      className="text-xs font-semibold underline shrink-0"
                    >
                      Tutup
                    </button>
                  </div>
                )}
                <HandoverFormView
                  currentUser={currentUser}
                  reports={reports}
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
            <HistoryView
              reports={reports}
              loading={loadingReports}
              currentUser={currentUser}
              filters={historyFilters}
              onChangeFilters={setHistoryFilters}
              onSelectReport={handleOpenReportDetail}
              onEditReport={handleStartEdit}
            />
          )}

          {activeNav === 'export' && (
            <ExportView
              reports={reports}
              onRefreshReports={setReports}
            />
          )}

          {activeNav === 'settings' && (
            <SettingsView
              currentUser={currentUser}
              onLogout={handleLogout}
              onOpenAdmin={
                currentUser.role === 'admin'
                  ? () => {
                      pushHistoryNavigation('admin');
                      setActiveNav('admin');
                    }
                  : undefined
              }
            />
          )}

          {activeNav === 'admin' && (
            <AdminView currentUser={currentUser} />
          )}
        </main>
      </div>

      {/* Floating Input Button (Dashboard only) */}
      {activeNav === 'dashboard' && !selectedReport && (
        <button
          type="button"
          onClick={openFloatingInput}
          aria-label="Input Handover Baru"
          className="fixed bottom-[72px] right-4 md:bottom-6 md:right-6 z-30 w-13 h-13 rounded-full bg-teal-700 hover:bg-teal-800 dark:bg-teal-700 dark:hover:bg-teal-600 hover:scale-[1.03] active:scale-[0.96] text-white shadow-lg shadow-teal-700/25 dark:shadow-black/40 flex items-center justify-center transition-all"
        >
          <Plus className="w-6 h-6 stroke-[2.5]" />
        </button>
      )}

      {/* Mobile Full-Width Docked Bottom Navigation Bar */}
      <nav
        aria-label="Navigasi Mobile"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 dark:bg-[#161920]/95 backdrop-blur-md border-t border-slate-200 dark:border-zinc-800/90 grid grid-cols-4 items-center"
      >
        {PRIMARY_TABS.map((item) => {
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
              className={`min-h-[54px] flex flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] transition-colors active:scale-[0.97] ${
                active
                  ? 'text-teal-700 dark:text-dark-accent font-bold bg-teal-50/60 dark:bg-teal-900/20'
                  : 'text-slate-500 dark:text-zinc-400 font-medium hover:text-slate-900 dark:hover:text-zinc-100'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate max-w-full leading-tight">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Detail Modal */}
      <ReportDetailModal
        report={selectedReport}
        currentUser={currentUser}
        reports={reports}
        onClose={handleCloseReportDetail}
        onEdit={handleStartEdit}
      />

      <OfflineIndicator />
    </div>
  );
}
