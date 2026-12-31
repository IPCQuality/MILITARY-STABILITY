import type {
  HandoverFormInput,
  HandoverReport,
  UserProfile,
} from '../../shared/types/handover';
import {
  dedupeInfoAndFollowUp,
  validateHandoverInput,
} from './handoverLogic';

export const WORKSPACE_ID = 'military-stability';

export function sanitizeMachineForDocId(machine?: string | null): string {
  const trimmed = (machine ?? '').trim();
  if (!trimmed) return 'UMUM';
  const cleaned = trimmed
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || 'UMUM';
}

export function formatTimeForDocId(now: Date = new Date()): string {
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${hh}${mm}${ss}`;
}

export function formatDateToDdmmyyyy(
  reportDate: string,
  fallbackNow: Date = new Date()
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((reportDate ?? '').trim());
  if (match) {
    return `${match[3]}${match[2]}${match[1]}`;
  }
  const dd = String(fallbackNow.getDate()).padStart(2, '0');
  const mm = String(fallbackNow.getMonth() + 1).padStart(2, '0');
  const yyyy = String(fallbackNow.getFullYear());
  return `${dd}${mm}${yyyy}`;
}

/**
 * Format ID dokumen handover_reports: namamesin_jam_tanggalbulantahun
 * Contoh: AST-50-16L_143522_15122026
 * Menambahkan akhiran -01, -02, dst hanya bila terjadi benturan di detik yang sama.
 */
export function buildHandoverReportDocId(params: {
  machine?: string | null;
  reportDate: string;
  now?: Date;
  existingIds?: ReadonlySet<string>;
}): string {
  const { machine, reportDate, now = new Date(), existingIds } = params;
  const machinePart = sanitizeMachineForDocId(machine);
  const timePart = formatTimeForDocId(now);
  const datePart = formatDateToDdmmyyyy(reportDate, now);
  const baseId = `${machinePart}_${timePart}_${datePart}`.slice(0, 120);

  if (!existingIds || !existingIds.has(baseId)) {
    return baseId;
  }

  for (let seq = 1; seq <= 999; seq += 1) {
    const candidate = `${baseId}-${String(seq).padStart(2, '0')}`.slice(0, 128);
    if (!existingIds.has(candidate)) {
      return candidate;
    }
  }

  return `${baseId}-${Date.now().toString(36)}`.slice(0, 128);
}

export function isReportLeakStage(
  input: Pick<HandoverFormInput, 'activityStage' | 'militaryStatus' | 'stabilityStatus'>
): boolean {
  return (
    (input.activityStage === 'MILITARY' && input.militaryStatus === 'LEAK') ||
    (input.activityStage === 'STABILITY' && input.stabilityStatus === 'LEAK')
  );
}

export function shouldPersistLeakLine(
  input: Pick<
    HandoverFormInput,
    'activityStage' | 'militaryStatus' | 'stabilityStatus' | 'routineStabilityPercent'
  >
): boolean {
  return (
    isReportLeakStage(input) ||
    (typeof input.routineStabilityPercent === 'number' &&
      Number.isFinite(input.routineStabilityPercent) &&
      input.routineStabilityPercent > 0)
  );
}

const FIRESTORE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export const HANDOVER_REPORT_SCHEMA_KEYS: ReadonlySet<string> = new Set([
  'id',
  'workspaceId',
  'reportDate',
  'shift',
  'category',
  'machine',
  'information',
  'followUp',
  'palletLocation',
  'variant',
  'routineStabilityPercent',
  'isCompleted',
  'isRepairStart',
  'activityStage',
  'militaryRound',
  'militaryStatus',
  'militaryLeakBoxes',
  'stabilityPhase',
  'stabilityStatus',
  'leakLine',
  'createdBy',
  'createdByName',
  'updatedBy',
  'updatedByName',
  'createdAt',
  'updatedAt',
]);

function normalizeIntegerInRange(
  value: unknown,
  min: number,
  max: number
): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined;
  }
  return Math.min(max, Math.max(min, Math.round(value)));
}

function isTimestampLike(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as { toDate?: unknown };
  return typeof candidate.toDate === 'function';
}

export function pruneNoopDeleteFields(
  updates: Record<string, unknown>,
  rawDocData: Record<string, unknown> | null | undefined,
  deleteSentinel: unknown
): Record<string, unknown> {
  if (!rawDocData || typeof rawDocData !== 'object') {
    return updates;
  }
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(updates)) {
    if (value === deleteSentinel && !(key in rawDocData)) {
      continue;
    }
    next[key] = value;
  }
  return next;
}

export interface HandoverUpdateDiagnostics {
  getDocOk: boolean;
  rawDocExists: boolean;
  rawIdMatches: boolean | null;
  rawWorkspaceMatches: boolean | null;
  rawCreatedByValid: boolean | null;
  rawCreatedByNameValid: boolean | null;
  rawCreatedAtIsTimestamp: boolean | null;
  rawExtraKeys: string[];
  rawFieldTypes: Record<string, string>;
  callerRole: string;
  callerApproval: string;
  callerCanEditAll: boolean;
  callerHasMsApp: boolean;
  callerIdMatchesAuth: boolean | null;
  isCallerOwnerOfRaw: boolean | null;
  updateKeys: string[];
  changedSummary: Record<string, string>;
  updateFieldSummary: Record<string, string>;
  repairKeys: string[];
  activeCaseOpCount: number;
  stage: 'batch' | 'isolated_report';
  issues: string[];
}

const VALID_SHIFTS = new Set(['Shift 1', 'Shift 2', 'Shift 3']);
const VALID_CATEGORIES = new Set([
  'OVERHAUL',
  'STABILITY TINGGI',
  'CASE PERBAIKAN PART',
  'COMMISSIONING / TRIAL / CHANGE OVER',
  'STABILITY RUTIN',
]);
const VALID_STAGES = new Set(['OH', 'REPAIR', 'MILITARY', 'STABILITY']);
const VALID_MILITARY_STATUSES = new Set(['PENDING', 'OK', 'LEAK']);
const VALID_STABILITY_PHASES = new Set(['4_HOURS', '8_HOURS', '4_AND_8_HOURS']);
const VALID_STABILITY_STATUSES = new Set(['PENDING', 'OK', 'LEAK']);

export function inspectHandoverUpdateFailure(params: {
  reportId: string;
  user: Pick<UserProfile, 'id' | 'role' | 'approvalStatus' | 'canEditAll' | 'allowedApps'>;
  authUid?: string | null;
  getDocOk: boolean;
  rawDocData: Record<string, unknown> | null | undefined;
  finalUpdates: Record<string, unknown>;
  repairFields: Record<string, unknown>;
  activeCaseOpCount: number;
  stage: 'batch' | 'isolated_report';
  deleteSentinel: unknown;
  timestampSentinel?: unknown;
}): HandoverUpdateDiagnostics {
  const {
    reportId,
    user,
    authUid = null,
    getDocOk,
    rawDocData,
    finalUpdates,
    repairFields,
    activeCaseOpCount,
    stage,
    deleteSentinel,
    timestampSentinel,
  } = params;

  const describeValue = (value: unknown): string => {
    if (value === deleteSentinel) return 'DELETE';
    if (timestampSentinel !== undefined && value === timestampSentinel) return 'SERVER_TS';
    if (value === null) return 'null';
    if (value === undefined) return 'undefined';
    if (typeof value === 'boolean') return `bool:${value}`;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return 'num:nonfinite';
      return `${Number.isInteger(value) ? 'int' : 'float'}:${value}`;
    }
    if (typeof value === 'string') return `str(len=${value.length})`;
    if (isTimestampLike(value)) return 'timestamp';
    if (Array.isArray(value)) return `array(len=${value.length})`;
    return `obj:${Object.keys(value as Record<string, unknown>).slice(0, 4).join(',')}`;
  };

  const issues: string[] = [];
  const rawDocExists = Boolean(rawDocData && typeof rawDocData === 'object');
  const callerRole = String(user.role || '').toLowerCase();
  const callerApproval = String(user.approvalStatus || '').toLowerCase();
  const callerCanEditAll = Boolean(user.canEditAll);
  const callerIdMatchesAuth = authUid ? user.id === authUid : null;
  if (callerIdMatchesAuth === false) issues.push('caller_uid_mismatch_auth');
  const callerHasMsApp =
    callerRole === 'admin' ||
    (Array.isArray(user.allowedApps)
      ? user.allowedApps.includes('ms')
      : callerRole === 'pengawas' || callerRole === 'supervisor');

  if (!FIRESTORE_ID_REGEX.test(reportId)) issues.push('reportId_invalid');
  if (callerApproval !== 'approved' && callerRole !== 'admin') {
    issues.push('caller_not_approved');
  }
  if (callerRole === 'tamu') issues.push('caller_is_tamu');
  if (!callerHasMsApp) issues.push('caller_missing_ms_app');

  let rawIdMatches: boolean | null = null;
  let rawWorkspaceMatches: boolean | null = null;
  let rawCreatedByValid: boolean | null = null;
  let rawCreatedByNameValid: boolean | null = null;
  let rawCreatedAtIsTimestamp: boolean | null = null;
  let isCallerOwnerOfRaw: boolean | null = null;
  let rawExtraKeys: string[] = [];

  if (!getDocOk) {
    issues.push('getDoc_failed');
  } else if (!rawDocExists) {
    issues.push('raw_doc_missing');
  } else if (rawDocData) {
    rawIdMatches = typeof rawDocData.id === 'string' && rawDocData.id === reportId;
    rawWorkspaceMatches = rawDocData.workspaceId === WORKSPACE_ID;
    const rawCreatedBy =
      typeof rawDocData.createdBy === 'string' ? rawDocData.createdBy : '';
    rawCreatedByValid = FIRESTORE_ID_REGEX.test(rawCreatedBy);
    const rawCreatedByName =
      typeof rawDocData.createdByName === 'string' ? rawDocData.createdByName : '';
    rawCreatedByNameValid =
      rawCreatedByName.length >= 1 && rawCreatedByName.length <= 120;
    rawCreatedAtIsTimestamp = isTimestampLike(rawDocData.createdAt);
    isCallerOwnerOfRaw = rawCreatedBy === user.id;
    rawExtraKeys = Object.keys(rawDocData).filter(
      (k) => !HANDOVER_REPORT_SCHEMA_KEYS.has(k)
    );

    const isSupOrAdmin =
      callerRole === 'admin' ||
      callerRole === 'supervisor' ||
      (callerCanEditAll && callerRole !== 'tamu');
    if (!isSupOrAdmin && !isCallerOwnerOfRaw) {
      issues.push('not_owner_or_supervisor');
    }
    if (!rawCreatedByValid && !isSupOrAdmin) {
      issues.push('raw_createdBy_invalid_non_supervisor');
    }
    if (!rawIdMatches && finalUpdates.id !== reportId) {
      issues.push('id_mismatch_unrepaired');
    }
    if (!rawWorkspaceMatches && finalUpdates.workspaceId !== WORKSPACE_ID) {
      issues.push('workspace_mismatch_unrepaired');
    }
    if (!rawCreatedAtIsTimestamp && !('createdAt' in repairFields)) {
      issues.push('createdAt_not_timestamp_unrepaired');
    }
    if (rawExtraKeys.length > 0) {
      const unrepairedExtra = rawExtraKeys.filter(
        (k) => finalUpdates[k] !== deleteSentinel
      );
      if (unrepairedExtra.length > 0) {
        issues.push(`extra_keys_unrepaired:${unrepairedExtra.slice(0, 5).join(',')}`);
      }
    }
  }

  for (const key of Object.keys(finalUpdates)) {
    if (!HANDOVER_REPORT_SCHEMA_KEYS.has(key) && finalUpdates[key] !== deleteSentinel) {
      issues.push(`unexpected_update_key:${key}`);
    }
  }

  const rd = finalUpdates.reportDate;
  if (typeof rd !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(rd)) {
    issues.push('reportDate_invalid');
  }
  if (typeof finalUpdates.shift !== 'string' || !VALID_SHIFTS.has(finalUpdates.shift)) {
    issues.push('shift_invalid');
  }
  if (
    typeof finalUpdates.category !== 'string' ||
    !VALID_CATEGORIES.has(finalUpdates.category)
  ) {
    issues.push('category_invalid');
  }
  if (
    typeof finalUpdates.machine !== 'string' ||
    finalUpdates.machine.length < 1 ||
    finalUpdates.machine.length > 64
  ) {
    issues.push('machine_invalid');
  }
  if (
    typeof finalUpdates.information !== 'string' ||
    finalUpdates.information.length < 1 ||
    finalUpdates.information.length > 2000
  ) {
    issues.push('information_invalid');
  }
  const stg = finalUpdates.activityStage;
  if (stg !== undefined && stg !== deleteSentinel && (typeof stg !== 'string' || !VALID_STAGES.has(stg))) {
    issues.push('activityStage_invalid');
  }
  const mr = finalUpdates.militaryRound;
  if (
    mr !== undefined &&
    mr !== deleteSentinel &&
    (typeof mr !== 'number' || !Number.isInteger(mr) || mr < 1 || mr > 50)
  ) {
    issues.push('militaryRound_invalid');
  }
  const ms = finalUpdates.militaryStatus;
  if (
    ms !== undefined &&
    ms !== deleteSentinel &&
    (typeof ms !== 'string' || !VALID_MILITARY_STATUSES.has(ms))
  ) {
    issues.push('militaryStatus_invalid');
  }
  const mlb = finalUpdates.militaryLeakBoxes;
  if (
    mlb !== undefined &&
    mlb !== deleteSentinel &&
    (typeof mlb !== 'number' || !Number.isInteger(mlb) || mlb < 0 || mlb > 500)
  ) {
    issues.push('militaryLeakBoxes_invalid');
  }
  const sp = finalUpdates.stabilityPhase;
  if (
    sp !== undefined &&
    sp !== deleteSentinel &&
    (typeof sp !== 'string' || !VALID_STABILITY_PHASES.has(sp))
  ) {
    issues.push('stabilityPhase_invalid');
  }
  const ss = finalUpdates.stabilityStatus;
  if (
    ss !== undefined &&
    ss !== deleteSentinel &&
    (typeof ss !== 'string' || !VALID_STABILITY_STATUSES.has(ss))
  ) {
    issues.push('stabilityStatus_invalid');
  }
  const pct = finalUpdates.routineStabilityPercent;
  if (
    pct !== undefined &&
    pct !== deleteSentinel &&
    (typeof pct !== 'number' || !Number.isFinite(pct) || pct < 0 || pct > 100)
  ) {
    issues.push('routineStabilityPercent_invalid');
  }
  if (typeof finalUpdates.updatedBy !== 'string' || finalUpdates.updatedBy !== user.id) {
    issues.push('updatedBy_mismatch');
  }
  if (
    typeof finalUpdates.updatedByName !== 'string' ||
    finalUpdates.updatedByName.length < 1 ||
    finalUpdates.updatedByName.length > 120
  ) {
    issues.push('updatedByName_invalid');
  }
  const fu = finalUpdates.followUp;
  if (fu !== undefined && (typeof fu !== 'string' || fu.length > 2000)) {
    issues.push('followUp_invalid');
  }
  const pl = finalUpdates.palletLocation;
  if (pl !== undefined && (typeof pl !== 'string' || pl.length > 200)) {
    issues.push('palletLocation_invalid');
  }
  const vr = finalUpdates.variant;
  if (vr !== undefined && vr !== deleteSentinel && (typeof vr !== 'string' || vr.length > 200)) {
    issues.push('variant_invalid');
  }
  const ll = finalUpdates.leakLine;
  if (ll !== undefined && ll !== deleteSentinel && (typeof ll !== 'string' || ll.length > 200)) {
    issues.push('leakLine_invalid');
  }
  if (finalUpdates.isCompleted !== undefined && typeof finalUpdates.isCompleted !== 'boolean') {
    issues.push('isCompleted_invalid');
  }
  if (finalUpdates.isRepairStart !== undefined && typeof finalUpdates.isRepairStart !== 'boolean') {
    issues.push('isRepairStart_invalid');
  }

  const rawFieldTypes: Record<string, string> = {};
  if (rawDocData && typeof rawDocData === 'object') {
    for (const k of Object.keys(rawDocData).sort()) {
      rawFieldTypes[k] = describeValue(rawDocData[k]);
    }
  }
  const updateFieldSummary: Record<string, string> = {};
  for (const k of Object.keys(finalUpdates).sort()) {
    updateFieldSummary[k] = describeValue(finalUpdates[k]);
  }

  const changedSummary: Record<string, string> = {};
  for (const k of Object.keys(finalUpdates).sort()) {
    const nextVal = finalUpdates[k];
    const nextDesc = describeValue(nextVal);
    if (!rawDocData || !(k in rawDocData)) {
      changedSummary[k] = `+${nextDesc}`;
      continue;
    }
    const prevVal = rawDocData[k];
    const prevDesc = describeValue(prevVal);
    if (prevDesc !== nextDesc || prevVal !== nextVal) {
      changedSummary[k] = `${prevDesc}->${nextDesc}`;
    }
  }

  return {
    stage,
    issues,
    activeCaseOpCount,
    callerRole,
    callerApproval,
    callerCanEditAll,
    callerHasMsApp,
    callerIdMatchesAuth,
    isCallerOwnerOfRaw,
    getDocOk,
    rawDocExists,
    rawIdMatches,
    rawWorkspaceMatches,
    rawCreatedByValid,
    rawCreatedByNameValid,
    rawCreatedAtIsTimestamp,
    rawExtraKeys: rawExtraKeys.slice(0, 12),
    repairKeys: Object.keys(repairFields).sort(),
    updateKeys: Object.keys(finalUpdates).sort(),
    changedSummary,
    rawFieldTypes,
    updateFieldSummary,
  };
}

export function buildLegacyReportRepairFields<TStamp, TDelete>(params: {
  rawDocData: Record<string, unknown> | null | undefined;
  reportId: string;
  user: Pick<UserProfile, 'id' | 'fullName'>;
  existingReport?: Pick<HandoverReport, 'createdBy' | 'createdByName'> | null;
  timestampSentinel: TStamp;
  deleteSentinel: TDelete;
}): Record<string, unknown> {
  const {
    rawDocData,
    reportId,
    user,
    existingReport,
    timestampSentinel,
    deleteSentinel,
  } = params;

  if (!rawDocData || typeof rawDocData !== 'object') {
    return {};
  }

  const repairs: Record<string, unknown> = {};
  const actorName = (user.fullName || 'Pengawas').trim().slice(0, 120) || 'Pengawas';

  if (typeof rawDocData.id !== 'string' || rawDocData.id !== reportId) {
    repairs.id = reportId;
  }

  if (rawDocData.workspaceId !== WORKSPACE_ID) {
    repairs.workspaceId = WORKSPACE_ID;
  }

  const rawCreatedBy = typeof rawDocData.createdBy === 'string' ? rawDocData.createdBy.trim() : '';
  if (!FIRESTORE_ID_REGEX.test(rawCreatedBy)) {
    repairs.createdBy = user.id;
  }

  const rawCreatedByName =
    typeof rawDocData.createdByName === 'string' ? rawDocData.createdByName : '';
  if (rawCreatedByName.length < 1 || rawCreatedByName.length > 120) {
    const fallbackName = (existingReport?.createdByName || actorName).trim().slice(0, 120);
    repairs.createdByName = fallbackName || 'Pengawas';
  }

  if (!isTimestampLike(rawDocData.createdAt)) {
    repairs.createdAt = timestampSentinel;
  }

  for (const key of Object.keys(rawDocData)) {
    if (!HANDOVER_REPORT_SCHEMA_KEYS.has(key)) {
      repairs[key] = deleteSentinel;
    }
  }

  return repairs;
}

export function buildCreateReportPayload<TStamp>(params: {
  id: string;
  input: HandoverFormInput;
  user: Pick<UserProfile, 'id' | 'fullName'>;
  timestampSentinel: TStamp;
  nowIso?: string;
}): {
  documentData: Record<string, unknown>;
  optimisticReport: HandoverReport;
} {
  const { id, input, user, timestampSentinel, nowIso = new Date().toISOString() } = params;
  const validation = validateHandoverInput(input);
  const actorName = (user.fullName || 'Pengawas').trim().slice(0, 120) || 'Pengawas';
  const sanitizedMachine = (validation.sanitizedMachine || '').trim().slice(0, 64);
  const leakStage = isReportLeakStage(input);
  const keepLeakLine = shouldPersistLeakLine(input);
  const sanitizedLeakLine = keepLeakLine ? (input.leakLine ?? '').trim().slice(0, 200) : '';
  const cleanMilitaryRound =
    input.activityStage === 'MILITARY'
      ? normalizeIntegerInRange(input.militaryRound, 1, 50)
      : undefined;
  const leakBoxes = leakStage
    ? normalizeIntegerInRange(input.militaryLeakBoxes, 0, 500)
    : undefined;
  const cleanTexts = dedupeInfoAndFollowUp(input.information, input.followUp);
  const cleanInfo = cleanTexts.information.slice(0, 2000);
  const cleanFollowUp = cleanTexts.followUp.slice(0, 2000);
  const cleanPallet = (input.palletLocation ?? '').trim().slice(0, 200);
  const cleanVariant = (input.variant ?? '').trim().slice(0, 200);
  const routinePercent =
    typeof input.routineStabilityPercent === 'number' &&
    Number.isFinite(input.routineStabilityPercent)
      ? Math.round(input.routineStabilityPercent * 100) / 100
      : undefined;

  const documentData: Record<string, unknown> = {
    id,
    workspaceId: WORKSPACE_ID,
    reportDate: input.reportDate,
    shift: input.shift,
    category: input.category,
    machine: sanitizedMachine,
    information: cleanInfo,
    followUp: cleanFollowUp,
    palletLocation: cleanPallet,
    ...(cleanVariant ? { variant: cleanVariant } : {}),
    ...(typeof routinePercent === 'number'
      ? { routineStabilityPercent: routinePercent }
      : {}),
    isCompleted: Boolean(input.isCompleted),
    isRepairStart: Boolean(input.isRepairStart),
    ...(input.activityStage ? { activityStage: input.activityStage } : {}),
    ...(typeof cleanMilitaryRound === 'number'
      ? { militaryRound: cleanMilitaryRound }
      : {}),
    ...(input.activityStage === 'MILITARY' && input.militaryStatus
      ? { militaryStatus: input.militaryStatus }
      : {}),
    ...(typeof leakBoxes === 'number' ? { militaryLeakBoxes: leakBoxes } : {}),
    ...(input.activityStage === 'STABILITY' && input.stabilityPhase
      ? { stabilityPhase: input.stabilityPhase }
      : {}),
    ...(input.activityStage === 'STABILITY' && input.stabilityStatus
      ? { stabilityStatus: input.stabilityStatus }
      : {}),
    ...(sanitizedLeakLine ? { leakLine: sanitizedLeakLine } : {}),
    createdBy: user.id,
    createdByName: actorName,
    updatedBy: user.id,
    updatedByName: actorName,
    createdAt: timestampSentinel,
    updatedAt: timestampSentinel,
  };

  const optimisticReport: HandoverReport = {
    id,
    reportDate: input.reportDate,
    shift: input.shift,
    category: input.category,
    machine: sanitizedMachine,
    information: cleanInfo,
    followUp: cleanFollowUp,
    palletLocation: cleanPallet,
    variant: cleanVariant || undefined,
    routineStabilityPercent: routinePercent,
    isCompleted: Boolean(input.isCompleted),
    isRepairStart: Boolean(input.isRepairStart),
    activityStage: input.activityStage,
    militaryRound: cleanMilitaryRound,
    militaryStatus: input.activityStage === 'MILITARY' ? input.militaryStatus : undefined,
    militaryLeakBoxes: leakBoxes,
    stabilityPhase: input.activityStage === 'STABILITY' ? input.stabilityPhase : undefined,
    stabilityStatus: input.activityStage === 'STABILITY' ? input.stabilityStatus : undefined,
    leakLine: sanitizedLeakLine || undefined,
    createdBy: user.id,
    createdByName: actorName,
    updatedBy: user.id,
    updatedByName: actorName,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return { documentData, optimisticReport };
}

export function buildUpdateReportPayload<TStamp, TDelete>(params: {
  reportId: string;
  input: HandoverFormInput;
  user: Pick<UserProfile, 'id' | 'fullName'>;
  existingReport?: HandoverReport;
  timestampSentinel: TStamp;
  deleteSentinel: TDelete;
  nowIso?: string;
}): {
  documentUpdates: Record<string, unknown>;
  optimisticReport: HandoverReport;
} {
  const {
    reportId,
    input,
    user,
    existingReport,
    timestampSentinel,
    deleteSentinel,
    nowIso = new Date().toISOString(),
  } = params;

  const validation = validateHandoverInput(input);
  const actorName = (user.fullName || 'Pengawas').trim().slice(0, 120) || 'Pengawas';
  const sanitizedMachine = (validation.sanitizedMachine || '').trim().slice(0, 64);
  const leakStage = isReportLeakStage(input);
  const keepLeakLine = shouldPersistLeakLine(input);
  const sanitizedLeakLine = keepLeakLine ? (input.leakLine ?? '').trim().slice(0, 200) : '';
  const cleanMilitaryRound =
    input.activityStage === 'MILITARY'
      ? normalizeIntegerInRange(input.militaryRound, 1, 50)
      : undefined;
  const leakBoxes = leakStage
    ? normalizeIntegerInRange(input.militaryLeakBoxes, 0, 500)
    : undefined;
  const cleanTexts = dedupeInfoAndFollowUp(input.information, input.followUp);
  const cleanInfo = cleanTexts.information.slice(0, 2000);
  const cleanFollowUp = cleanTexts.followUp.slice(0, 2000);
  const cleanPallet = (input.palletLocation ?? '').trim().slice(0, 200);
  const cleanVariant = (input.variant ?? '').trim().slice(0, 200);
  const routinePercent =
    typeof input.routineStabilityPercent === 'number' &&
    Number.isFinite(input.routineStabilityPercent)
      ? Math.round(input.routineStabilityPercent * 100) / 100
      : undefined;

  const documentUpdates: Record<string, unknown> = {
    reportDate: input.reportDate,
    shift: input.shift,
    category: input.category,
    machine: sanitizedMachine,
    information: cleanInfo,
    issue: deleteSentinel,
    followUp: cleanFollowUp,
    palletLocation: cleanPallet,
    variant: cleanVariant ? cleanVariant : deleteSentinel,
    routineStabilityPercent:
      typeof routinePercent === 'number' ? routinePercent : deleteSentinel,
    isCompleted: Boolean(input.isCompleted),
    isRepairStart: Boolean(input.isRepairStart),
    activityStage: input.activityStage ? input.activityStage : deleteSentinel,
    militaryRound:
      typeof cleanMilitaryRound === 'number'
        ? cleanMilitaryRound
        : deleteSentinel,
    militaryStatus:
      input.activityStage === 'MILITARY' && input.militaryStatus
        ? input.militaryStatus
        : deleteSentinel,
    militaryLeakBoxes:
      typeof leakBoxes === 'number' ? leakBoxes : deleteSentinel,
    stabilityPhase:
      input.activityStage === 'STABILITY' && input.stabilityPhase
        ? input.stabilityPhase
        : deleteSentinel,
    stabilityStatus:
      input.activityStage === 'STABILITY' && input.stabilityStatus
        ? input.stabilityStatus
        : deleteSentinel,
    leakLine: sanitizedLeakLine ? sanitizedLeakLine : deleteSentinel,
    updatedBy: user.id,
    updatedByName: actorName,
    updatedAt: timestampSentinel,
  };

  const optimisticReport: HandoverReport = {
    id: reportId,
    reportDate: input.reportDate,
    shift: input.shift,
    category: input.category,
    machine: sanitizedMachine,
    information: cleanInfo,
    followUp: cleanFollowUp,
    palletLocation: cleanPallet,
    variant: cleanVariant || undefined,
    routineStabilityPercent: routinePercent,
    isCompleted: Boolean(input.isCompleted),
    isRepairStart: Boolean(input.isRepairStart),
    activityStage: input.activityStage,
    militaryRound: cleanMilitaryRound,
    militaryStatus: input.activityStage === 'MILITARY' ? input.militaryStatus : undefined,
    militaryLeakBoxes: leakBoxes,
    stabilityPhase: input.activityStage === 'STABILITY' ? input.stabilityPhase : undefined,
    stabilityStatus: input.activityStage === 'STABILITY' ? input.stabilityStatus : undefined,
    leakLine: sanitizedLeakLine || undefined,
    createdBy: existingReport?.createdBy ?? user.id,
    createdByName: existingReport?.createdByName ?? actorName,
    updatedBy: user.id,
    updatedByName: actorName,
    createdAt: existingReport?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };

  return { documentUpdates, optimisticReport };
}
