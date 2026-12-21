import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMachineDocId,
  canManageMachines,
  DEFAULT_MACHINES,
  extractMachineNames,
  MACHINE_ID_PATTERN,
  mergeMachines,
  DELETE_HOLD_DURATION_MS,
  isDeleteHoldComplete,
  searchMachines,
  validateMachineInput,
} from './machineCatalog';
import { MACHINE_OPTIONS } from '../../shared/types/handover';

test('isDeleteHoldComplete memvalidasi penekanan tombol hapus tepat 2,5 detik (2500ms)', () => {
  assert.equal(DELETE_HOLD_DURATION_MS, 2500);
  assert.equal(isDeleteHoldComplete(0), false);
  assert.equal(isDeleteHoldComplete(1200), false);
  assert.equal(isDeleteHoldComplete(2499), false);
  assert.equal(isDeleteHoldComplete(2500), true);
  assert.equal(isDeleteHoldComplete(3000), true);
});

test('mergeMachines mengecualikan mesin yang ada di deletedKeys baik dari Firestore maupun default', () => {
  const deletedKeys = new Set(['M_K1', 'AST 75-16L', 'C1']);
  const merged = mergeMachines(
    [
      { id: 'M_AST_75-16L', name: 'AST 75-16L', source: 'firebase' },
      { id: 'M_NEW_1', name: 'MESIN BARU 1', source: 'firebase' },
    ],
    [
      { id: 'M_K1', name: 'K1', source: 'default' },
      { id: 'M_K2', name: 'K2', source: 'default' },
      { id: 'M_C1', name: 'C1', source: 'default' },
    ],
    deletedKeys
  );

  const names = extractMachineNames(merged);
  assert.equal(names.includes('MESIN BARU 1'), true);
  assert.equal(names.includes('K2'), true);
  assert.equal(names.includes('AST 75-16L'), false);
  assert.equal(names.includes('K1'), false);
  assert.equal(names.includes('C1'), false);
});

test('canManageMachines hanya mengizinkan Admin dan Supervisor yang disetujui', () => {
  assert.equal(canManageMachines(null), false);
  assert.equal(canManageMachines({ role: 'admin', approvalStatus: 'approved' }), true);
  assert.equal(canManageMachines({ role: 'supervisor', approvalStatus: 'approved' }), true);
  assert.equal(canManageMachines({ role: 'pengawas', approvalStatus: 'approved' }), false);
  assert.equal(canManageMachines({ role: 'supervisor', approvalStatus: 'pending' }), false);
  assert.equal(canManageMachines({ role: 'admin', approvalStatus: 'rejected' }), false);
});

test('DEFAULT_MACHINES memuat seluruh MACHINE_OPTIONS dengan ID valid Firestore', () => {
  assert.equal(DEFAULT_MACHINES.length, MACHINE_OPTIONS.length);
  for (const item of DEFAULT_MACHINES) {
    assert.equal(MACHINE_ID_PATTERN.test(item.id), true);
    assert.equal(item.source, 'default');
  }
});

test('buildMachineDocId membersihkan spasi dan simbol menjadi ID Firestore aman', () => {
  assert.equal(buildMachineDocId('AST 21-16L'), 'M_AST_21-16L');
  assert.equal(buildMachineDocId('  apls   45-8l  '), 'M_APLS_45-8L');
  assert.equal(buildMachineDocId('Line A/B (1)'), 'M_LINE_A_B_1');
  assert.equal(MACHINE_ID_PATTERN.test(buildMachineDocId('A'.repeat(200))), true);
});

test('validateMachineInput memvalidasi nama kosong, panjang, dan karakter terlarang', () => {
  assert.equal(validateMachineInput({ name: '   ' }).valid, false);
  assert.equal(validateMachineInput({ name: 'X'.repeat(65) }).valid, false);
  assert.equal(validateMachineInput({ name: '@invalid' }).valid, false);

  const ok = validateMachineInput({ name: '  AST   75-16L  ' });
  assert.equal(ok.valid, true);
  assert.equal(ok.name, 'AST 75-16L');
  assert.equal(ok.id, 'M_AST_75-16L');
});

test('mergeMachines menggabungkan mesin Firestore dan bawaan tanpa duplikat case-insensitive', () => {
  const merged = mergeMachines(
    [
      { id: 'M_AST_75-16L', name: 'AST 75-16L', source: 'firebase' },
      { id: 'M_K1', name: 'k1', source: 'firebase' },
    ],
    [
      { id: 'M_K1', name: 'K1', source: 'default' },
      { id: 'M_K2', name: 'K2', source: 'default' },
    ]
  );

  assert.equal(merged.length, 3);
  assert.equal(merged[0].name, 'AST 75-16L');
  assert.equal(merged[0].source, 'firebase');
  assert.equal(merged[1].source, 'firebase');
  assert.equal(merged[2].name, 'K2');
  assert.equal(merged[2].source, 'default');
  assert.deepEqual(extractMachineNames(merged), ['AST 75-16L', 'k1', 'K2']);
});

test('searchMachines memprioritaskan kecocokan tepat dan awalan', () => {
  const catalog = mergeMachines([
    { id: 'M_AST_99-16L', name: 'AST 99-16L', source: 'firebase' },
  ]);
  const res = searchMachines(catalog, 'ast 99');
  assert.equal(res[0]?.name, 'AST 99-16L');

  const apk = searchMachines(catalog, 'apk 12');
  assert.equal(apk[0]?.name, 'APK 12');

  const empty = searchMachines(catalog, 'tidak-ada-mesin-xyz');
  assert.equal(empty.length, 0);
});
