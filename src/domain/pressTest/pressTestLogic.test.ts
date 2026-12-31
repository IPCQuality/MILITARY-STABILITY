import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areAllowedAppsEqual,
  buildPressTestDocId,
  buildPressTestFirestorePayload,
  canAccessBackup,
  canAccessMilitaryStability,
  canAccessPressTest,
  canEditOrDeletePressTest,
  canUseAppSelector,
  computePressTestSummary,
  estimateDataUrlBytes,
  filterPressTests,
  filterPressTestsForOperationalDay,
  formatPressTestLeaksSummary,
  formatRoleDisplayLabel,
  getConfiguredAllowedApps,
  getConfiguredDirectApp,
  getDefaultActiveApp,
  getRoleDefaultAllowedApps,
  isRoleEligibleForBackup,
  isValidPressTestPhotoDataUrl,
  normalizeAllowedApps,
  normalizeDirectApp,
  resolveRestoredActiveApp,
  sanitizeAllowedAppsForRole,
  validatePressTestInput,
} from './pressTestLogic';
import {
  buildPressTestExportDataset,
  PRESS_TEST_EXPORT_HEADERS,
} from './pressTestExcelExport';
import type { PressTestRecord } from '../../shared/types/pressTest';

test('routing peran: semua akun masuk pemilihan aplikasi saat login dan hanya merestore app jika sebelumnya dibuka', () => {
  assert.equal(getDefaultActiveApp({ role: 'tamu', approvalStatus: 'approved' }), 'selector');
  assert.equal(getDefaultActiveApp({ role: 'operator', approvalStatus: 'approved' }), 'selector');
  assert.equal(getDefaultActiveApp({ role: 'pengawas', approvalStatus: 'approved' }), 'selector');
  assert.equal(getDefaultActiveApp({ role: 'supervisor', approvalStatus: 'approved' }), 'selector');
  assert.equal(getDefaultActiveApp({ role: 'admin', approvalStatus: 'approved' }), 'selector');

  assert.equal(canUseAppSelector({ role: 'tamu', approvalStatus: 'approved' }), true);
  assert.equal(canUseAppSelector({ role: 'operator', approvalStatus: 'approved' }), true);
  assert.equal(canUseAppSelector({ role: 'pengawas', approvalStatus: 'approved' }), true);
  assert.equal(canUseAppSelector({ role: 'tamu', approvalStatus: 'pending' }), false);

  assert.equal(canAccessMilitaryStability({ role: 'tamu', approvalStatus: 'approved' }), true);
  assert.equal(canAccessMilitaryStability({ role: 'tamu', approvalStatus: 'pending' }), false);
  assert.equal(canAccessMilitaryStability({ role: 'operator', approvalStatus: 'approved' }), false);
  assert.equal(canAccessMilitaryStability({ role: 'pengawas', approvalStatus: 'approved' }), true);
  assert.equal(canAccessMilitaryStability({ role: 'supervisor', approvalStatus: 'approved' }), true);
  assert.equal(canAccessMilitaryStability({ role: 'admin', approvalStatus: 'approved' }), true);
  assert.equal(canAccessMilitaryStability({ role: 'admin', approvalStatus: 'pending' }), false);

  assert.equal(canAccessPressTest({ role: 'tamu', approvalStatus: 'approved' }), false);
  assert.equal(canAccessPressTest({ role: 'operator', approvalStatus: 'approved' }), true);
  assert.equal(canAccessPressTest({ role: 'pengawas', approvalStatus: 'approved' }), true);
  assert.equal(canAccessPressTest({ role: 'supervisor', approvalStatus: 'approved' }), true);
  assert.equal(canAccessPressTest({ role: 'admin', approvalStatus: 'approved' }), true);
  assert.equal(canAccessPressTest({ role: 'operator', approvalStatus: 'pending' }), false);
  assert.equal(formatRoleDisplayLabel('tamu'), 'Tamu');

  // Restore last opened app on reload/refresh hanya jika app diizinkan, selainnya tetap di selector
  assert.equal(resolveRestoredActiveApp({ role: 'tamu', approvalStatus: 'approved' }, 'press-test'), 'selector');
  assert.equal(resolveRestoredActiveApp({ role: 'tamu', approvalStatus: 'approved' }, 'selector'), 'selector');
  assert.equal(resolveRestoredActiveApp({ role: 'tamu', approvalStatus: 'approved' }, 'ms'), 'ms');
  assert.equal(resolveRestoredActiveApp({ role: 'operator', approvalStatus: 'approved' }, 'ms'), 'selector');
  assert.equal(resolveRestoredActiveApp({ role: 'operator', approvalStatus: 'approved' }, 'selector'), 'selector');
  assert.equal(resolveRestoredActiveApp({ role: 'operator', approvalStatus: 'approved' }, 'press-test'), 'press-test');
  assert.equal(resolveRestoredActiveApp({ role: 'admin', approvalStatus: 'approved' }, 'press-test'), 'press-test');
  assert.equal(resolveRestoredActiveApp({ role: 'supervisor', approvalStatus: 'approved' }, 'ms'), 'ms');
  assert.equal(resolveRestoredActiveApp({ role: 'pengawas', approvalStatus: 'approved' }, 'selector'), 'selector');
  assert.equal(resolveRestoredActiveApp({ role: 'pengawas', approvalStatus: 'approved' }, 'invalid'), 'selector');
  assert.equal(resolveRestoredActiveApp({ role: 'pengawas', approvalStatus: 'approved' }, null), 'selector');
});

