import {
  APP_IDS,
  SHIFTS,
  type ActiveApp,
  type AppId,
  type DirectAppTarget,
  type UserProfile,
  type UserRole,
} from '../../shared/types/handover';
import {
  PRESS_TEST_CATEGORIES,
  PRESS_TEST_MAX_LEAK_ITEMS,
  PRESS_TEST_MAX_PHOTO_DATA_URL_LENGTH,
  PRESS_TEST_MAX_TOTAL_PHOTOS,
  type PressTestCategory,
  type PressTestFilters,
  type PressTestFormInput,
  type PressTestLeakItem,
  type PressTestRecord,
} from '../../shared/types/pressTest';

export const WORKSPACE_ID = 'military-stability';

export const BACKUP_ELIGIBLE_ROLES: readonly UserRole[] = [
  'pengawas',
  'supervisor',
  'admin',
];

export function isRoleEligibleForBackup(role: UserRole): boolean {
  return role === 'admin' || role === 'supervisor' || role === 'pengawas';
}

export function sanitizeAllowedAppsForRole(
  role: UserRole,
  apps: readonly AppId[] | undefined
): AppId[] | undefined {
  if (!apps) return undefined;
  const filtered = isRoleEligibleForBackup(role)
    ? apps
    : apps.filter((id) => id !== 'backup');
  return normalizeAllowedApps([...filtered]);
}

export function getRoleDefaultAllowedApps(role: UserRole): AppId[] {
  if (role === 'tamu') return ['ms'];
  if (role === 'operator') return ['press-test'];
  return ['ms', 'press-test', 'backup'];
}

export function normalizeAllowedApps(raw: unknown): AppId[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const present = new Set<AppId>();
  for (const item of raw) {
    if (item === 'ms' || item === 'press-test' || item === 'backup') {
      present.add(item);
    }
  }
  return APP_IDS.filter((id) => present.has(id));
}

export function areAllowedAppsEqual(
  a: readonly AppId[],
  b: readonly AppId[]
): boolean {
  const normA = normalizeAllowedApps([...a]) ?? [];
  const normB = normalizeAllowedApps([...b]) ?? [];
  if (normA.length !== normB.length) return false;
  return normA.every((item, idx) => item === normB[idx]);
}

export function getConfiguredAllowedApps(
  user: Pick<UserProfile, 'role' | 'allowedApps' | 'directApp'> | null | undefined
): AppId[] {
  if (!user) return [];
  if (user.role === 'admin') {
    return ['ms', 'press-test', 'backup'];
  }
  const rawBase: AppId[] =
    normalizeAllowedApps(user.allowedApps) ?? getRoleDefaultAllowedApps(user.role);
  const baseApps: AppId[] = isRoleEligibleForBackup(user.role)
    ? rawBase
    : rawBase.filter((id) => id !== 'backup');
  const directTarget = normalizeDirectApp(user.directApp);
  if (directTarget && baseApps.includes(directTarget)) {
    return [directTarget];
  }
  return baseApps;
}

export function canAccessMilitaryStability(
  user: Pick<UserProfile, 'role' | 'approvalStatus' | 'allowedApps' | 'directApp'> | null | undefined
): boolean {
  if (!user || user.approvalStatus !== 'approved') return false;
  return getConfiguredAllowedApps(user).includes('ms');
}

export function canAccessPressTest(
  user: Pick<UserProfile, 'role' | 'approvalStatus' | 'allowedApps' | 'directApp'> | null | undefined
): boolean {
  if (!user || user.approvalStatus !== 'approved') return false;
  return getConfiguredAllowedApps(user).includes('press-test');
}

export function canAccessBackup(
  user: Pick<UserProfile, 'role' | 'approvalStatus' | 'allowedApps' | 'directApp'> | null | undefined
): boolean {
  if (!user || user.approvalStatus !== 'approved') return false;
  if (!isRoleEligibleForBackup(user.role)) return false;
  return getConfiguredAllowedApps(user).includes('backup');
}

export function canUseAppSelector(
  user: Pick<UserProfile, 'role' | 'approvalStatus' | 'allowedApps' | 'directApp'> | null | undefined
): boolean {
  if (!user || user.approvalStatus !== 'approved') return false;
  return getConfiguredDirectApp(user) === undefined;
}

export const LAST_ACTIVE_APP_STORAGE_KEY = 'portal_last_active_app_v1';

export function normalizeDirectApp(raw: unknown): DirectAppTarget | undefined {
  if (raw === 'ms' || raw === 'press-test') return raw;
  return undefined;
}

