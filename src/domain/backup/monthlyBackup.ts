import type { PressTestRecord } from '../../shared/types/pressTest';

export const BACKUP_ROOT_FOLDER_NAME = 'Quality One Backup';
export const BACKUP_PHOTO_FOLDER_NAME = 'Foto_Press_Test';

const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export interface MonthDateRange {
  yearMonth: string;
  year: number;
  month: number; // 1..12
  daysInMonth: number;
  startDate: string; // YYYY-MM-01
  endDate: string; // YYYY-MM-DD
  label: string; // e.g. 'Desember 2026'
}

export interface MonthOptionItem extends MonthDateRange {
  isCurrentMonth: boolean;
}

export type BackupMethod = 'gdrive' | 'offline';

export interface MonthlyBackupEntry {
  yearMonth: string;
  backedUpAt: string; // ISO string
  backedUpByEmail: string;
  backedUpByName?: string;
  backupMethod?: BackupMethod;
  folderId?: string;
  folderUrl?: string;
  msReportCount: number;
  pressTestRecordCount: number;
  photoCount: number;
  deletedPhotoCount?: number;
  deletedPressTestCount: number;
}

export interface MonthlyBackupReminder {
  yearMonth: string;
  label: string;
  reason: 'end_of_month' | 'new_month';
  isCurrentMonth: boolean;
}

export interface BackupUnlockEvaluation {
  unlocked: boolean;
  reason: 'admin' | 'due_new_month' | 'locked';
  reminder: MonthlyBackupReminder | null;
  monthEndDateLabel: string;
  unlockDateLabel: string;
}

export interface MonthEndActivitySignal {
  yearMonth: string; // e.g. '2026-12'
  hasLastDayActivity: boolean;
  latestShift3TimestampMs?: number | null;
}

export type MonthEndActivityInput =
  | MonthEndActivitySignal
  | ReadonlyMap<string, MonthEndActivitySignal>
  | Record<string, MonthEndActivitySignal>
  | null
  | undefined;

export interface DecodedDataUrlImage {
  mimeType: 'image/jpeg' | 'image/webp';
  ext: 'jpg' | 'webp';
  bytes: Uint8Array;
}

export interface LeakPhotoUploadItem {
  recordId: string;
  leakIndex: number;
  reportDate: string;
  filename: string;
  mimeType: 'image/jpeg' | 'image/webp';
  bytes: Uint8Array;
}

export function getJakartaCalendarParts(now: Date = new Date()): {
  year: number;
  month: number;
  day: number;
  daysInMonth: number;
  yearMonth: string;
} {
  // WIB (UTC+7)
  const wibMs = now.getTime() + 7 * 60 * 60 * 1000;
  const d = new Date(wibMs);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  return {
    year,
    month,
    day,
    daysInMonth,
    yearMonth: `${year}-${mm}`,
  };
}

