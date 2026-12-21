import XLSX, { type CellStyle, type Range, type WorkBook, type WorkSheet } from 'xlsx-js-style';
import {
  CATEGORIES,
  type CategoryType,
  type HandoverReport,
  type ShiftType,
} from '../../shared/types/handover';
import {
  compareReportsChronologically,
  computeCaseDurations,
  countMilitaryInReport,
  countStabilityInReport,
  dedupeInfoAndFollowUp,
  formatDateTimeId,
  formatLeakLineDisplay,
  formatReportInformationDisplay,
  formatRoutineLotNumber,
  formatRoutineStabilityPercent,
  formatStabilityPhaseLabel,
  getReportStatusDisplay,
  shouldEscalateRoutineStability,
  type CaseDurationItem,
} from './handoverLogic';

const THIN_BORDER = {
  top: { style: 'thin' as const, color: { rgb: 'CBD5E1' } },
  bottom: { style: 'thin' as const, color: { rgb: 'CBD5E1' } },
  left: { style: 'thin' as const, color: { rgb: 'CBD5E1' } },
  right: { style: 'thin' as const, color: { rgb: 'CBD5E1' } },
};

const CATEGORY_DIVIDER_TOP = { style: 'medium' as const, color: { rgb: '0F766E' } };
const EPISODE_DIVIDER_TOP = { style: 'medium' as const, color: { rgb: '64748B' } };

const HEADER_BORDER = {
  top: { style: 'thin' as const, color: { rgb: '115E59' } },
  bottom: { style: 'medium' as const, color: { rgb: '115E59' } },
  left: { style: 'thin' as const, color: { rgb: '0D9488' } },
  right: { style: 'thin' as const, color: { rgb: '0D9488' } },
};

export const SHIFT_COLORS: Record<ShiftType, { bg: string; fg: string }> = {
  'Shift 1': { bg: 'E0F2FE', fg: '075985' },
  'Shift 2': { bg: 'E0E7FF', fg: '3730A3' },
  'Shift 3': { bg: 'F3E8FF', fg: '6B21A8' },
};

export const CATEGORY_COLORS: Record<CategoryType, { bg: string; fg: string }> = {
  OVERHAUL: { bg: 'FEF3C7', fg: '92400E' },
  'STABILITY TINGGI': { bg: 'DBEAFE', fg: '1E40AF' },
  'CASE PERBAIKAN PART': { bg: 'FFE4E6', fg: '9F1239' },
  'COMMISSIONING / TRIAL / CHANGE OVER': { bg: 'EDE9FE', fg: '5B21B6' },
  'STABILITY RUTIN': { bg: 'DCFCE7', fg: '14532D' },
};

export const SPREADSHEET_TITLE = 'Data Military & Stability';

export const SPREADSHEET_HEADERS = [
  'No',
  'Tanggal',
  'Shift',
  'Mesin',
  'Kategori',
  'Tahap & Hasil Uji',
  'Bocor/Box',
  'Line Bocor',
  'Keterangan',
  'Tindak Lanjut',
  'Lokasi Palet',
  'Varian',
  'Tanggal pengambilan / LOT',
  'Status',
  'Total Durasi',
  'Total Military',
  'Total Stability',
  'Total Uji Stability',
  'PIC',
  'Waktu Dibuat',
] as const;

export const MERGE_SUMMARY_COLS = [14, 15, 16, 17] as const;

function normalizeMachineKey(machine: string | null | undefined): string {
  const trimmed = (machine ?? '').trim();
  return trimmed ? trimmed.toUpperCase() : '__UMUM__';
}

