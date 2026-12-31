import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
} from 'firebase/firestore';
import type { ShiftType, UserProfile } from '../../shared/types/handover';
import type {
  PressTestCategory,
  PressTestFormInput,
  PressTestLeakItem,
  PressTestRecord,
} from '../../shared/types/pressTest';
import {
  buildLegacyPressTestRepairFields,
  buildPressTestDocId,
  buildPressTestFirestorePayload,
  validatePressTestInput,
} from '../../domain/pressTest/pressTestLogic';
import { db } from '../config/firebase';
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
import { isNetworkLikeError } from '../../domain/offline/offlineQueue';
import {
  enqueuePressTestCreateLocal,
  enqueuePressTestUpdateLocal,
  isDeviceOffline,
} from './offlineSyncService';
import {
  clearMonthEndActivityCache,
  getBrowserLocalStorage,
} from '../../domain/handover/reportCache';

const PRESS_TEST_COLLECTION = 'presstest';
const DEFAULT_QUERY_LIMIT = 300;

function mapPressTestDoc(id: string, data: DocumentData): PressTestRecord {
  const rawLeaks = Array.isArray(data.leaks) ? data.leaks : [];
  const leaks: PressTestLeakItem[] = rawLeaks
    .filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === 'object'
    )
    .map((item) => ({
      leakType: String(item.leakType ?? ''),
      lineNozzle: String(item.lineNozzle ?? ''),
      ...(typeof item.photoDataUrl === 'string' && item.photoDataUrl
        ? { photoDataUrl: item.photoDataUrl }
        : {}),
    }));

  return {
    id,
    workspaceId: String(data.workspaceId ?? WORKSPACE_ID),
    reportDate: String(data.reportDate ?? ''),
    shift: (data.shift as ShiftType) ?? 'Shift 1',
    machine: String(data.machine ?? ''),
    variant: String(data.variant ?? ''),
    category: (data.category as PressTestCategory) ?? 'OH',
    turunanCount: Number(data.turunanCount ?? 5),
    hasLeak: Boolean(data.hasLeak),
    leaks,
    notes: String(data.notes ?? ''),
    createdBy: String(data.createdBy ?? ''),
    createdByName: String(data.createdByName ?? 'Operator'),
    updatedBy: String(data.updatedBy ?? ''),
    updatedByName: String(data.updatedByName ?? 'Operator'),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
    syncStatus: 'synced',
  };
}

export function subscribePressTestsByDateRangeFirebase(
  startDate: string,
  endDate: string,
  onData: (records: PressTestRecord[]) => void,
  onError?: (msg: string) => void
): () => void {
  const q = query(
    collection(db, PRESS_TEST_COLLECTION),
    where('workspaceId', '==', WORKSPACE_ID),
    where('reportDate', '>=', startDate),
    where('reportDate', '<=', endDate),
    orderBy('reportDate', 'desc'),
    limit(DEFAULT_QUERY_LIMIT)
  );

  return onSnapshot(
    q,
    (snap) => {
      const records = snap.docs
        .map((d) => mapPressTestDoc(d.id, d.data()))
        .sort((a, b) => {
          const dateCmp = b.reportDate.localeCompare(a.reportDate);
          if (dateCmp !== 0) return dateCmp;
          return b.createdAt.localeCompare(a.createdAt);
        });
      onData(records);
    },
    (error) => {
      if (isFirestoreOfflineError(error)) return;
      if (isFirestoreInternalAssertionError(error)) {
        attemptFirestoreClientRecovery(error);
        onError?.('Sinkronisasi database lokal perlu disegarkan. Silakan muat ulang halaman.');
        return;
      }
      onError?.(formatCaughtError(error, 'Gagal memuat data Press-Test.'));
    }
  );
}

export async function loadPressTestsByDateRangeFirebase(
  startDate: string,
  endDate: string
): Promise<{ records: PressTestRecord[]; error?: string }> {
  try {
    const q = query(
      collection(db, PRESS_TEST_COLLECTION),
      where('workspaceId', '==', WORKSPACE_ID),
      where('reportDate', '>=', startDate),
      where('reportDate', '<=', endDate),
      orderBy('reportDate', 'desc'),
      limit(500)
    );
    const snap = await getDocs(q);
    const records = snap.docs
      .map((d) => mapPressTestDoc(d.id, d.data()))
      .sort((a, b) => {
        const dateCmp = b.reportDate.localeCompare(a.reportDate);
        if (dateCmp !== 0) return dateCmp;
        return b.createdAt.localeCompare(a.createdAt);
      });
    return { records };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.LIST, PRESS_TEST_COLLECTION);
    } catch (thrown) {
      return {
        records: [],
        error: formatCaughtError(thrown, 'Gagal memuat data Press-Test dari server.'),
      };
    }
  }
}

