import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  getDocsFromCache,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  SHIFTS,
  type ActivityStage,
  type CategoryType,
  type HandoverFormInput,
  type HandoverReport,
  type MilitaryStatus,
  type ShiftType,
  type StabilityPhase,
  type StabilityStatus,
  type UserProfile,
} from '../../shared/types/handover';
import {
  canSubmitReport,
  validateHandoverInput,
} from '../../domain/handover/handoverLogic';
import {
  buildCreateReportPayload,
  buildHandoverReportDocId,
  buildLegacyReportRepairFields,
  buildUpdateReportPayload,
  inspectHandoverUpdateFailure,
  pruneNoopDeleteFields,
} from '../../domain/handover/reportPayload';
import {
  DASHBOARD_QUERY_LIMIT,
  EXPORT_QUERY_LIMIT,
  type ExportQueryWindow,
} from '../../domain/handover/queryWindow';
import {
  clearMonthEndActivityCache,
  getBrowserLocalStorage,
  readDashboardCache,
  readExportCache,
  readHistoryCacheEntry,
  writeDashboardCache,
  writeExportCache,
  writeHistoryCacheEntry,
} from '../../domain/handover/reportCache';
import {
  planBulkBatchOperations,
  type BulkConflictMode,
} from '../../domain/handover/dailyBulkParser';
import { auth, db } from '../config/firebase';
import {
  attemptFirestoreClientRecovery,
  formatCaughtError,
  handleFirestoreError,
  isFirestoreInternalAssertionError,
  isFirestoreOfflineError,
  OperationType,
  toIsoString,
  WORKSPACE_ID,
} from './firebaseShared';
import {
  applyActiveCaseOpsToBatch,
  prepareActiveCaseSyncOps,
  type ActiveCaseBatchOp,
} from './activeCaseService';
import { inspectActiveCaseWriteFailure } from '../../domain/handover/activeCases';
import { isNetworkLikeError } from '../../domain/offline/offlineQueue';
import {
  enqueueMsCreateLocal,
  enqueueMsEscalationLocal,
  enqueueMsUpdateLocal,
  isDeviceOffline,
} from './offlineSyncService';

function mapDocToReport(id: string, data: DocumentData): HandoverReport {
  return {
    id,
    reportDate: String(data.reportDate ?? ''),
    shift: (data.shift as ShiftType) ?? 'Shift 1',
    category: (data.category as CategoryType) ?? 'OVERHAUL',
    machine: data.machine ? String(data.machine) : null,
    information: String(data.information ?? ''),
    followUp: String(data.followUp ?? ''),
    palletLocation: String(data.palletLocation ?? ''),
    variant:
      typeof data.variant === 'string' && data.variant.trim()
        ? data.variant.trim()
        : undefined,
    routineStabilityPercent:
      typeof data.routineStabilityPercent === 'number'
        ? data.routineStabilityPercent
        : undefined,
    isCompleted: Boolean(data.isCompleted),
    isRepairStart: typeof data.isRepairStart === 'boolean' ? data.isRepairStart : undefined,
    activityStage:
      typeof data.activityStage === 'string'
        ? (data.activityStage as ActivityStage)
        : undefined,
    militaryRound:
      typeof data.militaryRound === 'number' ? data.militaryRound : undefined,
    militaryStatus:
      typeof data.militaryStatus === 'string'
        ? (data.militaryStatus as MilitaryStatus)
        : undefined,
    militaryLeakBoxes:
      typeof data.militaryLeakBoxes === 'number' ? data.militaryLeakBoxes : undefined,
    stabilityPhase:
      typeof data.stabilityPhase === 'string'
        ? (data.stabilityPhase as StabilityPhase)
        : undefined,
    stabilityStatus:
      typeof data.stabilityStatus === 'string'
        ? (data.stabilityStatus as StabilityStatus)
        : undefined,
    leakLine:
      typeof data.leakLine === 'string' && data.leakLine.trim()
        ? data.leakLine.trim()
        : undefined,
    createdBy: String(data.createdBy ?? ''),
    createdByName: String(data.createdByName ?? ''),
    updatedBy: data.updatedBy ? String(data.updatedBy) : null,
    updatedByName: data.updatedByName ? String(data.updatedByName) : null,
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
    syncStatus: 'synced',
  };
}

function sortReportsNewestFirst(list: HandoverReport[]): HandoverReport[] {
  return [...list].sort((a, b) => {
    if (a.reportDate !== b.reportDate) {
      return b.reportDate.localeCompare(a.reportDate);
    }
    const updatedDiff =
      new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    if (updatedDiff !== 0) {
      return updatedDiff;
    }
    const shiftDiff = SHIFTS.indexOf(b.shift) - SHIFTS.indexOf(a.shift);
    if (shiftDiff !== 0) {
      return shiftDiff;
    }
    return a.id.localeCompare(b.id);
  });
}

function isMissingIndexError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '').toLowerCase()
      : '';
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return code === 'failed-precondition' || msg.includes('requires an index');
}

function isPermissionDeniedError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '').toLowerCase()
      : '';
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    code === 'permission-denied' ||
    msg.includes('missing or insufficient permissions')
  );
}