function sortReportsForGroupedExport(
  reports: HandoverReport[],
  durationByReportId: Map<string, CaseDurationItem>
): { sortedReports: HandoverReport[]; rowEpisodeKeys: string[] } {
  if (reports.length <= 1) {
    const singleKeys = reports.map((r) => {
      const ep = durationByReportId.get(r.id);
      return ep ? ep.id : `${r.category}::${normalizeMachineKey(r.machine)}::${r.id}`;
    });
    return { sortedReports: [...reports], rowEpisodeKeys: singleKeys };
  }

  const getEpisodeKey = (r: HandoverReport): string => {
    const ep = durationByReportId.get(r.id);
    return ep ? ep.id : `${r.category}::${normalizeMachineKey(r.machine)}::${r.id}`;
  };

  // Anchor setiap (kategori, mesin) dan setiap episode berdasarkan laporan paling awal secara kronologis
  const machineFirstReport = new Map<string, HandoverReport>();
  const episodeFirstReport = new Map<string, HandoverReport>();

  for (const r of reports) {
    const catMachineKey = `${r.category}::${normalizeMachineKey(r.machine)}`;
    const prevMachineAnchor = machineFirstReport.get(catMachineKey);
    if (!prevMachineAnchor || compareReportsChronologically(r, prevMachineAnchor) < 0) {
      machineFirstReport.set(catMachineKey, r);
    }

    const epKey = getEpisodeKey(r);
    const prevEpAnchor = episodeFirstReport.get(epKey);
    if (!prevEpAnchor || compareReportsChronologically(r, prevEpAnchor) < 0) {
      episodeFirstReport.set(epKey, r);
    }
  }

  const sortedReports = [...reports].sort((a, b) => {
    const catIdxA = CATEGORIES.indexOf(a.category);
    const catIdxB = CATEGORIES.indexOf(b.category);
    const normCatA = catIdxA >= 0 ? catIdxA : 99;
    const normCatB = catIdxB >= 0 ? catIdxB : 99;
    if (normCatA !== normCatB) {
      return normCatA - normCatB;
    }

    const machKeyA = normalizeMachineKey(a.machine);
    const machKeyB = normalizeMachineKey(b.machine);
    if (machKeyA !== machKeyB) {
      const anchorA = machineFirstReport.get(`${a.category}::${machKeyA}`) ?? a;
      const anchorB = machineFirstReport.get(`${b.category}::${machKeyB}`) ?? b;
      const anchorDiff = compareReportsChronologically(anchorA, anchorB);
      if (anchorDiff !== 0) {
        return anchorDiff;
      }
      return machKeyA.localeCompare(machKeyB, undefined, { numeric: true });
    }

    const epKeyA = getEpisodeKey(a);
    const epKeyB = getEpisodeKey(b);
    if (epKeyA !== epKeyB) {
      const epAnchorA = episodeFirstReport.get(epKeyA) ?? a;
      const epAnchorB = episodeFirstReport.get(epKeyB) ?? b;
      const epDiff = compareReportsChronologically(epAnchorA, epAnchorB);
      if (epDiff !== 0) {
        return epDiff;
      }
      return epKeyA.localeCompare(epKeyB);
    }

    return compareReportsChronologically(a, b);
  });

  const rowEpisodeKeys = sortedReports.map(getEpisodeKey);
  return { sortedReports, rowEpisodeKeys };
}

function computeColumnWidths(
  dataRows: (string | number)[][],
  limits: { min: number; max: number }[]
): { wch: number }[] {
  if (dataRows.length === 0) return limits.map((l) => ({ wch: l.min }));
  return limits.map((limit, colIdx) => {
    let maxLen = limit.min;
    for (const row of dataRows) {
      const cell = row[colIdx];
      const text = cell === null || cell === undefined ? '' : String(cell);
      const longestLine = text
        .split('\n')
        .reduce((acc, line) => Math.max(acc, line.length), 0);
      if (longestLine + 3 > maxLen) {
        maxLen = longestLine + 3;
      }
    }
    return { wch: Math.min(maxLen, limit.max) };
  });
}

function estimateRowHeight(row: (string | number)[], colWidths: { wch: number }[]): number {
  let maxVisualLines = 1;
  for (let c = 0; c < row.length; c += 1) {
    const text = row[c] === null || row[c] === undefined ? '' : String(row[c]);
    const usableWidth = Math.max(8, (colWidths[c]?.wch ?? 16) - 2);
    const paragraphs = text.split('\n');
    let totalLines = 0;
    for (const p of paragraphs) {
      totalLines += Math.max(1, Math.ceil(p.length / usableWidth));
    }
    if (totalLines > maxVisualLines) {
      maxVisualLines = totalLines;
    }
  }
  return Math.max(22, Math.min(260, maxVisualLines * 15 + 8));
}

