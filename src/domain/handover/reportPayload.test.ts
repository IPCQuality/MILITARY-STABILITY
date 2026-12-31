import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  HandoverFormInput,
  HandoverReport,
  UserProfile,
} from '../../shared/types/handover';
import {
  buildCreateReportPayload,
  buildHandoverReportDocId,
  buildLegacyReportRepairFields,
  buildUpdateReportPayload,
  formatDateToDdmmyyyy,
  inspectHandoverUpdateFailure,
  pruneNoopDeleteFields,
  sanitizeMachineForDocId,
  WORKSPACE_ID,
} from './reportPayload';
import { buildActiveCaseFirestorePayload } from './activeCases';

const TIMESTAMP_SENTINEL = { __type: 'serverTimestamp' } as const;
const DELETE_SENTINEL = { __type: 'deleteField' } as const;

const ALLOWED_UPDATE_KEYS = new Set([
  'reportDate',
  'shift',
  'category',
  'machine',
  'information',
  'issue',
  'followUp',
  'palletLocation',
  'variant',
  'routineStabilityPercent',
  'isCompleted',
  'isRepairStart',
  'activityStage',
  'militaryRound',
  'militaryStatus',
  'militaryLeakBoxes',
  'stabilityPhase',
  'stabilityStatus',
  'leakLine',
  'updatedBy',
  'updatedByName',
  'updatedAt',
]);

const adminUser: UserProfile = {
  id: 'admin-uid-1',
  email: 'admin@example.com',
  fullName: 'Suryadi Admin',
  role: 'admin',
  canEditAll: true,
  approvalStatus: 'approved',
};

test('buildUpdateReportPayload mempertahankan militaryLeakBoxes saat mengedit laporan Stability LEAK', () => {
  const existingStabLeak: HandoverReport = {
    id: 'rep-stab-leak-1',
    reportDate: '2026-12-14',
    shift: 'Shift 1',
    category: 'OVERHAUL',
    machine: 'AST 50-16L',
    information: 'Uji Stability 8 Jam: Gagal, bocor PH L1',
    followUp: 'Perbaikan ulang line 1',
    palletLocation: 'Staging Line B',
    variant: 'Boom Cinta Liq Sct 20Ml Lavender /C',
    isCompleted: false,
    isRepairStart: false,
    activityStage: 'STABILITY',
    stabilityPhase: '8_HOURS',
    stabilityStatus: 'LEAK',
    militaryLeakBoxes: 4,
    leakLine: 'PH L1',
    createdBy: 'op-1',
    createdByName: 'Operator A',
    updatedBy: 'op-1',
    updatedByName: 'Operator A',
    createdAt: '2026-12-14T02:00:00.000Z',
    updatedAt: '2026-12-14T02:00:00.000Z',
  };

  const editedInput: HandoverFormInput = {
    reportDate: '2026-12-14',
    shift: 'Shift 1',
    category: 'OVERHAUL',
    machine: 'AST 50-16L',
    information: 'Uji Stability 8 Jam: Gagal, bocor PH L1, PV L2',
    followUp: 'Bongkar nozzle line 1 & 2',
    palletLocation: 'Staging Line B',
    variant: '  Soklin Liq Pch 665Gr Sakura  ',
    isCompleted: false,
    isRepairStart: false,
    activityStage: 'STABILITY',
    stabilityPhase: '8_HOURS',
    stabilityStatus: 'LEAK',
    militaryLeakBoxes: 6,
    leakLine: 'PH L1, PV L2',
  };

  const { documentUpdates, optimisticReport } = buildUpdateReportPayload({
    reportId: existingStabLeak.id,
    input: editedInput,
    user: adminUser,
    existingReport: existingStabLeak,
    timestampSentinel: TIMESTAMP_SENTINEL,
    deleteSentinel: DELETE_SENTINEL,
    nowIso: '2026-12-14T03:00:00.000Z',
  });

  assert.equal(documentUpdates.militaryLeakBoxes, 6);
  assert.equal(documentUpdates.leakLine, 'PH L1, PV L2');
  assert.equal(documentUpdates.variant, 'Soklin Liq Pch 665Gr Sakura');
  assert.equal(documentUpdates.stabilityPhase, '8_HOURS');
  assert.equal(documentUpdates.stabilityStatus, 'LEAK');
  assert.equal(documentUpdates.militaryRound, DELETE_SENTINEL);
  assert.equal(documentUpdates.militaryStatus, DELETE_SENTINEL);
  assert.equal(optimisticReport.militaryLeakBoxes, 6);
  assert.equal(optimisticReport.leakLine, 'PH L1, PV L2');
  assert.equal(optimisticReport.variant, 'Soklin Liq Pch 665Gr Sakura');
  assert.equal(optimisticReport.createdBy, 'op-1');
  assert.equal(optimisticReport.createdByName, 'Operator A');

  for (const key of Object.keys(documentUpdates)) {
    assert.ok(
      ALLOWED_UPDATE_KEYS.has(key),
      `Key update "${key}" harus diizinkan oleh firestore.rules`
    );
  }
});

