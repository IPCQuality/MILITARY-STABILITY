import test from 'node:test';
import assert from 'node:assert/strict';
import type { HandoverReport, HistoryFilters } from '../../shared/types/handover';
import {
  areExportWindowsEqual,
  areReportListsEquivalent,
  buildHistoryQueryPlan,
  createDefaultHistoryFilters,
  DASHBOARD_QUERY_LIMIT,
  DASHBOARD_WINDOW_DAYS,
  EXPORT_DEFAULT_DAYS,
  EXPORT_QUERY_LIMIT,
  getDashboardWindowStartDate,
  getExportDefaultDateRange,
  getHistoryDefaultDateRange,
  getRecentDashboardSyncStartDate,
  HISTORY_DATE_RANGE_LIMIT,
  HISTORY_DEFAULT_DAYS,
  HISTORY_QUERY_LIMIT,
  HISTORY_SEARCH_LIMIT,
  isExportFilterCoveredByFetchedRange,
  isReportInExportWindow,
  mergeReportsById,
  reconcileRecentDashboardDelta,
  resolveMachineFromKeyword,
} from './queryWindow';

test('getDashboardWindowStartDate, getHistoryDefaultDateRange, dan getExportDefaultDateRange menghitung jendela operasional secara presisi', () => {
  const noon = new Date(2026, 11, 15, 12, 0, 0); // 15 Des 2026 12:00
  const dashStart = getDashboardWindowStartDate(noon);
  const histRange = getHistoryDefaultDateRange(noon);
  const exportRange = getExportDefaultDateRange(noon);

  assert.equal(DASHBOARD_WINDOW_DAYS, 7);
  assert.equal(DASHBOARD_QUERY_LIMIT, 100);
  assert.equal(HISTORY_DEFAULT_DAYS, 7);
  assert.equal(HISTORY_QUERY_LIMIT, 50);
  assert.equal(HISTORY_SEARCH_LIMIT, 40);
  assert.equal(HISTORY_DATE_RANGE_LIMIT, 100);
  assert.equal(EXPORT_DEFAULT_DAYS, 30);
  assert.equal(EXPORT_QUERY_LIMIT, 250);
  assert.equal(dashStart, '2026-12-09');
  assert.equal(getRecentDashboardSyncStartDate(noon), '2026-12-14');
  assert.equal(histRange.startDate, '2026-12-09');
  assert.equal(histRange.endDate, '2026-12-15');
  assert.equal(exportRange.startDate, '2026-12-01');
  assert.equal(exportRange.endDate, '2026-12-31');

  // Bulan Februari biasa vs tahun kabisat
  assert.deepEqual(getExportDefaultDateRange(new Date(2026, 1, 10, 12, 0, 0)), {
    startDate: '2026-02-01',
    endDate: '2026-02-28',
  });
  assert.deepEqual(getExportDefaultDateRange(new Date(2024, 1, 10, 12, 0, 0)), {
    startDate: '2024-02-01',
    endDate: '2024-02-29',
  });

  // Pre-dawn Shift 3 awal bulan (Selasa 1 Des 02:00 masih terhitung hari operasional 30 Nov)
  assert.deepEqual(getExportDefaultDateRange(new Date(2026, 11, 1, 2, 0, 0)), {
    startDate: '2026-11-01',
    endDate: '2026-11-30',
  });

  // Pre-dawn Shift 3 (Selasa 02:00 masih terhitung hari operasional Senin 2026-12-14)
  const preDawnTuesday = new Date(2026, 11, 15, 2, 0, 0);
  const preDawnRange = getHistoryDefaultDateRange(preDawnTuesday);
  assert.equal(preDawnRange.endDate, '2026-12-14');
  assert.equal(preDawnRange.startDate, '2026-12-08');
});