export function sanitizeSpreadsheetCellValue(value: string | number): string | number {
  if (typeof value !== 'string') return value;
  if (value === '-' || value.length === 0) return value;
  if (/^[\t\r]/.test(value) || /^\s*[=+\-@]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

function ensureStyledCell(ws: WorkSheet, r: number, c: number, style: CellStyle) {
  const addr = XLSX.utils.encode_cell({ r, c });
  if (!ws[addr]) {
    ws[addr] = { t: 's', v: '' };
  }
  ws[addr].s = style;
}

export interface HandoverExportDataset {
  title: string;
  headers: string[];
  dataRows: (string | number)[][];
  allRows: (string | number)[][];
  sortedReports: HandoverReport[];
  rowEpisodeKeys: string[];
  merges: Range[];
  mergedCellKeys: Set<string>;
  colWidths: { wch: number }[];
  rowHeights: { hpt: number }[];
  durationByCountedReportId: Map<string, CaseDurationItem>;
}

export function buildHandoverExportDataset(
  reports: HandoverReport[],
  allReportsForDuration?: HandoverReport[]
): HandoverExportDataset {
  const durations = computeCaseDurations(allReportsForDuration ?? reports);
  const durationByReportId = new Map<string, CaseDurationItem>();
  const durationByCountedReportId = new Map<string, CaseDurationItem>();
  for (const item of durations) {
    for (const repId of item.reportIds) {
      durationByReportId.set(repId, item);
    }
    for (const repId of item.countedReportIds) {
      durationByCountedReportId.set(repId, item);
    }
  }

  const { sortedReports, rowEpisodeKeys } = sortReportsForGroupedExport(
    reports,
    durationByReportId
  );

  const title = SPREADSHEET_TITLE;
  const headers = [...SPREADSHEET_HEADERS];

  const dataRows: (string | number)[][] = sortedReports.map((r, idx) => {
    const isRoutineCategory = r.category === 'STABILITY RUTIN';
    const dur = durationByCountedReportId.get(r.id);
    const durLabel = isRoutineCategory
      ? '-'
      : dur && dur.durationShifts > 0
        ? `${dur.durationShifts} Shift`
        : '0 Shift';
    const rowMilitaryCount = countMilitaryInReport(r);
    const rowStabilityCount = countStabilityInReport(r);
    const totalMilitary: string | number = isRoutineCategory
      ? '-'
      : dur
        ? dur.totalMilitary
        : 0;
    const totalStability: string | number = isRoutineCategory
      ? '-'
      : dur
        ? dur.totalStability
        : 0;
    const totalStabilityTests: string | number = isRoutineCategory
      ? '-'
      : dur
        ? dur.totalStabilityTests
        : 0;
    const displayPair = dedupeInfoAndFollowUp(
      formatReportInformationDisplay(r.information),
      r.followUp
    );

    const isLeak =
      (r.activityStage === 'MILITARY' && r.militaryStatus === 'LEAK') ||
      (r.activityStage === 'STABILITY' && r.stabilityStatus === 'LEAK');

    const leakBoxValue: string | number =
      (isLeak || (!r.activityStage && typeof r.militaryLeakBoxes === 'number' && r.militaryLeakBoxes > 0)) &&
      typeof r.militaryLeakBoxes === 'number' &&
      r.militaryLeakBoxes > 0
        ? r.militaryLeakBoxes
        : '-';

    let stageDetail = 'Perbaikan / Setting';
    if (r.activityStage === 'OH') {
      const baseLabel = r.category === 'OVERHAUL' ? 'OH' : 'Menunggu Perbaikan';
      if (typeof r.routineStabilityPercent === 'number') {
        const pctStr = formatRoutineStabilityPercent(r.routineStabilityPercent);
        stageDetail = `${baseLabel} (Stab Rutin 24J: ${pctStr}%)`;
      } else {
        stageDetail = baseLabel;
      }
    } else if (typeof r.routineStabilityPercent === 'number') {
      const pctStr = formatRoutineStabilityPercent(r.routineStabilityPercent);
      stageDetail = `Stability Rutin 24J (${pctStr}%)`;
    } else if (r.activityStage === 'MILITARY') {
      const roundStr = r.militaryRound ? ` #${r.militaryRound}` : '';
      const statusStr =
        r.militaryStatus === 'PENDING'
          ? 'Belum Diuji'
          : r.militaryStatus === 'OK'
            ? 'Nihil 0% (OK)'
            : r.militaryStatus === 'LEAK'
              ? `Bocor ${r.militaryLeakBoxes ?? 0} Box`
              : 'Status Tidak Tercatat';
      stageDetail = `Military${roundStr} [${statusStr}]`;
    } else if (r.activityStage === 'STABILITY') {
      const phaseStr = formatStabilityPhaseLabel(r.stabilityPhase);
      const statusStr =
        r.stabilityStatus === 'PENDING'
          ? 'Belum Diuji'
          : r.stabilityStatus === 'OK'
            ? 'Nihil 0% (OK)'
            : r.stabilityStatus === 'LEAK'
              ? `Bocor ${r.militaryLeakBoxes ?? 0} Box`
              : 'Status Tidak Tercatat';
      stageDetail = `Stability ${phaseStr} [${statusStr}]`;
    } else if (rowMilitaryCount > 0) {
      stageDetail = 'Ambil Military';
    } else if (rowStabilityCount > 0) {
      stageDetail = 'Ambil Stability';
    }

    const lotValue =
      r.category === 'STABILITY RUTIN' || typeof r.routineStabilityPercent === 'number'
        ? formatRoutineLotNumber(r.reportDate, r.shift)
        : '-';
    const statusDisplay = getReportStatusDisplay(r);

    const rawRow: (string | number)[] = [
      idx + 1,
      r.reportDate,
      r.shift,
      r.machine ?? '-',
      r.category,
      stageDetail,
      leakBoxValue,
      formatLeakLineDisplay(r.leakLine) || '-',
      displayPair.information,
      displayPair.followUp || '-',
      r.palletLocation || '-',
      r.variant?.trim() || '-',
      lotValue,
      statusDisplay.excelLabel,
      durLabel,
      totalMilitary,
      totalStability,
      totalStabilityTests,
      r.createdByName,
      formatDateTimeId(r.createdAt),
    ];
    return rawRow.map(sanitizeSpreadsheetCellValue);
  });

  const colCount = headers.length;
  const allRows: (string | number)[][] = [
    [title, ...Array(colCount - 1).fill('')],
    headers,
    ...dataRows,
  ];

  const colWidths = computeColumnWidths([headers, ...dataRows], [
    { min: 6, max: 8 }, // 0: No
    { min: 13, max: 15 }, // 1: Tanggal
    { min: 10, max: 12 }, // 2: Shift
    { min: 14, max: 20 }, // 3: Mesin
    { min: 24, max: 36 }, // 4: Kategori
    { min: 22, max: 38 }, // 5: Tahap & Hasil Uji
    { min: 12, max: 16 }, // 6: Bocor/Box
    { min: 16, max: 28 }, // 7: Line Bocor
    { min: 32, max: 54 }, // 8: Keterangan
    { min: 22, max: 40 }, // 9: Tindak Lanjut
    { min: 18, max: 28 }, // 10: Lokasi Palet
    { min: 22, max: 38 }, // 11: Varian
    { min: 24, max: 28 }, // 12: Tanggal pengambilan / LOT
    { min: 14, max: 16 }, // 13: Status
    { min: 14, max: 16 }, // 14: Total Durasi
    { min: 14, max: 16 }, // 15: Total Military
    { min: 14, max: 16 }, // 16: Total Stability
    { min: 16, max: 18 }, // 17: Total Uji Stability
    { min: 16, max: 24 }, // 18: PIC
    { min: 18, max: 22 }, // 19: Waktu Dibuat
  ]);

  const merges: Range[] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: colCount - 1 } }];
  const mergedCellKeys = new Set<string>();

  for (const col of MERGE_SUMMARY_COLS) {
    let runStart = 0;
    for (let i = 1; i <= sortedReports.length; i += 1) {
      const continuesSameSpan =
        i < sortedReports.length &&
        rowEpisodeKeys[i] === rowEpisodeKeys[runStart] &&
        dataRows[i][col] === dataRows[runStart][col];

      if (!continuesSameSpan) {
        const runEnd = i - 1;
        if (runEnd > runStart) {
          merges.push({
            s: { r: 2 + runStart, c: col },
            e: { r: 2 + runEnd, c: col },
          });
          for (let k = runStart; k <= runEnd; k += 1) {
            mergedCellKeys.add(`${2 + k}:${col}`);
          }
        }
        runStart = i;
      }
    }
  }

  const rowHeights: { hpt: number }[] = [{ hpt: 32 }, { hpt: 28 }];
  for (const rowData of dataRows) {
    rowHeights.push({ hpt: estimateRowHeight(rowData, colWidths) });
  }

  return {
    title,
    headers,
    dataRows,
    allRows,
    sortedReports,
    rowEpisodeKeys,
    merges,
    mergedCellKeys,
    colWidths,
    rowHeights,
    durationByCountedReportId,
  };
}

