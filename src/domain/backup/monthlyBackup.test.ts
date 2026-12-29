import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import XLSX from 'xlsx-js-style';
import {
  buildMonthlyBackupFilenames,
  buildStructuredLeakPhotoFilename,
  decodeBase64DataUrl,
  evaluateBackupMenuUnlock,
  extractLeakPhotosFromPressTests,
  getEndOfMonthBackupReminder,
  getMonthDateRange,
  getRecentMonthOptions,
  isBackupDueWindowActive,
  isBackupMonthUnlockedForUser,
  shiftYearMonth,
} from './monthlyBackup';
import { computeCrc32, createZipArchive } from './zipArchive';
import {
  buildPressTestWorkbook,
  serializePressTestWorkbook,
} from '../pressTest/pressTestExcelExport';
import type { PressTestRecord } from '../../shared/types/pressTest';

test('getMonthDateRange & shiftYearMonth menghitung rentang tanggal termasuk tahun kabisat', () => {
  const dec = getMonthDateRange('2026-12');
  assert.equal(dec.startDate, '2026-12-01');
  assert.equal(dec.endDate, '2026-12-31');
  assert.equal(dec.daysInMonth, 31);
  assert.equal(dec.label, 'Desember 2026');

  const febLeap = getMonthDateRange('2024-02');
  assert.equal(febLeap.endDate, '2024-02-29');

  const febNonLeap = getMonthDateRange('2026-02');
  assert.equal(febNonLeap.endDate, '2026-02-28');

  assert.equal(shiftYearMonth('2026-01', -1), '2025-12');
  assert.equal(shiftYearMonth('2026-12', 1), '2027-01');

  const opts = getRecentMonthOptions(new Date('2026-12-28T05:00:00.000Z'), 4);
  assert.equal(opts.length, 4);
  assert.equal(opts[0].yearMonth, '2026-12');
  assert.equal(opts[0].isCurrentMonth, true);
  assert.equal(opts[3].yearMonth, '2026-09');
  assert.equal(opts[3].isCurrentMonth, false);
});

test('getEndOfMonthBackupReminder memicu pengingat akhir bulan & awal bulan berikutnya secara akurat', () => {
  // Tanggal 30 Desember WIB -> 2 hari terakhir Desember -> ingatkan 2026-12
  const endMonthDue = getEndOfMonthBackupReminder({
    now: new Date('2026-12-30T03:00:00.000Z'), // 10:00 WIB
    backedUpMonths: new Set<string>(),
  });
  assert.deepEqual(endMonthDue, {
    yearMonth: '2026-12',
    label: 'Desember 2026',
    reason: 'end_of_month',
    isCurrentMonth: true,
  });

  // Jika 2026-12 sudah dibackup -> tidak ada pengingat
  assert.equal(
    getEndOfMonthBackupReminder({
      now: new Date('2026-12-31T10:00:00.000Z'),
      backedUpMonths: new Set(['2026-12']),
    }),
    null
  );

  // Awal bulan Januari (tgl 3) dan Desember belum dibackup -> ingatkan 2026-12
  const newMonthOverdue = getEndOfMonthBackupReminder({
    now: new Date('2027-01-03T02:00:00.000Z'),
    backedUpMonths: new Set<string>(),
  });
  assert.deepEqual(newMonthOverdue, {
    yearMonth: '2026-12',
    label: 'Desember 2026',
    reason: 'new_month',
    isCurrentMonth: false,
  });

  // Pertengahan bulan (tgl 15) -> tidak mengganggu jika bulan lalu sudah dibackup
  assert.equal(
    getEndOfMonthBackupReminder({
      now: new Date('2026-12-15T05:00:00.000Z'),
      backedUpMonths: new Set(['2026-11']),
    }),
    null
  );

  // Jendela hemat kuota hanya aktif tgl 1..10 & 2 hari terakhir bulan berjalan
  assert.equal(isBackupDueWindowActive(new Date('2026-12-05T05:00:00.000Z')), true);
  assert.equal(isBackupDueWindowActive(new Date('2026-12-15T05:00:00.000Z')), false);
  assert.equal(isBackupDueWindowActive(new Date('2026-12-29T05:00:00.000Z')), false);
  assert.equal(isBackupDueWindowActive(new Date('2026-12-30T05:00:00.000Z')), true);
});