test('isExportFilterCoveredByFetchedRange & areExportWindowsEqual mendeteksi cache hit dan kebutuhan terapkan filter ulang', () => {
  const fetched = {
    startDate: '2026-11-16',
    endDate: '2026-12-15',
    machine: 'ALL',
    category: 'ALL' as const,
  };

  assert.equal(isExportFilterCoveredByFetchedRange(fetched, null), false);
  assert.equal(areExportWindowsEqual(fetched, null), false);
  assert.equal(areExportWindowsEqual(fetched, { ...fetched }), true);
  assert.equal(
    areExportWindowsEqual(fetched, { ...fetched, category: 'OVERHAUL' }),
    false
  );

  // Rentang lebih sempit & filter mesin/kategori lebih spesifik -> covered (0 read) bila tidak terpotong limit
  const narrowed = {
    startDate: '2026-12-01',
    endDate: '2026-12-15',
    machine: 'AST 20-16L',
    category: 'OVERHAUL' as const,
  };
  assert.equal(isExportFilterCoveredByFetchedRange(narrowed, fetched, 40), true);

  // Bila snapshot sebelumnya menyentuh EXPORT_QUERY_LIMIT (terpotong), mempersempit filter wajib fetch ulang agar lengkap
  assert.equal(
    isExportFilterCoveredByFetchedRange(narrowed, fetched, EXPORT_QUERY_LIMIT),
    false
  );
  assert.equal(
    isExportFilterCoveredByFetchedRange(fetched, fetched, EXPORT_QUERY_LIMIT),
    true
  );

  // Rentang tanggal diperluas ke belakang -> butuh fetch server
  assert.equal(
    isExportFilterCoveredByFetchedRange(
      {
        startDate: '2026-11-01',
        endDate: '2026-12-15',
        machine: 'ALL',
        category: 'ALL',
      },
      fetched
    ),
    false
  );
  // Snapshot awal terikat pada 1 kategori, lalu user ganti ke ALL -> butuh fetch server
  assert.equal(
    isExportFilterCoveredByFetchedRange(
      {
        startDate: '2026-11-16',
        endDate: '2026-12-15',
        machine: 'ALL',
        category: 'ALL',
      },
      { ...fetched, category: 'OVERHAUL' }
    ),
    false
  );

  // Validasi pencocokan laporan ke jendela Ekspor
  const sample: HandoverReport = {
    id: 'AST2016L_080000_10122026',
    reportDate: '2026-12-10',
    shift: 'Shift 1',
    category: 'OVERHAUL',
    machine: 'AST 20-16L',
    information: 'Uji',
    followUp: '',
    palletLocation: '',
    isCompleted: false,
    createdBy: 'u1',
    createdByName: 'A',
    updatedBy: 'u1',
    updatedByName: 'A',
    createdAt: '2026-12-10T01:00:00.000Z',
    updatedAt: '2026-12-10T01:00:00.000Z',
  };
  assert.equal(isReportInExportWindow(sample, narrowed), true);
  assert.equal(
    isReportInExportWindow({ ...sample, machine: 'ast 20-16l' }, narrowed),
    true
  );
  assert.equal(
    isReportInExportWindow({ ...sample, category: 'CASE PERBAIKAN PART' }, narrowed),
    false
  );
});

test('buildHistoryQueryPlan mengisolasi 7 hari default, filter tanggal user, dan pencarian terarah', () => {
  const noon = new Date(2026, 11, 15, 12, 0, 0);
  const defaultFilters = createDefaultHistoryFilters();
  assert.equal(defaultFilters.startDate, '');
  assert.equal(defaultFilters.endDate, '');

  const fallback7dPlan = buildHistoryQueryPlan(defaultFilters, noon);
  assert.equal(fallback7dPlan.mode, 'default_7d');
  assert.equal(fallback7dPlan.startDate, '2026-12-09');
  assert.equal(fallback7dPlan.endDate, '2026-12-15');
  assert.equal(fallback7dPlan.limitCount, 50);

  const customRangePlan = buildHistoryQueryPlan(
    {
      ...defaultFilters,
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      category: 'OVERHAUL',
    },
    noon
  );
  assert.equal(customRangePlan.mode, 'date_range');
  assert.equal(customRangePlan.startDate, '2026-11-01');
  assert.equal(customRangePlan.endDate, '2026-11-30');
  assert.equal(customRangePlan.category, 'OVERHAUL');
  assert.equal(customRangePlan.limitCount, 100);

  const machineSearchPlan = buildHistoryQueryPlan(
    {
      ...defaultFilters,
      keyword: 'AST 50-16L',
    },
    noon
  );
  assert.equal(machineSearchPlan.mode, 'targeted_search');
  assert.equal(machineSearchPlan.machine, 'AST 50-16L');
  assert.equal(resolveMachineFromKeyword('AST 50-16L'), 'AST 50-16L');

  const generalSearchPlan = buildHistoryQueryPlan(
    {
      ...defaultFilters,
      keyword: 'Siti',
    },
    noon
  );
  assert.equal(generalSearchPlan.mode, 'targeted_search');
  assert.equal(generalSearchPlan.limitCount, 40);
});

