import test from 'node:test';
import assert from 'node:assert/strict';
import type { HandoverReport } from '../../shared/types/handover';
import {
  buildActiveCaseDocId,
  buildActiveCaseFirestorePayload,
  buildActiveCaseSnapshotsFromReports,
  computeActiveCaseSnapshotForGroup,
  flattenActiveCaseSnapshots,
  serializeReportForActiveCase,
} from './activeCases';
import { groupActiveDashboardCases } from './handoverLogic';

function makeReport(overrides: Partial<HandoverReport> = {}): HandoverReport {
  return {
    id: 'AST-20-16L_080000_17112026',
    reportDate: '2026-11-17',
    shift: 'Shift 1',
    category: 'OVERHAUL',
    machine: 'AST 20-16L',
    information: 'Ganti seal & bearing',
    followUp: 'Lanjut assembly',
    palletLocation: 'Line 1',
    isCompleted: false,
    isRepairStart: true,
    activityStage: 'REPAIR',
    createdBy: 'u1',
    createdByName: 'Suryadi',
    updatedBy: 'u1',
    updatedByName: 'Suryadi',
    createdAt: '2026-11-17T01:00:00.000Z',
    updatedAt: '2026-11-17T01:00:00.000Z',
    ...overrides,
  };
}

test('buildActiveCaseDocId menghasilkan ID deterministik aman untuk Firestore rules dan membedakan kategori/mesin', () => {
  const idA = buildActiveCaseDocId('OVERHAUL', 'AST 20-16L');
  const idB = buildActiveCaseDocId('STABILITY TINGGI', 'AST 20-16L');
  const idC = buildActiveCaseDocId('OVERHAUL', null);

  assert.match(idA, /^[a-zA-Z0-9_-]{1,128}$/);
  assert.match(idB, /^[a-zA-Z0-9_-]{1,128}$/);
  assert.match(idC, /^[a-zA-Z0-9_-]{1,128}$/);
  assert.notEqual(idA, idB);
  assert.notEqual(idA, idC);
  assert.equal(idA, buildActiveCaseDocId('OVERHAUL', '  ast 20-16l  '));
});

test('computeActiveCaseSnapshotForGroup mempertahankan kasus 30 hari lalu yang belum selesai dan menghapus kasus yang sudah OK', () => {
  const oldStart = makeReport({
    id: 'AST-20-16L_080000_17112026',
    reportDate: '2026-11-17',
    shift: 'Shift 1',
    activityStage: 'OH',
    isRepairStart: false,
    isCompleted: false,
  });
  const repairStart = makeReport({
    id: 'AST-20-16L_150000_18112026',
    reportDate: '2026-11-18',
    shift: 'Shift 2',
    activityStage: 'REPAIR',
    isRepairStart: true,
    isCompleted: false,
  });
  const latestUnfinished = makeReport({
    id: 'AST-20-16L_230000_19112026',
    reportDate: '2026-11-19',
    shift: 'Shift 3',
    activityStage: 'MILITARY',
    isRepairStart: false,
    isCompleted: false,
  });

  const activeSnap = computeActiveCaseSnapshotForGroup([
    latestUnfinished,
    oldStart,
    repairStart,
  ]);
  assert.ok(activeSnap);
  assert.equal(activeSnap.latestReportDate, '2026-11-19');
  assert.deepEqual(
    activeSnap.reports.map((r) => r.id),
    [oldStart.id, repairStart.id, latestUnfinished.id]
  );

  // Ketika disatukan ke groupActiveDashboardCases 30 hari kemudian, kasus tetap muncul di Beranda!
  const thirtyDaysLater = new Date(2026, 11, 17, 10, 0, 0);
  const grouped = groupActiveDashboardCases(
    flattenActiveCaseSnapshots([activeSnap]),
    thirtyDaysLater
  );
  assert.equal(grouped.OVERHAUL.length, 1);
  assert.equal(grouped.OVERHAUL[0].machineName, 'AST 20-16L');
  assert.equal(grouped.OVERHAUL[0].isCompleted, false);
  assert.equal(grouped.OVERHAUL[0].hasStartedRepair, true);
  assert.ok(grouped.OVERHAUL[0].durationShifts >= 5);
  assert.equal(grouped.OVERHAUL[0].rows[0].reportDate, '2026-11-19');
  assert.equal(grouped.OVERHAUL[0].rows[0].carryOverLabel, '19 Nov 2026');

  // Ketika ditutup dengan laporan OK (Selesai), snapshot menjadi null (tidak muncul lagi di active_cases)
  const closingReport = makeReport({
    id: 'AST-20-16L_080000_17122026',
    reportDate: '2026-12-17',
    shift: 'Shift 1',
    isCompleted: true,
    isRepairStart: false,
    activityStage: 'STABILITY',
  });
  assert.equal(
    computeActiveCaseSnapshotForGroup([oldStart, repairStart, latestUnfinished, closingReport]),
    null
  );
});

