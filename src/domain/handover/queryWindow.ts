import {
  CATEGORIES,
  MACHINE_OPTIONS,
  SHIFTS,
  type CategoryType,
  type HandoverReport,
  type HistoryFilters,
  type ShiftType,
} from '../../shared/types/handover';
import { getOperationalDateString, getTodayDateString } from './handoverLogic';

export const DASHBOARD_WINDOW_DAYS = 7;
export const DASHBOARD_QUERY_LIMIT = 100;
export const HISTORY_DEFAULT_DAYS = 7;
export const HISTORY_QUERY_LIMIT = 50;
export const HISTORY_SEARCH_LIMIT = 40;
export const HISTORY_DATE_RANGE_LIMIT = 100;
export const EXPORT_DEFAULT_DAYS = 30;
export const EXPORT_QUERY_LIMIT = 250;

function shiftDateDays(baseYmd: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(baseYmd);
  if (!match) return baseYmd;
  const dt = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]) + deltaDays,
    0,
    0,
    0,
    0
  );
  return getTodayDateString(dt);
}

export function getDashboardWindowStartDate(now: Date = new Date()): string {
  const operationalToday = getOperationalDateString(now);
  return shiftDateDays(operationalToday, -(DASHBOARD_WINDOW_DAYS - 1));
}

export function getRecentDashboardSyncStartDate(now: Date = new Date()): string {
  const operationalToday = getOperationalDateString(now);
  return shiftDateDays(operationalToday, -1);
}

export function getHistoryDefaultDateRange(now: Date = new Date()): {
  startDate: string;
  endDate: string;
} {
  const endDate = getOperationalDateString(now);
  const startDate = shiftDateDays(endDate, -(HISTORY_DEFAULT_DAYS - 1));
  return { startDate, endDate };
}

export function getExportDefaultDateRange(now: Date = new Date()): {
  startDate: string;
  endDate: string;
} {
  const operationalToday = getOperationalDateString(now);
  const [yearStr, monthStr] = operationalToday.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!year || !month) {
    const endDate = operationalToday;
    const startDate = shiftDateDays(endDate, -(EXPORT_DEFAULT_DAYS - 1));
    return { startDate, endDate };
  }
  const firstDay = new Date(year, month - 1, 1, 0, 0, 0, 0);
  const lastDay = new Date(year, month, 0, 0, 0, 0, 0);
  return {
    startDate: getTodayDateString(firstDay),
    endDate: getTodayDateString(lastDay),
  };
}

export interface ExportQueryWindow {
  startDate: string;
  endDate: string;
  machine: string;
  category: CategoryType | 'ALL';
}

export function isExportFilterCoveredByFetchedRange(
  draft: ExportQueryWindow,
  fetched: ExportQueryWindow | null,
  fetchedCount?: number
): boolean {
  if (!fetched) return false;

  const isTruncated =
    typeof fetchedCount === 'number' && fetchedCount >= EXPORT_QUERY_LIMIT;

  if (fetched.machine !== 'ALL' && draft.machine !== fetched.machine) {
    return false;
  }
  if (isTruncated && draft.machine !== fetched.machine) {
    return false;
  }

  if (fetched.category !== 'ALL' && draft.category !== fetched.category) {
    return false;
  }
  if (isTruncated && draft.category !== fetched.category) {
    return false;
  }

  if (fetched.startDate) {
    if (!draft.startDate || draft.startDate < fetched.startDate) {
      return false;
    }
    if (isTruncated && draft.startDate !== fetched.startDate) {
      return false;
    }
  } else if (isTruncated && draft.startDate) {
    return false;
  }

  if (fetched.endDate) {
    if (!draft.endDate || draft.endDate > fetched.endDate) {
      return false;
    }
    if (isTruncated && draft.endDate !== fetched.endDate) {
      return false;
    }
  } else if (isTruncated && draft.endDate) {
    return false;
  }

  return true;
}