test('mergeReportsById menggabungkan dan mengurutkan laporan terbaru tanpa duplikasi ID', () => {
  const repOld: HandoverReport = {
    id: 'AST-50-16L_080000_14122026',
    reportDate: '2026-12-14',
    shift: 'Shift 1',
    category: 'OVERHAUL',
    machine: 'AST 50-16L',
    information: 'Lama',
    followUp: '',
    palletLocation: '',
    isCompleted: false,
    createdBy: 'u1',
    createdByName: 'A',
    updatedBy: 'u1',
    updatedByName: 'A',
    createdAt: '2026-12-14T08:00:00.000Z',
    updatedAt: '2026-12-14T08:00:00.000Z',
  };
  const repUpdated: HandoverReport = {
    ...repOld,
    information: 'Baru',
    updatedAt: '2026-12-14T09:00:00.000Z',
  };
  const repToday: HandoverReport = {
    ...repOld,
    id: 'AST-51-16L_100000_15122026',
    reportDate: '2026-12-15',
    machine: 'AST 51-16L',
  };

  const merged = mergeReportsById([repOld], [repUpdated, repToday]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'AST-51-16L_100000_15122026');
  assert.equal(merged[1].information, 'Baru');
});

test('reconcileRecentDashboardDelta menjaga histori 7 hari, menyinkronkan penghapusan 2 hari terakhir, dan mendeteksi kesamaan daftar', () => {
  const base: Omit<HandoverReport, 'id' | 'reportDate' | 'information'> = {
    shift: 'Shift 1',
    category: 'OVERHAUL',
    machine: 'AST 50-16L',
    followUp: '',
    palletLocation: '',
    isCompleted: false,
    createdBy: 'u1',
    createdByName: 'A',
    updatedBy: 'u1',
    updatedByName: 'A',
    createdAt: '2026-12-14T08:00:00.000Z',
    updatedAt: '2026-12-14T08:00:00.000Z',
  };

  const olderInWindow: HandoverReport = {
    ...base,
    id: 'rep-older-in-window',
    reportDate: '2026-12-11',
    information: 'Lama dalam jendela 7 hari',
  };
  const expiredOutOfWindow: HandoverReport = {
    ...base,
    id: 'rep-out-of-window',
    reportDate: '2026-12-07',
    information: 'Kadaluarsa di luar 7 hari',
  };
  const deletedOnServerRecent: HandoverReport = {
    ...base,
    id: 'rep-deleted-recent',
    reportDate: '2026-12-15',
    information: 'Sudah dihapus user lain',
  };
  const incomingNewRecent: HandoverReport = {
    ...base,
    id: 'rep-new-recent',
    reportDate: '2026-12-15',
    information: 'Baru dari user lain',
    updatedAt: '2026-12-15T10:00:00.000Z',
  };

  const reconciled = reconcileRecentDashboardDelta(
    [deletedOnServerRecent, olderInWindow, expiredOutOfWindow],
    {
      deltaReports: [incomingNewRecent],
      recentStartDate: '2026-12-14',
      windowStartDate: '2026-12-09',
      canReconcileDeletions: true,
    }
  );

  assert.deepEqual(
    reconciled.map((r) => r.id),
    ['rep-new-recent', 'rep-older-in-window']
  );
  assert.equal(areReportListsEquivalent(reconciled, [...reconciled]), true);
  assert.equal(
    areReportListsEquivalent(reconciled, [
      { ...incomingNewRecent, information: 'Berubah' },
      olderInWindow,
    ]),
    false
  );

  // Bila canReconcileDeletions = false (cache offline / penuh limit), laporan lama tetap dipertahankan
  const offlineMerged = reconcileRecentDashboardDelta(
    [deletedOnServerRecent, olderInWindow],
    {
      deltaReports: [incomingNewRecent],
      recentStartDate: '2026-12-14',
      windowStartDate: '2026-12-09',
      canReconcileDeletions: false,
    }
  );
  assert.equal(offlineMerged.length, 3);
});
