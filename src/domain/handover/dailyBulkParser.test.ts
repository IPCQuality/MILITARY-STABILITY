import test from 'node:test';
import assert from 'node:assert/strict';
import type { HandoverReport } from '../../shared/types/handover';
import {
  buildMissingShiftBulkItem,
  computeMachineCoverages,
  evaluateBulkReleaseReadiness,
  extractLeakLines,
  getItemUnresolvedAmbiguities,
  normalizeMachineName,
  parseDailyBulkReport,
  parseIndonesianDateFromText,
  planBulkBatchOperations,
  sanitizeBulkInputsBeforeSubmit,
} from './dailyBulkParser';
import { areInfoAndFollowUpEquivalent, dedupeInfoAndFollowUp } from './handoverLogic';

const USER_SAMPLE_REPORT = `MILITARY & STABILITY
Selasa , 24 November 2026

OVERHAUL

1. AST4S 50 16L
*shift 1* :  Mesin off
*Shift 2*: Mesin off
*Shift 3* off


4,. AST 37 12L
*Shift 2*: Hasil Military bocor 2 box line 6 (PH)
*Shift 3* off

STABILLITY TINGGI

- 1. AST4S 23-12L (28,33%)
*shift 1*
- belum ada perbaikan 
*Shift 2*: 
- Hasil military pertama bocor 5 box line 1 dan 5 (ph)
- Hasil military kedua bocor 2 box line 1 (ph)
- Sudah ambil pallet military, lanjut bongkar
*Shift3* 
- mil std oke ✅ 
- stability 8 jam 06.40

2. AST4S 73-12L (5%)
*shift 1:*
- belum ada perbaikan
*Shift 2*: Sudah ambil pallet military, lanjut bongkar
*Shift 3*
- mil std oke ✅ 
- stability 8 jam 06 35

CASE PERBAIKAN PART
-

COMMISSIONING/TRIAL/CHANGE OVER

1. AST4S 52 16L (Reduce Pitch dan formula TCK tinggi)
*Shift 1*: 
Bocor PH L3N6 2(2 renceng) Box & PH L4N8 1 box (1 renceng)
Press 5T semua line OK
*Shift 2*: Hasil military oke, lanjut stability jam 00:30
*Shift 3* 
- stability 8 jam bocor 4 box 3N6 ph ❌
- perbaikan press 10T ok lanjut bongkar military 

Note :
- ast 45 16L bocor l4n7 pH setting ganti nozzle. Closed 
- ast 24 12L bocor l3,4,5,6,11,12 pH dominan line 11. Ganti naple`;

test('parseIndonesianDateFromText membaca format Selasa , 24 November 2026 dan variasi lain', () => {
  assert.equal(
    parseIndonesianDateFromText('MILITARY & STABILITY\nSelasa , 24 November 2026'),
    '2026-11-24'
  );
  assert.equal(parseIndonesianDateFromText('Tanggal: 24/11/2026'), '2026-11-24');
  assert.equal(parseIndonesianDateFromText('2026-11-24'), '2026-11-24');
  assert.equal(parseIndonesianDateFromText('Laporan tanpa tanggal'), null);
});

test('normalizeMachineName menormalkan variasi AST4S, AST, dan nomor urut berantakan', () => {
  assert.equal(normalizeMachineName('1. AST4S 50 16L')?.machine, 'AST 50-16L');
  assert.equal(normalizeMachineName('1. AST4S 50 16L')?.matchedStandard, true);

  assert.equal(normalizeMachineName('4,. AST 37 12L')?.machine, 'AST 37-12L');
  assert.equal(normalizeMachineName('4,. AST 37 12L')?.matchedStandard, true);

  const ast23 = normalizeMachineName('- 1. AST4S 23-12L (28,33%)');
  assert.equal(ast23?.machine, 'AST 23-12L');
  assert.equal(ast23?.contextNote, '28,33%');

  const ast52 = normalizeMachineName('1. AST4S 52 16L (Reduce Pitch dan formula TCK tinggi)');
  assert.equal(ast52?.machine, 'AST 52-16L');
  assert.equal(ast52?.contextNote, 'Reduce Pitch dan formula TCK tinggi');

  assert.equal(normalizeMachineName('- ast 45 16L bocor l4n7 pH')?.machine, 'AST 45-16L');
  assert.equal(normalizeMachineName('Ast 62-16L')?.machine, 'AST 62-16L');
  assert.equal(normalizeMachineName('Ast 62-16L')?.matchedStandard, true);
  assert.equal(normalizeMachineName('1. AST4S 62 16L')?.machine, 'AST 62-16L');
  assert.equal(normalizeMachineName('1. AST4S 62 16L')?.matchedStandard, true);
});