export function isReportInExportWindow(
  report: HandoverReport,
  win: ExportQueryWindow
): boolean {
  if (win.startDate && report.reportDate < win.startDate) return false;
  if (win.endDate && report.reportDate > win.endDate) return false;
  if (win.category !== 'ALL' && report.category !== win.category) return false;
  if (win.machine !== 'ALL') {
    const machineTarget =
      win.machine === '__UMUM__' ? '' : win.machine.trim().toUpperCase();
    const reportMachine = (report.machine ?? '').trim().toUpperCase();
    if (reportMachine !== machineTarget) return false;
  }
  return true;
}

export function areExportWindowsEqual(
  a: ExportQueryWindow | null,
  b: ExportQueryWindow | null
): boolean {
  if (!a || !b) return false;
  return (
    a.startDate === b.startDate &&
    a.endDate === b.endDate &&
    a.machine === b.machine &&
    a.category === b.category
  );
}

export function createDefaultHistoryFilters(): HistoryFilters {
  return {
    date: '',
    startDate: '',
    endDate: '',
    shift: 'ALL',
    category: 'ALL',
    machine: 'ALL',
    status: 'ALL',
    keyword: '',
  };
}

export function resolveMachineFromKeyword(rawKeyword: string): string | undefined {
  const kw = rawKeyword.trim().toLowerCase();
  if (!kw || kw.length < 3) return undefined;

  const exact = MACHINE_OPTIONS.find((m) => m.toLowerCase() === kw);
  if (exact) return exact;

  // Cocokkan awalan unik, misal "AST 50" -> tidak ambigu jika hanya 1 kandidat, atau skip bila banyak
  const matches = MACHINE_OPTIONS.filter((m) => m.toLowerCase().includes(kw));
  if (matches.length === 1) {
    return matches[0];
  }

  return undefined;
}

export function resolveCategoryFromKeyword(
  rawKeyword: string
): CategoryType | undefined {
  const kw = rawKeyword.trim().toLowerCase();
  if (!kw || kw.length < 4) return undefined;
  const matches = CATEGORIES.filter((c) => c.toLowerCase().includes(kw));
  return matches.length === 1 ? matches[0] : undefined;
}

export interface HistoryQueryPlan {
  mode: 'default_7d' | 'date_range' | 'targeted_search';
  startDate?: string;
  endDate?: string;
  exactDate?: string;
  machine?: string;
  category?: CategoryType;
  shift?: ShiftType;
  limitCount: number;
  hasExplicitDateFilter: boolean;
  cacheKey: string;
}

export function buildHistoryQueryPlan(
  filters: HistoryFilters,
  now: Date = new Date()
): HistoryQueryPlan {
  const defaultRange = getHistoryDefaultDateRange(now);
  const legacyDate = (filters.date ?? '').trim();
  const startDate = (filters.startDate ?? '').trim();
  const endDate = (filters.endDate ?? '').trim();
  const keyword = (filters.keyword ?? '').trim();
  const machineFilter = (filters.machine ?? 'ALL').trim();
  const hasExplicitDateFilter = Boolean(legacyDate || startDate || endDate);
  const hasCategoryFilter = filters.category !== 'ALL';
  const hasMachineFilter = Boolean(machineFilter && machineFilter !== 'ALL');

  const resolvedMachine = hasMachineFilter
    ? machineFilter === '__UMUM__'
      ? ''
      : machineFilter
    : keyword
      ? resolveMachineFromKeyword(keyword)
      : undefined;

  const resolvedCategory = hasCategoryFilter
    ? filters.category !== 'ALL'
      ? filters.category
      : undefined
    : keyword
      ? resolveCategoryFromKeyword(keyword)
      : undefined;

  const resolvedShift =
    filters.shift !== 'ALL'
      ? filters.shift
      : SHIFTS.find((s) => s.toLowerCase() === keyword.toLowerCase());

  // 1. Jika user mencari dengan keyword dan tidak mengunci tanggal -> pakai query tertarget (tidak memuat seluruh koleksi)
  if (keyword && !hasExplicitDateFilter) {
    const cacheKey = JSON.stringify({
      mode: 'targeted_search',
      machine: resolvedMachine ?? null,
      category: resolvedCategory ?? null,
      shift: resolvedShift ?? null,
      kw: resolvedMachine || resolvedCategory || resolvedShift ? '' : keyword.toLowerCase(),
    });
    return {
      mode: 'targeted_search',
      machine: resolvedMachine,
      category: resolvedCategory,
      shift: resolvedShift,
      limitCount: HISTORY_SEARCH_LIMIT,
      hasExplicitDateFilter: false,
      cacheKey,
    };
  }

  // 2. Jika user memilih tanggal tunggal (legacyDate) atau rentang tanggal (Dari / S/d)
  if (hasExplicitDateFilter) {
    const cacheKey = JSON.stringify({
      mode: 'date_range',
      exactDate: legacyDate || null,
      startDate: startDate || null,
      endDate: endDate || null,
      machine: resolvedMachine ?? null,
      category: resolvedCategory ?? null,
    });
    return {
      mode: 'date_range',
      exactDate: legacyDate || undefined,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      machine: resolvedMachine,
      category: resolvedCategory,
      shift: resolvedShift,
      limitCount: HISTORY_DATE_RANGE_LIMIT,
      hasExplicitDateFilter: true,
      cacheKey,
    };
  }

  // 3. Jika tidak ada tanggal & tidak ada keyword (misal baru masuk Riwayat atau filter mesin/kategori saja) -> batasi 7 hari terakhir
  const cacheKey = JSON.stringify({
    mode: 'default_7d',
    startDate: defaultRange.startDate,
    endDate: defaultRange.endDate,
    machine: resolvedMachine ?? null,
    category: resolvedCategory ?? null,
  });
  return {
    mode: 'default_7d',
    startDate: defaultRange.startDate,
    endDate: defaultRange.endDate,
    machine: resolvedMachine,
    category: resolvedCategory,
    shift: resolvedShift,
    limitCount: HISTORY_QUERY_LIMIT,
    hasExplicitDateFilter: false,
    cacheKey,
  };
}

