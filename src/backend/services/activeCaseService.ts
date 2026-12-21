import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  where,
  writeBatch,
  type DocumentData,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  type WriteBatch,
} from 'firebase/firestore';
import type {
  ActivityStage,
  CategoryType,
  HandoverReport,
  MilitaryStatus,
  ShiftType,
  StabilityPhase,
  StabilityStatus,
  UserProfile,
} from '../../shared/types/handover';
import {
  ACTIVE_CASES_BACKFILL_META_ID,
  buildActiveCaseDocId,
  buildActiveCaseFirestorePayload,
  buildActiveCaseSnapshotsFromReports,
  computeActiveCaseSnapshotForGroup,
  flattenActiveCaseSnapshots,
  isDashboardTrackableCategory,
} from '../../domain/handover/activeCases';
import { mergeReportsById } from '../../domain/handover/queryWindow';
import {
  ACTIVE_CASES_BACKFILL_FLAG_KEY,
  getBrowserLocalStorage,
  writeActiveCasesCache,
} from '../../domain/handover/reportCache';
import { db } from '../config/firebase';
import {
  attemptFirestoreClientRecovery,
  formatCaughtError,
  isFirestoreInternalAssertionError,
  isFirestoreOfflineError,
  toIsoString,
  WORKSPACE_ID,
} from './firebaseShared';

const ACTIVE_CASES_COLLECTION = 'active_cases';
const WORKSPACE_META_COLLECTION = 'workspace_meta';
const REPORTS_COLLECTION = 'handover_reports';
const ACTIVE_CASES_QUERY_LIMIT = 60;
const GROUP_HISTORY_SCAN_LIMIT = 25;

export type ActiveCaseBatchOp =
  | {
      kind: 'set';
      caseId: string;
      data: Record<string, unknown>;
    }
  | {
      kind: 'delete';
      caseId: string;
    };

function mapActiveCaseReportItem(raw: Record<string, unknown>): HandoverReport {
  return {
    id: String(raw.id ?? ''),
    reportDate: String(raw.reportDate ?? ''),
    shift: (raw.shift as ShiftType) ?? 'Shift 1',
    category: (raw.category as CategoryType) ?? 'OVERHAUL',
    machine: raw.machine ? String(raw.machine) : null,
    information: String(raw.information ?? ''),
    followUp: String(raw.followUp ?? ''),
    palletLocation: String(raw.palletLocation ?? ''),
    variant:
      typeof raw.variant === 'string' && raw.variant.trim()
        ? raw.variant.trim()
        : undefined,
    routineStabilityPercent:
      typeof raw.routineStabilityPercent === 'number'
        ? raw.routineStabilityPercent
        : undefined,
    isCompleted: Boolean(raw.isCompleted),
    isRepairStart:
      typeof raw.isRepairStart === 'boolean' ? raw.isRepairStart : undefined,
    activityStage:
      typeof raw.activityStage === 'string'
        ? (raw.activityStage as ActivityStage)
        : undefined,
    militaryRound:
      typeof raw.militaryRound === 'number' ? raw.militaryRound : undefined,
    militaryStatus:
      typeof raw.militaryStatus === 'string'
        ? (raw.militaryStatus as MilitaryStatus)
        : undefined,
    militaryLeakBoxes:
      typeof raw.militaryLeakBoxes === 'number' ? raw.militaryLeakBoxes : undefined,
    stabilityPhase:
      typeof raw.stabilityPhase === 'string'
        ? (raw.stabilityPhase as StabilityPhase)
        : undefined,
    stabilityStatus:
      typeof raw.stabilityStatus === 'string'
        ? (raw.stabilityStatus as StabilityStatus)
        : undefined,
    leakLine:
      typeof raw.leakLine === 'string' && raw.leakLine.trim()
        ? raw.leakLine.trim()
        : undefined,
    createdBy: String(raw.createdBy ?? ''),
    createdByName: String(raw.createdByName ?? ''),
    updatedBy: raw.updatedBy ? String(raw.updatedBy) : null,
    updatedByName: raw.updatedByName ? String(raw.updatedByName) : null,
    createdAt:
      typeof raw.createdAt === 'string' ? raw.createdAt : toIsoString(raw.createdAt),
    updatedAt:
      typeof raw.updatedAt === 'string' ? raw.updatedAt : toIsoString(raw.updatedAt),
  };
}

function mapHandoverDocToReport(id: string, data: DocumentData): HandoverReport {
  return mapActiveCaseReportItem({ ...data, id });
}

