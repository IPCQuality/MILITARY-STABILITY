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
  const candidate = value as { toDate?: unknown; seconds?: unknown; nanoseconds?: unknown };
  if (typeof candidate.toDate === 'function') return true;
  return (
    typeof candidate.seconds === 'number' &&
    typeof candidate.nanoseconds === 'number'
  );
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
    const fallbackCreator =
      typeof existingReport?.createdBy === 'string' &&
      FIRESTORE_ID_REGEX.test(existingReport.createdBy.trim())
        ? existingReport.createdBy.trim()
        : user.id;
    repairs.createdBy = fallbackCreator;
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