export async function createPressTestFirebase(
  input: PressTestFormInput,
  user: UserProfile
): Promise<{ record?: PressTestRecord; queuedOffline?: boolean; error?: string }> {
  const validation = validatePressTestInput(input);
  if (!validation.valid) {
    return { error: Object.values(validation.errors)[0] || 'Data Press-Test belum lengkap.' };
  }

  const sanitizedInput: PressTestFormInput = { ...input, leaks: validation.sanitizedLeaks };
  const docId = buildPressTestDocId(input.machine, input.reportDate);
  const path = `${PRESS_TEST_COLLECTION}/${docId}`;
  const nowIso = new Date().toISOString();
  const optimisticRecord: PressTestRecord = {
    id: docId,
    workspaceId: WORKSPACE_ID,
    reportDate: input.reportDate,
    shift: input.shift,
    machine: input.machine.trim(),
    variant: input.variant.trim(),
    category: input.category,
    turunanCount: Math.round(input.turunanCount),
    hasLeak: Boolean(input.hasLeak),
    leaks: input.hasLeak ? validation.sanitizedLeaks : [],
    notes: (input.notes ?? '').trim(),
    createdBy: user.id,
    createdByName: user.fullName || 'Operator',
    updatedBy: user.id,
    updatedByName: user.fullName || 'Operator',
    createdAt: nowIso,
    updatedAt: nowIso,
    syncStatus: 'synced',
  };

  if (isDeviceOffline()) {
    const queued = enqueuePressTestCreateLocal({
      docId,
      input: sanitizedInput,
      user,
      optimisticRecord,
    });
    if (!queued.ok) return { error: queued.error };
    return { record: queued.record, queuedOffline: true };
  }

  const payload = buildPressTestFirestorePayload({
    id: docId,
    input: sanitizedInput,
    user,
    timestampSentinel: serverTimestamp(),
    isUpdate: false,
  });

  try {
    await setDoc(doc(db, PRESS_TEST_COLLECTION, docId), payload);
    clearMonthEndActivityCache(getBrowserLocalStorage());
    return { record: optimisticRecord, queuedOffline: false };
  } catch (err) {
    if (isNetworkLikeError(err)) {
      const queued = enqueuePressTestCreateLocal({
        docId,
        input: sanitizedInput,
        user,
        optimisticRecord,
      });
      if (!queued.ok) return { error: queued.error };
      return { record: queued.record, queuedOffline: true };
    }
    try {
      handleFirestoreError(err, OperationType.CREATE, path);
    } catch (thrown) {
      return { error: formatCaughtError(thrown, 'Gagal menyimpan data Press-Test.') };
    }
  }
}

export async function updatePressTestFirebase(
  existingRecord: PressTestRecord,
  input: PressTestFormInput,
  user: UserProfile
): Promise<{ record?: PressTestRecord; queuedOffline?: boolean; error?: string }> {
  const validation = validatePressTestInput(input);
  if (!validation.valid) {
    return { error: Object.values(validation.errors)[0] || 'Data Press-Test belum lengkap.' };
  }

  const sanitizedInput: PressTestFormInput = { ...input, leaks: validation.sanitizedLeaks };
  const path = `${PRESS_TEST_COLLECTION}/${existingRecord.id}`;
  const nowIso = new Date().toISOString();
  const optimisticRecord: PressTestRecord = {
    ...existingRecord,
    reportDate: input.reportDate,
    shift: input.shift,
    machine: input.machine.trim(),
    variant: input.variant.trim(),
    category: input.category,
    turunanCount: Math.round(input.turunanCount),
    hasLeak: Boolean(input.hasLeak),
    leaks: input.hasLeak ? validation.sanitizedLeaks : [],
    notes: (input.notes ?? '').trim(),
    updatedBy: user.id,
    updatedByName: user.fullName || 'Operator',
    updatedAt: nowIso,
    syncStatus: 'synced',
  };

  if (isDeviceOffline()) {
    const queued = enqueuePressTestUpdateLocal({
      docId: existingRecord.id,
      input: sanitizedInput,
      user,
      existingRecord,
      optimisticRecord,
    });
    if (!queued.ok) return { error: queued.error };
    return { record: queued.record, queuedOffline: true };
  }

  const payload = buildPressTestFirestorePayload({
    id: existingRecord.id,
    input: sanitizedInput,
    user,
    timestampSentinel: serverTimestamp(),
    isUpdate: true,
  });

  try {
    const docRef = doc(db, PRESS_TEST_COLLECTION, existingRecord.id);
    let repairFields: Record<string, unknown> = {};
    try {
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        repairFields = buildLegacyPressTestRepairFields({
          rawDocData: snap.data(),
          testId: existingRecord.id,
          user,
          existingRecord,
          timestampSentinel: serverTimestamp(),
          deleteSentinel: deleteField(),
        });
      }
    } catch {
      // Abaikan jika gagal membaca metadata lama
    }
    await updateDoc(docRef, { ...payload, ...repairFields });
    clearMonthEndActivityCache(getBrowserLocalStorage());
    return { record: optimisticRecord, queuedOffline: false };
  } catch (err) {
    if (isNetworkLikeError(err)) {
      const queued = enqueuePressTestUpdateLocal({
        docId: existingRecord.id,
        input: sanitizedInput,
        user,
        existingRecord,
        optimisticRecord,
      });
      if (!queued.ok) return { error: queued.error };
      return { record: queued.record, queuedOffline: true };
    }
    try {
      handleFirestoreError(err, OperationType.UPDATE, path);
    } catch (thrown) {
      return { error: formatCaughtError(thrown, 'Gagal memperbarui data Press-Test.') };
    }
  }
}

export async function deletePressTestFirebase(
  recordId: string
): Promise<{ ok: boolean; error?: string }> {
  const path = `${PRESS_TEST_COLLECTION}/${recordId}`;
  try {
    await deleteDoc(doc(db, PRESS_TEST_COLLECTION, recordId));
    return { ok: true };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.DELETE, path);
    } catch (thrown) {
      return { ok: false, error: formatCaughtError(thrown, 'Gagal menghapus data Press-Test.') };
    }
  }
}
