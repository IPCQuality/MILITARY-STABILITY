import XLSX, { type CellStyle } from 'xlsx-js-style';
import type { PressTestRecord } from '../../shared/types/pressTest';
import { formatDateTimeId } from '../handover/handoverLogic';
import { sanitizeSpreadsheetCellValue } from '../handover/excelExport';
import { formatPressTestLeaksSummary } from './pressTestLogic';

export const PRESS_TEST_EXPORT_TITLE = 'Data Press-Test';

export const PRESS_TEST_EXPORT_HEADERS = [
  'No',
  'Tanggal',
  'Shift',
  'Mesin',
  'Varian',
  'Kategori',
  'Jumlah Turunan',
  'Status',
  'Detail Jenis Bocor & Line',
  'Jumlah Foto',
  'Catatan',
  'PIC',
  'Waktu Dibuat',
] as const;

export function buildPressTestExportDataset(
  records: readonly PressTestRecord[]
): {
  title: string;
  headers: string[];
  dataRows: (string | number)[][];
} {
  const sorted = [...records].sort((a, b) => {
    const dCmp = a.reportDate.localeCompare(b.reportDate);
    if (dCmp !== 0) return dCmp;
    const sCmp = a.shift.localeCompare(b.shift);
    if (sCmp !== 0) return sCmp;
    return a.createdAt.localeCompare(b.createdAt);
  });

  const dataRows = sorted.map((r, idx) => {
    const photoCount = r.leaks.filter((item) => Boolean(item.photoDataUrl)).length;
    const rawRow: (string | number)[] = [
      idx + 1,
      r.reportDate,
      r.shift,
      r.machine,
      r.variant,
      r.category,
      r.turunanCount,
      r.hasLeak ? 'Ada Bocor' : 'OK (Nihil)',
      r.hasLeak ? formatPressTestLeaksSummary(r) : '-',
      photoCount,
      r.notes.trim() || '-',
      r.createdByName,
      formatDateTimeId(r.createdAt),
    ];
    return rawRow.map(sanitizeSpreadsheetCellValue);
  });

  return {
    title: PRESS_TEST_EXPORT_TITLE,
    headers: [...PRESS_TEST_EXPORT_HEADERS],
    dataRows,
  };
}

export function buildPressTestExportFilename(
  startDate: string,
  endDate: string
): string {
  const cleanStart = startDate.replace(/[^0-9-]/g, '') || 'all';
  const cleanEnd = endDate.replace(/[^0-9-]/g, '') || 'all';
  return `Press_Test_${cleanStart}_sd_${cleanEnd}.xlsx`;
}

export function downloadPressTestExcel(
  records: readonly PressTestRecord[],
  startDate: string,
  endDate: string
): string {
  const { title, headers, dataRows } = buildPressTestExportDataset(records);
  const allRows: (string | number)[][] = [
    [title, ...Array(headers.length - 1).fill('')],
    headers,
    ...dataRows,
  ];
  const ws = XLSX.utils.aoa_to_sheet(allRows);
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } }];
  ws['!cols'] = [
    { wch: 6 },
    { wch: 13 },
    { wch: 10 },
    { wch: 16 },
    { wch: 28 },
    { wch: 18 },
    { wch: 15 },
    { wch: 14 },
    { wch: 36 },
    { wch: 12 },
    { wch: 28 },
    { wch: 18 },
    { wch: 20 },
  ];

  const thinBorder = {
    top: { style: 'thin', color: { rgb: 'CBD5E1' } },
    bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
    left: { style: 'thin', color: { rgb: 'CBD5E1' } },
    right: { style: 'thin', color: { rgb: 'CBD5E1' } },
  } as const;

  const titleStyle: CellStyle = {
    font: { name: 'Calibri', sz: 14, bold: true, color: { rgb: 'FFFFFF' } },
    fill: { patternType: 'solid', fgColor: { rgb: '0F766E' } },
    alignment: { horizontal: 'center', vertical: 'center' },
  };
  const headerStyle: CellStyle = {
    font: { name: 'Calibri', sz: 10.5, bold: true, color: { rgb: '0F172A' } },
    fill: { patternType: 'solid', fgColor: { rgb: 'E2ECE9' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: thinBorder,
  };

  for (let c = 0; c < headers.length; c++) {
    const tAddr = XLSX.utils.encode_cell({ r: 0, c });
    if (!ws[tAddr]) ws[tAddr] = { t: 's', v: '' };
    ws[tAddr].s = titleStyle;

    const hAddr = XLSX.utils.encode_cell({ r: 1, c });
    if (!ws[hAddr]) ws[hAddr] = { t: 's', v: '' };
    ws[hAddr].s = headerStyle;
  }

  for (let i = 0; i < dataRows.length; i++) {
    const rIdx = i + 2;
    const isLeak = dataRows[i][7] === 'Ada Bocor';
    for (let c = 0; c < headers.length; c++) {
      const addr = XLSX.utils.encode_cell({ r: rIdx, c });
      if (!ws[addr]) ws[addr] = { t: 's', v: '' };
      const isCenter = c === 0 || c === 1 || c === 2 || c === 6 || c === 7 || c === 9;
      let fillRgb = i % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
      let fgRgb = '1E293B';
      let bold = false;
      if (c === 7) {
        bold = true;
        fillRgb = isLeak ? 'FFE4E6' : 'DCFCE7';
        fgRgb = isLeak ? '9F1239' : '14532D';
      }
      ws[addr].s = {
        font: { name: 'Calibri', sz: 10, bold, color: { rgb: fgRgb } },
        fill: { patternType: 'solid', fgColor: { rgb: fillRgb } },
        alignment: {
          horizontal: isCenter ? 'center' : 'left',
          vertical: 'center',
          wrapText: true,
        },
        border: thinBorder,
      };
    }
  }

  ws['!rows'] = [{ hpt: 30 }, { hpt: 28 }, ...dataRows.map(() => ({ hpt: 24 }))];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Press-Test');
  const filename = buildPressTestExportFilename(startDate, endDate);
  XLSX.writeFile(wb, filename);
  return filename;
}
