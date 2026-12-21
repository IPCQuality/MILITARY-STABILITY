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
  const leakBoxes =
    leakStage && typeof input.militaryLeakBoxes === 'number'
      ? input.militaryLeakBoxes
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
    ...(input.activityStage === 'MILITARY' && typeof input.militaryRound === 'number'
      ? { militaryRound: input.militaryRound }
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
    militaryRound: input.activityStage === 'MILITARY' ? input.militaryRound : undefined,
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
  const leakBoxes =
    leakStage && typeof input.militaryLeakBoxes === 'number'
      ? input.militaryLeakBoxes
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
      input.activityStage === 'MILITARY' && typeof input.militaryRound === 'number'
        ? input.militaryRound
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
    militaryRound: input.activityStage === 'MILITARY' ? input.militaryRound : undefined,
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
