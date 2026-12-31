import type { HandoverReport, UserProfile } from '../../shared/types/handover';
import {
  isExportFilterCoveredByFetchedRange,
  isReportInExportWindow,
  mergeReportsById,
  type ExportQueryWindow,
} from './queryWindow';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const REPORT_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 jam (Riwayat/Ekspor/Admin)
export const DASHBOARD_CACHE_TTL_MS = 2 * 60 * 1000; // 2 menit (Beranda agar cepat sinkron antar user)
export const DASHBOARD_CACHE_KEY = 'ms_dashboard_reports_cache_v1';
export const ACTIVE_CASES_CACHE_KEY = 'ms_active_cases_cache_v1';
export const ACTIVE_CASES_BACKFILL_FLAG_KEY = 'ms_active_cases_backfill_v1';
export const HISTORY_CACHE_KEY = 'ms_history_reports_cache_v1';
export const EXPORT_CACHE_KEY = 'ms_export_reports_cache_v1';
export const ADMIN_USERS_CACHE_KEY = 'ms_admin_users_cache_v1';
export const ADMIN_PENDING_COUNT_CACHE_KEY = 'ms_admin_pending_count_v1';
export const MONTHLY_BACKUP_HISTORY_CACHE_KEY = 'ms_monthly_backup_history_v1';
export const MONTH_END_ACTIVITY_CACHE_KEY = 'ms_month_end_activity_v1';
export const MONTH_END_ACTIVITY_CACHE_TTL_MS = 2 * 60 * 1000; // 2 menit
export const MAX_HISTORY_CACHE_ENTRIES = 8;

export interface ExportCachePayload {
  savedAt: number;
  window: ExportQueryWindow;
  reports: HandoverReport[];
}

export interface DashboardCachePayload {
  savedAt: number;
  windowStartDate: string;
  reports: HandoverReport[];
}

export interface HistoryCacheEntry {
  cacheKey: string;
  savedAt: number;
  hasMore: boolean;
  reports: HandoverReport[];
}

interface HistoryCacheStore {
  entries: HistoryCacheEntry[];
}

