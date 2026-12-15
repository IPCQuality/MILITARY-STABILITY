import {
  collection,
  deleteField,
  doc,
  enableNetwork,
  getDocs,
  getDocsFromCache,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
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
  buildUpdateReportPayload,
} from '../../domain/handover/reportPayload';
import {
  planBulkBatchOperations,
  type BulkConflictMode,
} from '../../domain/handover/dailyBulkParser';
import { db } from '../config/firebase';
import {
  formatCaughtError,
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
  toIsoString,
  WORKSPACE_ID,
} from './firebaseShared';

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

export function subscribeReportsFirebase(
  onData: (reports: HandoverReport[]) => void,
  onError: (message: string) => void
): () => void {
  const reportsPath = 'handover_reports';
  const q = query(
    collection(db, reportsPath),
    where('workspaceId', '==', WORKSPACE_ID)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const mapped = snapshot.docs.map((d) => mapDocToReport(d.id, d.data()));
      onData(sortReportsNewestFirst(mapped));
    },
    (error) => {
      if (isFirestoreOfflineError(error)) {
        onError('Koneksi ke server terputus. Menampilkan data tersimpan hingga koneksi pulih.');
        return;
      }
      try {
        handleFirestoreError(error, OperationType.LIST, reportsPath);
      } catch (thrown) {
        onError(formatCaughtError(thrown, 'Gagal memuat data handover dari Master Data.'));
      }
    }
  );
}

export async function loadReportsFirebase(): Promise<{
  reports: HandoverReport[];
  error?: string;
}> {
  const reportsPath = 'handover_reports';
  const q = query(
    collection(db, reportsPath),
    where('workspaceId', '==', WORKSPACE_ID)
  );

  try {
    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      await enableNetwork(db).catch(() => undefined);
    }
    const snapshot = await getDocs(q);
    const mapped = snapshot.docs.map((d) => mapDocToReport(d.id, d.data()));
    return { reports: sortReportsNewestFirst(mapped) };
  } catch (err) {
    if (isFirestoreOfflineError(err)) {
      try {
        const cachedSnapshot = await getDocsFromCache(q);
        const mapped = cachedSnapshot.docs.map((d) => mapDocToReport(d.id, d.data()));
        return {
          reports: sortReportsNewestFirst(mapped),
          error: 'Koneksi ke server Master Data belum tersedia. Menampilkan data tersimpan lokal.',
        };
      } catch {
        return {
          reports: [],
          error: 'Gagal terhubung ke server Master Data. Periksa koneksi internet Anda.',
        };
      }
    }
    try {
      handleFirestoreError(err, OperationType.LIST, reportsPath);
    } catch (thrown) {
      return {
        reports: [],
        error: formatCaughtError(thrown, 'Gagal memuat data laporan dari Master Data.'),
      };
    }
  }
}

export async function createReportFirebase(
  input: HandoverFormInput,
  user: UserProfile
): Promise<{ report?: HandoverReport; error?: string }> {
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

  const newDocRef = doc(collection(db, 'handover_reports'));
  const docPath = `handover_reports/${newDocRef.id}`;
  const { documentData: payload, optimisticReport } = buildCreateReportPayload({
    id: newDocRef.id,
    input,
    user,
    timestampSentinel: serverTimestamp(),
  });

  try {
    await setDoc(newDocRef, payload);
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.CREATE, docPath);
    } catch (thrown) {
      return {
        error: formatCaughtError(thrown, 'Gagal menyimpan laporan ke Master Data.'),
      };
    }
  }

  return { report: optimisticReport };
}

export async function updateReportFirebase(
  reportId: string,
  input: HandoverFormInput,
  user: UserProfile,
  existingReport?: HandoverReport
): Promise<{ report?: HandoverReport; error?: string }> {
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
  const { documentUpdates: updates, optimisticReport } = buildUpdateReportPayload({
    reportId,
    input,
    user,
    existingReport,
    timestampSentinel: serverTimestamp(),
    deleteSentinel: deleteField(),
  });

  try {
    await updateDoc(reportRef, updates);
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.UPDATE, docPath);
    } catch (thrown) {
      return {
        error: formatCaughtError(
          thrown,
          'Gagal memperbarui laporan. Pastikan Anda memiliki izin edit.'
        ),
      };
    }
  }

  return { report: optimisticReport };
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
  const batchStamp = Date.now().toString(36);
  const batchRand = Math.random().toString(36).slice(2, 6);
  const nowIso = new Date().toISOString();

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
    const docId = `bulk_${batchStamp}_${String(idx).padStart(3, '0')}_${batchRand}`;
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
    const CHUNK_SIZE = 450;
    for (let offset = 0; offset < operations.length; offset += CHUNK_SIZE) {
      const chunk = operations.slice(offset, offset + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, 'handover_reports', op.docId);
        if (op.kind === 'set') {
          batch.set(ref, op.data);
        } else if (op.kind === 'update') {
          batch.update(ref, op.data);
        } else {
          batch.delete(ref);
        }
      }
      await batch.commit();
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
