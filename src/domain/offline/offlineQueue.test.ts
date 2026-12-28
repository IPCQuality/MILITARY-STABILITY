import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildQueueId,
  enqueueOfflineItem,
  getPendingCountForUser,
  getPendingMsReportsForUser,
  getPendingPressTestRecordsForUser,
  isNetworkLikeError,
  mergePressTestsWithPending,
  mergeReportsWithPending,
  readOfflineQueue,
  removeOfflineQueueItem,
  type StorageLike,
} from './offlineQueue';
import type { HandoverReport } from '../../shared/types/handover';
import type { PressTestRecord } from '../../shared/types/pressTest';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

const SAMPLE_MS_REPORT: HandoverReport = {
  id: 'AST-10_0800_28122026',
  reportDate: '2026-12-28',
  shift: 'Shift 1',
  category: 'CASE PERBAIKAN PART',
  machine: 'AST 10-16L',
  information: 'Ganti seal nozzle L2',
  followUp: 'Pantau 2 jam',
  palletLocation: 'P-12',
  variant: '12345678 - Varian A',
  isCompleted: false,
  createdBy: 'u1',
  createdByName: 'Budi',
  updatedBy: 'u1',
  updatedByName: 'Budi',
  createdAt: '2026-12-28T01:00:00.000Z',
  updatedAt: '2026-12-28T01:00:00.000Z',
};

const SAMPLE_PT_RECORD: PressTestRecord = {
  id: 'PT_AST-10_080000_28122026_ABCD',
  workspaceId: 'military-stability',
  reportDate: '2026-12-28',
  shift: 'Shift 1',
  machine: 'AST 10-16L',
  variant: 'Varian Test',
  category: 'OH',
  turunanCount: 5,
  hasLeak: false,
  leaks: [],
  notes: '',
  createdBy: 'u1',
  createdByName: 'Budi',
  updatedBy: 'u1',
  updatedByName: 'Budi',
  createdAt: '2026-12-28T01:00:00.000Z',
  updatedAt: '2026-12-28T01:00:00.000Z',
};

test('enqueue, coalesce pending update into pending create, and remove', () => {
  const storage = createMemoryStorage();
  const createItem = {
    queueId: buildQueueId('ms_create', SAMPLE_MS_REPORT.id),
    kind: 'ms_create' as const,
    docId: SAMPLE_MS_REPORT.id,
    userId: 'u1',
    queuedAt: '2026-12-28T01:00:00.000Z',
    input: {
      reportDate: SAMPLE_MS_REPORT.reportDate,
      shift: SAMPLE_MS_REPORT.shift,
      category: SAMPLE_MS_REPORT.category,
      machine: SAMPLE_MS_REPORT.machine,
      information: SAMPLE_MS_REPORT.information,
      followUp: SAMPLE_MS_REPORT.followUp,
      palletLocation: SAMPLE_MS_REPORT.palletLocation,
    },
    optimisticReport: SAMPLE_MS_REPORT,
  };

  assert.equal(enqueueOfflineItem(storage, createItem).ok, true);
  assert.equal(getPendingCountForUser(storage, 'u1'), 1);

  const updateItem = {
    queueId: buildQueueId('ms_update', SAMPLE_MS_REPORT.id),
    kind: 'ms_update' as const,
    docId: SAMPLE_MS_REPORT.id,
    userId: 'u1',
    queuedAt: '2026-12-28T01:05:00.000Z',
    input: {
      ...createItem.input,
      information: 'Ganti seal nozzle L2 (update offline)',
    },
    optimisticReport: {
      ...SAMPLE_MS_REPORT,
      information: 'Ganti seal nozzle L2 (update offline)',
      updatedAt: '2026-12-28T01:05:00.000Z',
    },
  };

  enqueueOfflineItem(storage, updateItem);
  const queueAfterUpdate = readOfflineQueue(storage);
  assert.equal(queueAfterUpdate.length, 1);
  assert.equal(queueAfterUpdate[0].kind, 'ms_create');
  assert.equal(
    getPendingMsReportsForUser(storage, 'u1')[0].information,
    'Ganti seal nozzle L2 (update offline)'
  );
  assert.equal(getPendingMsReportsForUser(storage, 'u1')[0].syncStatus, 'pending');
  assert.equal(getPendingCountForUser(storage, 'u2'), 0);

  removeOfflineQueueItem(storage, queueAfterUpdate[0].queueId);
  assert.equal(getPendingCountForUser(storage, 'u1'), 0);
});

test('mergeReportsWithPending and mergePressTestsWithPending mark server items synced and pending items pending', () => {
  const storage = createMemoryStorage();
  enqueueOfflineItem(storage, {
    queueId: 'q_pt_1',
    kind: 'pt_create',
    docId: SAMPLE_PT_RECORD.id,
    userId: 'u1',
    queuedAt: '2026-12-28T01:00:00.000Z',
    input: {
      reportDate: SAMPLE_PT_RECORD.reportDate,
      shift: SAMPLE_PT_RECORD.shift,
      machine: SAMPLE_PT_RECORD.machine,
      variant: SAMPLE_PT_RECORD.variant,
      category: SAMPLE_PT_RECORD.category,
      turunanCount: SAMPLE_PT_RECORD.turunanCount,
      hasLeak: SAMPLE_PT_RECORD.hasLeak,
      leaks: SAMPLE_PT_RECORD.leaks,
      notes: SAMPLE_PT_RECORD.notes,
    },
    optimisticRecord: SAMPLE_PT_RECORD,
  });

  const serverMs: HandoverReport[] = [
    { ...SAMPLE_MS_REPORT, id: 'SERVER_1' },
  ];
  const mergedMs = mergeReportsWithPending(serverMs, [{ ...SAMPLE_MS_REPORT, syncStatus: 'pending' }]);
  assert.equal(mergedMs.find((r) => r.id === 'SERVER_1')?.syncStatus, 'synced');
  assert.equal(mergedMs.find((r) => r.id === SAMPLE_MS_REPORT.id)?.syncStatus, 'pending');

  const serverPt: PressTestRecord[] = [
    { ...SAMPLE_PT_RECORD, id: 'PT_SERVER_1' },
  ];
  const pendingPt = getPendingPressTestRecordsForUser(storage, 'u1');
  const mergedPt = mergePressTestsWithPending(serverPt, pendingPt);
  assert.equal(mergedPt.find((r) => r.id === 'PT_SERVER_1')?.syncStatus, 'synced');
  assert.equal(mergedPt.find((r) => r.id === SAMPLE_PT_RECORD.id)?.syncStatus, 'pending');
});

test('isNetworkLikeError detects offline/unavailable errors only', () => {
  assert.equal(isNetworkLikeError(new Error('Failed to fetch')), true);
  assert.equal(isNetworkLikeError({ code: 'unavailable', message: 'Network down' }), true);
  assert.equal(isNetworkLikeError(new Error('Missing or insufficient permissions')), false);
});
