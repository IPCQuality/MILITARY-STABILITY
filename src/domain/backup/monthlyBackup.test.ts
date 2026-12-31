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
  formatMonthShift3ReadyLabel,
  getEndOfMonthBackupReminder,
  getMonthDateRange,
  getPendingEndOfMonthActivityTarget,
  getRecentMonthOptions,
  isBackupDueWindowActive,
  isBackupMonthUnlockedForUser,
  isBackupStatusCheckWindowActive,
  isMonthOperationalComplete,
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

test('getEndOfMonthBackupReminder menunggu hingga Shift 3 tanggal terakhir selesai', () => {
  // 31 Desember 2026 adalah Kamis -> Shift 3 berakhir 1 Jan 06:00 WIB + 4 jam grace = 1 Jan 10:00 WIB (03:00 UTC)
  assert.equal(formatMonthShift3ReadyLabel('2026-12'), '1 Jan, 10:00 WIB');

  // 30 & 31 Desember WIB (dengan November sudah dibackup) -> Desember BELUM selesai karena Shift 3 tanggal 31 masih berjalan/belum dimulai
  assert.equal(
    getEndOfMonthBackupReminder({
      now: new Date('2026-12-30T03:00:00.000Z'),
      backedUpMonths: new Set(['2026-11']),
    }),
    null
  );
  assert.equal(
    getEndOfMonthBackupReminder({
      now: new Date('2026-12-31T16:00:00.000Z'), // 23:00 WIB (Shift 3 sedang berjalan)
      backedUpMonths: new Set(['2026-11']),
    }),
    null
  );

  // 1 Januari 01:30 UTC (08:30 WIB) -> masih dalam masa input Shift 3 (s/d 10:00 WIB) -> belum dipicu
  assert.equal(
    isMonthOperationalComplete('2026-12', new Date('2027-01-01T01:30:00.000Z')),
    false
  );
  assert.equal(
    getEndOfMonthBackupReminder({
      now: new Date('2027-01-01T01:30:00.000Z'),
      backedUpMonths: new Set(['2026-11']),
    }),
    null
  );

  // 1 Januari 03:00 UTC (10:00 WIB) -> Shift 3 + masa input Desember selesai -> ingatkan 2026-12
  assert.equal(
    isMonthOperationalComplete('2026-12', new Date('2027-01-01T03:00:00.000Z')),
    true
  );
  const decOverdue = getEndOfMonthBackupReminder({
    now: new Date('2027-01-01T03:00:00.000Z'),
    backedUpMonths: new Set(['2026-11']),
  });
  assert.deepEqual(decOverdue, {
    yearMonth: '2026-12',
    label: 'Desember 2026',
    reason: 'new_month',
    isCurrentMonth: false,
  });

  // Jika 2026-12 sudah dibackup -> tidak ada pengingat
  assert.equal(
    getEndOfMonthBackupReminder({
      now: new Date('2027-01-03T02:00:00.000Z'),
      backedUpMonths: new Set(['2026-12']),
    }),
    null
  );

  // Pertengahan bulan (tgl 15) jika bulan lalu SUDAH dibackup -> tidak mengganggu
  assert.equal(
    getEndOfMonthBackupReminder({
      now: new Date('2026-12-15T05:00:00.000Z'),
      backedUpMonths: new Set(['2026-11']),
    }),
    null
  );

  // Pertengahan/akhir bulan (tgl 15) jika bulan lalu BELUM dibackup -> tetap terbuka & mengingatkan (tanpa batas tgl 10)
  assert.deepEqual(
    getEndOfMonthBackupReminder({
      now: new Date('2026-12-15T05:00:00.000Z'),
      backedUpMonths: new Set<string>(),
    }),
    {
      yearMonth: '2026-11',
      label: 'November 2026',
      reason: 'new_month',
      isCurrentMonth: false,
    }
  );

  // Jendela aktif setelah Shift 3 bulan lalu selesai sepanjang bulan berjalan (bukan hanya tgl 1..10)
  assert.equal(isBackupDueWindowActive(new Date('2027-01-01T01:00:00.000Z')), false); // 08:00 WIB 1 Jan
  assert.equal(isBackupDueWindowActive(new Date('2027-01-01T03:00:00.000Z')), true); // 10:00 WIB 1 Jan
  assert.equal(isBackupDueWindowActive(new Date('2026-12-05T05:00:00.000Z')), true);
  assert.equal(isBackupDueWindowActive(new Date('2026-12-15T05:00:00.000Z')), true);
  assert.equal(isBackupDueWindowActive(new Date('2026-12-31T10:00:00.000Z')), true);
});

