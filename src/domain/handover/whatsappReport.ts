import {
  type CategoryType,
  type HandoverReport,
  type UserProfile,
} from '../../shared/types/handover';
import {
  formatCompactWorkflowBadge,
  formatLeakLineDisplay,
  formatReportInformationDisplay,
  formatRoutineStabilityPercent,
  getOperationalDateString,
  groupActiveDashboardCases,
  type MachineShiftGroup,
} from './handoverLogic';

export function canForwardToWhatsApp(
  user: Pick<UserProfile, 'role' | 'approvalStatus'> | null | undefined
): boolean {
  if (!user || user.role === 'tamu') return false;
  return !user.approvalStatus || user.approvalStatus === 'approved';
}

const INDONESIAN_WEEKDAYS = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
] as const;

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

export function formatIndonesianFullDateFromIso(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((isoDate ?? '').trim());
  if (!match) return isoDate || '-';
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(year, month - 1, day);
  if (Number.isNaN(d.getTime())) return isoDate;
  const weekday = INDONESIAN_WEEKDAYS[d.getDay()] ?? '';
  const monthName = INDONESIAN_MONTHS[month - 1] ?? '';
  return `${weekday}, ${day} ${monthName} ${year}`;
}

function collectDistinctFieldValues(
  reports: readonly HandoverReport[],
  getter: (rep: HandoverReport) => string | undefined
): string | null {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const rep of reports) {
    const raw = (getter(rep) ?? '').trim();
    if (!raw || raw === '-') continue;
    const key = raw.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    ordered.push(raw);
  }
  return ordered.length > 0 ? ordered.join(' / ') : null;
}

function formatVariantAndPalletLine(
  variantText: string | null,
  palletText: string | null
): string | null {
  if (variantText && palletText) {
    return `Varian: ${variantText} | Lokasi Palet: ${palletText}`;
  }
  if (variantText) {
    return `Varian: ${variantText}`;
  }
  if (palletText) {
    return `Lokasi Palet: ${palletText}`;
  }
  return null;
}

function pickHighStabilityPercentLabel(group: MachineShiftGroup): string | null {
  let latestPct: number | undefined;
  for (const row of group.rows) {
    for (const rep of row.reports) {
      if (typeof rep.routineStabilityPercent === 'number') {
        latestPct = rep.routineStabilityPercent;
      }
    }
  }
  if (typeof latestPct !== 'number') return null;
  return `${formatRoutineStabilityPercent(latestPct)}%`;
}

function isPureOverhaulGroup(
  category: CategoryType,
  allReports: readonly HandoverReport[]
): boolean {
  if (category !== 'OVERHAUL') return false;
  if (allReports.length === 0) return false;
  return allReports.every((rep) => {
    if (rep.activityStage !== 'OH') return false;
    const info = (rep.information ?? '').trim().toUpperCase();
    const isGenericOhInfo = !info || info === 'OH' || info === 'OVERHAUL';
    const hasExtraDetails =
      Boolean((rep.followUp ?? '').trim()) ||
      Boolean((rep.leakLine ?? '').trim());
    return isGenericOhInfo && !hasExtraDetails;
  });
}

function getReportStatusEmoji(rep: HandoverReport): string {
  if (
    rep.activityStage === 'MILITARY' &&
    rep.militaryStatus === 'LEAK'
  ) {
    return '❌';
  }
  if (
    rep.activityStage === 'STABILITY' &&
    rep.stabilityStatus === 'LEAK'
  ) {
    return '❌';
  }
  if (
    (rep.activityStage === 'MILITARY' && rep.militaryStatus === 'OK') ||
    (rep.activityStage === 'STABILITY' && rep.stabilityStatus === 'OK') ||
    rep.isCompleted
  ) {
    return '✅';
  }
  if (rep.activityStage === 'REPAIR' || rep.isRepairStart) {
    return '🔧';
  }
  return '⏳';
}

function formatSingleReportWhatsAppSegment(rep: HandoverReport): string {
  const emoji = getReportStatusEmoji(rep);
  const badge = formatCompactWorkflowBadge(rep);
  const infoText = formatReportInformationDisplay(rep.information).trim();
  const followUpText = (rep.followUp ?? '').trim();
  const leakLineText = formatLeakLineDisplay(rep.leakLine).trim();

  let stageLabel = badge?.badgeLabel ?? '';
  if (rep.activityStage === 'MILITARY') {
    const roundStr = rep.militaryRound ? ` #${rep.militaryRound}` : '';
    if (rep.militaryStatus === 'OK') {
      stageLabel = `Military${roundStr} OK`;
    } else if (rep.militaryStatus === 'LEAK') {
      const boxCount = rep.militaryLeakBoxes ?? 0;
      stageLabel = `Military${roundStr} bocor ${boxCount} box`;
    } else {
      stageLabel = `Military${roundStr} menunggu`;
    }
  } else if (rep.activityStage === 'STABILITY') {
    const base = badge?.badgeLabel ?? 'Stability';
    if (rep.stabilityStatus === 'OK') {
      stageLabel = `${base} OK`;
    } else if (rep.stabilityStatus === 'LEAK') {
      const boxCount = rep.militaryLeakBoxes ?? 0;
      stageLabel = `${base} bocor ${boxCount} box`;
    } else {
      stageLabel = `${base} proses`;
    }
  }

  const parts: string[] = [];
  if (stageLabel) {
    parts.push(`${emoji} ${stageLabel}`);
  }
  if (infoText && infoText.toLowerCase() !== stageLabel.toLowerCase()) {
    parts.push(parts.length === 0 ? `${emoji} ${infoText}` : infoText);
  }
  if (leakLineText) {
    parts.push(`Line ${leakLineText}`);
  }
  if (followUpText) {
    parts.push(`→ ${followUpText}`);
  }

  return parts.join(' · ');
}