test('pengaturan akses aplikasi per akun (allowedApps) menimpa default peran untuk ms, press-test, dan backup', () => {
  assert.deepEqual(getRoleDefaultAllowedApps('tamu'), ['ms']);
  assert.deepEqual(getRoleDefaultAllowedApps('operator'), ['press-test']);
  assert.deepEqual(getRoleDefaultAllowedApps('pengawas'), ['ms', 'press-test', 'backup']);

  assert.equal(normalizeAllowedApps(undefined), undefined);
  assert.deepEqual(normalizeAllowedApps(['backup', 'press-test', 'ms', 'unknown', 'ms']), ['ms', 'press-test', 'backup']);
  assert.deepEqual(normalizeAllowedApps([]), []);
  assert.equal(areAllowedAppsEqual(['press-test', 'ms', 'backup'], ['ms', 'backup', 'press-test']), true);
  assert.equal(areAllowedAppsEqual(['ms'], ['press-test']), false);

  const msOnlyPengawas = {
    role: 'pengawas' as const,
    approvalStatus: 'approved' as const,
    allowedApps: ['ms' as const],
  };
  assert.equal(canAccessMilitaryStability(msOnlyPengawas), true);
  assert.equal(canAccessPressTest(msOnlyPengawas), false);
  assert.equal(canUseAppSelector(msOnlyPengawas), true);
  assert.equal(getDefaultActiveApp(msOnlyPengawas), 'selector');
  assert.equal(resolveRestoredActiveApp(msOnlyPengawas, 'press-test'), 'selector');
  assert.equal(resolveRestoredActiveApp(msOnlyPengawas, 'selector'), 'selector');
  assert.equal(resolveRestoredActiveApp(msOnlyPengawas, 'ms'), 'ms');

  // Backup hanya boleh untuk Admin, Supervisor, dan Pengawas (Operator & Tamu selalu ditolak)
  assert.equal(isRoleEligibleForBackup('admin'), true);
  assert.equal(isRoleEligibleForBackup('supervisor'), true);
  assert.equal(isRoleEligibleForBackup('pengawas'), true);
  assert.equal(isRoleEligibleForBackup('operator'), false);
  assert.equal(isRoleEligibleForBackup('tamu'), false);
  assert.deepEqual(
    sanitizeAllowedAppsForRole('operator', ['ms', 'press-test', 'backup']),
    ['ms', 'press-test']
  );

  const backupAttemptOperator = {
    role: 'operator' as const,
    approvalStatus: 'approved' as const,
    allowedApps: ['backup' as const],
  };
  assert.equal(canAccessMilitaryStability(backupAttemptOperator), false);
  assert.equal(canAccessPressTest(backupAttemptOperator), false);
  assert.equal(canAccessBackup(backupAttemptOperator), false);
  assert.equal(canUseAppSelector(backupAttemptOperator), true);

  const backupAttemptTamu = {
    role: 'tamu' as const,
    approvalStatus: 'approved' as const,
    allowedApps: ['ms' as const, 'backup' as const],
  };
  assert.equal(canAccessMilitaryStability(backupAttemptTamu), true);
  assert.equal(canAccessBackup(backupAttemptTamu), false);

  const dualOperator = {
    role: 'operator' as const,
    approvalStatus: 'approved' as const,
    allowedApps: ['ms' as const, 'press-test' as const, 'backup' as const],
  };
  assert.equal(canAccessMilitaryStability(dualOperator), true);
  assert.equal(canAccessPressTest(dualOperator), true);
  assert.equal(canAccessBackup(dualOperator), false);
  assert.deepEqual(getConfiguredAllowedApps(dualOperator), ['ms', 'press-test']);
  assert.equal(canUseAppSelector(dualOperator), true);
  assert.equal(getDefaultActiveApp(dualOperator), 'selector');
  assert.equal(resolveRestoredActiveApp(dualOperator, 'ms'), 'ms');

  const eligibleSupervisor = {
    role: 'supervisor' as const,
    approvalStatus: 'approved' as const,
  };
  assert.equal(canAccessBackup(eligibleSupervisor), true);

  const lockedPengawas = {
    role: 'pengawas' as const,
    approvalStatus: 'approved' as const,
    allowedApps: [] as ('ms' | 'press-test' | 'backup')[],
  };
  assert.equal(canAccessMilitaryStability(lockedPengawas), false);
  assert.equal(canAccessPressTest(lockedPengawas), false);
  assert.equal(canAccessBackup(lockedPengawas), false);
  assert.equal(canUseAppSelector(lockedPengawas), true);
  assert.equal(resolveRestoredActiveApp(lockedPengawas, 'ms'), 'selector');
  assert.equal(resolveRestoredActiveApp(lockedPengawas, 'press-test'), 'selector');

  // Admin selalu mendapat semua menu meski field allowedApps kosong
  assert.deepEqual(
    getConfiguredAllowedApps({ role: 'admin', allowedApps: [] }),
    ['ms', 'press-test', 'backup']
  );
});