test('evaluateBackupMenuUnlock & isBackupMonthUnlockedForUser mengunci non-admin hingga Shift 3 akhir bulan selesai dan selalu membuka admin', () => {
  const dec29 = new Date('2026-12-29T05:00:00.000Z'); // 12:00 WIB 29 Des
  const jan1BeforeCutoff = new Date('2027-01-01T00:30:00.000Z'); // 07:30 WIB 1 Jan
  const jan1AfterCutoff = new Date('2027-01-01T03:00:00.000Z'); // 10:00 WIB 1 Jan

  const nonAdminLocked = evaluateBackupMenuUnlock({
    isAdmin: false,
    backedUpMonths: new Set(['2026-11']),
    now: dec29,
  });
  assert.equal(nonAdminLocked.unlocked, false);
  assert.equal(nonAdminLocked.reason, 'locked');
  assert.equal(nonAdminLocked.monthEndDateLabel, '31 Des');
  assert.equal(nonAdminLocked.unlockDateLabel, '1 Jan, 10:00 WIB');
  assert.equal(
    isBackupMonthUnlockedForUser({
      targetYearMonth: '2026-12',
      isAdmin: false,
      backedUpMonths: new Set(['2026-11']),
      now: dec29,
    }),
    false
  );
  assert.equal(
    isBackupMonthUnlockedForUser({
      targetYearMonth: '2026-12',
      isAdmin: false,
      backedUpMonths: new Set(['2026-11']),
      now: jan1BeforeCutoff,
    }),
    false
  );
  const nonAdminJan1BeforeCutoff = evaluateBackupMenuUnlock({
    isAdmin: false,
    backedUpMonths: new Set(['2026-11']),
    now: jan1BeforeCutoff,
  });
  assert.equal(nonAdminJan1BeforeCutoff.unlocked, false);
  assert.equal(nonAdminJan1BeforeCutoff.monthEndDateLabel, '31 Des');
  assert.equal(nonAdminJan1BeforeCutoff.unlockDateLabel, '1 Jan, 10:00 WIB');

  // Admin selalu terbuka meski belum waktunya
  const adminAlwaysOpen = evaluateBackupMenuUnlock({
    isAdmin: true,
    backedUpMonths: new Set(['2026-11']),
    now: dec29,
  });
  assert.equal(adminAlwaysOpen.unlocked, true);
  assert.equal(adminAlwaysOpen.reason, 'admin');
  assert.equal(
    isBackupMonthUnlockedForUser({
      targetYearMonth: '2026-12',
      isAdmin: true,
      backedUpMonths: new Set<string>(),
      now: dec29,
    }),
    true
  );

  // Non-admin terbuka setelah Shift 3 tanggal 31 Des + grace period selesai (1 Jan 10:00 WIB)
  const nonAdminDue = evaluateBackupMenuUnlock({
    isAdmin: false,
    backedUpMonths: new Set<string>(),
    now: jan1AfterCutoff,
  });
  assert.equal(nonAdminDue.unlocked, true);
  assert.equal(nonAdminDue.reason, 'due_new_month');
  assert.equal(nonAdminDue.reminder?.yearMonth, '2026-12');
  assert.equal(
    isBackupMonthUnlockedForUser({
      targetYearMonth: '2026-12',
      isAdmin: false,
      backedUpMonths: new Set<string>(),
      now: jan1AfterCutoff,
    }),
    true
  );

  const nonAdminAfterBackup = evaluateBackupMenuUnlock({
    isAdmin: false,
    backedUpMonths: new Set(['2026-12']),
    now: jan1AfterCutoff,
  });
  assert.equal(nonAdminAfterBackup.unlocked, false);
  assert.equal(nonAdminAfterBackup.reminder, null);
});

test('akhir bulan hari Minggu: libur buka 00:00 WIB tgl 1, ada aktivitas web buka 10:00 WIB tgl 1', () => {
  // 31 Mei 2026 adalah hari Minggu
  assert.equal(formatMonthShift3ReadyLabel('2026-05'), '1 Jun, 00:00 WIB');
  assert.equal(
    formatMonthShift3ReadyLabel('2026-05', {
      yearMonth: '2026-05',
      hasLastDayActivity: false,
    }),
    '1 Jun, 00:00 WIB'
  );
  // Minggu libur: tepat 1 Jun 00:00 WIB (31 Mei 17:00 UTC) sudah terbuka
  assert.equal(
    isMonthOperationalComplete('2026-05', new Date('2026-05-31T17:00:00.000Z'), {
      yearMonth: '2026-05',
      hasLastDayActivity: false,
    }),
    true
  );

  // Minggu masuk & ada aktivitas web: terbuka 1 Jun 10:00 WIB (sama seperti Senin–Jumat)
  const sundayActiveSignal = {
    yearMonth: '2026-05',
    hasLastDayActivity: true,
    latestShift3TimestampMs: null,
  };
  assert.equal(
    formatMonthShift3ReadyLabel('2026-05', sundayActiveSignal),
    '1 Jun, 10:00 WIB'
  );
  assert.equal(
    isMonthOperationalComplete(
      '2026-05',
      new Date('2026-06-01T01:00:00.000Z'), // 08:00 WIB
      sundayActiveSignal
    ),
    false
  );
  assert.equal(
    isMonthOperationalComplete(
      '2026-05',
      new Date('2026-06-01T03:00:00.000Z'), // 10:00 WIB
      sundayActiveSignal
    ),
    true
  );
  const evalActiveSundayMorning = evaluateBackupMenuUnlock({
    isAdmin: false,
    backedUpMonths: new Set<string>(),
    now: new Date('2026-06-01T00:30:00.000Z'), // 07:30 WIB
    activitySignal: sundayActiveSignal,
  });
  assert.equal(evalActiveSundayMorning.unlocked, false);
  assert.equal(evalActiveSundayMorning.unlockDateLabel, '1 Jun, 10:00 WIB');
});