function formatMachineGroupBlock(
  index: number,
  category: CategoryType,
  group: MachineShiftGroup
): string {
  const allReports = group.rows.flatMap((row) => row.reports);
  const pctLabel =
    category === 'STABILITY TINGGI' ? pickHighStabilityPercentLabel(group) : null;
  const titleSuffix = pctLabel ? ` (${pctLabel})` : '';
  const variantText = collectDistinctFieldValues(allReports, (r) => r.variant);
  const palletText = collectDistinctFieldValues(
    allReports,
    (r) => r.palletLocation
  );
  const metaLine = formatVariantAndPalletLine(variantText, palletText);

  if (isPureOverhaulGroup(category, allReports)) {
    const lines = [`*${index}. ${group.machineName}* — OH`];
    if (metaLine) {
      lines.push(metaLine);
    }
    return lines.join('\n');
  }

  const lines: string[] = [`*${index}. ${group.machineName}${titleSuffix}*`];
  if (metaLine) {
    lines.push(metaLine);
  }

  for (const row of group.rows) {
    if (row.reports.length === 0) continue;
    const segments = row.reports
      .map(formatSingleReportWhatsAppSegment)
      .filter(Boolean);
    if (segments.length === 0) continue;
    if (segments.length === 1) {
      lines.push(`• *${row.shift}:* ${segments[0]}`);
    } else {
      lines.push(`• *${row.shift}:*`);
      for (const seg of segments) {
        lines.push(`  - ${seg}`);
      }
    }
  }

  if (lines.length === (metaLine ? 2 : 1)) {
    const fallbackStatus = group.isCompleted
      ? '✅ Selesai (OK)'
      : category === 'OVERHAUL'
        ? 'OH'
        : 'Menunggu Perbaikan';
    lines.push(`• Status: ${fallbackStatus}`);
  }

  return lines.join('\n');
}

export function buildDashboardWhatsAppBody(params: {
  reports?: HandoverReport[];
  groupedCases?: Record<CategoryType, MachineShiftGroup[]>;
  now?: Date;
  currentUser?: UserProfile | null;
}): string {
  const now = params.now ?? new Date();
  const operationalDate = getOperationalDateString(now);
  const dateLabel = formatIndonesianFullDateFromIso(operationalDate);
  const grouped =
    params.groupedCases ??
    groupActiveDashboardCases(
      params.reports ?? [],
      now,
      params.currentUser ?? null
    );

  const sections: string[] = [];

  if (grouped['OVERHAUL'].length > 0) {
    const blocks = grouped['OVERHAUL'].map((g, idx) =>
      formatMachineGroupBlock(idx + 1, 'OVERHAUL', g)
    );
    sections.push(['📌 *OVERHAUL*', '', blocks.join('\n\n')].join('\n'));
  }

  if (grouped['STABILITY TINGGI'].length > 0) {
    const blocks = grouped['STABILITY TINGGI'].map((g, idx) =>
      formatMachineGroupBlock(idx + 1, 'STABILITY TINGGI', g)
    );
    sections.push(['📈 *STABILITY TINGGI*', '', blocks.join('\n\n')].join('\n'));
  }

  const combinedCaseGroups: { category: CategoryType; group: MachineShiftGroup }[] = [
    ...grouped['CASE PERBAIKAN PART'].map((group) => ({
      category: 'CASE PERBAIKAN PART' as const,
      group,
    })),
    ...grouped['COMMISSIONING / TRIAL / CHANGE OVER'].map((group) => ({
      category: 'COMMISSIONING / TRIAL / CHANGE OVER' as const,
      group,
    })),
  ];

  if (combinedCaseGroups.length > 0) {
    const blocks = combinedCaseGroups.map((item, idx) =>
      formatMachineGroupBlock(idx + 1, item.category, item.group)
    );
    sections.push(
      [
        '🛠️ *CASE PERBAIKAN PART / TRIAL / CHANGE OVER*',
        '',
        blocks.join('\n\n'),
      ].join('\n')
    );
  }

  const body =
    sections.length > 0
      ? sections.join('\n\n──────────────\n\n')
      : '_Belum ada mesin aktif di Beranda hari ini._';

  return [
    '*MILITARY & STABILITY*',
    dateLabel,
    '',
    body,
    '',
    '──────────────',
  ].join('\n');
}

export function appendWhatsAppReportNote(body: string, note?: string): string {
  const cleanNote = (note ?? '').trim() || '-';
  return `${body}\n📝 *Note:* ${cleanNote}`;
}

export function buildDashboardWhatsAppReport(params: {
  reports?: HandoverReport[];
  groupedCases?: Record<CategoryType, MachineShiftGroup[]>;
  now?: Date;
  currentUser?: UserProfile | null;
  note?: string;
}): string {
  const body = buildDashboardWhatsAppBody(params);
  return appendWhatsAppReportNote(body, params.note);
}

export function buildWhatsAppShareUrl(messageText: string): string {
  return `https://wa.me/?text=${encodeURIComponent(messageText)}`;
}