test('buildUpdateReportPayload menghapus militaryLeakBoxes, leakLine, dan variant saat dikosongkan', () => {
  const editedOkInput: HandoverFormInput = {
    reportDate: '2026-12-14',
    shift: 'Shift 2',
    category: 'CASE PERBAIKAN PART',
    machine: 'AST 51-16L',
    information: 'Ambil Military Ke-9: Nihil 0% (OK).',
    followUp: '',
    palletLocation: 'Staging Line A',
    variant: '',
    isCompleted: false,
    isRepairStart: false,
    activityStage: 'MILITARY',
    militaryRound: 9,
    militaryStatus: 'OK',
  };

  const { documentUpdates, optimisticReport } = buildUpdateReportPayload({
    reportId: 'rep-mil-1',
    input: editedOkInput,
    user: adminUser,
    timestampSentinel: TIMESTAMP_SENTINEL,
    deleteSentinel: DELETE_SENTINEL,
  });

  assert.equal(documentUpdates.militaryRound, 9);
  assert.equal(documentUpdates.militaryStatus, 'OK');
  assert.equal(documentUpdates.militaryLeakBoxes, DELETE_SENTINEL);
  assert.equal(documentUpdates.leakLine, DELETE_SENTINEL);
  assert.equal(documentUpdates.variant, DELETE_SENTINEL);
  assert.equal(optimisticReport.militaryLeakBoxes, undefined);
  assert.equal(optimisticReport.leakLine, undefined);
  assert.equal(optimisticReport.variant, undefined);
});