async function applyActiveCaseOpsWithDiagnostics(
  ops: readonly ActiveCaseBatchOp[]
): Promise<void> {
  for (const op of ops) {
    const activePath = `active_cases/${op.caseId}`;
    const ref = doc(db, 'active_cases', op.caseId);
    try {
      if (op.kind === 'set') {
        await setDoc(ref, { ...op.data, updatedAt: serverTimestamp() });
      } else {
        await deleteDoc(ref);
      }
    } catch (activeErr) {
      const errCode =
        typeof activeErr === 'object' && activeErr !== null && 'code' in activeErr
          ? String((activeErr as { code?: unknown }).code ?? '')
          : '';
      let existingData: Record<string, unknown> | null = null;
      let existingReadErr = false;
      try {
        const snap = await getDoc(ref);
        if (snap.exists()) {
          existingData = snap.data();
        }
      } catch {
        existingReadErr = true;
      }
      let liveUser: Record<string, unknown> | null = null;
      const authUid = auth.currentUser?.uid ?? null;
      if (authUid) {
        try {
          const userSnap = await getDoc(doc(db, 'users', authUid));
          if (userSnap.exists()) {
            const u = userSnap.data();
            liveUser = {
              exists: true,
              role: typeof u.role === 'string' ? u.role : typeof u.role,
              approval:
                typeof u.approvalStatus === 'string'
                  ? u.approvalStatus
                  : typeof u.approvalStatus,
              allowedApps: Array.isArray(u.allowedApps) ? u.allowedApps : 'default',
            };
          } else {
            liveUser = { exists: false };
          }
        } catch (uErr) {
          liveUser = {
            readErr:
              typeof uErr === 'object' && uErr !== null && 'code' in uErr
                ? String((uErr as { code?: unknown }).code ?? 'err')
                : 'err',
          };
        }
      }
      const details: Record<string, unknown> =
        op.kind === 'set'
          ? {
              kind: 'set',
              errCode,
              existingReadErr,
              liveUser,
              ...inspectActiveCaseWriteFailure({
                caseId: op.caseId,
                opData: op.data,
                existingData,
                authUid,
              }),
            }
          : {
              kind: 'delete',
              errCode,
              existingReadErr,
              liveUser,
              existingExists: Boolean(existingData),
              existingWs: existingData?.workspaceId ?? null,
            };
      try {
        handleFirestoreError(
          activeErr,
          op.kind === 'set' ? OperationType.WRITE : OperationType.DELETE,
          activePath,
          details
        );
      } catch {
        // Error sudah dicatat dengan path active_cases yang spesifik
      }
    }
  }
}

/**
 * Listener khusus Beranda: hanya memuat jendela operasional terbaru (14 hari terakhir, dibatasi limit)
 * sehingga laporan lama yang sudah selesai tidak ikut diunduh setiap kali web dibuka.
 */
export function subscribeDashboardReportsFirebase(
  windowStartDate: string,
  onData: (reports: HandoverReport[]) => void,
  onError: (message: string) => void
): () => void {
  const reportsPath = 'handover_reports';
  const primaryQuery = query(
    collection(db, reportsPath),
    where('workspaceId', '==', WORKSPACE_ID),
    where('reportDate', '>=', windowStartDate),
    orderBy('reportDate', 'desc'),
    limit(DASHBOARD_QUERY_LIMIT)
  );

  let active = true;
  let fallbackUnsubscribe: (() => void) | null = null;

  const primaryUnsubscribe = onSnapshot(
    primaryQuery,
    (snapshot) => {
      if (!active) return;
      const mapped = snapshot.docs.map((d) => mapDocToReport(d.id, d.data()));
      onData(sortReportsNewestFirst(mapped));
    },
    (error) => {
      if (!active) return;
      if (isMissingIndexError(error)) {
        console.warn(
          'Indeks komposit (workspaceId, reportDate) belum dibuat; menggunakan mode cadangan terbatas:',
          error instanceof Error ? error.message : String(error)
        );
        const fallbackQuery = query(
          collection(db, reportsPath),
          where('workspaceId', '==', WORKSPACE_ID),
          limit(Math.min(DASHBOARD_QUERY_LIMIT, 80))
        );
        fallbackUnsubscribe = onSnapshot(
          fallbackQuery,
          (snapshot) => {
            if (!active) return;
            const mapped = snapshot.docs
              .map((d) => mapDocToReport(d.id, d.data()))
              .filter((r) => r.reportDate >= windowStartDate);
            onData(sortReportsNewestFirst(mapped));
          },
          (fallbackErr) => {
            if (!active) return;
            if (isFirestoreOfflineError(fallbackErr)) {
              onError(
                'Koneksi ke server terputus. Menampilkan data tersimpan hingga koneksi pulih.'
              );
              return;
            }
            try {
              handleFirestoreError(fallbackErr, OperationType.LIST, reportsPath);
            } catch (thrown) {
              onError(formatCaughtError(thrown, 'Gagal memuat data Beranda.'));
            }
          }
        );
        return;
      }

      if (isFirestoreInternalAssertionError(error)) {
        attemptFirestoreClientRecovery(error);
        onError('Sinkronisasi database lokal perlu disegarkan. Silakan muat ulang halaman.');
        return;
      }
      if (isFirestoreOfflineError(error)) {
        onError('Koneksi ke server terputus. Menampilkan data tersimpan hingga koneksi pulih.');
        return;
      }
      try {
        handleFirestoreError(error, OperationType.LIST, reportsPath);
      } catch (thrown) {
        onError(formatCaughtError(thrown, 'Gagal memuat data handover Beranda.'));
      }
    }
  );

  return () => {
    active = false;
    primaryUnsubscribe();
    fallbackUnsubscribe?.();
  };
}

/**
 * Listener ringan khusus sinkronisasi real-time antar-user di Beranda:
 * hanya mendengarkan 2 hari operasional terakhir (kemarin & hari ini, limit 80)
 * memakai indeks komposit yang sudah ada agar kuota tetap sangat hemat namun semua user selalu melihat data yang sama.
 */
export function subscribeRecentDashboardDeltaFirebase(
  recentStartDate: string,
  onDelta: (payload: {
    reports: HandoverReport[];
    recentStartDate: string;
    canReconcileDeletions: boolean;
  }) => void,
  onError?: (message: string) => void
): () => void {
  const reportsPath = 'handover_reports';
  const deltaQuery = query(
    collection(db, reportsPath),
    where('workspaceId', '==', WORKSPACE_ID),
    where('reportDate', '>=', recentStartDate),
    orderBy('reportDate', 'desc'),
    limit(80)
  );

  let active = true;
  const unsubscribe = onSnapshot(
    deltaQuery,
    (snapshot) => {
      if (!active) return;
      if (snapshot.metadata.fromCache && snapshot.empty) {
        return;
      }
      const mapped = sortReportsNewestFirst(
        snapshot.docs.map((d) => mapDocToReport(d.id, d.data()))
      );
      onDelta({
        reports: mapped,
        recentStartDate,
        canReconcileDeletions: !snapshot.metadata.fromCache && snapshot.docs.length < 80,
      });
    },
    (error) => {
      if (!active) return;
      if (isFirestoreOfflineError(error) || isMissingIndexError(error)) {
        return;
      }
      if (isFirestoreInternalAssertionError(error)) {
        attemptFirestoreClientRecovery(error);
        onError?.('Sinkronisasi database lokal perlu disegarkan. Silakan muat ulang halaman.');
        return;
      }
      onError?.(formatCaughtError(error, 'Sinkronisasi real-time Beranda terganggu.'));
    }
  );

  return () => {
    active = false;
    unsubscribe();
  };
}