export function getBrowserLocalStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readDashboardCache(
  storage: StorageLike | null,
  windowStartDate: string,
  options?: { nowMs?: number; allowExpired?: boolean }
): HandoverReport[] | null {
  if (!storage) return null;
  const nowMs = options?.nowMs ?? Date.now();
  try {
    const raw = storage.getItem(DASHBOARD_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DashboardCachePayload>;
    if (
      !parsed ||
      typeof parsed.savedAt !== 'number' ||
      typeof parsed.windowStartDate !== 'string' ||
      !Array.isArray(parsed.reports)
    ) {
      return null;
    }
    if (parsed.windowStartDate !== windowStartDate) {
      return null;
    }
    if (!options?.allowExpired && nowMs - parsed.savedAt > DASHBOARD_CACHE_TTL_MS) {
      return null;
    }
    return parsed.reports;
  } catch {
    return null;
  }
}

export function writeDashboardCache(
  storage: StorageLike | null,
  windowStartDate: string,
  reports: readonly HandoverReport[],
  nowMs: number = Date.now()
): void {
  if (!storage) return;
  try {
    const payload: DashboardCachePayload = {
      savedAt: nowMs,
      windowStartDate,
      reports: [...reports],
    };
    storage.setItem(DASHBOARD_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Abaikan kuota storage browser
  }
}

export function readActiveCasesCache(
  storage: StorageLike | null,
  options?: { nowMs?: number; allowExpired?: boolean }
): HandoverReport[] | null {
  if (!storage) return null;
  const nowMs = options?.nowMs ?? Date.now();
  try {
    const raw = storage.getItem(ACTIVE_CASES_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; reports?: HandoverReport[] };
    if (!parsed || typeof parsed.savedAt !== 'number' || !Array.isArray(parsed.reports)) {
      return null;
    }
    if (!options?.allowExpired && nowMs - parsed.savedAt > REPORT_CACHE_TTL_MS) {
      return null;
    }
    return parsed.reports;
  } catch {
    return null;
  }
}

export function writeActiveCasesCache(
  storage: StorageLike | null,
  reports: readonly HandoverReport[],
  nowMs: number = Date.now()
): void {
  if (!storage) return;
  try {
    storage.setItem(
      ACTIVE_CASES_CACHE_KEY,
      JSON.stringify({ savedAt: nowMs, reports: [...reports] })
    );
  } catch {
    // Abaikan kuota storage browser
  }
}

export function readExportCache(
  storage: StorageLike | null,
  draftWindow?: ExportQueryWindow,
  options?: { nowMs?: number; allowExpired?: boolean }
): ExportCachePayload | null {
  if (!storage) return null;
  const nowMs = options?.nowMs ?? Date.now();
  try {
    const raw = storage.getItem(EXPORT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ExportCachePayload>;
    if (
      !parsed ||
      typeof parsed.savedAt !== 'number' ||
      !parsed.window ||
      typeof parsed.window.startDate !== 'string' ||
      typeof parsed.window.endDate !== 'string' ||
      typeof parsed.window.machine !== 'string' ||
      typeof parsed.window.category !== 'string' ||
      !Array.isArray(parsed.reports)
    ) {
      return null;
    }
    if (!options?.allowExpired && nowMs - parsed.savedAt > REPORT_CACHE_TTL_MS) {
      return null;
    }
    if (
      draftWindow &&
      !isExportFilterCoveredByFetchedRange(draftWindow, parsed.window, parsed.reports.length)
    ) {
      return null;
    }
    return {
      savedAt: parsed.savedAt,
      window: parsed.window,
      reports: parsed.reports,
    };
  } catch {
    return null;
  }
}

export function writeExportCache(
  storage: StorageLike | null,
  window: ExportQueryWindow,
  reports: readonly HandoverReport[],
  nowMs: number = Date.now()
): void {
  if (!storage) return;
  try {
    const payload: ExportCachePayload = {
      savedAt: nowMs,
      window,
      reports: [...reports],
    };
    storage.setItem(EXPORT_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Abaikan kuota storage browser
  }
}

export function clearExportCache(storage: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.removeItem(EXPORT_CACHE_KEY);
  } catch {
    // Abaikan
  }
}

function readHistoryStore(storage: StorageLike | null): HistoryCacheStore {
  if (!storage) return { entries: [] };
  try {
    const raw = storage.getItem(HISTORY_CACHE_KEY);
    if (!raw) return { entries: [] };
    const parsed = JSON.parse(raw) as Partial<HistoryCacheStore>;
    if (!parsed || !Array.isArray(parsed.entries)) {
      return { entries: [] };
    }
    return {
      entries: parsed.entries.filter(
        (item): item is HistoryCacheEntry =>
          Boolean(item) &&
          typeof item.cacheKey === 'string' &&
          typeof item.savedAt === 'number' &&
          typeof item.hasMore === 'boolean' &&
          Array.isArray(item.reports)
      ),
    };
  } catch {
    return { entries: [] };
  }
}

function writeHistoryStore(
  storage: StorageLike | null,
  entries: HistoryCacheEntry[]
): void {
  if (!storage) return;
  try {
    storage.setItem(
      HISTORY_CACHE_KEY,
      JSON.stringify({ entries: entries.slice(0, MAX_HISTORY_CACHE_ENTRIES) })
    );
  } catch {
    // Abaikan kuota storage browser
  }
}

export function readHistoryCacheEntry(
  storage: StorageLike | null,
  cacheKey: string,
  options?: { nowMs?: number; allowExpired?: boolean }
): HistoryCacheEntry | null {
  if (!storage) return null;
  const nowMs = options?.nowMs ?? Date.now();
  const store = readHistoryStore(storage);
  const found = store.entries.find((e) => e.cacheKey === cacheKey);
  if (!found) return null;
  if (!options?.allowExpired && nowMs - found.savedAt > REPORT_CACHE_TTL_MS) {
    return null;
  }
  return found;
}

export function writeHistoryCacheEntry(
  storage: StorageLike | null,
  entry: Omit<HistoryCacheEntry, 'savedAt'> & { savedAt?: number },
  nowMs: number = Date.now()
): void {
  if (!storage) return;
  const store = readHistoryStore(storage);
  const nextEntry: HistoryCacheEntry = {
    cacheKey: entry.cacheKey,
    reports: [...entry.reports],
    hasMore: entry.hasMore,
    savedAt: entry.savedAt ?? nowMs,
  };
  const remaining = store.entries.filter((e) => e.cacheKey !== entry.cacheKey);
  writeHistoryStore(storage, [nextEntry, ...remaining]);
}

export function doesReportMatchCachedHistoryKey(
  cacheKey: string,
  report: HandoverReport
): boolean {
  try {
    const parsed = JSON.parse(cacheKey) as {
      mode?: string;
      startDate?: string | null;
      endDate?: string | null;
      exactDate?: string | null;
      machine?: string | null;
      category?: string | null;
      shift?: string | null;
      kw?: string;
    };
    if (!parsed || typeof parsed !== 'object') return false;
    if (parsed.mode === 'default_7d' || parsed.mode === 'date_range') {
      if (parsed.exactDate && report.reportDate !== parsed.exactDate) return false;
      if (parsed.startDate && report.reportDate < parsed.startDate) return false;
      if (parsed.endDate && report.reportDate > parsed.endDate) return false;
      if (
        parsed.machine !== null &&
        parsed.machine !== undefined &&
        (report.machine ?? '') !== parsed.machine
      ) {
        return false;
      }
      if (parsed.category && report.category !== parsed.category) return false;
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function upsertReportsInPersistentCaches(
  storage: StorageLike | null,
  incomingReports: readonly HandoverReport[],
  windowStartDate: string,
  nowMs: number = Date.now()
): void {
  if (!storage || incomingReports.length === 0) return;

  const existingDash = readDashboardCache(storage, windowStartDate, {
    nowMs,
    allowExpired: true,
  });
  if (existingDash) {
    const relevant = incomingReports.filter((r) => r.reportDate >= windowStartDate);
    if (relevant.length > 0) {
      writeDashboardCache(
        storage,
        windowStartDate,
        mergeReportsById(existingDash, relevant),
        nowMs
      );
    }
  }

  const store = readHistoryStore(storage);
  if (store.entries.length > 0) {
    let anyChanged = false;
    const updatedEntries: HistoryCacheEntry[] = store.entries.map((entry) => {
      const updatedIds = entry.reports.map((rep) => {
        const replacement = incomingReports.find((inc) => inc.id === rep.id);
        return replacement ?? rep;
      });
      const matchingNew = incomingReports.filter((inc) =>
        doesReportMatchCachedHistoryKey(entry.cacheKey, inc)
      );
      const changed =
        matchingNew.length > 0 || updatedIds.some((r, idx) => r !== entry.reports[idx]);
      if (!changed) {
        return entry;
      }
      anyChanged = true;
      return {
        ...entry,
        savedAt: nowMs,
        reports: mergeReportsById(updatedIds, matchingNew),
      };
    });
    if (anyChanged) {
      writeHistoryStore(storage, updatedEntries);
    }
  }

  const existingExport = readExportCache(storage, undefined, {
    nowMs,
    allowExpired: true,
  });
  if (existingExport) {
    const updatedIds = existingExport.reports.map((rep) => {
      const replacement = incomingReports.find((inc) => inc.id === rep.id);
      return replacement ?? rep;
    });
    const matchingNew = incomingReports.filter((inc) =>
      isReportInExportWindow(inc, existingExport.window)
    );
    const changed =
      matchingNew.length > 0 ||
      updatedIds.some((r, idx) => r !== existingExport.reports[idx]);
    if (changed) {
      writeExportCache(
        storage,
        existingExport.window,
        mergeReportsById(updatedIds, matchingNew),
        nowMs
      );
    }
  }
}

export function removeReportFromPersistentCaches(
  storage: StorageLike | null,
  reportId: string,
  windowStartDate: string,
  nowMs: number = Date.now()
): void {
  if (!storage || !reportId) return;

  const existingDash = readDashboardCache(storage, windowStartDate, {
    nowMs,
    allowExpired: true,
  });
  if (existingDash) {
    writeDashboardCache(
      storage,
      windowStartDate,
      existingDash.filter((r) => r.id !== reportId),
      nowMs
    );
  }

  const store = readHistoryStore(storage);
  if (store.entries.length > 0) {
    const nextEntries = store.entries.map((entry) => ({
      ...entry,
      reports: entry.reports.filter((r) => r.id !== reportId),
    }));
    writeHistoryStore(storage, nextEntries);
  }

  const existingExport = readExportCache(storage, undefined, {
    nowMs,
    allowExpired: true,
  });
  if (existingExport) {
    const nextReports = existingExport.reports.filter((r) => r.id !== reportId);
    if (nextReports.length !== existingExport.reports.length) {
      writeExportCache(storage, existingExport.window, nextReports, nowMs);
    }
  }
}

export function clearAllPersistentCaches(storage: StorageLike | null): void {
  if (!storage) return;
  for (const key of [
    DASHBOARD_CACHE_KEY,
    ACTIVE_CASES_CACHE_KEY,
    ACTIVE_CASES_BACKFILL_FLAG_KEY,
    HISTORY_CACHE_KEY,
    EXPORT_CACHE_KEY,
    ADMIN_USERS_CACHE_KEY,
    ADMIN_PENDING_COUNT_CACHE_KEY,
    MONTHLY_BACKUP_HISTORY_CACHE_KEY,
    MONTH_END_ACTIVITY_CACHE_KEY,
  ]) {
    try {
      storage.removeItem(key);
    } catch {
      // Abaikan
    }
  }
}

export interface CachedAdminUser extends UserProfile {
  createdAt: string;
  updatedAt: string;
}

export function readAdminUsersCache(
  storage: StorageLike | null,
  options?: { nowMs?: number; allowExpired?: boolean }
): CachedAdminUser[] | null {
  if (!storage) return null;
  const nowMs = options?.nowMs ?? Date.now();
  try {
    const raw = storage.getItem(ADMIN_USERS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; users?: CachedAdminUser[] };
    if (
      !parsed ||
      typeof parsed.savedAt !== 'number' ||
      !Array.isArray(parsed.users)
    ) {
      return null;
    }
    if (!options?.allowExpired && nowMs - parsed.savedAt > REPORT_CACHE_TTL_MS) {
      return null;
    }
    return parsed.users;
  } catch {
    return null;
  }
}

export function writeAdminUsersCache(
  storage: StorageLike | null,
  users: readonly CachedAdminUser[],
  nowMs: number = Date.now()
): void {
  if (!storage) return;
  try {
    storage.setItem(
      ADMIN_USERS_CACHE_KEY,
      JSON.stringify({ savedAt: nowMs, users: [...users] })
    );
  } catch {
    // Abaikan
  }
}

export function readAdminPendingCountCache(
  storage: StorageLike | null,
  options?: { nowMs?: number; allowExpired?: boolean }
): number | null {
  if (!storage) return null;
  const nowMs = options?.nowMs ?? Date.now();
  try {
    const raw = storage.getItem(ADMIN_PENDING_COUNT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; count?: number };
    if (
      !parsed ||
      typeof parsed.savedAt !== 'number' ||
      typeof parsed.count !== 'number'
    ) {
      return null;
    }
    if (!options?.allowExpired && nowMs - parsed.savedAt > REPORT_CACHE_TTL_MS) {
      return null;
    }
    return parsed.count;
  } catch {
    return null;
  }
}

export function writeAdminPendingCountCache(
  storage: StorageLike | null,
  count: number,
  nowMs: number = Date.now()
): void {
  if (!storage) return;
  try {
    storage.setItem(
      ADMIN_PENDING_COUNT_CACHE_KEY,
      JSON.stringify({ savedAt: nowMs, count })
    );
  } catch {
    // Abaikan
  }
}

export function readMonthlyBackupHistoryCache<T>(
  storage: StorageLike | null,
  userId: string,
  options?: { nowMs?: number; allowExpired?: boolean }
): Record<string, T> | null {
  if (!storage || !userId) return null;
  const nowMs = options?.nowMs ?? Date.now();
  try {
    const raw = storage.getItem(MONTHLY_BACKUP_HISTORY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      userId?: string;
      savedAt?: number;
      entries?: Record<string, T>;
    };
    if (
      !parsed ||
      parsed.userId !== userId ||
      typeof parsed.savedAt !== 'number' ||
      !parsed.entries ||
      typeof parsed.entries !== 'object'
    ) {
      return null;
    }
    if (!options?.allowExpired && nowMs - parsed.savedAt > REPORT_CACHE_TTL_MS) {
      return null;
    }
    return parsed.entries;
  } catch {
    return null;
  }
}

export function writeMonthlyBackupHistoryCache<T>(
  storage: StorageLike | null,
  userId: string,
  entries: Record<string, T>,
  nowMs: number = Date.now()
): void {
  if (!storage || !userId) return;
  try {
    storage.setItem(
      MONTHLY_BACKUP_HISTORY_CACHE_KEY,
      JSON.stringify({ userId, savedAt: nowMs, entries })
    );
  } catch {
    // Abaikan
  }
}

export interface CachedMonthEndActivity {
  yearMonth: string;
  hasLastDayActivity: boolean;
  latestShift3TimestampMs?: number | null;
}

export function readMonthEndActivityCache(
  storage: StorageLike | null,
  yearMonth: string,
  options?: { nowMs?: number }
): CachedMonthEndActivity | null {
  if (!storage) return null;
  const nowMs = options?.nowMs ?? Date.now();
  try {
    const raw = storage.getItem(MONTH_END_ACTIVITY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      savedAt?: number;
      signal?: CachedMonthEndActivity;
    };
    if (
      !parsed ||
      typeof parsed.savedAt !== 'number' ||
      !parsed.signal ||
      parsed.signal.yearMonth !== yearMonth
    ) {
      return null;
    }
    if (nowMs - parsed.savedAt > MONTH_END_ACTIVITY_CACHE_TTL_MS) {
      return null;
    }
    return parsed.signal;
  } catch {
    return null;
  }
}

export function writeMonthEndActivityCache(
  storage: StorageLike | null,
  signal: CachedMonthEndActivity,
  nowMs: number = Date.now()
): void {
  if (!storage) return;
  try {
    storage.setItem(
      MONTH_END_ACTIVITY_CACHE_KEY,
      JSON.stringify({ savedAt: nowMs, signal })
    );
  } catch {
    // Abaikan
  }
}

export function clearMonthEndActivityCache(storage: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.removeItem(MONTH_END_ACTIVITY_CACHE_KEY);
  } catch {
    // Abaikan
  }
}
