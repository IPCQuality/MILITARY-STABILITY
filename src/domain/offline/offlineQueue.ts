import type {
  HandoverFormInput,
  HandoverReport,
  UserProfile,
} from '../../shared/types/handover';
import type {
  PressTestFormInput,
  PressTestRecord,
} from '../../shared/types/pressTest';

export const OFFLINE_QUEUE_STORAGE_KEY = 'ms_pt_offline_queue_v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PendingMsCreateItem {
  queueId: string;
  kind: 'ms_create';
  docId: string;
  userId: string;
  queuedAt: string;
  input: HandoverFormInput;
  optimisticReport: HandoverReport;
}

export interface PendingMsUpdateItem {
  queueId: string;
  kind: 'ms_update';
  docId: string;
  userId: string;
  queuedAt: string;
  input: HandoverFormInput;
  existingReport?: HandoverReport;
  optimisticReport: HandoverReport;
}

export interface PendingMsEscalationItem {
  queueId: string;
  kind: 'ms_escalation';
  docId: string;
  userId: string;
  queuedAt: string;
  routineInput: HandoverFormInput;
  escalatedInput: HandoverFormInput;
  editingReport?: HandoverReport | null;
  existingEscalatedReport?: HandoverReport | null;
  optimisticReports: HandoverReport[];
}

export interface PendingPressTestCreateItem {
  queueId: string;
  kind: 'pt_create';
  docId: string;
  userId: string;
  queuedAt: string;
  input: PressTestFormInput;
  optimisticRecord: PressTestRecord;
}

export interface PendingPressTestUpdateItem {
  queueId: string;
  kind: 'pt_update';
  docId: string;
  userId: string;
  queuedAt: string;
  input: PressTestFormInput;
  existingRecord: PressTestRecord;
  optimisticRecord: PressTestRecord;
}

export type OfflineQueueItem =
  | PendingMsCreateItem
  | PendingMsUpdateItem
  | PendingMsEscalationItem
  | PendingPressTestCreateItem
  | PendingPressTestUpdateItem;

export function getBrowserQueueStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function isNetworkLikeError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '').toLowerCase()
      : '';
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'resource-exhausted-network' ||
    msg.includes('the client is offline') ||
    msg.includes('could not reach cloud firestore') ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network error') ||
    msg.includes('unavailable') ||
    msg.includes('offline') ||
    msg.includes('klien offline') ||
    msg.includes('koneksi ke server terputus')
  );
}

export function readOfflineQueue(storage: StorageLike | null): OfflineQueueItem[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is OfflineQueueItem =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as OfflineQueueItem).queueId === 'string' &&
        typeof (item as OfflineQueueItem).kind === 'string' &&
        typeof (item as OfflineQueueItem).docId === 'string' &&
        typeof (item as OfflineQueueItem).userId === 'string'
    );
  } catch {
    return [];
  }
}

export function writeOfflineQueue(
  storage: StorageLike | null,
  items: OfflineQueueItem[]
): { ok: boolean; error?: string } {
  if (!storage) {
    return { ok: false, error: 'Penyimpanan lokal perangkat tidak tersedia.' };
  }
  try {
    if (items.length === 0) {
      storage.removeItem(OFFLINE_QUEUE_STORAGE_KEY);
    } else {
      storage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(items));
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error:
        'Penyimpanan lokal penuh. Kurangi ukuran/jumlah foto saat offline agar laporan tetap bisa disimpan.',
    };
  }
}