test('pengaturan Lewati HOME (directApp) mengunci akun ke 1 aplikasi tujuan dan menyembunyikan tombol HOME', () => {
  assert.equal(normalizeDirectApp('ms'), 'ms');
  assert.equal(normalizeDirectApp('press-test'), 'press-test');
  assert.equal(normalizeDirectApp('backup'), undefined);
  assert.equal(normalizeDirectApp(null), undefined);

  const directMsUser = {
    role: 'pengawas' as const,
    approvalStatus: 'approved' as const,
    allowedApps: ['ms' as const, 'press-test' as const, 'backup' as const],
    directApp: 'ms' as const,
  };
  assert.equal(getConfiguredDirectApp(directMsUser), 'ms');
  assert.deepEqual(getConfiguredAllowedApps(directMsUser), ['ms']);
  assert.equal(canAccessMilitaryStability(directMsUser), true);
  assert.equal(canAccessPressTest(directMsUser), false);
  assert.equal(canAccessBackup(directMsUser), false);
  assert.equal(canUseAppSelector(directMsUser), false);
  assert.equal(getDefaultActiveApp(directMsUser), 'ms');
  assert.equal(resolveRestoredActiveApp(directMsUser, null), 'ms');
  assert.equal(resolveRestoredActiveApp(directMsUser, 'selector'), 'ms');
  assert.equal(resolveRestoredActiveApp(directMsUser, 'press-test'), 'ms');

  const directPtAdmin = {
    role: 'admin' as const,
    approvalStatus: 'approved' as const,
    directApp: 'press-test' as const,
  };
  assert.equal(getConfiguredDirectApp(directPtAdmin), undefined);
  assert.deepEqual(getConfiguredAllowedApps(directPtAdmin), ['ms', 'press-test', 'backup']);
  assert.equal(canAccessMilitaryStability(directPtAdmin), true);
  assert.equal(canAccessPressTest(directPtAdmin), true);
  assert.equal(canAccessBackup(directPtAdmin), true);
  assert.equal(canUseAppSelector(directPtAdmin), true);
  assert.equal(getDefaultActiveApp(directPtAdmin), 'selector');
  assert.equal(resolveRestoredActiveApp(directPtAdmin, null), 'selector');
  assert.equal(resolveRestoredActiveApp(directPtAdmin, 'selector'), 'selector');
  assert.equal(resolveRestoredActiveApp(directPtAdmin, 'ms'), 'ms');

  // Bila akses app target dicabut, Lewati HOME diabaikan dan kembali ke HOME (selector)
  const revokedTarget = {
    role: 'pengawas' as const,
    approvalStatus: 'approved' as const,
    allowedApps: ['ms' as const],
    directApp: 'press-test' as const,
  };
  assert.equal(getConfiguredDirectApp(revokedTarget), undefined);
  assert.equal(canUseAppSelector(revokedTarget), true);
  assert.equal(getDefaultActiveApp(revokedTarget), 'selector');
  assert.equal(resolveRestoredActiveApp(revokedTarget, 'press-test'), 'selector');
});