test('inputan Shift 3 akhir bulan selesai membuka backup 30 menit kemudian tanpa melewati jadwal baku', () => {
  // 31 Des 2026 23:20 WIB = 2026-12-31T16:20:00.000Z
  const shift3DoneMs = Date.parse('2026-12-31T16:20:00.000Z');
  const signal = {
    yearMonth: '2026-12',
    hasLastDayActivity: true,
    latestShift3TimestampMs: shift3DoneMs,
  };

  assert.equal(formatMonthShift3ReadyLabel('2026-12', signal), '31 Des, 23:50 WIB');

  // 23:45 WIB -> masih menunggu sisa 5 menit dari +30 menit
  const before30m = new Date('2026-12-31T16:45:00.000Z');
  const evalWaiting = evaluateBackupMenuUnlock({
    isAdmin: false,
    backedUpMonths: new Set(['2026-11']),
    now: before30m,
    activitySignal: signal,
  });
  assert.equal(evalWaiting.unlocked, false);
  assert.equal(evalWaiting.unlockDateLabel, '31 Des, 23:50 WIB');

  // 23:50 WIB -> tepat +30 menit -> terbuka di akhir bulan berjalan
  const at30m = new Date('2026-12-31T16:50:00.000Z');
  const evalReady = evaluateBackupMenuUnlock({
    isAdmin: false,
    backedUpMonths: new Set(['2026-11']),
    now: at30m,
    activitySignal: signal,
  });
  assert.equal(evalReady.unlocked, true);
  assert.deepEqual(evalReady.reminder, {
    yearMonth: '2026-12',
    label: 'Desember 2026',
    reason: 'end_of_month',
    isCurrentMonth: true,
  });
  assert.equal(
    isBackupMonthUnlockedForUser({
      targetYearMonth: '2026-12',
      isAdmin: false,
      backedUpMonths: new Set(['2026-11']),
      now: at30m,
      activitySignal: signal,
    }),
    true
  );

  // Jika Shift 3 diedit terlambat pada 1 Jan 09:50 WIB, buka tetap paling lambat 1 Jan 10:00 WIB
  const lateEditSignal = {
    yearMonth: '2026-12',
    hasLastDayActivity: true,
    latestShift3TimestampMs: Date.parse('2027-01-01T02:50:00.000Z'),
  };
  assert.equal(
    formatMonthShift3ReadyLabel('2026-12', lateEditSignal),
    '1 Jan, 10:00 WIB'
  );
});

test('getPendingEndOfMonthActivityTarget & isBackupStatusCheckWindowActive hanya memicu cek pada jendela transisi', () => {
  // 31 Des pagi WIB -> cek bulan berjalan 2026-12 bila belum dibackup
  assert.equal(
    getPendingEndOfMonthActivityTarget({
      now: new Date('2026-12-31T02:00:00.000Z'), // 09:00 WIB
      backedUpMonths: new Set(['2026-11']),
    }),
    '2026-12'
  );
  assert.equal(
    isBackupStatusCheckWindowActive(new Date('2026-12-31T02:00:00.000Z')),
    true
  );

  // 1 Jan 07:00 WIB -> cek bulan lalu 2026-12 sebelum 10:00 WIB
  assert.equal(
    getPendingEndOfMonthActivityTarget({
      now: new Date('2027-01-01T00:00:00.000Z'), // 07:00 WIB
      backedUpMonths: new Set(['2026-11']),
    }),
    '2026-12'
  );
  assert.equal(
    isBackupStatusCheckWindowActive(new Date('2027-01-01T00:00:00.000Z')),
    true
  );

  // 1 Jan 10:00 WIB -> lewat batas akhir, tidak perlu query aktivitas lagi
  assert.equal(
    getPendingEndOfMonthActivityTarget({
      now: new Date('2027-01-01T03:00:00.000Z'), // 10:00 WIB
      backedUpMonths: new Set(['2026-11']),
    }),
    null
  );

  // Pertengahan bulan (15 Des) -> tidak perlu query aktivitas akhir bulan
  assert.equal(
    getPendingEndOfMonthActivityTarget({
      now: new Date('2026-12-15T05:00:00.000Z'),
      backedUpMonths: new Set(['2026-11']),
    }),
    null
  );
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