export function mergeReportsById(
  baseList: readonly HandoverReport[],
  incomingList: readonly HandoverReport[]
): HandoverReport[] {
  const byId = new Map<string, HandoverReport>();
  for (const item of baseList) {
    byId.set(item.id, item);
  }
  for (const item of incomingList) {
    byId.set(item.id, item);
  }
  return Array.from(byId.values()).sort((a, b) => {
    if (a.reportDate !== b.reportDate) {
      return b.reportDate.localeCompare(a.reportDate);
    }
    const updatedDiff =
      (new Date(b.updatedAt).getTime() || 0) -
      (new Date(a.updatedAt).getTime() || 0);
    if (updatedDiff !== 0) {
      return updatedDiff;
    }
    const shiftDiff = SHIFTS.indexOf(b.shift) - SHIFTS.indexOf(a.shift);
    if (shiftDiff !== 0) {
      return shiftDiff;
    }
    return a.id.localeCompare(b.id);
  });
}

export function reconcileRecentDashboardDelta(
  prevReports: readonly HandoverReport[],
  options: {
    deltaReports: readonly HandoverReport[];
    recentStartDate: string;
    windowStartDate: string;
    canReconcileDeletions: boolean;
  }
): HandoverReport[] {
  const { deltaReports, recentStartDate, windowStartDate, canReconcileDeletions } = options;

  if (canReconcileDeletions) {
    const olderWindowReports = prevReports.filter(
      (r) => r.reportDate >= windowStartDate && r.reportDate < recentStartDate
    );
    return mergeReportsById(olderWindowReports, deltaReports);
  }

  const inWindowPrev = prevReports.filter((r) => r.reportDate >= windowStartDate);
  return mergeReportsById(inWindowPrev, deltaReports);
}

export function areReportListsEquivalent(
  prevReports: readonly HandoverReport[],
  nextReports: readonly HandoverReport[]
): boolean {
  if (prevReports.length !== nextReports.length) return false;
  for (let i = 0; i < prevReports.length; i += 1) {
    const a = prevReports[i];
    const b = nextReports[i];
    if (
      a.id !== b.id ||
      a.updatedAt !== b.updatedAt ||
      a.reportDate !== b.reportDate ||
      a.shift !== b.shift ||
      a.category !== b.category ||
      a.machine !== b.machine ||
      a.information !== b.information ||
      a.isCompleted !== b.isCompleted ||
      a.activityStage !== b.activityStage
    ) {
      return false;
    }
  }
  return true;
}