test('buildActiveCaseSnapshotsFromReports mengabaikan STABILITY RUTIN dan kasus lama yang sudah ditutup di shift berikutnya', () => {
  const closedOldShift1 = makeReport({
    id: 'AST-50-16L_080000_10112026',
    reportDate: '2026-11-10',
    shift: 'Shift 1',
    category: 'CASE PERBAIKAN PART',
    machine: 'AST 50-16L',
    isCompleted: false,
  });
  const closedOldShift2 = makeReport({
    id: 'AST-50-16L_150000_10112026',
    reportDate: '2026-11-10',
    shift: 'Shift 2',
    category: 'CASE PERBAIKAN PART',
    machine: 'AST 50-16L',
    isCompleted: true,
  });
  const routineReport = makeReport({
    id: 'AST-51-16L_080000_17112026',
    reportDate: '2026-11-17',
    category: 'STABILITY RUTIN',
    machine: 'AST 51-16L',
    routineStabilityPercent: 2.5,
    isCompleted: false,
  });
  const openOld = makeReport({
    id: 'AST-52-16L_080000_15112026',
    reportDate: '2026-11-15',
    category: 'STABILITY TINGGI',
    machine: 'AST 52-16L',
    isCompleted: false,
  });

  const snapshots = buildActiveCaseSnapshotsFromReports([
    closedOldShift1,
    closedOldShift2,
    routineReport,
    openOld,
  ]);
  assert.equal(snapshots.length, 1);
  assert.equal(snapshots[0].machine, 'AST 52-16L');
  assert.equal(snapshots[0].category, 'STABILITY TINGGI');
});

test('serializeReportForActiveCase dan buildActiveCaseFirestorePayload tidak menyertakan properti undefined', () => {
  const rep = makeReport({
    variant: undefined,
    leakLine: undefined,
    updatedBy: null,
    updatedByName: null,
  });
  const serialized = serializeReportForActiveCase(rep);
  for (const val of Object.values(serialized)) {
    assert.notEqual(val, undefined);
  }
  assert.equal('variant' in serialized, false);

  const snap = computeActiveCaseSnapshotForGroup([rep]);
  assert.ok(snap);
  const payload = buildActiveCaseFirestorePayload({
    snapshot: snap,
    user: { id: 'u1', fullName: 'Suryadi' },
    timestampSentinel: 'SERVER_TIME',
  });
  assert.equal(payload.workspaceId, 'military-stability');
  assert.equal(payload.updatedAt, 'SERVER_TIME');
  assert.equal(Array.isArray(payload.reports), true);
});

test('serializeReportForActiveCase menormalkan angka & ID ekstrem agar selalu lolos aturan validasi Firestore', () => {
  const dirty = makeReport({
    militaryRound: 0,
    militaryLeakBoxes: 999,
    routineStabilityPercent: 120.5,
    createdBy: 'invalid uid with spaces!',
    updatedBy: 'bad updated by!',
  });

  const serialized = serializeReportForActiveCase(dirty);
  assert.equal('militaryRound' in serialized, false);
  assert.equal(serialized.militaryLeakBoxes, 500);
  assert.equal(serialized.routineStabilityPercent, 100);
  assert.match(String(serialized.createdBy), /^[a-zA-Z0-9_-]{1,128}$/);
  assert.equal('updatedBy' in serialized, false);

  const floatRound = serializeReportForActiveCase(makeReport({ militaryRound: 2.7 }));
  assert.equal(floatRound.militaryRound, 3);
});