/**
 * Cache-first loader untuk Beranda: membaca localStorage (dan cache IndexedDB Firestore jika ada)
 * sebelum mengambil dari server Firestore agar kuota baca hemat.
 */
export async function loadDashboardReportsFirebase(options: {
  windowStartDate: string;
  forceRefresh?: boolean;
}): Promise<{ reports: HandoverReport[]; fromCache: boolean; error?: string }> {
  const { windowStartDate, forceRefresh = false } = options;
  const storage = getBrowserLocalStorage();

  if (!forceRefresh) {
    const localCached = readDashboardCache(storage, windowStartDate);
    if (localCached) {
      return { reports: sortReportsNewestFirst(localCached), fromCache: true };
    }
  }

  const reportsPath = 'handover_reports';
  const primaryQuery = query(
    collection(db, reportsPath),
    where('workspaceId', '==', WORKSPACE_ID),
    where('reportDate', '>=', windowStartDate),
    orderBy('reportDate', 'desc'),
    limit(DASHBOARD_QUERY_LIMIT)
  );

  try {
    const snapshot = await getDocs(primaryQuery);
    const mapped = sortReportsNewestFirst(
      snapshot.docs.map((d) => mapDocToReport(d.id, d.data()))
    );
    writeDashboardCache(storage, windowStartDate, mapped);
    return { reports: mapped, fromCache: false };
  } catch (err) {
    if (isMissingIndexError(err)) {
      try {
        const fallbackQuery = query(
          collection(db, reportsPath),
          where('workspaceId', '==', WORKSPACE_ID),
          limit(Math.min(DASHBOARD_QUERY_LIMIT, 80))
        );
        const snap = await getDocs(fallbackQuery);
        const mapped = sortReportsNewestFirst(
          snap.docs
            .map((d) => mapDocToReport(d.id, d.data()))
            .filter((r) => r.reportDate >= windowStartDate)
        );
        writeDashboardCache(storage, windowStartDate, mapped);
        return { reports: mapped, fromCache: false };
      } catch (fallbackErr) {
        err = fallbackErr;
      }
    }

    if (isFirestoreOfflineError(err)) {
      const staleLocal = readDashboardCache(storage, windowStartDate, {
        allowExpired: true,
      });
      if (staleLocal) {
        return {
          reports: sortReportsNewestFirst(staleLocal),
          fromCache: true,
          error: 'Koneksi sedang offline. Menampilkan data Beranda dari cache lokal.',
        };
      }
      try {
        const cachedSnap = await getDocsFromCache(primaryQuery);
        const mapped = sortReportsNewestFirst(
          cachedSnap.docs.map((d) => mapDocToReport(d.id, d.data()))
        );
        return {
          reports: mapped,
          fromCache: true,
          error: 'Koneksi sedang offline. Menampilkan data tersimpan lokal.',
        };
      } catch {
        return {
          reports: [],
          fromCache: false,
          error: 'Gagal terhubung ke server Master Data. Periksa koneksi internet Anda.',
        };
      }
    }

    try {
      handleFirestoreError(err, OperationType.LIST, reportsPath);
    } catch (thrown) {
      return {
        reports: [],
        fromCache: false,
        error: formatCaughtError(thrown, 'Gagal memuat data Beranda dari Master Data.'),
      };
    }
  }
}

export interface TargetedReportQueryOptions {
  startDate?: string;
  endDate?: string;
  exactDate?: string;
  machine?: string;
  category?: CategoryType;
  limitCount?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}

