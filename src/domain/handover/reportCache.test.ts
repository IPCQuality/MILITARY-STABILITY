import test from 'node:test';
import assert from 'node:assert/strict';
import type { HandoverReport } from '../../shared/types/handover';
import {
  clearAllPersistentCaches,
  clearExportCache,
  DASHBOARD_CACHE_TTL_MS,
  MAX_HISTORY_CACHE_ENTRIES,
  readActiveCasesCache,
  readAdminPendingCountCache,
  readAdminUsersCache,
  readDashboardCache,
  readExportCache,
  readHistoryCacheEntry,
  readMonthlyBackupHistoryCache,
  removeReportFromPersistentCaches,
  REPORT_CACHE_TTL_MS,
  upsertReportsInPersistentCaches,
  writeActiveCasesCache,
  writeAdminPendingCountCache,
  writeAdminUsersCache,
  writeDashboardCache,
  writeExportCache,
  writeHistoryCacheEntry,
  writeMonthlyBackupHistoryCache,
  type StorageLike,
} from './reportCache';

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

function makeReport(overrides: Partial<HandoverReport> = {}): HandoverReport {
  return {
    id: 'AST2016L_080000_16122026',
    reportDate: '2026-12-16',
    shift: 'Shift 1',
    category: 'OVERHAUL',
    machine: 'AST 20-16L',
    information: 'Perbaikan setting sealer',
    followUp: '',
    palletLocation: '',
    isCompleted: false,
    isRepairStart: true,
    activityStage: 'REPAIR',
    createdBy: 'u1',
    createdByName: 'Suryadi Kusnadi',
    updatedBy: 'u1',
    updatedByName: 'Suryadi Kusnadi',
    createdAt: '2026-12-16T01:00:00.000Z',
    updatedAt: '2026-12-16T01:00:00.000Z',
    ...overrides,
  };
}

test('Dashboard persistent cache menyimpan, memvalidasi jendela tanggal & TTL, serta mendukung mutasi lokal', () => {
  const storage = createMemoryStorage();
  const baseNow = 1_700_000_000_000;
  const r1 = makeReport();

  writeDashboardCache(storage, '2026-12-03', [r1], baseNow);

  const hit = readDashboardCache(storage, '2026-12-03', { nowMs: baseNow + 60_000 });
  assert.equal(hit?.length, 1);
  assert.equal(hit?.[0].id, r1.id);

  // Jendela tanggal berbeda dianggap cache miss
  assert.equal(
    readDashboardCache(storage, '2026-12-04', { nowMs: baseNow + 60_000 }),
    null
  );

  // Lewat TTL 2 menit Beranda dianggap kadaluarsa (kecuali allowExpired: true)
  assert.equal(
    readDashboardCache(storage, '2026-12-03', {
      nowMs: baseNow + DASHBOARD_CACHE_TTL_MS + 1,
    }),
    null
  );
  assert.equal(
    readDashboardCache(storage, '2026-12-03', {
      nowMs: baseNow + DASHBOARD_CACHE_TTL_MS + 1,
      allowExpired: true,
    })?.length,
    1
  );

  // Mutasi upsert & delete menyinkronkan cache lokal tanpa fetch server
  const r2 = makeReport({
    id: 'AST2116L_090000_16122026',
    machine: 'AST 21-16L',
    category: 'STABILITY TINGGI',
  });
  upsertReportsInPersistentCaches(storage, [r2], '2026-12-03', baseNow + 1000);
  const afterUpsert = readDashboardCache(storage, '2026-12-03', {
    nowMs: baseNow + 2000,
  });
  assert.equal(afterUpsert?.length, 2);

  removeReportFromPersistentCaches(storage, r1.id, '2026-12-03', baseNow + 3000);
  const afterDelete = readDashboardCache(storage, '2026-12-03', {
    nowMs: baseNow + 4000,
  });
  assert.equal(afterDelete?.length, 1);
  assert.equal(afterDelete?.[0].id, r2.id);
});

