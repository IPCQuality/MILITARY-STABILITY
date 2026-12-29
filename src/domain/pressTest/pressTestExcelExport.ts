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

export const PRESS_TEST_BACKUP_HEADERS = [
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
  'Nama File Foto',
  'Catatan',
  'PIC',
  'Waktu Dibuat',
] as const;

export interface PressTestExcelOptions {
  photoNamesByRecordId?: ReadonlyMap<string, readonly string[]>;
  title?: string;
}

export function buildPressTestExportDataset(
  records: readonly PressTestRecord[],
  options?: PressTestExcelOptions
): {
  title: string;
  headers: string[];
  dataRows: (string | number)[][];
  hasPhotoNamesColumn: boolean;
} {
  const hasPhotoNamesColumn = Boolean(options?.photoNamesByRecordId);
  const sorted = [...records].sort((a, b) => {
    const dCmp = a.reportDate.localeCompare(b.reportDate);
    if (dCmp !== 0) return dCmp;
    const sCmp = a.shift.localeCompare(b.shift);
    if (sCmp !== 0) return sCmp;
    return a.createdAt.localeCompare(b.createdAt);
  });

  const dataRows = sorted.map((r, idx) => {
    const photoCount = r.leaks.filter((item) => Boolean(item.photoDataUrl)).length;
    const photoNames = options?.photoNamesByRecordId?.get(r.id) ?? [];
    const photoNamesText = photoNames.length > 0 ? photoNames.join('\n') : '-';
    const rawRow: (string | number)[] = hasPhotoNamesColumn
      ? [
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
          photoNamesText,
          r.notes.trim() || '-',
          r.createdByName,
          formatDateTimeId(r.createdAt),
        ]
      : [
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
    title: options?.title?.trim() || PRESS_TEST_EXPORT_TITLE,
    headers: hasPhotoNamesColumn
      ? [...PRESS_TEST_BACKUP_HEADERS]
      : [...PRESS_TEST_EXPORT_HEADERS],
    dataRows,
    hasPhotoNamesColumn,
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

export function buildPressTestWorkbook(
  records: readonly PressTestRecord[],
  options?: PressTestExcelOptions
) {
  const { title, headers, dataRows, hasPhotoNamesColumn } =
    buildPressTestExportDataset(records, options);
  const allRows: (string | number)[][] = [
    [title, ...Array(headers.length - 1).fill('')],
    headers,
    ...dataRows,
  ];
  const ws = XLSX.utils.aoa_to_sheet(allRows);
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } }];
  ws['!cols'] = hasPhotoNamesColumn
    ? [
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
        { wch: 44 },
        { wch: 28 },
        { wch: 18 },
        { wch: 20 },
      ]
    : [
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
    const photoNamesColIdx = hasPhotoNamesColumn ? 10 : -1;
    const photoNameValue =
      photoNamesColIdx >= 0 ? String(dataRows[i][photoNamesColIdx] ?? '') : '';
    const photoLineCount =
      photoNameValue && photoNameValue !== '-'
        ? photoNameValue.split('\n').length
        : 1;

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

    if (!ws['!rows']) ws['!rows'] = [];
    ws['!rows'][rIdx] = { hpt: Math.max(24, photoLineCount * 16 + 8) };
  }

  if (!ws['!rows']) ws['!rows'] = [];
  ws['!rows'][0] = { hpt: 30 };
  ws['!rows'][1] = { hpt: 28 };

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Press-Test');
  return wb;
}

export function serializePressTestWorkbook(
  wb: ReturnType<typeof XLSX.utils.book_new>
): Uint8Array {
  const raw = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as
    | number[]
    | Uint8Array;
  return raw instanceof Uint8Array ? raw : new Uint8Array(raw);
}

export function downloadPressTestExcel(
  records: readonly PressTestRecord[],
  startDate: string,
  endDate: string
): string {
  const wb = buildPressTestWorkbook(records);
  const filename = buildPressTestExportFilename(startDate, endDate);
  XLSX.writeFile(wb, filename);
  return filename;
}