export interface TargetedReportQueryResult {
  reports: HandoverReport[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
  usedFallback?: boolean;
  fromCache?: boolean;
  error?: string;
}

export async function loadHistoryReportsCacheFirstFirebase(
  options: TargetedReportQueryOptions & {
    cacheKey: string;
    forceRefresh?: boolean;
  }
): Promise<TargetedReportQueryResult> {
  const { cacheKey, forceRefresh = false, ...queryOpts } = options;
  const storage = getBrowserLocalStorage();

  if (!forceRefresh && !queryOpts.cursor) {
    const cached = readHistoryCacheEntry(storage, cacheKey);
    if (cached) {
      return {
        reports: sortReportsNewestFirst(cached.reports),
        lastDoc: null,
        hasMore: cached.hasMore,
        fromCache: true,
      };
    }
  }

  const res = await queryHistoryReportsFirebase(queryOpts);
  if (!res.error && !queryOpts.cursor) {
    writeHistoryCacheEntry(storage, {
      cacheKey,
      reports: res.reports,
      hasMore: res.hasMore,
    });
  }
  return {
    ...res,
    fromCache: false,
  };
}

export async function queryHistoryReportsFirebase(
  options: TargetedReportQueryOptions = {}
): Promise<TargetedReportQueryResult> {
  const reportsPath = 'handover_reports';
  const limitCount = options.limitCount ?? 180;
  const constraints: QueryConstraint[] = [where('workspaceId', '==', WORKSPACE_ID)];

  if (options.machine !== undefined) {
    constraints.push(where('machine', '==', options.machine));
  }
  if (options.category !== undefined) {
    constraints.push(where('category', '==', options.category));
  }
  if (options.exactDate) {
    constraints.push(where('reportDate', '==', options.exactDate));
  } else {
    if (options.startDate) {
      constraints.push(where('reportDate', '>=', options.startDate));
    }
    if (options.endDate) {
      constraints.push(where('reportDate', '<=', options.endDate));
    }
  }

  constraints.push(orderBy('reportDate', 'desc'));
  if (options.cursor) {
    constraints.push(startAfter(options.cursor));
  }
  constraints.push(limit(limitCount));

  const q = query(collection(db, reportsPath), ...constraints);

  const filterClientFallback = (list: HandoverReport[]) =>
    list.filter((r) => {
      if (options.machine !== undefined && (r.machine ?? '') !== options.machine) {
        return false;
      }
      if (options.category !== undefined && r.category !== options.category) {
        return false;
      }
      if (options.exactDate && r.reportDate !== options.exactDate) {
        return false;
      }
      if (options.startDate && r.reportDate < options.startDate) {
        return false;
      }
      if (options.endDate && r.reportDate > options.endDate) {
        return false;
      }
      return true;
    });

  try {
    const snapshot = await getDocs(q);
    const mapped = snapshot.docs.map((d) => mapDocToReport(d.id, d.data()));
    const lastDoc =
      snapshot.docs.length > 0 ? snapshot.docs[snapshot.docs.length - 1] : null;
    return {
      reports: sortReportsNewestFirst(mapped),
      lastDoc,
      hasMore: snapshot.docs.length >= limitCount,
    };
  } catch (err) {
    if (isMissingIndexError(err)) {
      console.warn(
        'Indeks komposit belum tersedia, menjalankan query terbatas sementara:',
        err instanceof Error ? err.message : String(err)
      );
      try {
        const fallbackQuery = query(
          collection(db, reportsPath),
          where('workspaceId', '==', WORKSPACE_ID),
          limit(Math.min(limitCount, 80))
        );
        const snap = await getDocs(fallbackQuery);
        const mapped = filterClientFallback(
          snap.docs.map((d) => mapDocToReport(d.id, d.data()))
        );
        return {
          reports: sortReportsNewestFirst(mapped),
          lastDoc: null,
          hasMore: false,
          usedFallback: true,
        };
      } catch (fallbackErr) {
        err = fallbackErr;
      }
    }

    if (isFirestoreOfflineError(err)) {
      try {
        const cachedSnapshot = await getDocsFromCache(q);
        const mapped = cachedSnapshot.docs.map((d) => mapDocToReport(d.id, d.data()));
        return {
          reports: sortReportsNewestFirst(mapped),
          lastDoc: null,
          hasMore: false,
          error:
            'Koneksi ke server Master Data belum tersedia. Menampilkan data tersimpan lokal.',
        };
      } catch {
        return {
          reports: [],
          lastDoc: null,
          hasMore: false,
          error: 'Gagal terhubung ke server Master Data. Periksa koneksi internet Anda.',
        };
      }
    }
    try {
      handleFirestoreError(err, OperationType.LIST, reportsPath);
    } catch (thrown) {
      return {
        reports: [],
        lastDoc: null,
        hasMore: false,
        error: formatCaughtError(thrown, 'Gagal memuat data laporan dari Master Data.'),
      };
    }
  }
}

export async function loadReportsFirebase(options?: {
  startDate?: string;
  endDate?: string;
  machine?: string;
  category?: CategoryType;
  limitCount?: number;
}): Promise<{
  reports: HandoverReport[];
  error?: string;
}> {
  const res = await queryHistoryReportsFirebase({
    startDate: options?.startDate || undefined,
    endDate: options?.endDate || undefined,
    machine:
      options?.machine && options.machine !== 'ALL'
        ? options.machine === '__UMUM__'
          ? ''
          : options.machine
        : undefined,
    category:
      options?.category && options.category !== ('ALL' as unknown as CategoryType)
        ? options.category
        : undefined,
    limitCount: options?.limitCount ?? 250,
  });
  return {
    reports: res.reports,
    error: res.error,
  };
}

export async function loadExportReportsCacheFirstFirebase(options: {
  window: ExportQueryWindow;
  forceRefresh?: boolean;
}): Promise<{
  reports: HandoverReport[];
  fetchedWindow: ExportQueryWindow;
  fromCache: boolean;
  error?: string;
}> {
  const { window: targetWindow, forceRefresh = false } = options;
  const storage = getBrowserLocalStorage();

  if (!forceRefresh) {
    const cached = readExportCache(storage, targetWindow);
    if (cached) {
      return {
        reports: sortReportsNewestFirst(cached.reports),
        fetchedWindow: cached.window,
        fromCache: true,
      };
    }
  }

  const fresh = await loadReportsFirebase({
    startDate: targetWindow.startDate || undefined,
    endDate: targetWindow.endDate || undefined,
    machine: targetWindow.machine,
    category: targetWindow.category === 'ALL' ? undefined : targetWindow.category,
    limitCount: EXPORT_QUERY_LIMIT,
  });

  if (!fresh.error) {
    writeExportCache(storage, targetWindow, fresh.reports);
  }

  return {
    reports: fresh.reports,
    fetchedWindow: targetWindow,
    fromCache: false,
    error: fresh.error,
  };
}

export async function createReportFirebase(
  input: HandoverFormInput,
  user: UserProfile,
  existingIds?: ReadonlySet<string>
): Promise<{ report?: HandoverReport; queuedOffline?: boolean; error?: string }> {
  const permission = canSubmitReport({
    user,
    input,
    editingReport: null,
  });
  if (!permission.allowed) {
    return { error: permission.reason || 'Anda tidak memiliki izin membuat laporan ini.' };
  }

  const validation = validateHandoverInput(input);
  if (!validation.valid) {
    const firstErr = Object.values(validation.errors)[0] || 'Data laporan tidak valid.';
    return { error: firstErr };
  }

  const docId = buildHandoverReportDocId({
    machine: validation.sanitizedMachine,
    reportDate: input.reportDate,
    existingIds,
  });
  const newDocRef = doc(db, 'handover_reports', docId);
  const docPath = `handover_reports/${docId}`;
  const { documentData: payload, optimisticReport } = buildCreateReportPayload({
    id: docId,
    input,
    user,
    timestampSentinel: serverTimestamp(),
  });

  if (isDeviceOffline()) {
    const queued = enqueueMsCreateLocal({ docId, input, user, optimisticReport });
    if (!queued.ok) return { error: queued.error };
    return { report: queued.report, queuedOffline: true };
  }

  let activeCaseOps: ActiveCaseBatchOp[] = [];
  try {
    activeCaseOps = await prepareActiveCaseSyncOps({
      groups: [{ category: input.category, machine: validation.sanitizedMachine }],
      upserts: [optimisticReport],
      user,
    });
    const batch = writeBatch(db);
    batch.set(newDocRef, payload);
    applyActiveCaseOpsToBatch(batch, activeCaseOps);
    await batch.commit();
    clearMonthEndActivityCache(getBrowserLocalStorage());
  } catch (err) {
    if (isNetworkLikeError(err)) {
      const queued = enqueueMsCreateLocal({ docId, input, user, optimisticReport });
      if (!queued.ok) return { error: queued.error };
      return { report: queued.report, queuedOffline: true };
    }
    if (isPermissionDeniedError(err) && activeCaseOps.length > 0) {
      try {
        await setDoc(newDocRef, payload);
        clearMonthEndActivityCache(getBrowserLocalStorage());
        await applyActiveCaseOpsWithDiagnostics(activeCaseOps);
        return { report: { ...optimisticReport, syncStatus: 'synced' }, queuedOffline: false };
      } catch (isolatedErr) {
        try {
          handleFirestoreError(isolatedErr, OperationType.CREATE, docPath);
        } catch (thrown) {
          return {
            error: formatCaughtError(thrown, 'Gagal menyimpan laporan ke Master Data.'),
          };
        }
      }
    }
    try {
      handleFirestoreError(err, OperationType.CREATE, docPath);
    } catch (thrown) {
      return {
        error: formatCaughtError(thrown, 'Gagal menyimpan laporan ke Master Data.'),
      };
    }
  }

  return { report: { ...optimisticReport, syncStatus: 'synced' }, queuedOffline: false };
}

export async function updateReportFirebase(
  reportId: string,
  input: HandoverFormInput,
  user: UserProfile,
  existingReport?: HandoverReport
): Promise<{ report?: HandoverReport; queuedOffline?: boolean; error?: string }> {
  if (existingReport) {
    const permission = canSubmitReport({
      user,
      input,
      editingReport: existingReport,
    });
    if (!permission.allowed) {
      return { error: permission.reason || 'Anda tidak memiliki izin mengedit laporan ini.' };
    }
  }

  const validation = validateHandoverInput(input);
  if (!validation.valid) {
    const firstErr = Object.values(validation.errors)[0] || 'Data laporan tidak valid.';
    return { error: firstErr };
  }

  const docPath = `handover_reports/${reportId}`;
  const reportRef = doc(db, 'handover_reports', reportId);
  const timestampSentinel = serverTimestamp();
  const deleteSentinel = deleteField();
  const { documentUpdates: updates, optimisticReport } = buildUpdateReportPayload({
    reportId,
    input,
    user,
    existingReport,
    timestampSentinel,
    deleteSentinel,
  });

  if (isDeviceOffline()) {
    const queued = enqueueMsUpdateLocal({
      docId: reportId,
      input,
      user,
      existingReport,
      optimisticReport,
    });
    if (!queued.ok) return { error: queued.error };
    return { report: queued.report, queuedOffline: true };
  }

  let activeCaseOps: ActiveCaseBatchOp[] = [];
  let finalUpdates: Record<string, unknown> = updates;
  let repairFields: Record<string, unknown> = {};
  let rawDocData: Record<string, unknown> | null = null;
  let getDocOk = false;

  const buildUpdateFailureResult = async (
    errToReport: unknown,
    stage: 'batch' | 'isolated_report'
  ): Promise<{ error: string }> => {
    const diagnostics = inspectHandoverUpdateFailure({
      reportId,
      user,
      authUid: auth.currentUser?.uid ?? null,
      getDocOk,
      rawDocData,
      finalUpdates,
      repairFields,
      activeCaseOpCount: activeCaseOps.length,
      stage,
      deleteSentinel,
      timestampSentinel,
    });
    const errCode =
      typeof errToReport === 'object' && errToReport !== null && 'code' in errToReport
        ? String((errToReport as { code?: unknown }).code ?? '')
        : '';
    let liveUser: Record<string, unknown> | null = null;
    const authUid = auth.currentUser?.uid;
    if (authUid) {
      try {
        const userSnap = await getDoc(doc(db, 'users', authUid));
        if (userSnap.exists()) {
          const u = userSnap.data();
          liveUser = {
            exists: true,
            role: typeof u.role === 'string' ? u.role : typeof u.role,
            approval: typeof u.approvalStatus === 'string' ? u.approvalStatus : typeof u.approvalStatus,
            canEditAll: u.canEditAll,
            allowedApps: Array.isArray(u.allowedApps) ? u.allowedApps : 'default',
          };
        } else {
          liveUser = { exists: false };
        }
      } catch (uErr) {
        liveUser = {
          readErr:
            typeof uErr === 'object' && uErr !== null && 'code' in uErr
              ? String((uErr as { code?: unknown }).code ?? 'err')
              : 'err',
        };
      }
    }
    const compactDetails: Record<string, unknown> = {
      stage: diagnostics.stage,
      errCode,
      issues: diagnostics.issues,
      activeCaseOpCount: diagnostics.activeCaseOpCount,
      caller: {
        role: diagnostics.callerRole,
        approval: diagnostics.callerApproval,
        canEditAll: diagnostics.callerCanEditAll,
        hasMsApp: diagnostics.callerHasMsApp,
        uidMatch: diagnostics.callerIdMatchesAuth,
        isOwner: diagnostics.isCallerOwnerOfRaw,
      },
      liveUser,
      raw: {
        getOk: diagnostics.getDocOk,
        exists: diagnostics.rawDocExists,
        idOk: diagnostics.rawIdMatches,
        wsOk: diagnostics.rawWorkspaceMatches,
        cByOk: diagnostics.rawCreatedByValid,
        cNameOk: diagnostics.rawCreatedByNameValid,
        cAtOk: diagnostics.rawCreatedAtIsTimestamp,
        extra: diagnostics.rawExtraKeys,
      },
      repairKeys: diagnostics.repairKeys,
      changed: diagnostics.changedSummary,
      rawKeys: Object.keys(diagnostics.rawFieldTypes).length,
      updKeys: diagnostics.updateKeys.length,
    };
    let friendlyFallback =
      'Gagal memperbarui laporan. Pastikan Anda memiliki izin edit.';
    if (diagnostics.issues.includes('caller_not_approved')) {
      friendlyFallback =
        'Akun Anda belum berstatus disetujui (approved). Hubungi Admin untuk menyetujui akun.';
    } else if (diagnostics.issues.includes('caller_missing_ms_app')) {
      friendlyFallback =
        'Akun Anda tidak memiliki akses aplikasi Military & Stability. Hubungi Admin.';
    } else if (diagnostics.issues.includes('not_owner_or_supervisor')) {
      friendlyFallback =
        'Pengawas hanya dapat mengedit laporan yang dibuat sendiri. Hubungi Supervisor atau Admin untuk mengedit laporan ini.';
    }
    try {
      handleFirestoreError(errToReport, OperationType.UPDATE, docPath, compactDetails);
    } catch (thrown) {
      if (
        diagnostics.issues.includes('caller_not_approved') ||
        diagnostics.issues.includes('caller_missing_ms_app') ||
        diagnostics.issues.includes('not_owner_or_supervisor')
      ) {
        return { error: friendlyFallback };
      }
      return {
        error: formatCaughtError(thrown, friendlyFallback),
      };
    }
  };

  try {
    let previousGroup: { category: CategoryType; machine?: string | null } | null =
      existingReport
        ? { category: existingReport.category, machine: existingReport.machine }
        : null;
    try {
      const snap = await getDoc(reportRef);
      getDocOk = true;
      if (snap.exists()) {
        const data = snap.data();
        rawDocData = data;
        if (!previousGroup) {
          previousGroup = {
            category: (data.category as CategoryType) ?? input.category,
            machine: data.machine ? String(data.machine) : null,
          };
        }
        repairFields = buildLegacyReportRepairFields({
          rawDocData: data,
          reportId,
          user,
          existingReport,
          timestampSentinel,
          deleteSentinel,
        });
      }
    } catch (readErr) {
      console.warn(
        `Gagal membaca metadata lama ${docPath} sebelum update:`,
        readErr instanceof Error ? readErr.message : String(readErr)
      );
    }

    activeCaseOps = await prepareActiveCaseSyncOps({
      groups: [
        ...(previousGroup ? [previousGroup] : []),
        { category: input.category, machine: validation.sanitizedMachine },
      ],
      upserts: [optimisticReport],
      user,
    });

    finalUpdates = pruneNoopDeleteFields(
      {
        ...updates,
        ...repairFields,
      },
      rawDocData,
      deleteSentinel
    );

    const batch = writeBatch(db);
    batch.update(reportRef, finalUpdates);
    applyActiveCaseOpsToBatch(batch, activeCaseOps);
    await batch.commit();
    clearMonthEndActivityCache(getBrowserLocalStorage());
  } catch (err) {
    if (isNetworkLikeError(err)) {
      const queued = enqueueMsUpdateLocal({
        docId: reportId,
        input,
        user,
        existingReport,
        optimisticReport,
      });
      if (!queued.ok) return { error: queued.error };
      return { report: queued.report, queuedOffline: true };
    }
    if (isPermissionDeniedError(err) && activeCaseOps.length > 0) {
      try {
        await updateDoc(reportRef, finalUpdates);
        clearMonthEndActivityCache(getBrowserLocalStorage());
        await applyActiveCaseOpsWithDiagnostics(activeCaseOps);
        return { report: { ...optimisticReport, syncStatus: 'synced' }, queuedOffline: false };
      } catch (isolatedErr) {
        return await buildUpdateFailureResult(isolatedErr, 'isolated_report');
      }
    }
    return await buildUpdateFailureResult(err, 'batch');
  }

  return { report: { ...optimisticReport, syncStatus: 'synced' }, queuedOffline: false };
}

export async function saveRoutineEscalationFirebase(params: {
  routineInput: HandoverFormInput;
  escalatedInput: HandoverFormInput;
  user: UserProfile;
  editingReport?: HandoverReport | null;
  existingEscalatedReport?: HandoverReport | null;
  existingIds?: ReadonlySet<string>;
}): Promise<{ reports?: HandoverReport[]; queuedOffline?: boolean; error?: string }> {
  const {
    routineInput,
    escalatedInput,
    user,
    editingReport = null,
    existingEscalatedReport = null,
    existingIds,
  } = params;

  const routinePerm = canSubmitReport({
    user,
    input: routineInput,
    editingReport:
      editingReport?.category === 'STABILITY RUTIN' ? editingReport : null,
  });
  if (!routinePerm.allowed) {
    return {
      error:
        routinePerm.reason ||
        'Anda tidak memiliki izin menyimpan laporan STABILITY RUTIN.',
    };
  }

  const escalatedPerm = canSubmitReport({
    user,
    input: escalatedInput,
    editingReport: existingEscalatedReport ?? null,
  });
  if (!escalatedPerm.allowed) {
    return {
      error:
        escalatedPerm.reason ||
        'Anda tidak memiliki izin menyimpan laporan STABILITY TINGGI.',
    };
  }

  const routineValidation = validateHandoverInput(routineInput);
  if (!routineValidation.valid) {
    const firstErr =
      Object.values(routineValidation.errors)[0] ||
      'Data STABILITY RUTIN tidak valid.';
    return { error: firstErr };
  }

  const escalatedValidation = validateHandoverInput(escalatedInput);
  if (!escalatedValidation.valid) {
    const firstErr =
      Object.values(escalatedValidation.errors)[0] ||
      'Data STABILITY TINGGI tidak valid.';
    return { error: firstErr };
  }

  const nowDate = new Date();
  const nowIso = nowDate.toISOString();
  const usedIds = new Set<string>(existingIds ?? []);
  const pendingWrites: Array<
    | {
        kind: 'set';
        docId: string;
        data: Record<string, unknown>;
      }
    | {
        kind: 'update';
        docId: string;
        data: Record<string, unknown>;
        existingRefReport?: HandoverReport | null;
      }
  > = [];
  const optimisticReports: HandoverReport[] = [];

  if (editingReport && editingReport.category === 'STABILITY RUTIN') {
    usedIds.add(editingReport.id);
    const { documentUpdates, optimisticReport } = buildUpdateReportPayload({
      reportId: editingReport.id,
      input: routineInput,
      user,
      existingReport: editingReport,
      timestampSentinel: serverTimestamp(),
      deleteSentinel: deleteField(),
      nowIso,
    });
    pendingWrites.push({
      kind: 'update',
      docId: editingReport.id,
      data: documentUpdates,
      existingRefReport: editingReport,
    });
    optimisticReports.push(optimisticReport);

    if (existingEscalatedReport) {
      usedIds.add(existingEscalatedReport.id);
      const escUpdate = buildUpdateReportPayload({
        reportId: existingEscalatedReport.id,
        input: escalatedInput,
        user,
        existingReport: existingEscalatedReport,
        timestampSentinel: serverTimestamp(),
        deleteSentinel: deleteField(),
        nowIso,
      });
      pendingWrites.push({
        kind: 'update',
        docId: existingEscalatedReport.id,
        data: escUpdate.documentUpdates,
        existingRefReport: existingEscalatedReport,
      });
      optimisticReports.push(escUpdate.optimisticReport);
    } else {
      const escalatedDocId = buildHandoverReportDocId({
        machine: escalatedValidation.sanitizedMachine,
        reportDate: escalatedInput.reportDate,
        now: nowDate,
        existingIds: usedIds,
      });
      usedIds.add(escalatedDocId);
      const escCreate = buildCreateReportPayload({
        id: escalatedDocId,
        input: escalatedInput,
        user,
        timestampSentinel: serverTimestamp(),
        nowIso,
      });
      pendingWrites.push({
        kind: 'set',
        docId: escalatedDocId,
        data: escCreate.documentData,
      });
      optimisticReports.push(escCreate.optimisticReport);
    }
  } else if (editingReport) {
    // Jika mengedit dokumen non-STABILITY RUTIN lalu diubah menjadi STABILITY RUTIN >= 5%
    usedIds.add(editingReport.id);
    const escUpdate = buildUpdateReportPayload({
      reportId: editingReport.id,
      input: escalatedInput,
      user,
      existingReport: editingReport,
      timestampSentinel: serverTimestamp(),
      deleteSentinel: deleteField(),
      nowIso,
    });
    pendingWrites.push({
      kind: 'update',
      docId: editingReport.id,
      data: escUpdate.documentUpdates,
      existingRefReport: editingReport,
    });

    const routineDocId = buildHandoverReportDocId({
      machine: routineValidation.sanitizedMachine,
      reportDate: routineInput.reportDate,
      now: nowDate,
      existingIds: usedIds,
    });
    usedIds.add(routineDocId);
    const routineCreate = buildCreateReportPayload({
      id: routineDocId,
      input: routineInput,
      user,
      timestampSentinel: serverTimestamp(),
      nowIso,
    });
    pendingWrites.push({
      kind: 'set',
      docId: routineDocId,
      data: routineCreate.documentData,
    });
    optimisticReports.push(routineCreate.optimisticReport, escUpdate.optimisticReport);
  } else {
    const routineDocId = buildHandoverReportDocId({
      machine: routineValidation.sanitizedMachine,
      reportDate: routineInput.reportDate,
      now: nowDate,
      existingIds: usedIds,
    });
    usedIds.add(routineDocId);

    const escalatedDocId = buildHandoverReportDocId({
      machine: escalatedValidation.sanitizedMachine,
      reportDate: escalatedInput.reportDate,
      now: nowDate,
      existingIds: usedIds,
    });
    usedIds.add(escalatedDocId);

    const routineCreate = buildCreateReportPayload({
      id: routineDocId,
      input: routineInput,
      user,
      timestampSentinel: serverTimestamp(),
      nowIso,
    });
    const escCreate = buildCreateReportPayload({
      id: escalatedDocId,
      input: escalatedInput,
      user,
      timestampSentinel: serverTimestamp(),
      nowIso,
    });

    pendingWrites.push(
      {
        kind: 'set',
        docId: routineDocId,
        data: routineCreate.documentData,
      },
      {
        kind: 'set',
        docId: escalatedDocId,
        data: escCreate.documentData,
      }
    );
    optimisticReports.push(routineCreate.optimisticReport, escCreate.optimisticReport);
  }

  if (isDeviceOffline()) {
    const queued = enqueueMsEscalationLocal({
      routineInput,
      escalatedInput,
      user,
      editingReport,
      existingEscalatedReport,
      optimisticReports,
    });
    if (!queued.ok) return { error: queued.error };
    return { reports: queued.reports, queuedOffline: true };
  }

  try {
    const batch = writeBatch(db);
    await Promise.all(
      pendingWrites.map(async (writeOp) => {
        const ref = doc(db, 'handover_reports', writeOp.docId);
        if (writeOp.kind === 'set') {
          batch.set(ref, writeOp.data);
          return;
        }
        let repairFields: Record<string, unknown> = {};
        try {
          const snap = await getDoc(ref);
          if (snap.exists()) {
            repairFields = buildLegacyReportRepairFields({
              rawDocData: snap.data(),
              reportId: writeOp.docId,
              user,
              existingReport: writeOp.existingRefReport,
              timestampSentinel: serverTimestamp(),
              deleteSentinel: deleteField(),
            });
          }
        } catch (readErr) {
          console.warn(
            `Gagal membaca metadata lama handover_reports/${writeOp.docId} sebelum update:`,
            readErr instanceof Error ? readErr.message : String(readErr)
          );
        }
        batch.update(ref, { ...writeOp.data, ...repairFields });
      })
    );

    const activeCaseOps = await prepareActiveCaseSyncOps({
      groups: [
        {
          category: escalatedInput.category,
          machine: escalatedValidation.sanitizedMachine,
        },
        ...(editingReport && editingReport.category !== 'STABILITY RUTIN'
          ? [{ category: editingReport.category, machine: editingReport.machine }]
          : []),
      ],
      upserts: optimisticReports,
      user,
    });
    applyActiveCaseOpsToBatch(batch, activeCaseOps);
    await batch.commit();
  } catch (err) {
    if (isNetworkLikeError(err)) {
      const queued = enqueueMsEscalationLocal({
        routineInput,
        escalatedInput,
        user,
        editingReport,
        existingEscalatedReport,
        optimisticReports,
      });
      if (!queued.ok) return { error: queued.error };
      return { reports: queued.reports, queuedOffline: true };
    }
    try {
      handleFirestoreError(err, OperationType.WRITE, 'handover_reports');
    } catch (thrown) {
      return {
        error: formatCaughtError(
          thrown,
          'Gagal menyimpan laporan Stability Rutin dan Stability Tinggi.'
        ),
      };
    }
  }

  return {
    reports: optimisticReports.map((rep) => ({ ...rep, syncStatus: 'synced' })),
    queuedOffline: false,
  };
}

export interface BatchReleaseSummary {
  createdCount: number;
  updatedCount: number;
  deletedCount: number;
}

export async function createBatchReportsFirebase(
  inputs: HandoverFormInput[],
  user: UserProfile,
  options?: {
    conflictMode?: BulkConflictMode;
    existingReports?: HandoverReport[];
    targetDate?: string;
  }
): Promise<{
  reports?: HandoverReport[];
  summary?: BatchReleaseSummary;
  error?: string;
}> {
  if (user.role !== 'admin') {
    return {
      error: 'Fitur input 1 hari full hanya tersedia untuk akun Admin.',
    };
  }

  if (!inputs || inputs.length === 0) {
    return { error: 'Tidak ada item laporan yang dipilih untuk dirilis.' };
  }

  const conflictMode: BulkConflictMode = options?.conflictMode ?? 'append';
  const existingReports = options?.existingReports ?? [];

  for (let idx = 0; idx < inputs.length; idx += 1) {
    const input = inputs[idx];
    const permission = canSubmitReport({
      user,
      input,
      editingReport: null,
    });
    if (!permission.allowed) {
      return {
        error:
          permission.reason ||
          `Item #${idx + 1} (${input.machine || '-'}) tidak memiliki izin simpan.`,
      };
    }

    const validation = validateHandoverInput(input, { requireVariant: false });
    if (!validation.valid) {
      const firstErr =
        Object.values(validation.errors)[0] || 'Data laporan tidak valid.';
      return {
        error: `Item #${idx + 1} (${input.machine || '-'} · ${input.shift}): ${firstErr}`,
      };
    }
  }

  const plan = planBulkBatchOperations({
    inputs,
    existingReports,
    conflictMode,
    targetDate: options?.targetDate,
  });

  const batchUser: Pick<UserProfile, 'id' | 'fullName'> = {
    id: user.id,
    fullName: (user.fullName || 'Admin').trim().slice(0, 120) || 'Admin',
  };
  const nowDate = new Date();
  const nowIso = nowDate.toISOString();
  const usedIds = new Set<string>(existingReports.map((r) => r.id));

  type BatchOp =
    | {
        kind: 'set';
        docId: string;
        data: DocumentData;
        optimistic: HandoverReport;
      }
    | {
        kind: 'update';
        docId: string;
        data: DocumentData;
        optimistic: HandoverReport;
      }
    | {
        kind: 'delete';
        docId: string;
      };

  const operations: BatchOp[] = [];
  const optimisticReports: HandoverReport[] = [];

  for (const upd of plan.updates) {
    const { input, existingReport, reportId } = upd;
    const { documentUpdates, optimisticReport } = buildUpdateReportPayload({
      reportId,
      input,
      user: batchUser,
      existingReport,
      timestampSentinel: serverTimestamp(),
      deleteSentinel: deleteField(),
      nowIso,
    });
    operations.push({
      kind: 'update',
      docId: reportId,
      data: documentUpdates as DocumentData,
      optimistic: optimisticReport,
    });
    optimisticReports.push(optimisticReport);
  }

  for (let idx = 0; idx < plan.creates.length; idx += 1) {
    const input = plan.creates[idx];
    const docId = buildHandoverReportDocId({
      machine: input.machine,
      reportDate: input.reportDate,
      now: nowDate,
      existingIds: usedIds,
    });
    usedIds.add(docId);

    const { documentData, optimisticReport } = buildCreateReportPayload({
      id: docId,
      input,
      user: batchUser,
      timestampSentinel: serverTimestamp(),
      nowIso,
    });
    operations.push({
      kind: 'set',
      docId,
      data: documentData as DocumentData,
      optimistic: optimisticReport,
    });
    optimisticReports.push(optimisticReport);
  }

  for (const delRep of plan.deletes) {
    operations.push({ kind: 'delete', docId: delRep.id });
  }

  try {
    const affectedGroups: Array<{ category: CategoryType; machine?: string | null }> = [];
    for (const op of optimisticReports) {
      affectedGroups.push({ category: op.category, machine: op.machine });
    }
    for (const upd of plan.updates) {
      affectedGroups.push({
        category: upd.existingReport.category,
        machine: upd.existingReport.machine,
      });
    }
    for (const delRep of plan.deletes) {
      affectedGroups.push({ category: delRep.category, machine: delRep.machine });
    }
    const activeCaseOps = await prepareActiveCaseSyncOps({
      groups: affectedGroups,
      upserts: optimisticReports,
      deletedIds: new Set(plan.deletes.map((d) => d.id)),
      user: batchUser,
    });

    const updateRepairByDocId = new Map<string, Record<string, unknown>>();
    if (plan.updates.length > 0) {
      await Promise.all(
        plan.updates.map(async (upd) => {
          try {
            const snap = await getDoc(doc(db, 'handover_reports', upd.reportId));
            if (snap.exists()) {
              const repair = buildLegacyReportRepairFields({
                rawDocData: snap.data(),
                reportId: upd.reportId,
                user: batchUser,
                existingReport: upd.existingReport,
                timestampSentinel: serverTimestamp(),
                deleteSentinel: deleteField(),
              });
              if (Object.keys(repair).length > 0) {
                updateRepairByDocId.set(upd.reportId, repair);
              }
            }
          } catch (readErr) {
            console.warn(
              `Gagal membaca metadata lama handover_reports/${upd.reportId} sebelum batch update:`,
              readErr instanceof Error ? readErr.message : String(readErr)
            );
          }
        })
      );
    }

    const CHUNK_SIZE = 450;
    for (let offset = 0; offset < operations.length; offset += CHUNK_SIZE) {
      const chunk = operations.slice(offset, offset + CHUNK_SIZE);
      const isLastChunk = offset + CHUNK_SIZE >= operations.length;
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, 'handover_reports', op.docId);
        if (op.kind === 'set') {
          batch.set(ref, op.data);
        } else if (op.kind === 'update') {
          const repair = updateRepairByDocId.get(op.docId);
          batch.update(ref, repair ? { ...op.data, ...repair } : op.data);
        } else {
          batch.delete(ref);
        }
      }
      if (isLastChunk && chunk.length + activeCaseOps.length <= 480) {
        applyActiveCaseOpsToBatch(batch, activeCaseOps);
      }
      await batch.commit();
      if (isLastChunk && chunk.length + activeCaseOps.length > 480 && activeCaseOps.length > 0) {
        const activeBatch = writeBatch(db);
        applyActiveCaseOpsToBatch(activeBatch, activeCaseOps);
        await activeBatch.commit();
      }
    }
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, 'handover_reports');
    } catch (thrown) {
      return {
        error: formatCaughtError(
          thrown,
          'Gagal merilis batch laporan harian ke Master Data.'
        ),
      };
    }
  }

  return {
    reports: optimisticReports,
    summary: {
      createdCount: plan.creates.length,
      updatedCount: plan.updates.length,
      deletedCount: plan.deletes.length,
    },
  };
}