export function buildHandoverFilename(): string {
  return 'Data Military & Stability.xlsx';
}

export function buildHandoverWorkbook(
  reports: HandoverReport[],
  allReportsForDuration?: HandoverReport[]
): WorkBook {
  const wb = XLSX.utils.book_new();
  const dataset = buildHandoverExportDataset(reports, allReportsForDuration);
  const {
    headers,
    dataRows,
    allRows,
    sortedReports,
    rowEpisodeKeys,
    merges,
    mergedCellKeys,
    colWidths,
    rowHeights,
    durationByCountedReportId,
  } = dataset;

  const colCount = headers.length;
  const ws = XLSX.utils.aoa_to_sheet(allRows);
  ws['!cols'] = colWidths;
  ws['!merges'] = merges;

  const titleStyle: CellStyle = {
    font: { name: 'Calibri', sz: 13, bold: true, color: { rgb: 'FFFFFF' } },
    fill: { patternType: 'solid', fgColor: { rgb: '115E59' } },
    alignment: { vertical: 'center', horizontal: 'center' },
    border: {
      bottom: { style: 'thin' as const, color: { rgb: '0D9488' } },
    },
  };

  for (let c = 0; c < colCount; c += 1) {
    ensureStyledCell(ws, 0, c, titleStyle);
  }

  const centeredCols = new Set([0, 1, 2, 5, 6, 7, 12, 13, 14, 15, 16, 17]);
  for (let c = 0; c < colCount; c += 1) {
    ensureStyledCell(ws, 1, c, {
      font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
      fill: { patternType: 'solid', fgColor: { rgb: '0F766E' } },
      alignment: {
        vertical: 'center',
        horizontal: centeredCols.has(c) ? 'center' : 'left',
        wrapText: true,
      },
      border: HEADER_BORDER,
    });
  }

  for (let i = 0; i < sortedReports.length; i += 1) {
    const r = 2 + i;
    const report = sortedReports[i];
    const prevReport = i > 0 ? sortedReports[i - 1] : null;
    const isNewCategory = prevReport !== null && report.category !== prevReport.category;
    const isNewEpisode =
      prevReport !== null && !isNewCategory && rowEpisodeKeys[i] !== rowEpisodeKeys[i - 1];
    const rowBorder = isNewCategory
      ? { ...THIN_BORDER, top: CATEGORY_DIVIDER_TOP }
      : isNewEpisode
        ? { ...THIN_BORDER, top: EPISODE_DIVIDER_TOP }
        : THIN_BORDER;

    const rowData = dataRows[i];
    const durItem = durationByCountedReportId.get(report.id);
    const statusDisplay = getReportStatusDisplay(report);
    const isCompleted = Boolean(report.isCompleted);
    const caseCompleted = durItem ? durItem.isCompleted : isCompleted;
    const hasStartedDur = Boolean(durItem && durItem.durationShifts > 0);
    const baseBg =
      statusDisplay.tone === 'success'
        ? 'F0FDF4'
        : i % 2 === 0
          ? 'FFFFFF'
          : 'F8FAFC';

    for (let c = 0; c < colCount; c += 1) {
      const rawVal = String(rowData[c] ?? '');
      const numVal = typeof rowData[c] === 'number' ? (rowData[c] as number) : 0;
      const isMutedDash = rawVal === '-';

      let fillRgb = baseBg;
      let fontColor = isMutedDash ? '64748B' : '0F172A';
      let bold = false;
      let horizontal: 'left' | 'center' | 'right' = 'left';

      if (c === 0) {
        horizontal = 'center';
        bold = true;
        fontColor = '475569';
      } else if (c === 1) {
        horizontal = 'center';
        bold = true;
      } else if (c === 2) {
        const sc = SHIFT_COLORS[report.shift] ?? { bg: 'F1F5F9', fg: '334155' };
        fillRgb = sc.bg;
        fontColor = sc.fg;
        bold = true;
        horizontal = 'center';
      } else if (c === 3) {
        bold = true;
      } else if (c === 4) {
        const cc = CATEGORY_COLORS[report.category] ?? { bg: 'F1F5F9', fg: '334155' };
        fillRgb = cc.bg;
        fontColor = cc.fg;
        bold = true;
      } else if (c === 5) {
        horizontal = 'center';
        bold = true;
        if (typeof report.routineStabilityPercent === 'number') {
          if (shouldEscalateRoutineStability(report.routineStabilityPercent)) {
            fillRgb = 'FFE4E6';
            fontColor = '9F1239';
          } else {
            fillRgb = 'DCFCE7';
            fontColor = '14532D';
          }
        } else if (report.activityStage === 'OH') {
          fillRgb = 'F1F5F9';
          fontColor = '475569';
        } else if (report.activityStage === 'MILITARY') {
          if (report.militaryStatus === 'OK') {
            fillRgb = 'DCFCE7';
            fontColor = '14532D';
          } else if (report.militaryStatus === 'LEAK') {
            fillRgb = 'FFE4E6';
            fontColor = '9F1239';
          } else {
            fillRgb = 'F1F5F9';
            fontColor = '334155';
          }
        } else if (report.activityStage === 'STABILITY') {
          if (report.stabilityStatus === 'OK') {
            fillRgb = 'CCFBF1';
            fontColor = '115E59';
          } else if (report.stabilityStatus === 'LEAK') {
            fillRgb = 'FFE4E6';
            fontColor = '9F1239';
          } else {
            fillRgb = 'F1F5F9';
            fontColor = '334155';
          }
        } else {
          fillRgb = 'FEF3C7';
          fontColor = '92400E';
        }
      } else if (c === 6) {
        horizontal = 'center';
        if (!isMutedDash) {
          fillRgb = 'FFE4E6';
          fontColor = '9F1239';
          bold = true;
        }
      } else if (c === 7) {
        horizontal = 'center';
        if (!isMutedDash) {
          fillRgb = 'FFE4E6';
          fontColor = '9F1239';
          bold = true;
        }
      } else if (c === 12) {
        horizontal = 'center';
        if (!isMutedDash) {
          bold = true;
        }
      } else if (c === 13) {
        horizontal = 'center';
        bold = true;
        if (statusDisplay.tone === 'danger') {
          fillRgb = 'FFE4E6';
          fontColor = '9F1239';
        } else if (statusDisplay.tone === 'success') {
          fillRgb = 'BBF7D0';
          fontColor = '14532D';
        } else {
          fillRgb = 'FEF3C7';
          fontColor = '92400E';
        }
      } else if (c === 14) {
        horizontal = 'center';
        if (isMutedDash) {
          bold = false;
          fillRgb = baseBg;
          fontColor = '64748B';
        } else {
          bold = hasStartedDur;
          if (!hasStartedDur) {
            fillRgb = baseBg;
            fontColor = '64748B';
          } else {
            fillRgb = caseCompleted ? 'DCFCE7' : 'CCFBF1';
            fontColor = caseCompleted ? '14532D' : '115E59';
          }
        }
      } else if (c === 15) {
        horizontal = 'center';
        if (isMutedDash) {
          bold = false;
          fillRgb = baseBg;
          fontColor = '64748B';
        } else {
          bold = numVal > 0;
          fillRgb = numVal > 0 ? 'E0E7FF' : baseBg;
          fontColor = numVal > 0 ? '3730A3' : '94A3B8';
        }
      } else if (c === 16) {
        horizontal = 'center';
        if (isMutedDash) {
          bold = false;
          fillRgb = baseBg;
          fontColor = '64748B';
        } else {
          bold = numVal > 0;
          fillRgb = numVal > 0 ? 'CCFBF1' : baseBg;
          fontColor = numVal > 0 ? '115E59' : '94A3B8';
        }
      } else if (c === 17) {
        horizontal = 'center';
        if (isMutedDash) {
          bold = false;
          fillRgb = baseBg;
          fontColor = '64748B';
        } else {
          bold = numVal > 0;
          fillRgb = numVal > 0 ? 'E0F2FE' : baseBg;
          fontColor = numVal > 0 ? '075985' : '94A3B8';
        }
      } else if (c === 19) {
        fontColor = '475569';
      }

      const verticalAlign: 'top' | 'center' = mergedCellKeys.has(`${r}:${c}`)
        ? 'center'
        : 'top';

      ensureStyledCell(ws, r, c, {
        font: {
          name: 'Calibri',
          sz: 10,
          bold,
          color: { rgb: fontColor },
        },
        fill: {
          patternType: 'solid',
          fgColor: { rgb: fillRgb },
        },
        alignment: {
          vertical: verticalAlign,
          horizontal,
          wrapText: true,
        },
        ...(c === 6 && typeof rowData[c] === 'number'
          ? { numFmt: '0" Box"' }
          : (c === 15 || c === 16 || c === 17) && typeof rowData[c] === 'number'
            ? { numFmt: '0' }
            : {}),
        border: rowBorder,
      });
    }
  }

  const lastCol = XLSX.utils.encode_col(Math.max(0, colCount - 1));
  const lastDataRowExcel = Math.max(2, 2 + sortedReports.length);
  ws['!autofilter'] = { ref: `A2:${lastCol}${lastDataRowExcel}` };
  ws['!rows'] = rowHeights;
  (ws as Record<string, unknown>)['!views'] = [
    { state: 'frozen', ySplit: 2, topLeftCell: 'A3', activePane: 'bottomLeft' },
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'DETAIL DATA');
  return wb;
}