test('History persistent cache menjaga batas entri MRU dan menyinkronkan entri default_7d saat simpan/hapus', () => {
  const storage = createMemoryStorage();
  const baseNow = 1_700_000_000_000;

  const defaultKey = JSON.stringify({
    mode: 'default_7d',
    startDate: '2026-12-10',
    endDate: '2026-12-16',
    machine: null,
    category: null,
  });
  const initialReport = makeReport({ id: 'rep-1', reportDate: '2026-12-15' });
  writeHistoryCacheEntry(
    storage,
    { cacheKey: defaultKey, reports: [initialReport], hasMore: false },
    baseNow
  );

  // Tambah lebih dari MAX_HISTORY_CACHE_ENTRIES entri lain
  for (let i = 0; i < MAX_HISTORY_CACHE_ENTRIES + 2; i += 1) {
    writeHistoryCacheEntry(
      storage,
      { cacheKey: `extra-${i}`, reports: [], hasMore: false },
      baseNow + i + 1
    );
  }
  // defaultKey terdorong keluar karena MRU limit
  assert.equal(
    readHistoryCacheEntry(storage, defaultKey, { nowMs: baseNow + 5000 }),
    null
  );

  // Simpan lagi defaultKey dan pastikan upsertReportsInPersistentCaches & removeReportFromPersistentCaches memperbaruinya
  writeHistoryCacheEntry(
    storage,
    { cacheKey: defaultKey, reports: [initialReport], hasMore: false },
    baseNow + 6000
  );
  const newRoutine = makeReport({
    id: 'rep-routine',
    reportDate: '2026-12-16',
    category: 'STABILITY RUTIN',
  });
  upsertReportsInPersistentCaches(storage, [newRoutine], '2026-12-03', baseNow + 7000);

  const histHit = readHistoryCacheEntry(storage, defaultKey, {
    nowMs: baseNow + 8000,
  });
  assert.equal(histHit?.reports.length, 2);

  removeReportFromPersistentCaches(storage, 'rep-1', '2026-12-03', baseNow + 9000);
  const afterDel = readHistoryCacheEntry(storage, defaultKey, {
    nowMs: baseNow + 10000,
  });
  assert.equal(afterDel?.reports.length, 1);
  assert.equal(afterDel?.reports[0].id, 'rep-routine');

  // Pastikan entri date_range & targeted_search tidak terhapus saat menyimpan laporan baru, dan date_range yang cocok ikut tersinkron
  const dateRangeKey = JSON.stringify({
    mode: 'date_range',
    exactDate: null,
    startDate: '2026-12-10',
    endDate: '2026-12-16',
    machine: null,
    category: 'STABILITY RUTIN',
  });
  const searchKey = JSON.stringify({
    mode: 'targeted_search',
    machine: 'AST 20-16L',
    category: null,
    shift: null,
    kw: '',
  });
  writeHistoryCacheEntry(
    storage,
    { cacheKey: dateRangeKey, reports: [initialReport], hasMore: false },
    baseNow + 11000
  );
  writeHistoryCacheEntry(
    storage,
    { cacheKey: searchKey, reports: [initialReport], hasMore: false },
    baseNow + 11000
  );

  const matchingRoutine = makeReport({
    id: 'rep-routine-match',
    reportDate: '2026-12-16',
    category: 'STABILITY RUTIN',
  });
  upsertReportsInPersistentCaches(storage, [matchingRoutine], '2026-12-03', baseNow + 12000);

  const dateRangeHit = readHistoryCacheEntry(storage, dateRangeKey, {
    nowMs: baseNow + 13000,
  });
  const searchHit = readHistoryCacheEntry(storage, searchKey, {
    nowMs: baseNow + 13000,
  });
  assert.equal(dateRangeHit?.reports.length, 2);
  assert.equal(searchHit?.reports.length, 1);
});

test('Admin user cache & clearAllPersistentCaches bekerja bersih dan terisolasi saat logout', () => {
  const storage = createMemoryStorage();
  const baseNow = 1_700_000_000_000;

  writeAdminPendingCountCache(storage, 3, baseNow);
  writeAdminUsersCache(
    storage,
    [
      {
        id: 'u-pending',
        email: 'user@example.com',
        fullName: 'User Baru',
        role: 'pengawas',
        canEditAll: false,
        approvalStatus: 'pending',
        createdAt: '2026-12-16T00:00:00.000Z',
        updatedAt: '2026-12-16T00:00:00.000Z',
      },
    ],
    baseNow
  );
  writeDashboardCache(storage, '2026-12-03', [makeReport()], baseNow);
  writeActiveCasesCache(storage, [makeReport({ id: 'active-old' })], baseNow);

  assert.equal(readAdminPendingCountCache(storage, { nowMs: baseNow + 1000 }), 3);
  assert.equal(readAdminUsersCache(storage, { nowMs: baseNow + 1000 })?.length, 1);
  assert.equal(readActiveCasesCache(storage, { nowMs: baseNow + 1000 })?.length, 1);

  clearAllPersistentCaches(storage);
  assert.equal(readAdminPendingCountCache(storage, { nowMs: baseNow + 1000 }), null);
  assert.equal(readAdminUsersCache(storage, { nowMs: baseNow + 1000 }), null);
  assert.equal(readActiveCasesCache(storage, { nowMs: baseNow + 1000 }), null);
  assert.equal(readDashboardCache(storage, '2026-12-03', { nowMs: baseNow + 1000 }), null);
  assert.equal(readExportCache(storage, undefined, { nowMs: baseNow + 1000 }), null);
});