export function getConfiguredDirectApp(
  user:
    | Pick<UserProfile, 'role' | 'approvalStatus' | 'allowedApps' | 'directApp'>
    | null
    | undefined
): DirectAppTarget | undefined {
  if (!user || user.approvalStatus !== 'approved' || user.role === 'admin') {
    return undefined;
  }
  const target = normalizeDirectApp(user.directApp);
  if (!target) return undefined;
  const baseApps: AppId[] =
    normalizeAllowedApps(user.allowedApps) ?? getRoleDefaultAllowedApps(user.role);
  return baseApps.includes(target) ? target : undefined;
}

export function getDefaultActiveApp(
  user:
    | Pick<UserProfile, 'role' | 'approvalStatus' | 'allowedApps' | 'directApp'>
    | null
    | undefined
): ActiveApp {
  return getConfiguredDirectApp(user) ?? 'selector';
}

export function resolveRestoredActiveApp(
  user:
    | Pick<UserProfile, 'role' | 'approvalStatus' | 'allowedApps' | 'directApp'>
    | null
    | undefined,
  savedApp: string | null | undefined
): ActiveApp {
  if (!user || user.approvalStatus !== 'approved') return 'selector';
  const directTarget = getConfiguredDirectApp(user);
  if (directTarget) return directTarget;
  if (savedApp === 'ms' && canAccessMilitaryStability(user)) return 'ms';
  if (savedApp === 'press-test' && canAccessPressTest(user)) return 'press-test';
  return 'selector';
}

export function formatRoleDisplayLabel(role: UserRole): string {
  if (role === 'admin') return 'Admin';
  if (role === 'supervisor') return 'Supervisor';
  if (role === 'operator') return 'Operator';
  if (role === 'tamu') return 'Tamu';
  return 'Pengawas';
}

export function canEditOrDeletePressTest(
  record: Pick<PressTestRecord, 'createdBy'>,
  user: Pick<UserProfile, 'id' | 'role' | 'approvalStatus' | 'canEditAll'>
): boolean {
  if (user.approvalStatus !== 'approved') return false;
  if (user.role === 'admin' || user.role === 'supervisor') return true;
  return record.createdBy === user.id;
}