test('buildCreateReportPayload hanya menyertakan militaryLeakBoxes, leakLine, dan variant bila diisi serta memenuhi schema Firestore', () => {
  const stabLeakInput: HandoverFormInput = {
    reportDate: '2026-12-14',
    shift: 'Shift 1',
    category: 'STABILITY TINGGI',
    machine: 'AST 54-16L',
    information: 'Uji Stability 8 Jam: Gagal, bocor PH L3',
    followUp: 'Uji Stability 8 Jam: Gagal, bocor PH L3',
    palletLocation: 'Staging Line C',
    variant: '  Wings Liq Pch 900Ml Nature Fresh  ',
    isCompleted: false,
    isRepairStart: true,
    activityStage: 'STABILITY',
    stabilityPhase: '8_HOURS',
    stabilityStatus: 'LEAK',
    militaryLeakBoxes: 3,
    leakLine: '  PH L3  ',
  };

  const created = buildCreateReportPayload({
    id: 'new-doc-1',
    input: stabLeakInput,
    user: adminUser,
    timestampSentinel: TIMESTAMP_SENTINEL,
    nowIso: '2026-12-14T04:00:00.000Z',
  });

  assert.equal(created.documentData.workspaceId, WORKSPACE_ID);
  assert.equal(created.documentData.militaryLeakBoxes, 3);
  assert.equal(created.documentData.leakLine, 'PH L3');
  assert.equal(created.documentData.variant, 'Wings Liq Pch 900Ml Nature Fresh');
  assert.equal(created.documentData.followUp, '');
  assert.equal(created.optimisticReport.militaryLeakBoxes, 3);
  assert.equal(created.optimisticReport.variant, 'Wings Liq Pch 900Ml Nature Fresh');
  assert.equal(created.optimisticReport.followUp, '');

  const nonLeakWithStaleBoxes: HandoverFormInput = {
    reportDate: '2026-12-14',
    shift: 'Shift 2',
    category: 'OVERHAUL',
    machine: 'AST 54-16L',
    information: 'Perbaikan press 10T OK',
    followUp: 'Lanjut ambil military',
    palletLocation: '',
    isCompleted: false,
    isRepairStart: false,
    activityStage: 'REPAIR',
    militaryLeakBoxes: 2,
    leakLine: 'PH L9',
  };

  const createdRepair = buildCreateReportPayload({
    id: 'new-doc-2',
    input: nonLeakWithStaleBoxes,
    user: adminUser,
    timestampSentinel: TIMESTAMP_SENTINEL,
  });

  assert.equal('militaryLeakBoxes' in createdRepair.documentData, false);
  assert.equal('leakLine' in createdRepair.documentData, false);
  assert.equal('variant' in createdRepair.documentData, false);
  assert.equal(createdRepair.optimisticReport.militaryLeakBoxes, undefined);
  assert.equal(createdRepair.optimisticReport.leakLine, undefined);
  assert.equal(createdRepair.optimisticReport.variant, undefined);
});

test('buildHandoverReportDocId menghasilkan format namamesin_jam_tanggalbulantahun yang valid untuk Firestore', () => {
  const sampleTime = new Date(2026, 11, 15, 14, 35, 9);
  assert.equal(sanitizeMachineForDocId('AST 50-16L'), 'AST-50-16L');
  assert.equal(sanitizeMachineForDocId('  Mesin / Line #1  '), 'Mesin-Line-1');
  assert.equal(sanitizeMachineForDocId(''), 'UMUM');
  assert.equal(formatDateToDdmmyyyy('2026-12-15'), '15122026');

  const id1 = buildHandoverReportDocId({
    machine: 'AST 50-16L',
    reportDate: '2026-12-15',
    now: sampleTime,
  });
  assert.equal(id1, 'AST-50-16L_143509_15122026');
  assert.match(id1, /^[a-zA-Z0-9_-]{1,128}$/);

  const existing = new Set([id1]);
  const id2 = buildHandoverReportDocId({
    machine: 'AST 50-16L',
    reportDate: '2026-12-15',
    now: sampleTime,
    existingIds: existing,
  });
  assert.equal(id2, 'AST-50-16L_143509_15122026-01');
  assert.match(id2, /^[a-zA-Z0-9_-]{1,128}$/);

  const umumId = buildHandoverReportDocId({
    machine: null,
    reportDate: '2026-12-15',
    now: sampleTime,
  });
  assert.equal(umumId, 'UMUM_143509_15122026');
});

test('buildCreateReportPayload dan buildUpdateReportPayload menangani routineStabilityPercent sesuai rules Firestore', () => {
  const routineInput: HandoverFormInput = {
    reportDate: '2026-12-15',
    shift: 'Shift 1',
    category: 'STABILITY RUTIN',
    machine: 'AST 20-16L',
    information: 'Hasil Stability Rutin (24 Jam): 4,5%.',
    followUp: '',
    palletLocation: '',
    variant: 'Boom Cinta Liq Pch 510Ml Lavender',
    routineStabilityPercent: 4.5,
    isCompleted: true,
    isRepairStart: false,
  };

  const created = buildCreateReportPayload({
    id: 'AST-20-16L_100000_15122026',
    input: routineInput,
    user: adminUser,
    timestampSentinel: TIMESTAMP_SENTINEL,
  });

  assert.equal(created.documentData.routineStabilityPercent, 4.5);
  assert.equal(created.optimisticReport.routineStabilityPercent, 4.5);

  const nonRoutineUpdate = buildUpdateReportPayload({
    reportId: 'AST-20-16L_100000_15122026',
    input: {
      reportDate: '2026-12-15',
      shift: 'Shift 1',
      category: 'OVERHAUL',
      machine: 'AST 20-16L',
      information: 'Perbaikan setting',
      followUp: '',
      palletLocation: '',
      activityStage: 'REPAIR',
      isCompleted: false,
      isRepairStart: true,
    },
    user: adminUser,
    timestampSentinel: TIMESTAMP_SENTINEL,
    deleteSentinel: DELETE_SENTINEL,
  });

  assert.equal(nonRoutineUpdate.documentUpdates.routineStabilityPercent, DELETE_SENTINEL);
  assert.equal(nonRoutineUpdate.optimisticReport.routineStabilityPercent, undefined);
  for (const key of Object.keys(nonRoutineUpdate.documentUpdates)) {
    assert.ok(ALLOWED_UPDATE_KEYS.has(key));
  }
});