test('extractLeakLines mengekstrak berbagai format line dan nozzle bocor', () => {
  assert.equal(extractLeakLines('Hasil Military bocor 2 box line 6 (PH)'), 'PH L6');
  assert.equal(extractLeakLines('Hasil military pertama bocor 5 box line 1 dan 5 (ph)'), 'PH L1, L5');
  assert.equal(extractLeakLines('stability 8 jam bocor 4 box 3N6 ph ❌'), 'PH L3N6');
  assert.equal(
    extractLeakLines('Bocor PH L3N6 2(2 renceng) Box & PH L4N8 1 box (1 renceng)'),
    'PH L3N6 & PH L4N8'
  );
  assert.equal(
    extractLeakLines('bocor l3,4,5,6,11,12 pH dominan line 11'),
    'PH L3, L4, L5, L6, L11, L12'
  );
});

test('parseDailyBulkReport memproses laporan harian, mengisi palet "-" otomatis, dan mengabaikan bagian Note', () => {
  const parsed = parseDailyBulkReport(USER_SAMPLE_REPORT, [], '2026-11-24');

  assert.equal(parsed.detectedDate, '2026-11-24');
  assert.equal(parsed.unrecognizedLines.length, 0);

  // AST 50-16L (3 shift OH / off)
  const ast50 = parsed.items.filter((i) => i.input.machine === 'AST 50-16L');
  assert.equal(ast50.length, 3);
  assert.ok(ast50.every((i) => i.input.category === 'OVERHAUL'));
  assert.ok(ast50.every((i) => i.input.activityStage === 'OH'));
  assert.ok(ast50.every((i) => i.input.isRepairStart === false));

  // AST 37-12L (Shift 2 Military leak 2 box PH L6, Shift 3 off, missing Shift 1)
  const ast37 = parsed.items.filter((i) => i.input.machine === 'AST 37-12L');
  assert.equal(ast37.length, 2);
  assert.equal(ast37[0].input.shift, 'Shift 2');
  assert.equal(ast37[0].input.activityStage, 'MILITARY');
  assert.equal(ast37[0].input.militaryStatus, 'LEAK');
  assert.equal(ast37[0].input.militaryLeakBoxes, 2);
  assert.equal(ast37[0].input.leakLine, 'PH L6');
  assert.equal(ast37[0].input.palletLocation, '-');
  assert.equal(ast37[1].input.shift, 'Shift 3');
  assert.equal(ast37[1].input.activityStage, 'OH');

  // AST 23-12L (STABILITY TINGGI)
  const ast23 = parsed.items.filter((i) => i.input.machine === 'AST 23-12L');
  assert.equal(ast23.length, 6);
  assert.equal(ast23[0].input.category, 'STABILITY TINGGI');
  assert.equal(ast23[0].input.activityStage, 'OH');
  assert.equal(ast23[1].input.activityStage, 'MILITARY');
  assert.equal(ast23[1].input.militaryRound, 1);
  assert.equal(ast23[1].input.militaryStatus, 'LEAK');
  assert.equal(ast23[1].input.militaryLeakBoxes, 5);
  assert.equal(ast23[1].input.palletLocation, '-');
  assert.equal(ast23[2].input.militaryRound, 2);
  assert.equal(ast23[2].input.militaryStatus, 'LEAK');
  assert.equal(ast23[2].input.militaryLeakBoxes, 2);
  assert.equal(ast23[3].input.militaryRound, 3);
  assert.equal(ast23[3].input.militaryStatus, 'PENDING');
  assert.equal(ast23[4].input.shift, 'Shift 3');
  assert.equal(ast23[4].input.activityStage, 'MILITARY');
  assert.equal(ast23[4].input.militaryRound, 3);
  assert.equal(ast23[4].input.militaryStatus, 'OK');
  assert.equal(ast23[5].input.shift, 'Shift 3');
  assert.equal(ast23[5].input.activityStage, 'STABILITY');
  assert.equal(ast23[5].input.stabilityPhase, '8_HOURS');
  assert.equal(ast23[5].input.stabilityStatus, 'PENDING');
  assert.equal(ast23[5].input.palletLocation, '-');
  assert.match(ast23[5].input.information, /06:40/);

  // AST 73-12L
  const ast73 = parsed.items.filter((i) => i.input.machine === 'AST 73-12L');
  assert.equal(ast73.length, 4);
  assert.equal(ast73[1].input.militaryRound, 1);
  assert.equal(ast73[1].input.militaryStatus, 'PENDING');
  assert.equal(ast73[2].input.militaryRound, 1);
  assert.equal(ast73[2].input.militaryStatus, 'OK');
  assert.equal(ast73[3].input.activityStage, 'STABILITY');
  assert.match(ast73[3].input.information, /06:35/);

  // AST 52-16L (COMMISSIONING / TRIAL / CHANGE OVER)
  const ast52 = parsed.items.filter((i) => i.input.machine === 'AST 52-16L');
  assert.equal(ast52.length, 5);
  assert.equal(ast52[0].input.category, 'COMMISSIONING / TRIAL / CHANGE OVER');
  assert.equal(ast52[0].input.activityStage, 'REPAIR');
  assert.equal(ast52[1].input.shift, 'Shift 2');
  assert.equal(ast52[1].input.activityStage, 'MILITARY');
  assert.equal(ast52[1].input.militaryStatus, 'OK');
  assert.equal(ast52[2].input.shift, 'Shift 2');
  assert.equal(ast52[2].input.activityStage, 'STABILITY');
  assert.equal(ast52[2].input.stabilityStatus, 'PENDING');
  assert.match(ast52[2].input.information, /00:30/);
  assert.equal(ast52[3].input.shift, 'Shift 3');
  assert.equal(ast52[3].input.activityStage, 'STABILITY');
  assert.equal(ast52[3].input.stabilityStatus, 'LEAK');
  assert.equal(ast52[3].input.leakLine, 'PH L3N6 (4 box)');
  assert.equal(ast52[4].input.shift, 'Shift 3');
  assert.equal(ast52[4].input.activityStage, 'REPAIR');
  assert.equal(ast52[4].input.followUp, 'Lanjut bongkar military');

  // Bagian Note : harus diabaikan sepenuhnya (tidak menghasilkan item maupun unrecognized line)
  const noteAst45 = parsed.items.filter((i) => i.input.machine === 'AST 45-16L');
  const noteAst24 = parsed.items.filter((i) => i.input.machine === 'AST 24-12L');
  assert.equal(noteAst45.length, 0);
  assert.equal(noteAst24.length, 0);

  // Total item: 3 (AST50) + 2 (AST37) + 6 (AST23) + 4 (AST73) + 5 (AST52) = 20
  assert.equal(parsed.items.length, 20);

  // Cek coverage AST 37-12L harus mendeteksi kekurangan Shift 1
  const covAst37 = parsed.machineCoverages.find((c) => c.machine === 'AST 37-12L');
  assert.ok(covAst37);
  assert.deepEqual(covAst37.missingShifts, ['Shift 1']);
});