export function isValidPressTestPhotoDataUrl(raw?: string): boolean {
  if (!raw) return true;
  if (raw.length > PRESS_TEST_MAX_PHOTO_DATA_URL_LENGTH) return false;
  return /^data:image\/(jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(raw);
}

export function estimateDataUrlBytes(dataUrl?: string): number {
  if (!dataUrl) return 0;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return 0;
  const base64 = dataUrl.slice(commaIdx + 1);
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

export function buildPressTestDocId(
  machine: string,
  reportDate: string,
  now: Date = new Date()
): string {
  const cleanMachine =
    machine
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'MESIN';
  const [yyyy = '0000', mm = '00', dd = '00'] = reportDate.split('-');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `PT_${cleanMachine}_${hh}${min}${ss}_${dd}${mm}${yyyy}_${rand}`.slice(
    0,
    128
  );
}

export interface PressTestValidationResult {
  valid: boolean;
  errors: Record<string, string>;
  sanitizedLeaks: PressTestLeakItem[];
}

export function validatePressTestInput(
  input: PressTestFormInput
): PressTestValidationResult {
  const errors: Record<string, string> = {};

  if (!input.reportDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.reportDate)) {
    errors.reportDate = 'Tanggal operasional wajib diisi.';
  }

  if (!SHIFTS.includes(input.shift)) {
    errors.shift = 'Shift wajib dipilih.';
  }

  const machine = (input.machine ?? '').trim();
  if (!machine) {
    errors.machine = 'Mesin wajib dipilih.';
  } else if (machine.length > 64) {
    errors.machine = 'Nama mesin maksimal 64 karakter.';
  }

  const variant = (input.variant ?? '').trim();
  if (!variant) {
    errors.variant = 'Varian wajib diisi.';
  } else if (variant.length > 200) {
    errors.variant = 'Varian maksimal 200 karakter.';
  }

  if (!PRESS_TEST_CATEGORIES.includes(input.category)) {
    errors.category = 'Kategori wajib dipilih.';
  }

  if (
    !Number.isInteger(input.turunanCount) ||
    input.turunanCount < 1 ||
    input.turunanCount > 500
  ) {
    errors.turunanCount = 'Jumlah turunan harus bilangan bulat 1–500.';
  }

  const notes = (input.notes ?? '').trim();
  if (notes.length > 1000) {
    errors.notes = 'Catatan maksimal 1000 karakter.';
  }

  const sanitizedLeaks: PressTestLeakItem[] = [];
  if (input.hasLeak) {
    if (!Array.isArray(input.leaks) || input.leaks.length === 0) {
      errors.leaks = 'Minimal 1 data bocor & line wajib diisi.';
    } else if (input.leaks.length > PRESS_TEST_MAX_LEAK_ITEMS) {
      errors.leaks = `Maksimal ${PRESS_TEST_MAX_LEAK_ITEMS} item bocor per laporan.`;
    } else {
      let photoCount = 0;
      input.leaks.forEach((item, idx) => {
        const leakType = (item.leakType ?? '').trim();
        const lineNozzle = (item.lineNozzle ?? '').trim();
        if (!leakType) {
          errors[`leak_${idx}_type`] = `Jenis bocor #${idx + 1} wajib dipilih/diisi.`;
        } else if (leakType.length > 80) {
          errors[`leak_${idx}_type`] = `Jenis bocor #${idx + 1} maksimal 80 karakter.`;
        }
        if (!lineNozzle) {
          errors[`leak_${idx}_line`] = `Line / Nozzle #${idx + 1} wajib diisi.`;
        } else if (lineNozzle.length > 120) {
          errors[`leak_${idx}_line`] = `Line / Nozzle #${idx + 1} maksimal 120 karakter.`;
        }
        const photo = item.photoDataUrl?.trim();
        if (photo) {
          photoCount += 1;
          if (!isValidPressTestPhotoDataUrl(photo)) {
            errors[`leak_${idx}_photo`] =
              `Format atau ukuran foto #${idx + 1} melebihi batas (±205 KB).`;
          }
        }
        sanitizedLeaks.push({
          leakType: leakType.slice(0, 80),
          lineNozzle: lineNozzle.slice(0, 120),
          ...(photo ? { photoDataUrl: photo } : {}),
        });
      });

      if (photoCount > PRESS_TEST_MAX_TOTAL_PHOTOS) {
        errors.leaks = `Maksimal ${PRESS_TEST_MAX_TOTAL_PHOTOS} foto bukti per 1 laporan agar penyimpanan tetap cepat.`;
      }
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    sanitizedLeaks,
  };
}

export function buildPressTestFirestorePayload<TStamp>(params: {
  id: string;
  input: PressTestFormInput;
  user: Pick<UserProfile, 'id' | 'fullName'>;
  timestampSentinel: TStamp;
  isUpdate?: boolean;
}): Record<string, unknown> {
  const { id, input, user, timestampSentinel, isUpdate = false } = params;
  const actorName = (user.fullName || 'Operator').trim().slice(0, 120) || 'Operator';
  const cleanLeaks = input.hasLeak
    ? input.leaks.map((item) => {
        const leakObj: Record<string, string> = {
          leakType: item.leakType.trim().slice(0, 80),
          lineNozzle: item.lineNozzle.trim().slice(0, 120),
        };
        if (item.photoDataUrl?.trim()) {
          leakObj.photoDataUrl = item.photoDataUrl.trim();
        }
        return leakObj;
      })
    : [];

  const common: Record<string, unknown> = {
    reportDate: input.reportDate,
    shift: input.shift,
    machine: input.machine.trim().slice(0, 64),
    variant: input.variant.trim().slice(0, 200),
    category: input.category,
    turunanCount: Math.round(input.turunanCount),
    hasLeak: Boolean(input.hasLeak),
    leaks: cleanLeaks,
    notes: (input.notes ?? '').trim().slice(0, 1000),
    updatedBy: user.id,
    updatedByName: actorName,
    updatedAt: timestampSentinel,
  };

  if (isUpdate) {
    return common;
  }

  return {
    id,
    workspaceId: WORKSPACE_ID,
    ...common,
    createdBy: user.id,
    createdByName: actorName,
    createdAt: timestampSentinel,
  };
}

export const PRESS_TEST_SCHEMA_KEYS: ReadonlySet<string> = new Set([
  'id',
  'workspaceId',
  'reportDate',
  'shift',
  'machine',
  'variant',
  'category',
  'turunanCount',
  'hasLeak',
  'leaks',
  'notes',
  'createdBy',
  'createdByName',
  'updatedBy',
  'updatedByName',
  'createdAt',
  'updatedAt',
]);

const PRESS_TEST_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function isPressTestTimestampLike(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as { toDate?: unknown; seconds?: unknown; nanoseconds?: unknown };
  if (typeof candidate.toDate === 'function') return true;
  return (
    typeof candidate.seconds === 'number' &&
    typeof candidate.nanoseconds === 'number'
  );
}

export function buildLegacyPressTestRepairFields<TStamp, TDelete>(params: {
  rawDocData: Record<string, unknown> | null | undefined;
  testId: string;
  user: Pick<UserProfile, 'id' | 'fullName'>;
  existingRecord?: Pick<PressTestRecord, 'createdBy' | 'createdByName'> | null;
  timestampSentinel: TStamp;
  deleteSentinel: TDelete;
}): Record<string, unknown> {
  const {
    rawDocData,
    testId,
    user,
    existingRecord,
    timestampSentinel,
    deleteSentinel,
  } = params;

  if (!rawDocData || typeof rawDocData !== 'object') {
    return {};
  }

  const repairs: Record<string, unknown> = {};
  const actorName = (user.fullName || 'Operator').trim().slice(0, 120) || 'Operator';

  if (typeof rawDocData.id !== 'string' || rawDocData.id !== testId) {
    repairs.id = testId;
  }

  if (rawDocData.workspaceId !== WORKSPACE_ID) {
    repairs.workspaceId = WORKSPACE_ID;
  }

  const rawCreatedBy =
    typeof rawDocData.createdBy === 'string' ? rawDocData.createdBy.trim() : '';
  if (!PRESS_TEST_ID_REGEX.test(rawCreatedBy)) {
    const fallbackCreator =
      typeof existingRecord?.createdBy === 'string' &&
      PRESS_TEST_ID_REGEX.test(existingRecord.createdBy.trim())
        ? existingRecord.createdBy.trim()
        : user.id;
    repairs.createdBy = fallbackCreator;
  }

  const rawCreatedByName =
    typeof rawDocData.createdByName === 'string' ? rawDocData.createdByName : '';
  if (rawCreatedByName.length < 1 || rawCreatedByName.length > 120) {
    const fallbackName = (existingRecord?.createdByName || actorName).trim().slice(0, 120);
    repairs.createdByName = fallbackName || 'Operator';
  }

  if (!isPressTestTimestampLike(rawDocData.createdAt)) {
    repairs.createdAt = timestampSentinel;
  }

  for (const key of Object.keys(rawDocData)) {
    if (!PRESS_TEST_SCHEMA_KEYS.has(key)) {
      repairs[key] = deleteSentinel;
    }
  }

  return repairs;
}

export function formatPressTestLeaksSummary(
  record: Pick<PressTestRecord, 'hasLeak' | 'leaks'>
): string {
  if (!record.hasLeak || record.leaks.length === 0) return 'OK (Nihil)';
  return record.leaks
    .map((item) => `${item.leakType} · ${item.lineNozzle}`)
    .join('; ');
}

export interface PressTestSummaryStats {
  totalTests: number;
  okCount: number;
  leakCount: number;
  totalTurunan: number;
  okRatePercent: number;
}

export function computePressTestSummary(
  records: readonly PressTestRecord[]
): PressTestSummaryStats {
  const totalTests = records.length;
  let okCount = 0;
  let leakCount = 0;
  let totalTurunan = 0;

  for (const r of records) {
    totalTurunan += r.turunanCount;
    if (r.hasLeak) {
      leakCount += 1;
    } else {
      okCount += 1;
    }
  }

  const okRatePercent =
    totalTests > 0 ? Math.round((okCount / totalTests) * 100) : 0;

  return { totalTests, okCount, leakCount, totalTurunan, okRatePercent };
}

export function filterPressTests(
  records: readonly PressTestRecord[],
  filters: Partial<PressTestFilters>
): PressTestRecord[] {
  return records.filter((r) => {
    if (filters.startDate && r.reportDate < filters.startDate) return false;
    if (filters.endDate && r.reportDate > filters.endDate) return false;
    if (
      filters.machine &&
      filters.machine !== 'ALL' &&
      r.machine.toUpperCase() !== filters.machine.toUpperCase()
    ) {
      return false;
    }
    if (
      filters.category &&
      filters.category !== 'ALL' &&
      r.category !== (filters.category as PressTestCategory)
    ) {
      return false;
    }
    if (filters.shift && filters.shift !== 'ALL' && r.shift !== filters.shift) {
      return false;
    }
    if (filters.status === 'OK' && r.hasLeak) return false;
    if (filters.status === 'LEAK' && !r.hasLeak) return false;
    return true;
  });
}

export function filterPressTestsForOperationalDay(
  records: readonly PressTestRecord[],
  operationalDate: string
): PressTestRecord[] {
  if (!operationalDate) return [];
  return records.filter((r) => r.reportDate === operationalDate);
}

export function formatShortDateId(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'Mei',
    'Jun',
    'Jul',
    'Agu',
    'Sep',
    'Okt',
    'Nov',
    'Des',
  ];
  return `${d} ${months[m - 1] ?? ''} ${y}`;
}
