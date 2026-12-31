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

const VALID_DASHBOARD_CATEGORIES = new Set<string>(DASHBOARD_CATEGORIES);
const VALID_SHIFTS_FOR_ACTIVE = new Set(['Shift 1', 'Shift 2', 'Shift 3']);
const ACTIVE_REPORT_REQUIRED_KEYS = [
  'id',
  'reportDate',
  'shift',
  'category',
  'machine',
  'information',
  'followUp',
  'palletLocation',
  'isCompleted',
  'createdBy',
  'createdByName',
  'createdAt',
  'updatedAt',
];
const ACTIVE_REPORT_ALLOWED_KEYS = new Set([
  ...ACTIVE_REPORT_REQUIRED_KEYS,
  'variant',
  'routineStabilityPercent',
  'isRepairStart',
  'activityStage',
  'militaryRound',
  'militaryStatus',
  'militaryLeakBoxes',
  'stabilityPhase',
  'stabilityStatus',
  'leakLine',
  'updatedBy',
  'updatedByName',
]);
const ACTIVE_CASE_KEYS = [
  'id',
  'workspaceId',
  'category',
  'machine',
  'latestReportDate',
  'reports',
  'updatedBy',
  'updatedByName',
  'updatedAt',
];

export function inspectActiveCaseWriteFailure(params: {
  caseId: string;
  opData: Record<string, unknown>;
  existingData: Record<string, unknown> | null | undefined;
  authUid: string | null;
}): { issues: string[]; r0Summary: Record<string, unknown> | null; topChecks: Record<string, unknown> } {
  const { caseId, opData, existingData, authUid } = params;
  const issues: string[] = [];

  if (!FIRESTORE_SAFE_ID_REGEX.test(caseId)) issues.push('caseId_invalid');
  const keys = Object.keys(opData);
  const missingTop = ACTIVE_CASE_KEYS.filter((k) => !(k in opData));
  const extraTop = keys.filter((k) => !ACTIVE_CASE_KEYS.includes(k));
  if (missingTop.length > 0) issues.push(`missing_top:${missingTop.join(',')}`);
  if (extraTop.length > 0) issues.push(`extra_top:${extraTop.join(',')}`);

  if (opData.id !== caseId) issues.push('id_mismatch');
  if (opData.workspaceId !== WORKSPACE_ID) issues.push('ws_mismatch');
  if (typeof opData.category !== 'string' || !VALID_DASHBOARD_CATEGORIES.has(opData.category)) {
    issues.push('cat_invalid');
  }
  if (typeof opData.machine !== 'string' || opData.machine.length > 64) {
    issues.push('mach_invalid');
  }
  if (typeof opData.latestReportDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(opData.latestReportDate)) {
    issues.push('latestDate_invalid');
  }
  if (typeof opData.updatedBy !== 'string' || !FIRESTORE_SAFE_ID_REGEX.test(opData.updatedBy)) {
    issues.push('updatedBy_invalid');
  }
  if (authUid && opData.updatedBy !== authUid) {
    issues.push('updatedBy_ne_auth');
  }
  if (
    typeof opData.updatedByName !== 'string' ||
    opData.updatedByName.length < 1 ||
    opData.updatedByName.length > 120
  ) {
    issues.push('updatedByName_invalid');
  }

  if (existingData) {
    if (
      typeof existingData.category === 'string' &&
      VALID_DASHBOARD_CATEGORIES.has(existingData.category) &&
      opData.category !== existingData.category
    ) {
      issues.push('existing_cat_mismatch');
    }
    if (
      typeof existingData.machine === 'string' &&
      typeof opData.machine === 'string' &&
      opData.machine.toLowerCase() !== existingData.machine.toLowerCase()
    ) {
      issues.push('existing_mach_mismatch');
    }
  }

  const reports = opData.reports;
  let r0Summary: Record<string, unknown> | null = null;
  if (!Array.isArray(reports) || reports.length < 1 || reports.length > 10) {
    issues.push('reports_size_invalid');
  } else {
    const r0 = reports[0] as Record<string, unknown>;
    if (!r0 || typeof r0 !== 'object') {
      issues.push('r0_not_map');
    } else {
      const r0Missing = ACTIVE_REPORT_REQUIRED_KEYS.filter((k) => !(k in r0));
      const r0Extra = Object.keys(r0).filter((k) => !ACTIVE_REPORT_ALLOWED_KEYS.has(k));
      if (r0Missing.length > 0) issues.push(`r0_missing:${r0Missing.join(',')}`);
      if (r0Extra.length > 0) issues.push(`r0_extra:${r0Extra.join(',')}`);
      if (typeof r0.id !== 'string' || !FIRESTORE_SAFE_ID_REGEX.test(r0.id)) issues.push('r0_id');
      if (typeof r0.reportDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r0.reportDate)) issues.push('r0_date');
      if (typeof r0.shift !== 'string' || !VALID_SHIFTS_FOR_ACTIVE.has(r0.shift)) issues.push('r0_shift');
      if (typeof r0.category !== 'string' || !VALID_DASHBOARD_CATEGORIES.has(r0.category)) issues.push('r0_cat');
      if (r0.category !== opData.category) issues.push('r0_cat_ne_top');
      if (typeof r0.machine !== 'string' || r0.machine.length > 64) issues.push('r0_mach');
      if (
        typeof r0.machine === 'string' &&
        typeof opData.machine === 'string' &&
        r0.machine.toLowerCase() !== opData.machine.toLowerCase()
      ) {
        issues.push('r0_mach_ne_top');
      }
      if (typeof r0.information !== 'string' || r0.information.length < 1 || r0.information.length > 2000) issues.push('r0_info');
      if (typeof r0.followUp !== 'string' || r0.followUp.length > 2000) issues.push('r0_followUp');
      if (typeof r0.palletLocation !== 'string' || r0.palletLocation.length > 200) issues.push('r0_pallet');
      if ('variant' in r0 && (typeof r0.variant !== 'string' || r0.variant.length > 200)) issues.push('r0_variant');
      if (
        'routineStabilityPercent' in r0 &&
        (typeof r0.routineStabilityPercent !== 'number' || r0.routineStabilityPercent < 0 || r0.routineStabilityPercent > 100)
      ) {
        issues.push('r0_pct');
      }
      if (typeof r0.isCompleted !== 'boolean') issues.push('r0_isCompleted');
      if ('isRepairStart' in r0 && typeof r0.isRepairStart !== 'boolean') issues.push('r0_isRepairStart');
      if ('activityStage' in r0 && (typeof r0.activityStage !== 'string' || !VALID_ACTIVE_STAGES.has(r0.activityStage))) {
        issues.push('r0_stage');
      }
      if (
        'militaryRound' in r0 &&
        (typeof r0.militaryRound !== 'number' || !Number.isInteger(r0.militaryRound) || r0.militaryRound < 1 || r0.militaryRound > 50)
      ) {
        issues.push('r0_milRound');
      }
      if ('militaryStatus' in r0 && (typeof r0.militaryStatus !== 'string' || !VALID_MILITARY_STATUSES.has(r0.militaryStatus))) {
        issues.push('r0_milStatus');
      }
      if (
        'militaryLeakBoxes' in r0 &&
        (typeof r0.militaryLeakBoxes !== 'number' || !Number.isInteger(r0.militaryLeakBoxes) || r0.militaryLeakBoxes < 0 || r0.militaryLeakBoxes > 500)
      ) {
        issues.push('r0_milBoxes');
      }
      if ('stabilityPhase' in r0 && (typeof r0.stabilityPhase !== 'string' || !VALID_STABILITY_PHASES.has(r0.stabilityPhase))) {
        issues.push('r0_stabPhase');
      }
      if ('stabilityStatus' in r0 && (typeof r0.stabilityStatus !== 'string' || !VALID_STABILITY_STATUSES.has(r0.stabilityStatus))) {
        issues.push('r0_stabStatus');
      }
      if ('leakLine' in r0 && (typeof r0.leakLine !== 'string' || r0.leakLine.length > 200)) issues.push('r0_leakLine');
      if (typeof r0.createdBy !== 'string' || !FIRESTORE_SAFE_ID_REGEX.test(r0.createdBy)) issues.push('r0_cBy');
      if (typeof r0.createdByName !== 'string' || r0.createdByName.length < 1 || r0.createdByName.length > 120) issues.push('r0_cName');
      if ('updatedBy' in r0 && (typeof r0.updatedBy !== 'string' || !FIRESTORE_SAFE_ID_REGEX.test(r0.updatedBy))) issues.push('r0_uBy');
      if ('updatedByName' in r0 && (typeof r0.updatedByName !== 'string' || r0.updatedByName.length > 120)) issues.push('r0_uName');
      if (typeof r0.createdAt !== 'string' || r0.createdAt.length > 64) issues.push('r0_cAt');
      if (typeof r0.updatedAt !== 'string' || r0.updatedAt.length > 64) issues.push('r0_uAt');

      r0Summary = {
        cat: r0.category ?? null,
        mach: r0.machine ?? null,
        machLen: typeof r0.machine === 'string' ? r0.machine.length : -1,
        idLen: typeof r0.id === 'string' ? r0.id.length : -1,
        date: r0.reportDate,
        sh: r0.shift,
        stg: r0.activityStage,
        mRnd: r0.militaryRound,
        mRndInt: Number.isInteger(r0.militaryRound),
        mSt: r0.militaryStatus,
        mBx: r0.militaryLeakBoxes,
        mBxInt: Number.isInteger(r0.militaryLeakBoxes),
        isComp: r0.isCompleted,
        isRepStart: r0.isRepairStart,
        varLen: typeof r0.variant === 'string' ? r0.variant.length : null,
        leakLen: typeof r0.leakLine === 'string' ? r0.leakLine.length : null,
        infoLen: typeof r0.information === 'string' ? r0.information.length : -1,
        fuLen: typeof r0.followUp === 'string' ? r0.followUp.length : -1,
        cAtLen: typeof r0.createdAt === 'string' ? r0.createdAt.length : -1,
        uAtLen: typeof r0.updatedAt === 'string' ? r0.updatedAt.length : -1,
        cByOk: typeof r0.createdBy === 'string' && FIRESTORE_SAFE_ID_REGEX.test(r0.createdBy),
        uByOk: !('updatedBy' in r0) || (typeof r0.updatedBy === 'string' && FIRESTORE_SAFE_ID_REGEX.test(r0.updatedBy)),
        kCount: Object.keys(r0).length,
      };
    }
  }

  return {
    issues,
    r0Summary,
    topChecks: {
      uidOk: authUid ? opData.updatedBy === authUid : null,
      uNameLen: typeof opData.updatedByName === 'string' ? opData.updatedByName.length : -1,
      date: opData.latestReportDate,
      rCount: Array.isArray(reports) ? reports.length : -1,
      opKeys: keys.sort(),
      exKeys: existingData ? Object.keys(existingData).sort() : null,
      exIdOk: existingData ? existingData.id === caseId : null,
      exWsOk: existingData ? existingData.workspaceId === WORKSPACE_ID : null,
      existingExists: Boolean(existingData),
      existingCat: existingData?.category ?? null,
      existingMach: existingData?.machine ?? null,
      opCat: opData.category ?? null,
      opMach: opData.machine ?? null,
    },
  };
}