test('validatePressTestInput memvalidasi mode OK (Nihil), Ada Bocor, manual turunan, dan batas foto', () => {
  const okRes = validatePressTestInput({
    reportDate: '2026-12-28',
    shift: 'Shift 2',
    machine: 'AST 21-16L',
    variant: 'Soklin Liq 700Gr',
    category: 'OH',
    turunanCount: 5,
    hasLeak: false,
    leaks: [],
    notes: '',
  });
  assert.equal(okRes.valid, true);
  assert.equal(okRes.sanitizedLeaks.length, 0);

  const missingLeak = validatePressTestInput({
    reportDate: '2026-12-28',
    shift: 'Shift 2',
    machine: 'AST 21-16L',
    variant: 'Soklin Liq 700Gr',
    category: 'Bocor Bocor',
    turunanCount: 10,
    hasLeak: true,
    leaks: [],
    notes: '',
  });
  assert.equal(missingLeak.valid, false);
  assert.ok(missingLeak.errors.leaks);

  const invalidLeakFields = validatePressTestInput({
    reportDate: '2026-12-28',
    shift: 'Shift 2',
    machine: 'AST 21-16L',
    variant: 'Soklin Liq 700Gr',
    category: 'Trial / Khusus',
    turunanCount: 7,
    hasLeak: true,
    leaks: [{ leakType: '  ', lineNozzle: '' }],
    notes: '',
  });
  assert.equal(invalidLeakFields.valid, false);
  assert.ok(invalidLeakFields.errors.leak_0_type);
  assert.ok(invalidLeakFields.errors.leak_0_line);

  const sampleJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  assert.equal(isValidPressTestPhotoDataUrl(sampleJpeg), true);
  assert.equal(isValidPressTestPhotoDataUrl('javascript:alert(1)'), false);
  assert.ok(estimateDataUrlBytes(sampleJpeg) > 0);

  const validWithLeak = validatePressTestInput({
    reportDate: '2026-12-28',
    shift: 'Shift 2',
    machine: 'AST 21-16L',
    variant: 'Soklin Liq 700Gr',
    category: 'OH',
    turunanCount: 12,
    hasLeak: true,
    leaks: [{ leakType: 'PH', lineNozzle: 'L1, L3N6', photoDataUrl: sampleJpeg }],
    notes: 'Perlu cek ulang nozzle',
  });
  assert.equal(validWithLeak.valid, true);
  assert.equal(validWithLeak.sanitizedLeaks.length, 1);

  const payload = buildPressTestFirestorePayload({
    id: buildPressTestDocId('AST 21-16L', '2026-12-28', new Date('2026-12-28T14:52:00')),
    input: {
      reportDate: '2026-12-28',
      shift: 'Shift 2',
      machine: 'AST 21-16L',
      variant: 'Soklin Liq 700Gr',
      category: 'OH',
      turunanCount: 12,
      hasLeak: false,
      leaks: [{ leakType: 'PH', lineNozzle: 'L1' }],
      notes: 'Catatan',
    },
    user: { id: 'op-1', fullName: 'Operator A' },
    timestampSentinel: '__TS__',
  });
  assert.equal(payload.workspaceId, 'military-stability');
  assert.equal((payload.leaks as unknown[]).length, 0);
  assert.match(String(payload.id), /^[a-zA-Z0-9_-]{1,128}$/);
});