function mapActiveCaseDocToReports(data: DocumentData): HandoverReport[] {
  if (!Array.isArray(data.reports)) return [];
  return data.reports
    .filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string'
    )
    .map(mapActiveCaseReportItem);
}

/**
 * Listener real-time khusus kasus aktif yang belum selesai (tanpa batas umur hari).
 * Hanya membaca dokumen kasus yang memang masih terbuka hingga ditandai OK (Selesai).
 */
export function subscribeActiveCasesFirebase(
  onData: (reports: HandoverReport[]) => void,
  onError?: (message: string) => void
): () => void {
  const q = query(
    collection(db, ACTIVE_CASES_COLLECTION),
    where('workspaceId', '==', WORKSPACE_ID),
    limit(ACTIVE_CASES_QUERY_LIMIT)
  );

  let active = true;
  const unsubscribe = onSnapshot(
    q,
    (snapshot) => {
      if (!active) return;
      if (snapshot.metadata.fromCache && snapshot.empty) {
        return;
      }
      const snapshots = snapshot.docs.map((d) => ({
        reports: mapActiveCaseDocToReports(d.data()),
      }));
      const flattened = flattenActiveCaseSnapshots(snapshots);
      writeActiveCasesCache(getBrowserLocalStorage(), flattened);
      onData(flattened);
    },
    (error) => {
      if (!active) return;
      if (isFirestoreOfflineError(error)) {
        return;
      }
      if (isFirestoreInternalAssertionError(error)) {
        attemptFirestoreClientRecovery(error);
        onError?.('Sinkronisasi database lokal perlu disegarkan. Silakan muat ulang halaman.');
        return;
      }
      onError?.(formatCaughtError(error, 'Sinkronisasi kasus aktif Beranda terganggu.'));
    }
  );

  return () => {
    active = false;
    unsubscribe();
  };
}

function normalizeMachineKey(machine?: string | null): string {
  return (machine ?? '').trim().toUpperCase() || '__UMUM__';
}

export async function prepareActiveCaseSyncOps(params: {
  groups: ReadonlyArray<{ category: CategoryType; machine?: string | null }>;
  upserts?: readonly HandoverReport[];
  deletedIds?: ReadonlySet<string>;
  user: Pick<UserProfile, 'id' | 'fullName'>;
}): Promise<ActiveCaseBatchOp[]> {
  const { groups, upserts = [], deletedIds = new Set<string>(), user } = params;

  const uniqueGroups = new Map<string, { category: CategoryType; machine: string }>();
  for (const g of groups) {
    if (!isDashboardTrackableCategory(g.category)) continue;
    const cleanMachine = (g.machine ?? '').trim().slice(0, 64);
    const key = `${g.category}::${normalizeMachineKey(cleanMachine)}`;
    if (!uniqueGroups.has(key)) {
      uniqueGroups.set(key, { category: g.category, machine: cleanMachine });
    }
  }

  if (uniqueGroups.size === 0) return [];

  const ops: ActiveCaseBatchOp[] = [];

  await Promise.all(
    Array.from(uniqueGroups.entries()).map(async ([groupKey, group]) => {
      const caseId = buildActiveCaseDocId(group.category, group.machine);
      const activeRef = doc(db, ACTIVE_CASES_COLLECTION, caseId);
      const upsertIds = new Set(upserts.map((u) => u.id));

      let existingActiveReports: HandoverReport[] = [];
      let activeDocExists = false;
      let latestReports: HandoverReport[] = [];

      try {
        const groupQuery = query(
          collection(db, REPORTS_COLLECTION),
          where('workspaceId', '==', WORKSPACE_ID),
          where('machine', '==', group.machine),
          where('category', '==', group.category),
          orderBy('reportDate', 'desc'),
          limit(GROUP_HISTORY_SCAN_LIMIT)
        );
        const [activeSnap, reportsSnap] = await Promise.all([
          getDoc(activeRef),
          getDocs(groupQuery),
        ]);
        activeDocExists = activeSnap.exists();
        if (activeDocExists) {
          existingActiveReports = mapActiveCaseDocToReports(activeSnap.data() ?? {});
        }
        latestReports = reportsSnap.docs.map((d) =>
          mapHandoverDocToReport(d.id, d.data())
        );
      } catch {
        // Fallback jika offline atau query gagal: tetap hitung dari upserts yang ada
      }

      const matchingUpserts = upserts.filter(
        (u) => `${u.category}::${normalizeMachineKey(u.machine)}` === groupKey
      );

      const baseReports = mergeReportsById(existingActiveReports, latestReports).filter(
        (rep) =>
          !deletedIds.has(rep.id) &&
          !upsertIds.has(rep.id) &&
          `${rep.category}::${normalizeMachineKey(rep.machine)}` === groupKey
      );

      const combined = mergeReportsById(baseReports, matchingUpserts);
      const nextSnapshot = computeActiveCaseSnapshotForGroup(combined);

      if (!nextSnapshot) {
        if (activeDocExists) {
          ops.push({ kind: 'delete', caseId });
        }
        return;
      }

      ops.push({
        kind: 'set',
        caseId,
        data: buildActiveCaseFirestorePayload({
          snapshot: nextSnapshot,
          user,
          timestampSentinel: serverTimestamp(),
        }),
      });
    })
  );

  return ops;
}