test('evaluateBulkReleaseReadiness langsung lolos validasi palet otomatis ("-") dan terbuka setelah Shift 1 AST 37-12L dilengkapi', () => {
  const parsed = parseDailyBulkReport(USER_SAMPLE_REPORT, [], '2026-11-24');

  const initialReadiness = evaluateBulkReleaseReadiness({
    items: parsed.items,
    coverages: parsed.machineCoverages,
    unrecognizedLines: parsed.unrecognizedLines,
  });

  // Semua palet Military/Stability sudah terisi '-' otomatis, jadi 0 validation errors & 0 unresolved ambiguities!
  // Hanya 1 alasan blokir: AST 37-12L belum punya Shift 1.
  assert.equal(initialReadiness.ready, false);
  assert.equal(initialReadiness.validationErrorCount, 0);
  assert.equal(initialReadiness.unresolvedItemCount, 0);
  assert.equal(initialReadiness.unconfirmedIncompleteMachines.length, 1);

  const fixedItems = [
    ...parsed.items,
    buildMissingShiftBulkItem({
      localId: 'missing-1',
      reportDate: '2026-11-24',
      category: 'OVERHAUL',
      machine: 'AST 37-12L',
      shift: 'Shift 1',
      presetType: 'OFF',
    }),
  ];

  const fixedCoverages = computeMachineCoverages(fixedItems);
  const finalReadiness = evaluateBulkReleaseReadiness({
    items: fixedItems,
    coverages: fixedCoverages,
    unrecognizedLines: parsed.unrecognizedLines,
  });

  assert.equal(finalReadiness.ready, true);
  assert.equal(finalReadiness.validationErrorCount, 0);
  assert.equal(finalReadiness.unresolvedItemCount, 0);
  assert.equal(finalReadiness.unconfirmedIncompleteMachines.length, 0);
});