export function enqueueOfflineItem(
  storage: StorageLike | null,
  incoming: OfflineQueueItem
): { ok: boolean; items: OfflineQueueItem[]; error?: string } {
  const current = readOfflineQueue(storage);
  let next: OfflineQueueItem[];

  if (incoming.kind === 'ms_update') {
    const pendingCreateIdx = current.findIndex(
      (it) => it.kind === 'ms_create' && it.docId === incoming.docId && it.userId === incoming.userId
    );
    if (pendingCreateIdx !== -1) {
      const existingCreate = current[pendingCreateIdx] as PendingMsCreateItem;
      next = [...current];
      next[pendingCreateIdx] = {
        ...existingCreate,
        input: incoming.input,
        optimisticReport: {
          ...incoming.optimisticReport,
          id: existingCreate.docId,
          createdAt: existingCreate.optimisticReport.createdAt,
          createdBy: existingCreate.optimisticReport.createdBy,
          createdByName: existingCreate.optimisticReport.createdByName,
          syncStatus: 'pending',
        },
      };
    } else {
      const filtered = current.filter(
        (it) => !(it.kind === 'ms_update' && it.docId === incoming.docId && it.userId === incoming.userId)
      );
      next = [...filtered, incoming];
    }
  } else if (incoming.kind === 'pt_update') {
    const pendingCreateIdx = current.findIndex(
      (it) => it.kind === 'pt_create' && it.docId === incoming.docId && it.userId === incoming.userId
    );
    if (pendingCreateIdx !== -1) {
      const existingCreate = current[pendingCreateIdx] as PendingPressTestCreateItem;
      next = [...current];
      next[pendingCreateIdx] = {
        ...existingCreate,
        input: incoming.input,
        optimisticRecord: {
          ...incoming.optimisticRecord,
          id: existingCreate.docId,
          createdAt: existingCreate.optimisticRecord.createdAt,
          createdBy: existingCreate.optimisticRecord.createdBy,
          createdByName: existingCreate.optimisticRecord.createdByName,
          syncStatus: 'pending',
        },
      };
    } else {
      const filtered = current.filter(
        (it) => !(it.kind === 'pt_update' && it.docId === incoming.docId && it.userId === incoming.userId)
      );
      next = [...filtered, incoming];
    }
  } else {
    const filtered = current.filter(
      (it) => !(it.kind === incoming.kind && it.docId === incoming.docId)
    );
    next = [...filtered, incoming];
  }

  const saved = writeOfflineQueue(storage, next);
  if (!saved.ok) {
    return { ok: false, items: current, error: saved.error };
  }
  return { ok: true, items: next };
}

export function removeOfflineQueueItem(
  storage: StorageLike | null,
  queueId: string
): OfflineQueueItem[] {
  const next = readOfflineQueue(storage).filter((item) => item.queueId !== queueId);
  writeOfflineQueue(storage, next);
  return next;
}

export function getPendingCountForUser(
  storage: StorageLike | null,
  userId?: string | null
): number {
  const all = readOfflineQueue(storage);
  if (!userId) return all.length;
  return all.filter((item) => item.userId === userId).length;
}

export function getPendingMsReportsForUser(
  storage: StorageLike | null,
  userId?: string | null
): HandoverReport[] {
  const all = readOfflineQueue(storage);
  const out: HandoverReport[] = [];
  for (const item of all) {
    if (userId && item.userId !== userId) continue;
    if (item.kind === 'ms_create' || item.kind === 'ms_update') {
      out.push({ ...item.optimisticReport, syncStatus: 'pending' });
    } else if (item.kind === 'ms_escalation') {
      for (const rep of item.optimisticReports) {
        out.push({ ...rep, syncStatus: 'pending' });
      }
    }
  }
  return out;
}

export function getPendingPressTestRecordsForUser(
  storage: StorageLike | null,
  userId?: string | null
): PressTestRecord[] {
  const all = readOfflineQueue(storage);
  const out: PressTestRecord[] = [];
  for (const item of all) {
    if (userId && item.userId !== userId) continue;
    if (item.kind === 'pt_create' || item.kind === 'pt_update') {
      out.push({ ...item.optimisticRecord, syncStatus: 'pending' });
    }
  }
  return out;
}

export function mergeReportsWithPending(
  serverReports: readonly HandoverReport[],
  pendingReports: readonly HandoverReport[]
): HandoverReport[] {
  const map = new Map<string, HandoverReport>();
  for (const rep of serverReports) {
    map.set(rep.id, { ...rep, syncStatus: rep.syncStatus ?? 'synced' });
  }
  for (const pend of pendingReports) {
    map.set(pend.id, { ...pend, syncStatus: 'pending' });
  }
  return Array.from(map.values());
}

export function mergePressTestsWithPending(
  serverRecords: readonly PressTestRecord[],
  pendingRecords: readonly PressTestRecord[]
): PressTestRecord[] {
  const map = new Map<string, PressTestRecord>();
  for (const rec of serverRecords) {
    map.set(rec.id, { ...rec, syncStatus: rec.syncStatus ?? 'synced' });
  }
  for (const pend of pendingRecords) {
    map.set(pend.id, { ...pend, syncStatus: 'pending' });
  }
  return Array.from(map.values()).sort((a, b) => {
    const dateCmp = b.reportDate.localeCompare(a.reportDate);
    if (dateCmp !== 0) return dateCmp;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export function buildQueueId(prefix: string, docId: string): string {
  return `${prefix}_${docId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export function canUserFlushItem(
  item: OfflineQueueItem,
  user: Pick<UserProfile, 'id' | 'approvalStatus' | 'role'> | null | undefined
): boolean {
  if (!user || user.approvalStatus !== 'approved') return false;
  if (user.role === 'tamu') return false;
  return item.userId === user.id;
}
