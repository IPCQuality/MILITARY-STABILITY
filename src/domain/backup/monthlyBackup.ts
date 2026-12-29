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
  reason: 'admin' | 'due_end_of_month' | 'due_new_month' | 'locked';
  reminder: MonthlyBackupReminder | null;
  unlockDateLabel: string;
}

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

export function getEndOfMonthBackupReminder(params: {
  now?: Date;
  backedUpMonths: ReadonlySet<string> | ReadonlyMap<string, unknown>;
}): MonthlyBackupReminder | null {
  const now = params.now ?? new Date();
  const { day, daysInMonth, yearMonth: currentYm } = getJakartaCalendarParts(now);
  const hasMonth = (ym: string) =>
    params.backedUpMonths instanceof Map || params.backedUpMonths instanceof Set
      ? params.backedUpMonths.has(ym)
      : false;

  // Awal bulan baru (tanggal 1..10): ingatkan bulan lalu jika belum di-backup
  if (day <= 10) {
    const prevYm = shiftYearMonth(currentYm, -1);
    if (!hasMonth(prevYm)) {
      const range = getMonthDateRange(prevYm);
      return {
        yearMonth: prevYm,
        label: range.label,
        reason: 'new_month',
        isCurrentMonth: false,
      };
    }
  }

  // Akhir bulan (2 hari terakhir bulan berjalan): ingatkan bulan berjalan jika belum di-backup
  if (day >= daysInMonth - 1 && !hasMonth(currentYm)) {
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

export function isBackupDueWindowActive(now: Date = new Date()): boolean {
  const { day, daysInMonth } = getJakartaCalendarParts(now);
  return day <= 10 || day >= daysInMonth - 1;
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
}): BackupUnlockEvaluation {
  const now = params.now ?? new Date();
  const { month, daysInMonth } = getJakartaCalendarParts(now);
  const unlockDay = Math.max(1, daysInMonth - 1);
  const shortMonth = INDONESIAN_MONTHS[month - 1]?.slice(0, 3) ?? '';
  const unlockDateLabel = `${unlockDay} ${shortMonth}`.trim();

  const reminder = getEndOfMonthBackupReminder({
    now,
    backedUpMonths: params.backedUpMonths,
  });

  if (params.isAdmin) {
    return {
      unlocked: true,
      reason: 'admin',
      reminder,
      unlockDateLabel,
    };
  }

  if (reminder) {
    return {
      unlocked: true,
      reason:
        reminder.reason === 'end_of_month'
          ? 'due_end_of_month'
          : 'due_new_month',
      reminder,
      unlockDateLabel,
    };
  }

  return {
    unlocked: false,
    reason: 'locked',
    reminder: null,
    unlockDateLabel,
  };
}

export function isBackupMonthUnlockedForUser(params: {
  targetYearMonth: string;
  isAdmin: boolean;
  backedUpMonths: ReadonlySet<string> | ReadonlyMap<string, unknown>;
  now?: Date;
}): boolean {
  if (params.isAdmin) return true;
  const reminder = getEndOfMonthBackupReminder({
    now: params.now,
    backedUpMonths: params.backedUpMonths,
  });
  return Boolean(reminder && reminder.yearMonth === params.targetYearMonth);
}