test('Option 3: planBulkBatchOperations & readiness menangani replace_slots, replace_date, dan append secara akurat', () => {
  const existingReports: HandoverReport[] = [
    {
      id: 'old-1',
      reportDate: '2026-11-24',
      shift: 'Shift 1',
      category: 'OVERHAUL',
      machine: 'AST 50-16L',
      information: 'OH lama',
      followUp: 'Mesin off',
      palletLocation: '',
      isCompleted: false,
      isRepairStart: false,
      activityStage: 'OH',
      createdBy: 'u1',
      createdByName: 'Admin',
      updatedBy: 'u1',
      updatedByName: 'Admin',
      createdAt: '2026-11-24T01:00:00.000Z',
      updatedAt: '2026-11-24T01:00:00.000Z',
    },
    {
      id: 'old-2-extra-same-slot',
      reportDate: '2026-11-24',
      shift: 'Shift 1',
      category: 'OVERHAUL',
      machine: 'AST 50-16L',
      information: 'Catatan ganda lama',
      followUp: 'Mesin off',
      palletLocation: '',
      isCompleted: false,
      isRepairStart: false,
      activityStage: 'OH',
      createdBy: 'u1',
      createdByName: 'Admin',
      updatedBy: 'u1',
      updatedByName: 'Admin',
      createdAt: '2026-11-24T02:00:00.000Z',
      updatedAt: '2026-11-24T02:00:00.000Z',
    },
    {
      id: 'old-3-other-machine-same-date',
      reportDate: '2026-11-24',
      shift: 'Shift 2',
      category: 'CASE PERBAIKAN PART',
      machine: 'AST 19-12L',
      information: 'Mesin lama yang dihapus dari rekap',
      followUp: '-',
      palletLocation: '',
      isCompleted: true,
      isRepairStart: true,
      activityStage: 'REPAIR',
      createdBy: 'u1',
      createdByName: 'Admin',
      updatedBy: 'u1',
      updatedByName: 'Admin',
      createdAt: '2026-11-24T03:00:00.000Z',
      updatedAt: '2026-11-24T03:00:00.000Z',
    },
  ];

  const miniText = `MILITARY & STABILITY
Selasa, 24 November 2026

OVERHAUL
1. AST4S 50 16L
*Shift 1*: Mesin off
*Shift 2*: Mesin off
*Shift 3*: Mesin off`;

  const parsed = parseDailyBulkReport(miniText, existingReports, '2026-11-24');
  const inputs = parsed.items.map((i) => i.input);

  // 1. Mode replace_slots: 1 doc slot Shift 1 AST 50-16L diupdate (old-1), 1 doc sisa slot sama dihapus (old-2),
  // Shift 2 & 3 dibuat baru, dan mesin lain (old-3) TIDAK tersentuh.
  const slotPlan = planBulkBatchOperations({
    inputs,
    existingReports,
    conflictMode: 'replace_slots',
    targetDate: '2026-11-24',
  });
  assert.equal(slotPlan.updates.length, 1);
  assert.equal(slotPlan.updates[0].reportId, 'old-1');
  assert.equal(slotPlan.creates.length, 2);
  assert.equal(slotPlan.deletes.length, 1);
  assert.equal(slotPlan.deletes[0].id, 'old-2-extra-same-slot');

  const slotReadiness = evaluateBulkReleaseReadiness({
    items: parsed.items,
    coverages: parsed.machineCoverages,
    existingReports,
    conflictMode: 'replace_slots',
  });
  assert.equal(slotReadiness.ready, true);

  // 2. Mode replace_date: seluruh laporan lain pada tanggal 2026-11-24 ikut diganti (old-2 dan old-3 terhapus)
  const datePlan = planBulkBatchOperations({
    inputs,
    existingReports,
    conflictMode: 'replace_date',
    targetDate: '2026-11-24',
  });
  assert.equal(datePlan.updates.length, 1);
  assert.equal(datePlan.creates.length, 2);
  assert.deepEqual(
    datePlan.deletes.map((d) => d.id),
    ['old-2-extra-same-slot', 'old-3-other-machine-same-date']
  );

  // 3. Mode append: tidak ada update/delete, dan DUPLICATE_SLOT wajib konfirmasi
  const appendPlan = planBulkBatchOperations({
    inputs,
    existingReports,
    conflictMode: 'append',
    targetDate: '2026-11-24',
  });
  assert.equal(appendPlan.updates.length, 0);
  assert.equal(appendPlan.creates.length, 3);
  assert.equal(appendPlan.deletes.length, 0);

  const appendReadiness = evaluateBulkReleaseReadiness({
    items: parsed.items,
    coverages: parsed.machineCoverages,
    existingReports,
    conflictMode: 'append',
  });
  assert.equal(appendReadiness.ready, false);
  assert.equal(appendReadiness.unresolvedItemCount, 1);
});

