import {
  DASHBOARD_CATEGORIES,
  type CategoryType,
  type HandoverReport,
  type UserProfile,
} from '../../shared/types/handover';
import {
  compareReportsChronologically,
  getShiftSlotRank,
} from './handoverLogic';
import { mergeReportsById } from './queryWindow';

export const WORKSPACE_ID = 'military-stability';
export const ACTIVE_CASES_BACKFILL_META_ID = 'active_cases_sync_v1';

export interface ActiveCaseSnapshot {
  id: string;
  category: CategoryType;
  machine: string;
  latestReportDate: string;
  reports: HandoverReport[];
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function sanitizeIdPart(raw: string, maxLen: number): string {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-')
    .replace(/[^A-Z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return (cleaned || 'UMUM').slice(0, maxLen);
}

export function isDashboardTrackableCategory(category: CategoryType): boolean {
  return (DASHBOARD_CATEGORIES as readonly string[]).includes(category);
}

export function buildActiveCaseDocId(
  category: CategoryType,
  machine?: string | null
): string {
  const normalizedCat = category.trim();
  const normalizedMachine = (machine ?? '').trim().toUpperCase() || '__UMUM__';
  const catSlug = sanitizeIdPart(normalizedCat, 32);
  const machineSlug = sanitizeIdPart(normalizedMachine === '__UMUM__' ? 'UMUM' : normalizedMachine, 48);
  const hash = fnv1aHex(`${normalizedCat}::${normalizedMachine}`);
  return `${catSlug}__${machineSlug}__${hash}`.slice(0, 128);
}

const FIRESTORE_SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_ACTIVE_STAGES = new Set(['OH', 'REPAIR', 'MILITARY', 'STABILITY']);
const VALID_MILITARY_STATUSES = new Set(['PENDING', 'OK', 'LEAK']);
const VALID_STABILITY_PHASES = new Set(['4_HOURS', '8_HOURS', '4_AND_8_HOURS']);
const VALID_STABILITY_STATUSES = new Set(['PENDING', 'OK', 'LEAK']);

function sanitizeFirestoreId(raw: string | null | undefined, fallback: string): string {
  const trimmed = (raw ?? '').trim().slice(0, 128);
  if (FIRESTORE_SAFE_ID_REGEX.test(trimmed)) return trimmed;
  const cleaned = trimmed.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 128);
  return FIRESTORE_SAFE_ID_REGEX.test(cleaned) ? cleaned : fallback;
}

export function serializeReportForActiveCase(
  report: HandoverReport
): Record<string, unknown> {
  const rawUpdatedBy = (report.updatedBy ?? '').trim().slice(0, 128);
  const cleanUpdatedBy = FIRESTORE_SAFE_ID_REGEX.test(rawUpdatedBy) ? rawUpdatedBy : '';
  const cleanUpdatedByName = (report.updatedByName ?? '').trim().slice(0, 120);
  const cleanVariant = (report.variant ?? '').trim().slice(0, 200);
  const cleanLeakLine = (report.leakLine ?? '').trim().slice(0, 200);
  const cleanReportDate = /^\d{4}-\d{2}-\d{2}$/.test((report.reportDate ?? '').trim())
    ? report.reportDate.trim()
    : '1970-01-01';
  const cleanShift =
    report.shift === 'Shift 1' || report.shift === 'Shift 2' || report.shift === 'Shift 3'
      ? report.shift
      : 'Shift 1';

  const item: Record<string, unknown> = {
    id: sanitizeFirestoreId(report.id, 'report'),
    reportDate: cleanReportDate,
    shift: cleanShift,
    category: report.category,
    machine: (report.machine ?? '').trim().slice(0, 64),
    information: (report.information ?? '-').trim().slice(0, 2000) || '-',
    followUp: (report.followUp ?? '').slice(0, 2000),
    palletLocation: (report.palletLocation ?? '').slice(0, 200),
    isCompleted: Boolean(report.isCompleted),
    createdBy: sanitizeFirestoreId(report.createdBy, 'system'),
    createdByName: (report.createdByName || 'Pengawas').trim().slice(0, 120) || 'Pengawas',
    createdAt: String(report.createdAt || new Date().toISOString()).slice(0, 64),
    updatedAt: String(report.updatedAt || report.createdAt || new Date().toISOString()).slice(0, 64),
  };

  if (cleanVariant) {
    item.variant = cleanVariant;
  }
  if (
    typeof report.routineStabilityPercent === 'number' &&
    Number.isFinite(report.routineStabilityPercent)
  ) {
    item.routineStabilityPercent = Math.min(100, Math.max(0, report.routineStabilityPercent));
  }
  if (typeof report.isRepairStart === 'boolean') {
    item.isRepairStart = report.isRepairStart;
  }
  if (report.activityStage && VALID_ACTIVE_STAGES.has(report.activityStage)) {
    item.activityStage = report.activityStage;
  }
  if (
    typeof report.militaryRound === 'number' &&
    Number.isFinite(report.militaryRound) &&
    Math.round(report.militaryRound) >= 1
  ) {
    item.militaryRound = Math.min(50, Math.max(1, Math.round(report.militaryRound)));
  }
  if (report.militaryStatus && VALID_MILITARY_STATUSES.has(report.militaryStatus)) {
    item.militaryStatus = report.militaryStatus;
  }
  if (
    typeof report.militaryLeakBoxes === 'number' &&
    Number.isFinite(report.militaryLeakBoxes)
  ) {
    item.militaryLeakBoxes = Math.min(500, Math.max(0, Math.round(report.militaryLeakBoxes)));
  }
  if (report.stabilityPhase && VALID_STABILITY_PHASES.has(report.stabilityPhase)) {
    item.stabilityPhase = report.stabilityPhase;
  }
  if (report.stabilityStatus && VALID_STABILITY_STATUSES.has(report.stabilityStatus)) {
    item.stabilityStatus = report.stabilityStatus;
  }
  if (cleanLeakLine) {
    item.leakLine = cleanLeakLine;
  }
  if (cleanUpdatedBy) {
    item.updatedBy = cleanUpdatedBy;
  }
  if (cleanUpdatedByName) {
    item.updatedByName = cleanUpdatedByName;
  }

  return item;
}

export function computeActiveCaseSnapshotForGroup(
  reports: readonly HandoverReport[]
): ActiveCaseSnapshot | null {
  if (reports.length === 0) return null;

  const trackable = reports.filter((r) => isDashboardTrackableCategory(r.category));
  if (trackable.length === 0) return null;

  const sorted = [...trackable].sort(compareReportsChronologically);
  let currentEp: HandoverReport[] = [];
  let completedRank: number | null = null;

  for (const rep of sorted) {
    const repRank = getShiftSlotRank(rep.reportDate, rep.shift);
    if (completedRank !== null && repRank > completedRank) {
      currentEp = [];
      completedRank = null;
    }
    currentEp.push(rep);
    if (rep.isCompleted) {
      completedRank =
        completedRank === null ? repRank : Math.max(completedRank, repRank);
    }
  }

  if (currentEp.length === 0) return null;

  const latestReport = currentEp[currentEp.length - 1];
  const latestShiftReports = currentEp.filter(
    (r) => r.reportDate === latestReport.reportDate && r.shift === latestReport.shift
  );

  const isLatestCompleted = latestShiftReports.some((r) => Boolean(r.isCompleted));
  if (isLatestCompleted) {
    return null;
  }

  const anchorReport = currentEp[0];
  const repairStartReport = currentEp.find((r) => Boolean(r.isRepairStart)) ?? null;

  const byId = new Map<string, HandoverReport>();
  byId.set(anchorReport.id, anchorReport);
  if (repairStartReport) {
    byId.set(repairStartReport.id, repairStartReport);
  }
  for (const rep of latestShiftReports) {
    byId.set(rep.id, rep);
  }

  const compactReports = Array.from(byId.values())
    .sort(compareReportsChronologically)
    .slice(-10);

  const cleanMachine = (latestReport.machine ?? '').trim().slice(0, 64);

  return {
    id: buildActiveCaseDocId(latestReport.category, cleanMachine),
    category: latestReport.category,
    machine: cleanMachine,
    latestReportDate: latestReport.reportDate,
    reports: compactReports,
  };
}

export function buildActiveCaseSnapshotsFromReports(
  allReports: readonly HandoverReport[]
): ActiveCaseSnapshot[] {
  const groups = new Map<string, HandoverReport[]>();
  for (const rep of allReports) {
    if (!isDashboardTrackableCategory(rep.category)) continue;
    const machineKey = (rep.machine ?? '').trim().toUpperCase() || '__UMUM__';
    const key = `${rep.category}::${machineKey}`;
    const list = groups.get(key);
    if (list) {
      list.push(rep);
    } else {
      groups.set(key, [rep]);
    }
  }

  const snapshots: ActiveCaseSnapshot[] = [];
  for (const items of groups.values()) {
    const snap = computeActiveCaseSnapshotForGroup(items);
    if (snap) {
      snapshots.push(snap);
    }
  }
  return snapshots;
}

export function buildActiveCaseFirestorePayload<TStamp>(params: {
  snapshot: ActiveCaseSnapshot;
  user: Pick<UserProfile, 'id' | 'fullName'>;
  timestampSentinel: TStamp;
}): Record<string, unknown> {
  const { snapshot, user, timestampSentinel } = params;
  const actorName = (user.fullName || 'Pengawas').trim().slice(0, 120) || 'Pengawas';
  const serializedReports = snapshot.reports.slice(0, 10).map(serializeReportForActiveCase);
  const rawLatestDate = (snapshot.latestReportDate ?? '').trim();
  const cleanLatestDate = /^\d{4}-\d{2}-\d{2}$/.test(rawLatestDate)
    ? rawLatestDate
    : String(serializedReports[0]?.reportDate ?? '1970-01-01');
  return {
    id: snapshot.id,
    workspaceId: WORKSPACE_ID,
    category: snapshot.category,
    machine: snapshot.machine,
    latestReportDate: cleanLatestDate,
    reports: serializedReports,
    updatedBy: user.id,
    updatedByName: actorName,
    updatedAt: timestampSentinel,
  };
}

export function flattenActiveCaseSnapshots(
  snapshots: readonly Pick<ActiveCaseSnapshot, 'reports'>[]
): HandoverReport[] {
  const all: HandoverReport[] = [];
  for (const snap of snapshots) {
    for (const rep of snap.reports) {
      all.push(rep);
    }
  }
  return mergeReportsById([], all);
}