test('buildCreateReportPayload dan buildUpdateReportPayload menyimpan leakLine pada STABILITY RUTIN saat > 0% dan menghapusnya saat 0%', () => {
  const createdWithLeak = buildCreateReportPayload({
    id: 'AST-21-16L_110000_21122026',
    input: {
      reportDate: '2026-12-21',
      shift: 'Shift 1',
      category: 'STABILITY RUTIN',
      machine: 'AST 21-16L',
      information: 'Hasil Stability Rutin (24 Jam): 2,5%.',
      followUp: '',
      palletLocation: '',
      variant: 'Soklin Liq Pch 700Gr',
      routineStabilityPercent: 2.5,
      leakLine: '  PH L1 / PV L1N2  ',
      isCompleted: true,
      isRepairStart: false,
    },
    user: adminUser,
    timestampSentinel: TIMESTAMP_SENTINEL,
  });

  assert.equal(createdWithLeak.documentData.leakLine, 'PH L1 / PV L1N2');
  assert.equal(createdWithLeak.optimisticReport.leakLine, 'PH L1 / PV L1N2');
  assert.equal('militaryLeakBoxes' in createdWithLeak.documentData, false);

  const createdZero = buildCreateReportPayload({
    id: 'AST-21-16L_110001_21122026',
    input: {
      reportDate: '2026-12-21',
      shift: 'Shift 1',
      category: 'STABILITY RUTIN',
      machine: 'AST 21-16L',
      information: 'Hasil Stability Rutin (24 Jam): 0%.',
      followUp: '',
      palletLocation: '',
      variant: 'Soklin Liq Pch 700Gr',
      routineStabilityPercent: 0,
      leakLine: 'PH L1',
      isCompleted: true,
      isRepairStart: false,
    },
    user: adminUser,
    timestampSentinel: TIMESTAMP_SENTINEL,
  });

  assert.equal('leakLine' in createdZero.documentData, false);
  assert.equal(createdZero.optimisticReport.leakLine, undefined);

  const updatedZero = buildUpdateReportPayload({
    reportId: 'AST-21-16L_110000_21122026',
    input: {
      reportDate: '2026-12-21',
      shift: 'Shift 1',
      category: 'STABILITY RUTIN',
      machine: 'AST 21-16L',
      information: 'Hasil Stability Rutin (24 Jam): 0%.',
      followUp: '',
      palletLocation: '',
      variant: 'Soklin Liq Pch 700Gr',
      routineStabilityPercent: 0,
      leakLine: 'PH L1',
      isCompleted: true,
      isRepairStart: false,
    },
    user: adminUser,
    timestampSentinel: TIMESTAMP_SENTINEL,
    deleteSentinel: DELETE_SENTINEL,
  });

  assert.equal(updatedZero.documentUpdates.leakLine, DELETE_SENTINEL);
  assert.equal(updatedZero.optimisticReport.leakLine, undefined);
});