test('evaluateBackupMenuUnlock & isBackupMonthUnlockedForUser mengunci non-admin sebelum waktunya dan selalu membuka admin', () => {
  const beforeEndOfMonth = new Date('2026-12-29T05:00:00.000Z'); // 12:00 WIB (H-2)
  const atEndOfMonth = new Date('2026-12-30T05:00:00.000Z'); // 12:00 WIB (H-1)

  const nonAdminLocked = evaluateBackupMenuUnlock({
    isAdmin: false,
    backedUpMonths: new Set<string>(),
    now: beforeEndOfMonth,
  });
  assert.equal(nonAdminLocked.unlocked, false);
  assert.equal(nonAdminLocked.reason, 'locked');
  assert.equal(nonAdminLocked.unlockDateLabel, '30 Des');
  assert.equal(
    isBackupMonthUnlockedForUser({
      targetYearMonth: '2026-12',
      isAdmin: false,
      backedUpMonths: new Set<string>(),
      now: beforeEndOfMonth,
    }),
    false
  );

  // Admin selalu terbuka meski belum waktunya
  const adminAlwaysOpen = evaluateBackupMenuUnlock({
    isAdmin: true,
    backedUpMonths: new Set<string>(),
    now: beforeEndOfMonth,
  });
  assert.equal(adminAlwaysOpen.unlocked, true);
  assert.equal(adminAlwaysOpen.reason, 'admin');
  assert.equal(
    isBackupMonthUnlockedForUser({
      targetYearMonth: '2026-12',
      isAdmin: true,
      backedUpMonths: new Set<string>(),
      now: beforeEndOfMonth,
    }),
    true
  );

  // Non-admin terbuka saat akhir bulan jika belum backup, lalu terkunci kembali setelah backup tercatat
  const nonAdminDue = evaluateBackupMenuUnlock({
    isAdmin: false,
    backedUpMonths: new Set<string>(),
    now: atEndOfMonth,
  });
  assert.equal(nonAdminDue.unlocked, true);
  assert.equal(nonAdminDue.reason, 'due_end_of_month');
  assert.equal(
    isBackupMonthUnlockedForUser({
      targetYearMonth: '2026-12',
      isAdmin: false,
      backedUpMonths: new Set<string>(),
      now: atEndOfMonth,
    }),
    true
  );

  const nonAdminAfterBackup = evaluateBackupMenuUnlock({
    isAdmin: false,
    backedUpMonths: new Set(['2026-12']),
    now: atEndOfMonth,
  });
  assert.equal(nonAdminAfterBackup.unlocked, false);
  assert.equal(nonAdminAfterBackup.reminder, null);
});

test('penamaan foto Press-Test terstruktur, tidak acak, aman untuk Drive, dan anti-duplikat', () => {
  const used = new Set<string>();
  const f1 = buildStructuredLeakPhotoFilename({
    reportDate: '2026-12-28',
    shift: 'Shift 2',
    machine: 'AST 21-16L',
    leakType: 'PH',
    lineNozzle: 'L1 / N2',
    sequence: 1,
    ext: 'jpg',
    usedNames: used,
  });
  const f2 = buildStructuredLeakPhotoFilename({
    reportDate: '2026-12-28',
    shift: 'Shift 2',
    machine: 'AST 21-16L',
    leakType: 'PH',
    lineNozzle: 'L1 / N2',
    sequence: 1,
    ext: 'jpg',
    usedNames: used,
  });

  assert.equal(f1, '2026-12-28_Shift2_AST21-16L_PH_L1-N2_1.jpg');
  assert.equal(f2, '2026-12-28_Shift2_AST21-16L_PH_L1-N2_2.jpg');

  const names = buildMonthlyBackupFilenames('2026-12');
  assert.equal(names.rootFolderName, 'Quality One Backup');
  assert.equal(names.monthFolderName, '2026-12');
  assert.equal(names.photoFolderName, 'Foto_Press_Test');
  assert.equal(names.msExcelFilename, 'Data_Military_Stability_2026-12.xlsx');
  assert.equal(names.pressTestExcelFilename, 'Data_Press_Test_2026-12.xlsx');
  assert.equal(names.offlineZipFilename, 'Quality_One_Backup_2026-12.zip');
});