export function applyActiveCaseOpsToBatch(
  batch: WriteBatch,
  ops: readonly ActiveCaseBatchOp[]
): void {
  for (const op of ops) {
    const ref = doc(db, ACTIVE_CASES_COLLECTION, op.caseId);
    if (op.kind === 'set') {
      batch.set(ref, op.data);
    } else {
      batch.delete(ref);
    }
  }
}

let inFlightBackfill: Promise<boolean> | null = null;

/**
 * Sinkronisasi awal satu kali untuk memindai laporan historis yang belum selesai (> 7 hari)
 * ke koleksi /active_cases agar langsung muncul di Beranda secara real-time.
 */
export async function backfillActiveCasesIfNeeded(
  user: Pick<UserProfile, 'id' | 'fullName'>
): Promise<boolean> {
  const storage = getBrowserLocalStorage();
  try {
    if (storage?.getItem(ACTIVE_CASES_BACKFILL_FLAG_KEY) === 'done') {
      return false;
    }
  } catch {
    // Abaikan storage read error
  }

  if (inFlightBackfill) {
    return inFlightBackfill;
  }

  inFlightBackfill = (async () => {
    try {
      const metaRef = doc(db, WORKSPACE_META_COLLECTION, ACTIVE_CASES_BACKFILL_META_ID);
      const metaSnap = await getDoc(metaRef);
      if (metaSnap.exists()) {
        try {
          storage?.setItem(ACTIVE_CASES_BACKFILL_FLAG_KEY, 'done');
        } catch {
          // Abaikan
        }
        return false;
      }

      const allHistorical: HandoverReport[] = [];
      let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
      const PAGE_LIMIT = 400;
      for (let page = 0; page < 3; page += 1) {
        const constraints: QueryConstraint[] = [
          where('workspaceId', '==', WORKSPACE_ID),
          orderBy('reportDate', 'desc'),
          ...(cursor ? [startAfter(cursor)] : []),
          limit(PAGE_LIMIT),
        ];
        const snap = await getDocs(query(collection(db, REPORTS_COLLECTION), ...constraints));
        for (const d of snap.docs) {
          allHistorical.push(mapHandoverDocToReport(d.id, d.data()));
        }
        if (snap.docs.length < PAGE_LIMIT) {
          break;
        }
        cursor = snap.docs[snap.docs.length - 1];
      }

      const snapshots = buildActiveCaseSnapshotsFromReports(allHistorical);
      const CHUNK_SIZE = 400;

      for (let offset = 0; offset < snapshots.length; offset += CHUNK_SIZE) {
        const chunk = snapshots.slice(offset, offset + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const snap of chunk) {
          batch.set(
            doc(db, ACTIVE_CASES_COLLECTION, snap.id),
            buildActiveCaseFirestorePayload({
              snapshot: snap,
              user,
              timestampSentinel: serverTimestamp(),
            })
          );
        }
        await batch.commit();
      }

      const metaBatch = writeBatch(db);
      metaBatch.set(metaRef, {
        id: ACTIVE_CASES_BACKFILL_META_ID,
        workspaceId: WORKSPACE_ID,
        syncedBy: user.id,
        syncedAt: serverTimestamp(),
      });
      await metaBatch.commit();

      try {
        storage?.setItem(ACTIVE_CASES_BACKFILL_FLAG_KEY, 'done');
      } catch {
        // Abaikan
      }
      return snapshots.length > 0;
    } catch {
      return false;
    } finally {
      inFlightBackfill = null;
    }
  })();

  return inFlightBackfill;
}