test('tindak lanjut dan keterangan tidak pernah sama — salah satunya dikosongkan otomatis', () => {
  const same = dedupeInfoAndFollowUp('Mesin off', 'Mesin off');
  assert.equal(same.information, 'Mesin off');
  assert.equal(same.followUp, '');

  const samePunct = dedupeInfoAndFollowUp('Selesai / Closed.', 'selesai / closed');
  assert.equal(samePunct.followUp, '');

  const missingOff = buildMissingShiftBulkItem({
    localId: 'm1',
    reportDate: '2026-11-24',
    category: 'OVERHAUL',
    machine: 'AST 50-16L',
    shift: 'Shift 1',
    presetType: 'OFF',
  });
  assert.equal(missingOff.input.information, 'Mesin off');
  assert.equal(missingOff.input.followUp, '');

  const parsed = parseDailyBulkReport(
    `MILITARY & STABILITY
Selasa, 24 November 2026

OVERHAUL
1. AST4S 50 16L
*Shift 1*: Mesin off
*Shift 2*: Lanjut bongkar
*Shift 3*: perbaikan press 10T ok lanjut bongkar military`,
    [],
    '2026-11-24'
  );

  assert.equal(parsed.items.length, 3);
  // Shift 1: Mesin off -> followUp kosong
  assert.equal(parsed.items[0].input.information, 'Mesin off');
  assert.equal(parsed.items[0].input.followUp, '');
  // Shift 2: hanya "Lanjut bongkar" -> tidak duplikat di kedua kolom
  assert.equal(parsed.items[1].input.information, 'Lanjut bongkar');
  assert.equal(parsed.items[1].input.followUp, '');
  // Shift 3: dipisah bersih antara hasil perbaikan & tindak lanjut
  assert.equal(parsed.items[2].input.information, 'Perbaikan press 10T ok');
  assert.equal(parsed.items[2].input.followUp, 'Lanjut bongkar military');

  // sanitizeBulkInputsBeforeSubmit juga melindungi input edit manual yang disamakan
  const sanitized = sanitizeBulkInputsBeforeSubmit([
    {
      ...parsed.items[0].input,
      information: 'Ganti nozel PH L4',
      followUp: 'Ganti nozel PH L4',
    },
  ]);
  assert.equal(sanitized[0].information, 'Ganti nozel PH L4');
  assert.equal(sanitized[0].followUp, '');

  for (const item of parsed.items) {
    assert.equal(
      areInfoAndFollowUpEquivalent(item.input.information, item.input.followUp),
      false
    );
  }
});