test('decodeBase64DataUrl, extractLeakPhotosFromPressTests, Excel Press-Test, dan createZipArchive valid', () => {
  const sampleBase64 = Buffer.from('fake-jpeg-binary-content').toString('base64');
  const jpegUrl = `data:image/jpeg;base64,${sampleBase64}`;
  const decoded = decodeBase64DataUrl(jpegUrl);
  assert.ok(decoded);
  assert.equal(decoded.mimeType, 'image/jpeg');
  assert.equal(decoded.ext, 'jpg');
  assert.equal(Buffer.from(decoded.bytes).toString(), 'fake-jpeg-binary-content');

  assert.equal(decodeBase64DataUrl('https://example.com/hack.png'), null);
  assert.equal(decodeBase64DataUrl('data:text/plain;base64,AAAA'), null);

  const records: PressTestRecord[] = [
    {
      id: 'pt_1',
      workspaceId: 'military-stability',
      reportDate: '2026-12-28',
      shift: 'Shift 2',
      machine: 'AST 21-16L',
      variant: 'SGM 1+ MADU 900G',
      category: 'OH',
      turunanCount: 5,
      hasLeak: true,
      leaks: [
        { leakType: 'PH', lineNozzle: 'L1N2', photoDataUrl: jpegUrl },
        {
          leakType: 'PV',
          lineNozzle: 'L3',
          photoDataUrl: `data:image/webp;base64,${sampleBase64}`,
        },
      ],
      notes: 'Uji awal',
      createdBy: 'u1',
      createdByName: 'Operator A',
      updatedBy: 'u1',
      updatedByName: 'Operator A',
      createdAt: '2026-12-28T07:00:00.000Z',
      updatedAt: '2026-12-28T07:00:00.000Z',
    },
  ];

  const { photos, photoNamesByRecordId } = extractLeakPhotosFromPressTests(records);
  assert.equal(photos.length, 2);
  assert.equal(photos[0].filename, '2026-12-28_Shift2_AST21-16L_PH_L1N2_1.jpg');
  assert.equal(photos[1].filename, '2026-12-28_Shift2_AST21-16L_PV_L3_1.webp');
  assert.deepEqual(photoNamesByRecordId.get('pt_1'), [
    '2026-12-28_Shift2_AST21-16L_PH_L1N2_1.jpg',
    '2026-12-28_Shift2_AST21-16L_PV_L3_1.webp',
  ]);

  const wb = buildPressTestWorkbook(records, {
    photoNamesByRecordId,
    title: 'Data Press-Test Desember 2026',
  });
  const bytes = serializePressTestWorkbook(wb);
  assert.ok(bytes.byteLength > 500);

  const parsedWb = XLSX.read(bytes, { type: 'array' });
  const ws = parsedWb.Sheets['Press-Test'];
  const aoa = XLSX.utils.sheet_to_json<(string | number)[]>(ws, { header: 1 });
  assert.equal(aoa[0][0], 'Data Press-Test Desember 2026');
  assert.equal(aoa[1][10], 'Nama File Foto');
  assert.equal(
    aoa[2][10],
    '2026-12-28_Shift2_AST21-16L_PH_L1N2_1.jpg\n2026-12-28_Shift2_AST21-16L_PV_L3_1.webp'
  );

  // Validasi CRC32 standard ('123456789' -> 0xCBF43926)
  assert.equal(computeCrc32(new TextEncoder().encode('123456789')), 0xcbf43926);

  // Validasi archive ZIP offline (termasuk sub-folder Foto_Press_Test)
  const zipBytes = createZipArchive([
    { path: 'Data_Press_Test_2026-12.xlsx', bytes },
    { path: `Foto_Press_Test/${photos[0].filename}`, bytes: photos[0].bytes },
    { path: `Foto_Press_Test/${photos[1].filename}`, bytes: photos[1].bytes },
  ]);
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  assert.equal(view.getUint32(0, true), 0x04034b50); // PK\x03\x04
  assert.equal(view.getUint32(zipBytes.length - 22, true), 0x06054b50); // EOCD

  // Uji dengan unzip system jika tersedia di container
  const tmpFile = path.join(os.tmpdir(), `q1-backup-test-${Date.now()}.zip`);
  fs.writeFileSync(tmpFile, zipBytes);
  try {
    const out = execFileSync('unzip', ['-t', tmpFile], { encoding: 'utf8' });
    assert.match(out, /No errors detected/);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') throw err;
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
});

