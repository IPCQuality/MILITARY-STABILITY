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

export function serializeReportForActiveCase(
  report: HandoverReport
): Record<string, unknown> {
  const cleanUpdatedBy = (report.updatedBy ?? '').trim().slice(0, 128);
  const cleanUpdatedByName = (report.updatedByName ?? '').trim().slice(0, 120);
  const cleanVariant = (report.variant ?? '').trim().slice(0, 200);
  const cleanLeakLine = (report.leakLine ?? '').trim().slice(0, 200);

  const item: Record<string, unknown> = {
    id: report.id,
    reportDate: report.reportDate,
    shift: report.shift,
    category: report.category,
    machine: (report.machine ?? '').trim().slice(0, 64),
    information: (report.information ?? '-').trim().slice(0, 2000) || '-',
    followUp: (report.followUp ?? '').slice(0, 2000),
    palletLocation: (report.palletLocation ?? '').slice(0, 200),
    isCompleted: Boolean(report.isCompleted),
    createdBy: (report.createdBy || 'system').slice(0, 128),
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
    item.routineStabilityPercent = report.routineStabilityPercent;
  }
  if (typeof report.isRepairStart === 'boolean') {
    item.isRepairStart = report.isRepairStart;
  }
  if (report.activityStage) {
    item.activityStage = report.activityStage;
  }
  if (typeof report.militaryRound === 'number') {
    item.militaryRound = report.militaryRound;
  }
  if (report.militaryStatus) {
    item.militaryStatus = report.militaryStatus;
  }
  if (typeof report.militaryLeakBoxes === 'number') {
    item.militaryLeakBoxes = report.militaryLeakBoxes;
  }
  if (report.stabilityPhase) {
    item.stabilityPhase = report.stabilityPhase;
  }
  if (report.stabilityStatus) {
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
  return {
    id: snapshot.id,
    workspaceId: WORKSPACE_ID,
    category: snapshot.category,
    machine: snapshot.machine,
    latestReportDate: snapshot.latestReportDate,
    reports: snapshot.reports.slice(0, 10).map(serializeReportForActiveCase),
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