test('buildLegacyReportRepairFields memperbaiki metadata dokumen lama tanpa mengubah dokumen modern yang sudah lengkap', () => {
  const modernDoc = {
    id: 'doc-modern-1',
    workspaceId: WORKSPACE_ID,
    reportDate: '2026-12-31',
    shift: 'Shift 1',
    category: 'OVERHAUL',
    machine: 'AST4S 55 16L',
    information: 'Perbaikan setting',
    followUp: '',
    palletLocation: '',
    isCompleted: false,
    createdBy: 'uid-supervisor-1',
    createdByName: 'Supervisor A',
    updatedBy: 'uid-supervisor-1',
    updatedByName: 'Supervisor A',
    createdAt: { seconds: 1735600000, nanoseconds: 0, toDate: () => new Date(1735600000000) },
    updatedAt: { seconds: 1735600000, nanoseconds: 0, toDate: () => new Date(1735600000000) },
  };
  assert.deepEqual(
    buildLegacyReportRepairFields({
      rawDocData: modernDoc,
      reportId: 'doc-modern-1',
      user: adminUser,
      timestampSentinel: TIMESTAMP_SENTINEL,
      deleteSentinel: DELETE_SENTINEL,
    }),
    {}
  );

  const legacyDoc = {
    reportDate: '2026-12-20',
    shift: 'Shift 1',
    category: 'OVERHAUL',
    machine: 'AST4S 55 16L',
    information: 'Perbaikan lama',
    createdBy: '',
    createdByName: '',
    createdAt: '2026-12-20T02:00:00.000Z',
    legacyNotes: 'kolom lama',
    syncStatus: 'synced',
  };
  const repairs = buildLegacyReportRepairFields({
    rawDocData: legacyDoc,
    reportId: 'doc-legacy-1',
    user: { id: 'sup-uid-1', fullName: 'Supervisor B' },
    existingReport: { createdBy: 'other-uid-999', createdByName: 'Pengawas Lama' },
    timestampSentinel: TIMESTAMP_SENTINEL,
    deleteSentinel: DELETE_SENTINEL,
  });

  assert.equal(repairs.id, 'doc-legacy-1');
  assert.equal(repairs.workspaceId, WORKSPACE_ID);
  assert.equal(repairs.createdBy, 'sup-uid-1');
  assert.equal(repairs.createdByName, 'Pengawas Lama');
  assert.equal(repairs.createdAt, TIMESTAMP_SENTINEL);
  assert.equal(repairs.legacyNotes, DELETE_SENTINEL);
  assert.equal(repairs.syncStatus, DELETE_SENTINEL);
});

test('buildCreateReportPayload & buildActiveCaseFirestorePayload menormalisasi angka bulat Military dan format latestReportDate', () => {
  const created = buildCreateReportPayload({
    id: 'AST-55-16L_100000_31122026',
    input: {
      reportDate: '2026-12-31',
      shift: 'Shift 1',
      category: 'OVERHAUL',
      machine: 'AST 55-16L',
      information: 'Ambil Military Ke-2: Gagal',
      followUp: 'Perbaikan ulang',
      palletLocation: 'Staging A',
      variant: 'Soklin Liq Pch 700Gr',
      isCompleted: false,
      isRepairStart: true,
      activityStage: 'MILITARY',
      militaryRound: 2.4,
      militaryStatus: 'LEAK',
      militaryLeakBoxes: 1.7,
      leakLine: 'PH L2',
    },
    user: adminUser,
    timestampSentinel: TIMESTAMP_SENTINEL,
  });

  assert.equal(created.documentData.militaryRound, 2);
  assert.equal(created.documentData.militaryLeakBoxes, 2);

  const activeCasePayload = buildActiveCaseFirestorePayload({
    snapshot: {
      id: 'OVERHAUL__AST-55-16L__1234abcd',
      category: 'OVERHAUL',
      machine: 'AST 55-16L',
      latestReportDate: 'invalid-date',
      reports: [created.optimisticReport],
    },
    user: adminUser,
    timestampSentinel: TIMESTAMP_SENTINEL,
  });

  assert.equal(activeCasePayload.latestReportDate, '2026-12-31');
});