test('kosakata pabrik tambahan (shif, S1-S3, stabilitas, commisioning, nozel, bx, rembes, lulus, tunggu part, jam WIB) terbaca akurat', () => {
  const vocabReport = `MILITARY & STABILITY
24 Nov 2026

STABILITAS TINGGI
1. Mesin AST 4S 23 12L
S1: belum ada perbaikan, tunggu part
S2: sampling military siap di rak A2
S3: hasil mil #2 aman lulus uji, next uji stab 8 jam pkl 21 WIB

COMMISIONING / TRIAL / C/O
1. APK-19
Shif 1: ganti nosel & niple line 4 PH, rencana uji mil
Shft 2: hasil mil gagal rembes 3 bx L3 nozel 6 PH & EC L5
Shift III: uji stab 8j lulus siap produksi`;

  const parsed = parseDailyBulkReport(vocabReport, [], '2026-11-24');
  assert.equal(parsed.detectedDate, '2026-11-24');
  assert.equal(parsed.unrecognizedLines.length, 0);

  const ast23 = parsed.items.filter((i) => i.input.machine === 'AST 23-12L');
  assert.equal(ast23.length, 4);
  assert.equal(ast23[0].input.shift, 'Shift 1');
  assert.equal(ast23[0].input.activityStage, 'OH');

  assert.equal(ast23[1].input.shift, 'Shift 2');
  assert.equal(ast23[1].input.activityStage, 'MILITARY');
  assert.equal(ast23[1].input.militaryStatus, 'PENDING');
  assert.equal(ast23[1].input.palletLocation, 'A2');

  assert.equal(ast23[2].input.shift, 'Shift 3');
  assert.equal(ast23[2].input.activityStage, 'MILITARY');
  assert.equal(ast23[2].input.militaryRound, 2);
  assert.equal(ast23[2].input.militaryStatus, 'OK');
  assert.equal(ast23[2].input.followUp, 'Lanjut uji Stability');

  assert.equal(ast23[3].input.shift, 'Shift 3');
  assert.equal(ast23[3].input.activityStage, 'STABILITY');
  assert.equal(ast23[3].input.stabilityStatus, 'PENDING');
  assert.match(ast23[3].input.information, /21:00/);

  const apk19 = parsed.items.filter((i) => i.input.machine === 'APK 19');
  assert.equal(apk19.length, 3);
  assert.equal(apk19[0].input.category, 'COMMISSIONING / TRIAL / CHANGE OVER');
  assert.equal(apk19[0].input.activityStage, 'REPAIR');
  assert.equal(apk19[0].input.followUp, 'Rencana uji mil');

  assert.equal(apk19[1].input.activityStage, 'MILITARY');
  assert.equal(apk19[1].input.militaryStatus, 'LEAK');
  assert.equal(apk19[1].input.militaryLeakBoxes, 3);
  assert.equal(apk19[1].input.leakLine, 'PH L3N6');

  assert.equal(apk19[2].input.activityStage, 'STABILITY');
  assert.equal(apk19[2].input.stabilityStatus, 'OK');
  assert.equal(apk19[2].input.isCompleted, true);
});