export function getMonthDateRange(yearMonth: string): MonthDateRange {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(yearMonth.trim());
  if (!match) {
    throw new Error(`Format bulan tidak valid: ${yearMonth}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  const dd = String(daysInMonth).padStart(2, '0');
  const monthName = INDONESIAN_MONTHS[month - 1];
  return {
    yearMonth: `${year}-${mm}`,
    year,
    month,
    daysInMonth,
    startDate: `${year}-${mm}-01`,
    endDate: `${year}-${mm}-${dd}`,
    label: `${monthName} ${year}`,
  };
}

export function shiftYearMonth(yearMonth: string, deltaMonths: number): string {
  const { year, month } = getMonthDateRange(yearMonth);
  const zeroBased = year * 12 + (month - 1) + deltaMonths;
  const nextYear = Math.floor(zeroBased / 12);
  const nextMonth = (zeroBased % 12) + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}`;
}

export function getRecentMonthOptions(
  now: Date = new Date(),
  count = 12
): MonthOptionItem[] {
  const { yearMonth: currentYm } = getJakartaCalendarParts(now);
  const items: MonthOptionItem[] = [];
  for (let i = 0; i < count; i += 1) {
    const ym = shiftYearMonth(currentYm, -i);
    const range = getMonthDateRange(ym);
    items.push({
      ...range,
      isCurrentMonth: i === 0,
    });
  }
  return items;
}

const SHIFT_3_WEEKDAY_END_HOUR_WIB = 6;
const SHIFT_3_INPUT_GRACE_HOURS = 4; // Sesuai SHIFT_INPUT_GRACE_HOURS (06:00 + 4 jam = 10:00 WIB)
const SHIFT_3_COMPLETE_BUFFER_MS = 30 * 60 * 1000; // +30 menit setelah input Shift 3 akhir bulan selesai

function isMonthEndActivitySignal(
  value: unknown
): value is MonthEndActivitySignal {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    typeof (value as MonthEndActivitySignal).yearMonth === 'string' &&
    typeof (value as MonthEndActivitySignal).hasLastDayActivity === 'boolean'
  );
}

function pickActivitySignal(
  yearMonth: string,
  input?: MonthEndActivityInput
): MonthEndActivitySignal | null {
  if (!input) return null;
  if (isMonthEndActivitySignal(input)) {
    return input.yearMonth === yearMonth ? input : null;
  }
  if (input instanceof Map) {
    return input.get(yearMonth) ?? null;
  }
  const byKey = (input as Record<string, MonthEndActivitySignal | undefined>)[
    yearMonth
  ];
  return byKey && byKey.yearMonth === yearMonth ? byKey : null;
}

export function getMonthShift3CutoffUtcMs(
  yearMonth: string,
  activityInput?: MonthEndActivityInput
): number {
  const { year, month, daysInMonth } = getMonthDateRange(yearMonth);
  const lastDayUtc = new Date(Date.UTC(year, month - 1, daysInMonth));
  const lastDayOfWeek = lastDayUtc.getUTCDay(); // 0 = Minggu, 1 = Senin, ..., 6 = Sabtu
  const signal = pickActivitySignal(yearMonth, activityInput);

  let readyHourWib = 0;
  if (lastDayOfWeek >= 1 && lastDayOfWeek <= 5) {
    // Senin–Jumat: Shift 3 terakhir berakhir 06:00 WIB tanggal 1 + 4 jam masa input = 10:00 WIB
    readyHourWib = SHIFT_3_WEEKDAY_END_HOUR_WIB + SHIFT_3_INPUT_GRACE_HOURS;
  } else if (lastDayOfWeek === 6) {
    // Sabtu: Shift 3 berakhir 21:00 WIB + 4 jam masa input = 01:00 WIB tanggal 1 bulan berikutnya
    readyHourWib = 1;
  } else {
    // Minggu: jika masuk & ada aktivitas web pada hari Minggu tersebut -> 10:00 WIB tanggal 1 (sama seperti Senin–Jumat);
    // jika libur / tidak ada aktivitas -> 00:00 WIB tanggal 1.
    readyHourWib = signal?.hasLastDayActivity
      ? SHIFT_3_WEEKDAY_END_HOUR_WIB + SHIFT_3_INPUT_GRACE_HOURS
      : 0;
  }

  const scheduledCutoffMs = Date.UTC(
    year,
    month - 1,
    daysInMonth + 1,
    readyHourWib - 7,
    0,
    0,
    0
  );

  // Jika inputan Shift 3 akhir bulan sudah masuk, buka 30 menit setelah inputan Shift 3 terakhir
  // (tanpa melewati jadwal standar).
  const latestShift3Ms = signal?.latestShift3TimestampMs;
  if (
    typeof latestShift3Ms === 'number' &&
    Number.isFinite(latestShift3Ms) &&
    latestShift3Ms > 0
  ) {
    const earlyUnlockMs = latestShift3Ms + SHIFT_3_COMPLETE_BUFFER_MS;
    return Math.min(scheduledCutoffMs, earlyUnlockMs);
  }

  return scheduledCutoffMs;
}

export function isMonthOperationalComplete(
  yearMonth: string,
  now: Date = new Date(),
  activityInput?: MonthEndActivityInput
): boolean {
  return now.getTime() >= getMonthShift3CutoffUtcMs(yearMonth, activityInput);
}

export function formatMonthShift3ReadyLabel(
  yearMonth: string,
  activityInput?: MonthEndActivityInput
): string {
  const cutoffMs = getMonthShift3CutoffUtcMs(yearMonth, activityInput);
  const wib = new Date(cutoffMs + 7 * 60 * 60 * 1000);
  const day = wib.getUTCDate();
  const shortMonth = INDONESIAN_MONTHS[wib.getUTCMonth()]?.slice(0, 3) ?? '';
  const hh = String(wib.getUTCHours()).padStart(2, '0');
  const mm = String(wib.getUTCMinutes()).padStart(2, '0');
  return `${day} ${shortMonth}, ${hh}:${mm} WIB`.trim();
}

export function getEndOfMonthBackupReminder(params: {
  now?: Date;
  backedUpMonths: ReadonlySet<string> | ReadonlyMap<string, unknown>;
  activitySignal?: MonthEndActivityInput;
}): MonthlyBackupReminder | null {
  const now = params.now ?? new Date();
  const { yearMonth: currentYm } = getJakartaCalendarParts(now);
  const hasMonth = (ym: string) =>
    params.backedUpMonths instanceof Map || params.backedUpMonths instanceof Set
      ? params.backedUpMonths.has(ym)
      : false;

  // Bulan lalu dibuka/diingatkan SETELAH selesai (tanpa batas tanggal 10) sampai tercatat di-backup.
  const prevYm = shiftYearMonth(currentYm, -1);
  if (
    isMonthOperationalComplete(prevYm, now, params.activitySignal) &&
    !hasMonth(prevYm)
  ) {
    const range = getMonthDateRange(prevYm);
    return {
      yearMonth: prevYm,
      label: range.label,
      reason: 'new_month',
      isCurrentMonth: false,
    };
  }

  // Bulan berjalan juga terbuka & mengingatkan bila inputan Shift 3 akhir bulan sudah selesai (+30 menit).
  if (
    isMonthOperationalComplete(currentYm, now, params.activitySignal) &&
    !hasMonth(currentYm)
  ) {
    const range = getMonthDateRange(currentYm);
    return {
      yearMonth: currentYm,
      label: range.label,
      reason: 'end_of_month',
      isCurrentMonth: true,
    };
  }

  return null;
}

export function isBackupDueWindowActive(
  now: Date = new Date(),
  activityInput?: MonthEndActivityInput
): boolean {
  const { yearMonth: currentYm } = getJakartaCalendarParts(now);
  const prevYm = shiftYearMonth(currentYm, -1);
  return (
    isMonthOperationalComplete(prevYm, now, activityInput) ||
    isMonthOperationalComplete(currentYm, now, activityInput)
  );
}

export function isBackupStatusCheckWindowActive(now: Date = new Date()): boolean {
  const { day, daysInMonth } = getJakartaCalendarParts(now);
  return day === 1 || day === daysInMonth || isBackupDueWindowActive(now);
}

export function getPendingEndOfMonthActivityTarget(params: {
  now?: Date;
  backedUpMonths: ReadonlySet<string> | ReadonlyMap<string, unknown>;
}): string | null {
  const now = params.now ?? new Date();
  const { yearMonth: currentYm, day, daysInMonth } = getJakartaCalendarParts(now);
  const hasMonth = (ym: string) =>
    params.backedUpMonths instanceof Map || params.backedUpMonths instanceof Set
      ? params.backedUpMonths.has(ym)
      : false;

  if (day === 1) {
    const prevYm = shiftYearMonth(currentYm, -1);
    if (!hasMonth(prevYm)) {
      const prevRange = getMonthDateRange(prevYm);
      const maxPrevCutoffMs = Date.UTC(
        prevRange.year,
        prevRange.month - 1,
        prevRange.daysInMonth + 1,
        SHIFT_3_WEEKDAY_END_HOUR_WIB + SHIFT_3_INPUT_GRACE_HOURS - 7,
        0,
        0,
        0
      );
      if (now.getTime() < maxPrevCutoffMs) {
        return prevYm;
      }
    }
  }

  if (day === daysInMonth && !hasMonth(currentYm)) {
    return currentYm;
  }

  return null;
}

export function sanitizeFileToken(raw: string, fallback = 'NA'): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return fallback;
  const cleaned = trimmed
    .replace(/\s+/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || fallback;
}

export function buildStructuredLeakPhotoFilename(params: {
  reportDate: string;
  shift: string;
  machine: string;
  leakType: string;
  lineNozzle: string;
  sequence: number;
  ext: 'jpg' | 'webp';
  usedNames?: Set<string>;
}): string {
  const datePart = /^\d{4}-\d{2}-\d{2}$/.test(params.reportDate.trim())
    ? params.reportDate.trim()
    : '0000-00-00';
  const shiftPart = sanitizeFileToken(params.shift, 'Shift');
  const machinePart = sanitizeFileToken(params.machine, 'Mesin');
  const leakPart = sanitizeFileToken(params.leakType, 'Bocor');
  const linePart = sanitizeFileToken(params.lineNozzle, 'Line');

  let seq = Math.max(1, Math.floor(params.sequence));
  const prefix = `${datePart}_${shiftPart}_${machinePart}_${leakPart}_${linePart}`;
  let candidate = `${prefix}_${seq}.${params.ext}`;
  if (params.usedNames) {
    while (params.usedNames.has(candidate)) {
      seq += 1;
      candidate = `${prefix}_${seq}.${params.ext}`;
    }
    params.usedNames.add(candidate);
  }
  return candidate;
}

export function decodeBase64DataUrl(dataUrl: string): DecodedDataUrlImage | null {
  if (typeof dataUrl !== 'string') return null;
  const match = /^data:image\/(jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(
    dataUrl.trim()
  );
  if (!match) return null;

  const subtype = match[1].toLowerCase();
  const base64Body = match[2];
  if (!base64Body) return null;

  const mimeType: 'image/jpeg' | 'image/webp' =
    subtype === 'webp' ? 'image/webp' : 'image/jpeg';
  const ext: 'jpg' | 'webp' = subtype === 'webp' ? 'webp' : 'jpg';

  try {
    let bytes: Uint8Array;
    if (typeof atob === 'function') {
      const binary = atob(base64Body);
      bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
    } else if (typeof Buffer !== 'undefined') {
      bytes = new Uint8Array(Buffer.from(base64Body, 'base64'));
    } else {
      return null;
    }
    if (bytes.length === 0) return null;
    return { mimeType, ext, bytes };
  } catch {
    return null;
  }
}

export function extractLeakPhotosFromPressTests(
  records: readonly PressTestRecord[]
): {
  photos: LeakPhotoUploadItem[];
  photoNamesByRecordId: Map<string, string[]>;
} {
  const sorted = [...records].sort((a, b) => {
    const dCmp = a.reportDate.localeCompare(b.reportDate);
    if (dCmp !== 0) return dCmp;
    const sCmp = a.shift.localeCompare(b.shift);
    if (sCmp !== 0) return sCmp;
    const cCmp = a.createdAt.localeCompare(b.createdAt);
    if (cCmp !== 0) return cCmp;
    return a.id.localeCompare(b.id);
  });

  const usedNames = new Set<string>();
  const photos: LeakPhotoUploadItem[] = [];
  const photoNamesByRecordId = new Map<string, string[]>();

  for (const record of sorted) {
    const recordFilenames: string[] = [];
    record.leaks.forEach((leak, leakIndex) => {
      if (!leak.photoDataUrl) return;
      const decoded = decodeBase64DataUrl(leak.photoDataUrl);
      if (!decoded) return;
      const filename = buildStructuredLeakPhotoFilename({
        reportDate: record.reportDate,
        shift: record.shift,
        machine: record.machine,
        leakType: leak.leakType,
        lineNozzle: leak.lineNozzle,
        sequence: 1,
        ext: decoded.ext,
        usedNames,
      });
      photos.push({
        recordId: record.id,
        leakIndex,
        reportDate: record.reportDate,
        filename,
        mimeType: decoded.mimeType,
        bytes: decoded.bytes,
      });
      recordFilenames.push(filename);
    });
    if (recordFilenames.length > 0) {
      photoNamesByRecordId.set(record.id, recordFilenames);
    }
  }

  return { photos, photoNamesByRecordId };
}

export function buildMonthlyBackupFilenames(yearMonth: string) {
  const cleanYm = getMonthDateRange(yearMonth).yearMonth;
  return {
    rootFolderName: BACKUP_ROOT_FOLDER_NAME,
    monthFolderName: cleanYm,
    photoFolderName: BACKUP_PHOTO_FOLDER_NAME,
    msExcelFilename: `Data_Military_Stability_${cleanYm}.xlsx`,
    pressTestExcelFilename: `Data_Press_Test_${cleanYm}.xlsx`,
    offlineZipFilename: `Quality_One_Backup_${cleanYm}.zip`,
  };
}

export function evaluateBackupMenuUnlock(params: {
  isAdmin: boolean;
  backedUpMonths: ReadonlySet<string> | ReadonlyMap<string, unknown>;
  now?: Date;
  activitySignal?: MonthEndActivityInput;
}): BackupUnlockEvaluation {
  const now = params.now ?? new Date();
  const { yearMonth: currentYm } = getJakartaCalendarParts(now);
  const prevYm = shiftYearMonth(currentYm, -1);
  const hasPrevBackup =
    params.backedUpMonths instanceof Map || params.backedUpMonths instanceof Set
      ? params.backedUpMonths.has(prevYm)
      : false;
  const displayTargetYm =
    !isMonthOperationalComplete(prevYm, now, params.activitySignal) &&
    !hasPrevBackup
      ? prevYm
      : currentYm;
  const targetRange = getMonthDateRange(displayTargetYm);
  const shortMonth = INDONESIAN_MONTHS[targetRange.month - 1]?.slice(0, 3) ?? '';
  const monthEndDateLabel = `${targetRange.daysInMonth} ${shortMonth}`.trim();
  const unlockDateLabel = formatMonthShift3ReadyLabel(
    displayTargetYm,
    params.activitySignal
  );

  const reminder = getEndOfMonthBackupReminder({
    now,
    backedUpMonths: params.backedUpMonths,
    activitySignal: params.activitySignal,
  });

  if (params.isAdmin) {
    return {
      unlocked: true,
      reason: 'admin',
      reminder,
      monthEndDateLabel,
      unlockDateLabel,
    };
  }

  if (reminder) {
    return {
      unlocked: true,
      reason: 'due_new_month',
      reminder,
      monthEndDateLabel,
      unlockDateLabel,
    };
  }

  return {
    unlocked: false,
    reason: 'locked',
    reminder: null,
    monthEndDateLabel,
    unlockDateLabel,
  };
}

export function isBackupMonthUnlockedForUser(params: {
  targetYearMonth: string;
  isAdmin: boolean;
  backedUpMonths: ReadonlySet<string> | ReadonlyMap<string, unknown>;
  now?: Date;
  activitySignal?: MonthEndActivityInput;
}): boolean {
  if (params.isAdmin) return true;
  const now = params.now ?? new Date();
  const hasMonth =
    params.backedUpMonths instanceof Map || params.backedUpMonths instanceof Set
      ? params.backedUpMonths.has(params.targetYearMonth)
      : false;
  if (hasMonth) return false;
  const { yearMonth: currentYm } = getJakartaCalendarParts(now);
  const prevYm = shiftYearMonth(currentYm, -1);
  if (params.targetYearMonth !== prevYm && params.targetYearMonth !== currentYm) {
    return false;
  }
  return isMonthOperationalComplete(
    params.targetYearMonth,
    now,
    params.activitySignal
  );
}