test('buildLegacyReportRepairFields memperbaiki map createdAt palsu tanpa .toDate() dan inspectHandoverUpdateFailure mendeteksi masalah izin', () => {
  const plainCreatedAtDoc = {
    id: 'doc-plain-ts',
    workspaceId: WORKSPACE_ID,
    createdBy: 'uid-creator',
    createdByName: 'Pengawas A',
    createdAt: { seconds: 1735600000, nanoseconds: 0 },
  };
  const repairs = buildLegacyReportRepairFields({
    rawDocData: plainCreatedAtDoc,
    reportId: 'doc-plain-ts',
    user: { id: 'uid-admin', fullName: 'Admin' },
    timestampSentinel: TIMESTAMP_SENTINEL,
    deleteSentinel: DELETE_SENTINEL,
  });
  assert.equal(repairs.createdAt, TIMESTAMP_SENTINEL);

  const diag = inspectHandoverUpdateFailure({
    reportId: 'doc-plain-ts',
    user: {
      id: 'uid-pengawas-2',
      role: 'pengawas',
      approvalStatus: 'approved',
      canEditAll: false,
      allowedApps: ['ms'],
    },
    getDocOk: true,
    rawDocData: plainCreatedAtDoc,
    finalUpdates: {
      reportDate: '2026-12-31',
      shift: 'Shift 1',
      category: 'OVERHAUL',
      machine: 'AST 50-16L',
      information: 'Update',
      updatedBy: 'uid-pengawas-2',
      updatedByName: 'Pengawas B',
    },
    repairFields: {},
    activeCaseOpCount: 1,
    stage: 'isolated_report',
    deleteSentinel: DELETE_SENTINEL,
  });
  assert.equal(diag.issues.includes('not_owner_or_supervisor'), true);
  assert.equal(diag.issues.includes('createdAt_not_timestamp_unrepaired'), true);
  assert.equal(diag.rawCreatedAtIsTimestamp, false);

  const pruned = pruneNoopDeleteFields(
    {
      information: 'Update',
      issue: DELETE_SENTINEL,
      variant: DELETE_SENTINEL,
      leakLine: DELETE_SENTINEL,
    },
    {
      information: 'Lama',
      variant: 'Soklin',
    },
    DELETE_SENTINEL
  );
  assert.deepEqual(pruned, {
    information: 'Update',
    variant: DELETE_SENTINEL,
  });

  const cleanDiag = inspectHandoverUpdateFailure({
    reportId: 'doc-plain-ts',
    user: {
      id: 'uid-admin',
      role: 'admin',
      approvalStatus: 'approved',
      canEditAll: true,
      allowedApps: ['ms', 'press-test', 'backup'],
    },
    authUid: 'uid-admin',
    getDocOk: true,
    rawDocData: {
      ...plainCreatedAtDoc,
      createdAt: { seconds: 1735600000, nanoseconds: 0, toDate: () => new Date(1735600000000) },
      variant: 'Soklin',
    },
    finalUpdates: {
      reportDate: '2026-12-31',
      shift: 'Shift 1',
      category: 'OVERHAUL',
      machine: 'AST 50-16L',
      information: 'Update',
      followUp: '',
      palletLocation: '',
      variant: DELETE_SENTINEL,
      militaryRound: DELETE_SENTINEL,
      isCompleted: false,
      isRepairStart: false,
      updatedBy: 'uid-admin',
      updatedByName: 'Admin',
      updatedAt: TIMESTAMP_SENTINEL,
    },
    repairFields: {},
    activeCaseOpCount: 0,
    stage: 'batch',
    deleteSentinel: DELETE_SENTINEL,
    timestampSentinel: TIMESTAMP_SENTINEL,
  });
  assert.deepEqual(cleanDiag.issues, []);
  assert.equal(cleanDiag.updateFieldSummary.variant, 'DELETE');
  assert.equal(cleanDiag.updateFieldSummary.updatedAt, 'SERVER_TS');
  assert.equal(cleanDiag.changedSummary.variant, 'str(len=6)->DELETE');
  assert.equal(cleanDiag.changedSummary.updatedAt, '+SERVER_TS');
});