const FROZEN_TOP_TWO_ROWS_VIEW_XML =
  '<sheetViews><sheetView workbookViewId="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A3" sqref="A3"/></sheetView></sheetViews>';

function injectFreezePaneXml(rawBytes: Uint8Array): Uint8Array {
  const cfb = XLSX.CFB.read(rawBytes, { type: 'array' });
  const paths: string[] = Array.isArray(cfb?.FullPaths) ? cfb.FullPaths : [];
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  for (let i = 0; i < paths.length; i += 1) {
    const p = paths[i];
    if (!p || !/xl\/worksheets\/sheet\d+\.xml$/i.test(p)) continue;
    const entry = cfb.FileIndex?.[i];
    if (!entry?.content) continue;
    const contentArr = Array.isArray(entry.content)
      ? new Uint8Array(entry.content)
      : new Uint8Array(entry.content);
    const xml = decoder.decode(contentArr);
    const patchedXml = xml.replace(
      /<sheetViews>[\s\S]*?<\/sheetViews>/,
      FROZEN_TOP_TWO_ROWS_VIEW_XML
    );
    if (patchedXml !== xml) {
      const encoded = encoder.encode(patchedXml);
      entry.content = Array.from(encoded);
      entry.size = encoded.length;
    }
  }

  const out = XLSX.CFB.write(cfb, { type: 'array', fileType: 'zip' });
  return out instanceof Uint8Array ? out : new Uint8Array(out);
}

export function serializeHandoverWorkbook(wb: WorkBook): Uint8Array {
  const raw = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as number[] | Uint8Array;
  const rawBytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  return injectFreezePaneXml(rawBytes);
}

export function downloadHandoverExcel(
  reports: HandoverReport[],
  filename: string = buildHandoverFilename(),
  allReportsForDuration?: HandoverReport[]
): { filename: string; rowCount: number } {
  const wb = buildHandoverWorkbook(reports, allReportsForDuration);
  const bytes = serializeHandoverWorkbook(wb);

  if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
    const blob = new Blob([new Uint8Array(bytes)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } else {
    XLSX.writeFile(wb, filename);
  }

  return { filename, rowCount: reports.length };
}
