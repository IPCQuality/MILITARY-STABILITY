import {
  deleteField,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import type {
  CategoryType,
  HandoverFormInput,
  HandoverReport,
  UserProfile,
} from '../../shared/types/handover';
import type {
  PressTestFormInput,
  PressTestRecord,
} from '../../shared/types/pressTest';
import {
  buildCreateReportPayload,
  buildLegacyReportRepairFields,
  buildUpdateReportPayload,
} from '../../domain/handover/reportPayload';
import {
  buildLegacyPressTestRepairFields,
  buildPressTestFirestorePayload,
} from '../../domain/pressTest/pressTestLogic';
import {
  buildQueueId,
  canUserFlushItem,
  enqueueOfflineItem,
  getBrowserQueueStorage,
  getPendingCountForUser,
  getPendingMsReportsForUser,
  getPendingPressTestRecordsForUser,
  readOfflineQueue,
  removeOfflineQueueItem,
  type OfflineQueueItem,
  type PendingMsCreateItem,
  type PendingMsEscalationItem,
  type PendingMsUpdateItem,
  type PendingPressTestCreateItem,
  type PendingPressTestUpdateItem,
} from '../../domain/offline/offlineQueue';
import { db } from '../config/firebase';
import {
  applyActiveCaseOpsToBatch,
  prepareActiveCaseSyncOps,
} from './activeCaseService';

const PRESS_TEST_COLLECTION = 'presstest';

export interface OfflineSyncSnapshot {
  pendingCount: number;
  syncing: boolean;
  lastError: string | null;
}

type SyncListener = (snapshot: OfflineSyncSnapshot) => void;

const listeners = new Set<SyncListener>();
let activeFlushPromise: Promise<FlushOfflineResult> | null = null;
let isSyncing = false;
let lastSyncError: string | null = null;

export function isDeviceOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function getSnapshot(userId?: string | null): OfflineSyncSnapshot {
  return {
    pendingCount: getPendingCountForUser(getBrowserQueueStorage(), userId),
    syncing: isSyncing,
    lastError: lastSyncError,
  };
}

function notifyListeners(userId?: string | null): void {
  const snap = getSnapshot(userId);
  for (const listener of listeners) {
    listener(snap);
  }
}

export function subscribeOfflineSync(listener: SyncListener, userId?: string | null): () => void {
  listeners.add(listener);
  listener(getSnapshot(userId));
  return () => {
    listeners.delete(listener);
  };
}

export function notifyOfflineSyncChanged(userId?: string | null): void {
  notifyListeners(userId);
}

export function getPendingMsReportsLocal(userId?: string | null): HandoverReport[] {
  return getPendingMsReportsForUser(getBrowserQueueStorage(), userId);
}

export function getPendingPressTestsLocal(userId?: string | null): PressTestRecord[] {
  return getPendingPressTestRecordsForUser(getBrowserQueueStorage(), userId);
}

export function enqueueMsCreateLocal(params: {
  docId: string;
  input: HandoverFormInput;
  user: UserProfile;
  optimisticReport: HandoverReport;
}): { ok: boolean; report?: HandoverReport; error?: string } {
  const pendingReport: HandoverReport = {
    ...params.optimisticReport,
    syncStatus: 'pending',
  };
  const item: PendingMsCreateItem = {
    queueId: buildQueueId('ms_create', params.docId),
    kind: 'ms_create',
    docId: params.docId,
    userId: params.user.id,
    queuedAt: new Date().toISOString(),
    input: params.input,
    optimisticReport: pendingReport,
  };
  const res = enqueueOfflineItem(getBrowserQueueStorage(), item);
  if (!res.ok) return { ok: false, error: res.error };
  notifyListeners(params.user.id);
  return { ok: true, report: pendingReport };
}

export function enqueueMsUpdateLocal(params: {
  docId: string;
  input: HandoverFormInput;
  user: UserProfile;
  existingReport?: HandoverReport;
  optimisticReport: HandoverReport;
}): { ok: boolean; report?: HandoverReport; error?: string } {
  const pendingReport: HandoverReport = {
    ...params.optimisticReport,
    syncStatus: 'pending',
  };
  const item: PendingMsUpdateItem = {
    queueId: buildQueueId('ms_update', params.docId),
    kind: 'ms_update',
    docId: params.docId,
    userId: params.user.id,
    queuedAt: new Date().toISOString(),
    input: params.input,
    existingReport: params.existingReport,
    optimisticReport: pendingReport,
  };
  const res = enqueueOfflineItem(getBrowserQueueStorage(), item);
  if (!res.ok) return { ok: false, error: res.error };
  notifyListeners(params.user.id);
  return { ok: true, report: pendingReport };
}

export function enqueueMsEscalationLocal(params: {
  routineInput: HandoverFormInput;
  escalatedInput: HandoverFormInput;
  user: UserProfile;
  editingReport?: HandoverReport | null;
  existingEscalatedReport?: HandoverReport | null;
  optimisticReports: HandoverReport[];
}): { ok: boolean; reports?: HandoverReport[]; error?: string } {
  const pendingReports = params.optimisticReports.map((rep) => ({
    ...rep,
    syncStatus: 'pending' as const,
  }));
  const anchorId = pendingReports[0]?.id ?? `ESC_${Date.now()}`;
  const item: PendingMsEscalationItem = {
    queueId: buildQueueId('ms_esc', anchorId),
    kind: 'ms_escalation',
    docId: anchorId,
    userId: params.user.id,
    queuedAt: new Date().toISOString(),
    routineInput: params.routineInput,
    escalatedInput: params.escalatedInput,
    editingReport: params.editingReport ?? null,
    existingEscalatedReport: params.existingEscalatedReport ?? null,
    optimisticReports: pendingReports,
  };
  const res = enqueueOfflineItem(getBrowserQueueStorage(), item);
  if (!res.ok) return { ok: false, error: res.error };
  notifyListeners(params.user.id);
  return { ok: true, reports: pendingReports };
}

export function enqueuePressTestCreateLocal(params: {
  docId: string;
  input: PressTestFormInput;
  user: UserProfile;
  optimisticRecord: PressTestRecord;
}): { ok: boolean; record?: PressTestRecord; error?: string } {
  const pendingRecord: PressTestRecord = {
    ...params.optimisticRecord,
    syncStatus: 'pending',
  };
  const item: PendingPressTestCreateItem = {
    queueId: buildQueueId('pt_create', params.docId),
    kind: 'pt_create',
    docId: params.docId,
    userId: params.user.id,
    queuedAt: new Date().toISOString(),
    input: params.input,
    optimisticRecord: pendingRecord,
  };
  const res = enqueueOfflineItem(getBrowserQueueStorage(), item);
  if (!res.ok) return { ok: false, error: res.error };
  notifyListeners(params.user.id);
  return { ok: true, record: pendingRecord };
}

export function enqueuePressTestUpdateLocal(params: {
  docId: string;
  input: PressTestFormInput;
  user: UserProfile;
  existingRecord: PressTestRecord;
  optimisticRecord: PressTestRecord;
}): { ok: boolean; record?: PressTestRecord; error?: string } {
  const pendingRecord: PressTestRecord = {
    ...params.optimisticRecord,
    syncStatus: 'pending',
  };
  const item: PendingPressTestUpdateItem = {
    queueId: buildQueueId('pt_update', params.docId),
    kind: 'pt_update',
    docId: params.docId,
    userId: params.user.id,
    queuedAt: new Date().toISOString(),
    input: params.input,
    existingRecord: params.existingRecord,
    optimisticRecord: pendingRecord,
  };
  const res = enqueueOfflineItem(getBrowserQueueStorage(), item);
  if (!res.ok) return { ok: false, error: res.error };
  notifyListeners(params.user.id);
  return { ok: true, record: pendingRecord };
}

async function uploadQueueItem(item: OfflineQueueItem, user: UserProfile): Promise<{
  msReports?: HandoverReport[];
  ptRecords?: PressTestRecord[];
}> {
  if (item.kind === 'ms_create') {
    const newDocRef = doc(db, 'handover_reports', item.docId);
    const { documentData, optimisticReport } = buildCreateReportPayload({
      id: item.docId,
      input: item.input,
      user,
      timestampSentinel: serverTimestamp(),
      nowIso: item.optimisticReport.createdAt,
    });
    const activeCaseOps = await prepareActiveCaseSyncOps({
      groups: [{ category: item.input.category, machine: optimisticReport.machine }],
      upserts: [optimisticReport],
      user,
    });
    const batch = writeBatch(db);
    batch.set(newDocRef, documentData);
    applyActiveCaseOpsToBatch(batch, activeCaseOps);
    await batch.commit();
    return { msReports: [{ ...optimisticReport, syncStatus: 'synced' }] };
  }

  if (item.kind === 'ms_update') {
    const reportRef = doc(db, 'handover_reports', item.docId);
    const { documentUpdates, optimisticReport } = buildUpdateReportPayload({
      reportId: item.docId,
      input: item.input,
      user,
      existingReport: item.existingReport,
      timestampSentinel: serverTimestamp(),
      deleteSentinel: deleteField(),
      nowIso: item.optimisticReport.updatedAt,
    });
    let previousGroup: { category: CategoryType; machine?: string | null } | null =
      item.existingReport
        ? { category: item.existingReport.category, machine: item.existingReport.machine }
        : null;
    let repairFields: Record<string, unknown> = {};
    try {
      const snap = await getDoc(reportRef);
      if (snap.exists()) {
        const data = snap.data();
        if (!previousGroup) {
          previousGroup = {
            category: (data.category as CategoryType) ?? item.input.category,
            machine: data.machine ? String(data.machine) : null,
          };
        }
        repairFields = buildLegacyReportRepairFields({
          rawDocData: data,
          reportId: item.docId,
          user,
          existingReport: item.existingReport,
          timestampSentinel: serverTimestamp(),
          deleteSentinel: deleteField(),
        });
      }
    } catch (readErr) {
      console.warn(
        `Gagal membaca metadata lama handover_reports/${item.docId} saat sinkron offline:`,
        readErr instanceof Error ? readErr.message : String(readErr)
      );
    }
    const activeCaseOps = await prepareActiveCaseSyncOps({
      groups: [
        ...(previousGroup ? [previousGroup] : []),
        { category: item.input.category, machine: optimisticReport.machine },
      ],
      upserts: [optimisticReport],
      user,
    });
    const batch = writeBatch(db);
    batch.update(reportRef, { ...documentUpdates, ...repairFields });
    applyActiveCaseOpsToBatch(batch, activeCaseOps);
    await batch.commit();
    return { msReports: [{ ...optimisticReport, syncStatus: 'synced' }] };
  }

  if (item.kind === 'ms_escalation') {
    const batch = writeBatch(db);
    const syncedReports: HandoverReport[] = [];
    const groups: Array<{ category: CategoryType; machine?: string | null }> = [];
    for (const rep of item.optimisticReports) {
      const isRoutine = rep.category === 'STABILITY RUTIN';
      const targetInput = isRoutine ? item.routineInput : item.escalatedInput;
      const isEditingRoutine =
        isRoutine &&
        item.editingReport &&
        item.editingReport.id === rep.id;
      const isEditingEsc =
        !isRoutine &&
        ((item.existingEscalatedReport && item.existingEscalatedReport.id === rep.id) ||
          (item.editingReport && item.editingReport.id === rep.id));

      if (isEditingRoutine || isEditingEsc) {
        const existingTarget = isEditingRoutine
          ? item.editingReport!
          : item.existingEscalatedReport?.id === rep.id
            ? item.existingEscalatedReport
            : item.editingReport!;
        const upd = buildUpdateReportPayload({
          reportId: rep.id,
          input: targetInput,
          user,
          existingReport: existingTarget,
          timestampSentinel: serverTimestamp(),
          deleteSentinel: deleteField(),
          nowIso: rep.updatedAt,
        });
        const ref = doc(db, 'handover_reports', rep.id);
        let repairFields: Record<string, unknown> = {};
        try {
          const snap = await getDoc(ref);
          if (snap.exists()) {
            repairFields = buildLegacyReportRepairFields({
              rawDocData: snap.data(),
              reportId: rep.id,
              user,
              existingReport: existingTarget,
              timestampSentinel: serverTimestamp(),
              deleteSentinel: deleteField(),
            });
          }
        } catch (readErr) {
          console.warn(
            `Gagal membaca metadata lama handover_reports/${rep.id} saat sinkron eskalasi offline:`,
            readErr instanceof Error ? readErr.message : String(readErr)
          );
        }
        batch.update(ref, { ...upd.documentUpdates, ...repairFields });
        syncedReports.push({ ...upd.optimisticReport, syncStatus: 'synced' });
        groups.push({ category: upd.optimisticReport.category, machine: upd.optimisticReport.machine });
      } else {
        const crt = buildCreateReportPayload({
          id: rep.id,
          input: targetInput,
          user,
          timestampSentinel: serverTimestamp(),
          nowIso: rep.createdAt,
        });
        batch.set(doc(db, 'handover_reports', rep.id), crt.documentData);
        syncedReports.push({ ...crt.optimisticReport, syncStatus: 'synced' });
        groups.push({ category: crt.optimisticReport.category, machine: crt.optimisticReport.machine });
      }
    }
    const activeCaseOps = await prepareActiveCaseSyncOps({
      groups,
      upserts: syncedReports,
      user,
    });
    applyActiveCaseOpsToBatch(batch, activeCaseOps);
    await batch.commit();
    return { msReports: syncedReports };
  }

  if (item.kind === 'pt_create') {
    const payload = buildPressTestFirestorePayload({
      id: item.docId,
      input: item.input,
      user,
      timestampSentinel: serverTimestamp(),
      isUpdate: false,
    });
    await setDoc(doc(db, PRESS_TEST_COLLECTION, item.docId), payload);
    return { ptRecords: [{ ...item.optimisticRecord, syncStatus: 'synced' }] };
  }

  const payload = buildPressTestFirestorePayload({
    id: item.docId,
    input: item.input,
    user,
    timestampSentinel: serverTimestamp(),
    isUpdate: true,
  });
  const ptRef = doc(db, PRESS_TEST_COLLECTION, item.docId);
  let ptRepairFields: Record<string, unknown> = {};
  try {
    const snap = await getDoc(ptRef);
    if (snap.exists()) {
      ptRepairFields = buildLegacyPressTestRepairFields({
        rawDocData: snap.data(),
        testId: item.docId,
        user,
        existingRecord: item.existingRecord,
        timestampSentinel: serverTimestamp(),
        deleteSentinel: deleteField(),
      });
    }
  } catch (readErr) {
    console.warn(
      `Gagal membaca metadata lama ${PRESS_TEST_COLLECTION}/${item.docId} saat sinkron offline:`,
      readErr instanceof Error ? readErr.message : String(readErr)
    );
  }
  await updateDoc(ptRef, { ...payload, ...ptRepairFields });
  return { ptRecords: [{ ...item.optimisticRecord, syncStatus: 'synced' }] };
}

export interface FlushOfflineResult {
  uploadedCount: number;
  failedCount: number;
  remainingCount: number;
  uploadedMsReports: HandoverReport[];
  uploadedPtRecords: PressTestRecord[];
  error?: string;
}

export async function flushOfflineQueue(
  user: UserProfile | null | undefined
): Promise<FlushOfflineResult> {
  const storage = getBrowserQueueStorage();
  if (!user || isDeviceOffline()) {
    return {
      uploadedCount: 0,
      failedCount: 0,
      remainingCount: getPendingCountForUser(storage, user?.id),
      uploadedMsReports: [],
      uploadedPtRecords: [],
    };
  }

  if (activeFlushPromise) {
    return activeFlushPromise;
  }

  activeFlushPromise = (async (): Promise<FlushOfflineResult> => {
    const items = readOfflineQueue(storage).filter((it) => canUserFlushItem(it, user));
    if (items.length === 0) {
      lastSyncError = null;
      notifyListeners(user.id);
      return {
        uploadedCount: 0,
        failedCount: 0,
        remainingCount: getPendingCountForUser(storage, user.id),
        uploadedMsReports: [],
        uploadedPtRecords: [],
      };
    }

    isSyncing = true;
    lastSyncError = null;
    notifyListeners(user.id);

    let uploadedCount = 0;
    let failedCount = 0;
    const uploadedMsReports: HandoverReport[] = [];
    const uploadedPtRecords: PressTestRecord[] = [];
    let firstErr: string | undefined;

    for (const item of items) {
      if (isDeviceOffline()) {
        failedCount += 1;
        break;
      }
      try {
        const res = await uploadQueueItem(item, user);
        removeOfflineQueueItem(storage, item.queueId);
        uploadedCount += 1;
        if (res.msReports) uploadedMsReports.push(...res.msReports);
        if (res.ptRecords) uploadedPtRecords.push(...res.ptRecords);
        notifyListeners(user.id);
      } catch (err) {
        failedCount += 1;
        if (!firstErr) {
          firstErr =
            err instanceof Error
              ? err.message
              : 'Sebagian laporan belum dapat diunggah. Akan dicoba ulang saat sinyal stabil.';
        }
      }
    }

    isSyncing = false;
    lastSyncError = failedCount > 0 ? firstErr ?? 'Sebagian laporan menunggu sinyal stabil.' : null;
    const remainingCount = getPendingCountForUser(storage, user.id);
    notifyListeners(user.id);

    return {
      uploadedCount,
      failedCount,
      remainingCount,
      uploadedMsReports,
      uploadedPtRecords,
      error: firstErr,
    };
  })().finally(() => {
    activeFlushPromise = null;
  });

  return activeFlushPromise;
}