test('Export persistent cache memvalidasi cakupan filter, menyinkronkan simpan/hapus, dan menghormati TTL', () => {
  const storage = createMemoryStorage();
  const baseNow = 1_700_000_000_000;
  const broadWindow = {
    startDate: '2026-11-16',
    endDate: '2026-12-16',
    machine: 'ALL',
    category: 'ALL' as const,
  };
  const r1 = makeReport({ id: 'exp-1', reportDate: '2026-12-15' });
  writeExportCache(storage, broadWindow, [r1], baseNow);

  // Filter lebih sempit tetap terkena cache (0 read)
  const hitNarrow = readExportCache(
    storage,
    {
      startDate: '2026-12-01',
      endDate: '2026-12-16',
      machine: 'AST 20-16L',
      category: 'OVERHAUL',
    },
    { nowMs: baseNow + 60_000 }
  );
  assert.equal(hitNarrow?.reports.length, 1);

  // Filter di luar cakupan tanggal -> miss
  assert.equal(
    readExportCache(
      storage,
      { ...broadWindow, startDate: '2026-11-01' },
      { nowMs: baseNow + 60_000 }
    ),
    null
  );

  // Laporan baru dalam jendela Ekspor otomatis tersinkron ke cache Ekspor
  const r2 = makeReport({ id: 'exp-2', reportDate: '2026-12-16' });
  upsertReportsInPersistentCaches(storage, [r2], '2026-12-10', baseNow + 120_000);
  const afterUpsert = readExportCache(storage, broadWindow, {
    nowMs: baseNow + 130_000,
  });
  assert.equal(afterUpsert?.reports.length, 2);

  // Hapus laporan ikut menghapus dari cache Ekspor
  removeReportFromPersistentCaches(storage, 'exp-1', '2026-12-10', baseNow + 140_000);
  const afterDelete = readExportCache(storage, broadWindow, {
    nowMs: baseNow + 150_000,
  });
  assert.equal(afterDelete?.reports.length, 1);
  assert.equal(afterDelete?.reports[0].id, 'exp-2');

  // Lewat TTL (dihitung dari pembaruan terakhir baseNow + 140_000) -> miss, clearExportCache -> null
  assert.equal(
    readExportCache(storage, broadWindow, {
      nowMs: baseNow + 140_000 + REPORT_CACHE_TTL_MS + 1,
    }),
    null
  );
  clearExportCache(storage);
  assert.equal(
    readExportCache(storage, undefined, { nowMs: baseNow + 160_000, allowExpired: true }),
    null
  );
});

test('Monthly backup history cache terisolasi per userId dan kedaluwarsa sesuai TTL', () => {
  const storage = createMemoryStorage();
  const baseNow = 1_700_000_000_000;

  writeMonthlyBackupHistoryCache(
    storage,
    'user-a',
    {
      '2026-12': { yearMonth: '2026-12', backedUpByEmail: 'a@example.com' },
    },
    baseNow
  );

  // User A dapat membaca cache-nya
  const hitA = readMonthlyBackupHistoryCache<{ yearMonth: string; backedUpByEmail: string }>(
    storage,
    'user-a',
    { nowMs: baseNow + 5000 }
  );
  assert.equal(hitA?.['2026-12']?.backedUpByEmail, 'a@example.com');

  // User B TIDAK boleh membaca cache milik User A (miss)
  assert.equal(
    readMonthlyBackupHistoryCache(storage, 'user-b', { nowMs: baseNow + 5000 }),
    null
  );

  // Lewat TTL -> miss untuk User A
  assert.equal(
    readMonthlyBackupHistoryCache(storage, 'user-a', {
      nowMs: baseNow + REPORT_CACHE_TTL_MS + 1,
    }),
    null
  );
});