test('extractLeakLines mendukung berbagai penulisan sisi & nozel', () => {
  assert.equal(extractLeakLines('bocor L3 nozel 6 P.H'), 'PH L3N6');
  assert.equal(extractLeakLines('bocor PH L4 & EC L6'), 'PH L4 & EC L6');
  assert.equal(extractLeakLines('bocor semua line PV'), 'PV Semua Line');
});

test('form perbaikan yang meragukan atau terlalu singkat ditandai untuk kolom Perlu Konfirmasi', () => {
  const report = `MILITARY & STABILITY
Selasa, 24 November 2026

OVERHAUL
1. AST4S 50 16L
*Shift 1*: selesai
*Shift 2*: bocor line 4
*Shift 3*: cek`;

  const parsed = parseDailyBulkReport(report, [], '2026-11-24');
  assert.equal(parsed.items.length, 3);

  for (const item of parsed.items) {
    const unresolved = getItemUnresolvedAmbiguities(item);
    assert.ok(
      unresolved.some((u) => u.code === 'STAGE_UNCERTAIN'),
      `Baris "${item.sourceSnippet}" harus masuk kolom Perlu Konfirmasi`
    );
  }

  const readiness = evaluateBulkReleaseReadiness({
    items: parsed.items,
    coverages: parsed.machineCoverages,
  });
  assert.equal(readiness.ready, false);
  assert.equal(readiness.unresolvedItemCount, 3);
});