test('Press-Test summary, filter, otorisasi, dan ekspor Excel dengan sanitasi rumus', () => {
  const sample: PressTestRecord[] = [
    {
      id: 'pt-1',
      workspaceId: 'military-stability',
      reportDate: '2026-12-28',
      shift: 'Shift 1',
      machine: 'AST 21-16L',
      variant: 'Soklin Liq',
      category: 'OH',
      turunanCount: 5,
      hasLeak: false,
      leaks: [],
      notes: 'Aman',
      createdBy: 'op-1',
      createdByName: 'Operator Satu',
      updatedBy: 'op-1',
      updatedByName: 'Operator Satu',
      createdAt: '2026-12-28T07:00:00.000Z',
      updatedAt: '2026-12-28T07:00:00.000Z',
    },
    {
      id: 'pt-2',
      workspaceId: 'military-stability',
      reportDate: '2026-12-28',
      shift: 'Shift 2',
      machine: 'AST 52-16L',
      variant: '=HYPERLINK("https://evil.example","klik")',
      category: 'Bocor Bocor',
      turunanCount: 10,
      hasLeak: true,
      leaks: [{ leakType: 'PH', lineNozzle: 'L1N2' }],
      notes: '+SUM(A1:A2)',
      createdBy: 'op-2',
      createdByName: 'Operator Dua',
      updatedBy: 'op-2',
      updatedByName: 'Operator Dua',
      createdAt: '2026-12-28T15:00:00.000Z',
      updatedAt: '2026-12-28T15:00:00.000Z',
    },
  ];

  const stats = computePressTestSummary(sample);
  assert.deepEqual(stats, {
    totalTests: 2,
    okCount: 1,
    leakCount: 1,
    totalTurunan: 15,
    okRatePercent: 50,
  });

  assert.equal(filterPressTests(sample, { status: 'LEAK' }).length, 1);
  assert.equal(filterPressTests(sample, { machine: 'AST 21-16L' }).length, 1);
  assert.equal(formatPressTestLeaksSummary(sample[1]), 'PH · L1N2');

  assert.equal(
    canEditOrDeletePressTest(sample[0], {
      id: 'op-1',
      role: 'operator',
      approvalStatus: 'approved',
      canEditAll: false,
    }),
    true
  );
  assert.equal(
    canEditOrDeletePressTest(sample[1], {
      id: 'op-1',
      role: 'operator',
      approvalStatus: 'approved',
      canEditAll: false,
    }),
    false
  );
  assert.equal(
    canEditOrDeletePressTest(sample[1], {
      id: 'sup-1',
      role: 'supervisor',
      approvalStatus: 'approved',
      canEditAll: true,
    }),
    true
  );

  const ds = buildPressTestExportDataset(sample);
  assert.equal(ds.headers.length, PRESS_TEST_EXPORT_HEADERS.length);
  assert.equal(ds.dataRows[1][4], "'=HYPERLINK(\"https://evil.example\",\"klik\")");
  assert.equal(ds.dataRows[1][10], "'+SUM(A1:A2)");
  assert.equal(ds.dataRows[1][8], 'PH · L1N2');
});

test('filterPressTestsForOperationalDay hanya menampilkan hasil Press-Test hari operasional itu', () => {
  const mk = (id: string, reportDate: string): PressTestRecord => ({
    id,
    workspaceId: 'military-stability',
    reportDate,
    shift: 'Shift 1',
    machine: 'AST 21-16L',
    variant: 'Soklin Liq',
    category: 'OH',
    turunanCount: 5,
    hasLeak: false,
    leaks: [],
    notes: '',
    createdBy: 'op-1',
    createdByName: 'Operator Satu',
    updatedBy: 'op-1',
    updatedByName: 'Operator Satu',
    createdAt: `${reportDate}T07:00:00.000Z`,
    updatedAt: `${reportDate}T07:00:00.000Z`,
  });

  const mixed = [
    mk('yesterday', '2026-12-27'),
    mk('today-1', '2026-12-28'),
    mk('today-2', '2026-12-28'),
  ];

  const todayOnly = filterPressTestsForOperationalDay(mixed, '2026-12-28');
  assert.deepEqual(
    todayOnly.map((r) => r.id),
    ['today-1', 'today-2']
  );

  // Besoknya saat tanggal berubah, hasil kemarin & hari ini otomatis tidak muncul di Beranda
  assert.deepEqual(filterPressTestsForOperationalDay(mixed, '2026-12-29'), []);
});