test('Audit input 03-04 Des 2026 (54-16l, millitary, press + millitary, stability 4&8 jam) terparsir dan terhitung akurat 4 Shift / Mil 2 / Stab 2', async () => {
  const { computeCaseDurations } = await import('./handoverLogic');

  assert.equal(parseIndonesianDateFromText('tanggal 03122026'), '2026-12-03');
  assert.equal(parseIndonesianDateFromText('tanggal 04122026'), '2026-12-04');
  assert.equal(normalizeMachineName('54-16l')?.machine, 'AST 54-16L');
  assert.equal(normalizeMachineName('54-16l')?.matchedStandard, true);

  const day1Text = `tanggal 03122026

Shift 1 : 54-16l
press 10T OK, ambil millitary 
Shift 2 : 54-16l
millitary OK, Stability 4 jam Gagal.
Shift 3 : 54-16l
press 10T ok, millitary OK.`;

  const day1Parsed = parseDailyBulkReport(day1Text, [], '2026-12-03');
  assert.equal(day1Parsed.detectedDate, '2026-12-03');
  assert.equal(day1Parsed.unrecognizedLines.length, 0);
  assert.equal(day1Parsed.items.length, 6);

  assert.equal(day1Parsed.items[0].input.shift, 'Shift 1');
  assert.equal(day1Parsed.items[0].input.machine, 'AST 54-16L');
  assert.equal(day1Parsed.items[0].input.activityStage, 'REPAIR');
  assert.equal(day1Parsed.items[0].input.isRepairStart, true);

  assert.equal(day1Parsed.items[1].input.shift, 'Shift 1');
  assert.equal(day1Parsed.items[1].input.activityStage, 'MILITARY');
  assert.equal(day1Parsed.items[1].input.militaryRound, 1);
  assert.equal(day1Parsed.items[1].input.militaryStatus, 'PENDING');

  assert.equal(day1Parsed.items[2].input.shift, 'Shift 2');
  assert.equal(day1Parsed.items[2].input.activityStage, 'MILITARY');
  assert.equal(day1Parsed.items[2].input.militaryRound, 1);
  assert.equal(day1Parsed.items[2].input.militaryStatus, 'OK');

  assert.equal(day1Parsed.items[3].input.shift, 'Shift 2');
  assert.equal(day1Parsed.items[3].input.activityStage, 'STABILITY');
  assert.equal(day1Parsed.items[3].input.stabilityPhase, '4_HOURS');
  assert.equal(day1Parsed.items[3].input.stabilityStatus, 'LEAK');

  assert.equal(day1Parsed.items[4].input.shift, 'Shift 3');
  assert.equal(day1Parsed.items[4].input.activityStage, 'REPAIR');

  assert.equal(day1Parsed.items[5].input.shift, 'Shift 3');
  assert.equal(day1Parsed.items[5].input.activityStage, 'MILITARY');
  assert.equal(day1Parsed.items[5].input.militaryRound, 2);
  assert.equal(day1Parsed.items[5].input.militaryStatus, 'OK');

  const day1Reports: HandoverReport[] = day1Parsed.items.map((item, idx) => ({
    ...item.input,
    isCompleted: Boolean(item.input.isCompleted),
    id: `bulk-d1-${idx}`,
    createdBy: 'u1',
    createdByName: 'Admin',
    updatedBy: 'u1',
    updatedByName: 'Admin',
    createdAt: '2026-12-03T12:00:00.000Z',
    updatedAt: '2026-12-03T12:00:00.000Z',
  }));

  const day2Text = `tanggal 04122026
Shift 1 : 54-16l
stability 4&8 jam OK.`;

  const day2Parsed = parseDailyBulkReport(day2Text, day1Reports, '2026-12-04');
  assert.equal(day2Parsed.detectedDate, '2026-12-04');
  assert.equal(day2Parsed.unrecognizedLines.length, 0);
  assert.equal(day2Parsed.items.length, 1);
  assert.equal(day2Parsed.items[0].input.activityStage, 'STABILITY');
  assert.equal(day2Parsed.items[0].input.stabilityPhase, '4_AND_8_HOURS');
  assert.equal(day2Parsed.items[0].input.stabilityStatus, 'OK');
  assert.equal(day2Parsed.items[0].input.isCompleted, true);
  assert.equal(day2Parsed.items[0].input.isRepairStart, false);

  const day2Reports: HandoverReport[] = day2Parsed.items.map((item, idx) => ({
    ...item.input,
    isCompleted: Boolean(item.input.isCompleted),
    id: `bulk-d2-${idx}`,
    createdBy: 'u1',
    createdByName: 'Admin',
    updatedBy: 'u1',
    updatedByName: 'Admin',
    createdAt: '2026-12-04T08:00:00.000Z',
    updatedAt: '2026-12-04T08:00:00.000Z',
  }));

  const durations = computeCaseDurations(
    [...day1Reports, ...day2Reports],
    new Date(2026, 11, 4, 10, 0)
  );
  assert.equal(durations.length, 1);
  assert.equal(durations[0].machineName, 'AST 54-16L');
  assert.equal(durations[0].isCompleted, true);
  assert.equal(durations[0].durationShifts, 4);
  assert.equal(durations[0].totalMilitary, 2);
  assert.equal(durations[0].totalStability, 2);
});

test('Jenis mesin APLS dan mesin APLS 45-8L terdaftar serta terparsir standar', async () => {
  const { APLS_MACHINES, MACHINE_OPTIONS } = await import('../../shared/types/handover');

  assert.equal(APLS_MACHINES.includes('APLS 45-8L'), true);
  assert.equal(MACHINE_OPTIONS.includes('APLS 45-8L'), true);

  const exact = normalizeMachineName('APLS 45-8L');
  assert.equal(exact?.machine, 'APLS 45-8L');
  assert.equal(exact?.matchedStandard, true);

  const spaced = normalizeMachineName('apls 45 8l');
  assert.equal(spaced?.machine, 'APLS 45-8L');
  assert.equal(spaced?.matchedStandard, true);

  const dashedWithNote = normalizeMachineName('1. APLS-45-8L (trial running)');
  assert.equal(dashedWithNote?.machine, 'APLS 45-8L');
  assert.equal(dashedWithNote?.matchedStandard, true);
  assert.equal(dashedWithNote?.contextNote, 'trial running');

  const bulkText = `OVERHAUL
1. APLS 45 8L
Shift 1 : setting heater OK`;
  const parsed = parseDailyBulkReport(bulkText, [], '2026-12-10');
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].input.machine, 'APLS 45-8L');
  assert.equal(parsed.items[0].machineKnown, true);
});
