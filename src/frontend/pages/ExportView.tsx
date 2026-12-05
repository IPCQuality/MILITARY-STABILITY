import { useMemo, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import {
  CATEGORIES,
  MACHINE_OPTIONS,
  SHIFTS,
  type CategoryType,
  type HandoverReport,
  type ShiftType,
} from '../../shared/types/handover';
import { loadReportsFirebase } from '../../backend/services';
import {
  buildHandoverFilename,
  downloadHandoverExcel,
} from '../../domain/handover/excelExport';
import {
  computeCaseDurations,
  filterAndSortReports,
  getOperationalDateString,
} from '../../domain/handover/handoverLogic';

interface ExportViewProps {
  reports: HandoverReport[];
  onRefreshReports: (nextReports: HandoverReport[]) => void;
}

export function ExportView({ reports, onRefreshReports }: ExportViewProps) {
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [exportShift, setExportShift] = useState<ShiftType | 'ALL'>('ALL');
  const [exportCategory, setExportCategory] = useState<CategoryType | 'ALL'>('ALL');
  const [exportMachine, setExportMachine] = useState<string>('ALL');
  const [exporting, setExporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const allDurations = useMemo(() => computeCaseDurations(reports), [reports]);

  const { activeMachines, otherMachines, hasNonMachineReports } = useMemo(() => {
    const activeMap = new Map<string, string>();
    let hasUmum = false;

    for (const rep of reports) {
      if (exportCategory !== 'ALL' && rep.category !== exportCategory) continue;
      const trimmed = (rep.machine ?? '').trim();
      if (!trimmed) {
        hasUmum = true;
        continue;
      }
      const key = trimmed.toUpperCase();
      if (!activeMap.has(key)) {
        activeMap.set(key, trimmed);
      }
    }

    const activeList = Array.from(activeMap.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
    const otherList = MACHINE_OPTIONS.filter(
      (m) => !activeMap.has(m.toUpperCase())
    );

    return {
      activeMachines: activeList,
      otherMachines: otherList,
      hasNonMachineReports: hasUmum,
    };
  }, [reports, exportCategory]);

  const previewRows = useMemo(
    () =>
      filterAndSortReports(reports, {
        date: '',
        startDate,
        endDate,
        shift: exportShift,
        category: exportCategory,
        machine: exportMachine,
        keyword: '',
      }),
    [reports, startDate, endDate, exportShift, exportCategory, exportMachine]
  );

  const exportMetrics = useMemo(() => {
    const previewIdSet = new Set(previewRows.map((r) => r.id));
    const matchingCases = allDurations.filter((item) =>
      item.reportIds.some((id) => previewIdSet.has(id))
    );
    const totalMilitary = matchingCases.reduce(
      (sum, item) => sum + item.totalMilitary,
      0
    );
    const totalStability = matchingCases.reduce(
      (sum, item) => sum + item.totalStability,
      0
    );
    const totalStabilityTests = matchingCases.reduce(
      (sum, item) => sum + item.totalStabilityTests,
      0
    );
    return {
      totalReports: previewRows.length,
      totalCases: matchingCases.length,
      totalMilitary,
      totalStability,
      totalStabilityTests,
    };
  }, [previewRows, allDurations]);

  const operationalToday = getOperationalDateString();
  const [opYear, opMonth, opDay] = operationalToday.split('-').map(Number);
  const past7DateStr = useMemo(() => {
    const d = new Date(opYear, opMonth - 1, opDay - 6, 12, 0);
    return getOperationalDateString(d);
  }, [opYear, opMonth, opDay]);
  const monthStartStr = useMemo(() => {
    const d = new Date(opYear, opMonth - 1, 1, 12, 0);
    return getOperationalDateString(d);
  }, [opYear, opMonth]);

  const targetFilename = buildHandoverFilename();

  function applyPreset(preset: 'all' | 'today' | '7days' | 'month') {
    if (preset === 'all') {
      setStartDate('');
      setEndDate('');
    } else if (preset === 'today') {
      setStartDate(operationalToday);
      setEndDate(operationalToday);
    } else if (preset === '7days') {
      setStartDate(past7DateStr);
      setEndDate(operationalToday);
    } else if (preset === 'month') {
      setStartDate(monthStartStr);
      setEndDate(operationalToday);
    }
  }

  async function handleExportExcel() {
    setStatusMsg(null);
    setExporting(true);
    try {
      const fresh = await loadReportsFirebase();
      if (fresh.error) {
        setStatusMsg({
          ok: false,
          text: `Gagal mengambil data terbaru sebelum ekspor: ${fresh.error}`,
        });
        return;
      }

      onRefreshReports(fresh.reports);

      const filteredForExport = filterAndSortReports(fresh.reports, {
        date: '',
        startDate,
        endDate,
        shift: exportShift,
        category: exportCategory,
        machine: exportMachine,
        keyword: '',
      });

      if (filteredForExport.length === 0) {
        setStatusMsg({
          ok: false,
          text: 'Tidak ada data laporan yang sesuai filter untuk diekspor.',
        });
        return;
      }

      const result = downloadHandoverExcel(
        filteredForExport,
        targetFilename,
        fresh.reports
      );
      setStatusMsg({
        ok: true,
        text: `Berhasil mengunduh ${result.filename} (${result.rowCount} laporan).`,
      });
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="w-full divide-y divide-line">
      {/* Filter & Download Section */}
      <div className="bg-surface divide-y divide-line">
        <div className="px-4 sm:px-5 py-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-ink">
              Filter Data Ekspor
            </span>
            <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-subtle border border-line">
              <button
                type="button"
                onClick={() => applyPreset('all')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${
                  startDate === '' && endDate === ''
                    ? 'bg-surface dark:bg-elevated text-accent-text shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Semua
              </button>
              <button
                type="button"
                onClick={() => applyPreset('today')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${
                  startDate === operationalToday && endDate === operationalToday
                    ? 'bg-surface dark:bg-elevated text-accent-text shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={() => applyPreset('7days')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${
                  startDate === past7DateStr && endDate === operationalToday
                    ? 'bg-surface dark:bg-elevated text-accent-text shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                7 Hari Terakhir
              </button>
              <button
                type="button"
                onClick={() => applyPreset('month')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${
                  startDate === monthStartStr && endDate === operationalToday
                    ? 'bg-surface dark:bg-elevated text-accent-text shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Bulan Ini
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label
                htmlFor="export-start-date"
                className="block text-xs font-semibold text-ink-muted mb-1"
              >
                Dari Tanggal
              </label>
              <input
                id="export-start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono border border-line-strong rounded-lg bg-input text-ink focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
              />
            </div>

            <div>
              <label
                htmlFor="export-end-date"
                className="block text-xs font-semibold text-ink-muted mb-1"
              >
                Sampai Tanggal
              </label>
              <input
                id="export-end-date"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono border border-line-strong rounded-lg bg-input text-ink focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
              />
            </div>

            <div>
              <label
                htmlFor="export-shift"
                className="block text-xs font-semibold text-ink-muted mb-1"
              >
                Shift
              </label>
              <select
                id="export-shift"
                value={exportShift}
                onChange={(e) => setExportShift(e.target.value as ShiftType | 'ALL')}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-line-strong rounded-lg bg-input text-ink focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
              >
                <option value="ALL">Semua Shift</option>
                {SHIFTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="export-category"
                className="block text-xs font-semibold text-ink-muted mb-1"
              >
                Kategori
              </label>
              <select
                id="export-category"
                value={exportCategory}
                onChange={(e) => setExportCategory(e.target.value as CategoryType | 'ALL')}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-line-strong rounded-lg bg-input text-ink focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
              >
                <option value="ALL">Semua Kategori</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="export-machine"
                className="block text-xs font-semibold text-ink-muted mb-1"
              >
                Mesin
              </label>
              <select
                id="export-machine"
                value={exportMachine}
                onChange={(e) => setExportMachine(e.target.value)}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-line-strong rounded-lg bg-input text-ink focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
              >
                <option value="ALL">Semua Mesin</option>
                {activeMachines.length > 0 && (
                  <optgroup label="Mesin di Laporan">
                    {activeMachines.map((m) => (
                      <option key={`active-${m}`} value={m}>
                        {m}
                      </option>
                    ))}
                  </optgroup>
                )}
                {hasNonMachineReports && (
                  <option value="__UMUM__">Umum / Non-Mesin</option>
                )}
                <optgroup label={activeMachines.length > 0 ? 'Daftar Mesin Lainnya' : 'Daftar Mesin'}>
                  {otherMachines.map((m) => (
                    <option key={`opt-${m}`} value={m}>
                      {m}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>
          </div>

          {statusMsg && (
            <div
              role="status"
              className={`p-3.5 rounded-lg border text-sm ${
                statusMsg.ok
                  ? 'bg-[#E9F6F0] border-[#B6DFCD] text-[#115E46] dark:bg-[#122921] dark:border-[#224A3B] dark:text-[#8CD9BC]'
                  : 'bg-[#FDF0F1] border-[#F0C2C8] text-[#9F2433] dark:bg-[#2B1519] dark:border-[#4D232A] dark:text-[#F2A6B0]'
              }`}
            >
              {statusMsg.text}
            </div>
          )}
        </div>

        {/* Summary Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-line bg-subtle">
          <div className="px-4 sm:px-5 py-3.5">
            <p className="text-xs text-ink-muted">Baris Laporan</p>
            <p className="mt-0.5 text-lg font-bold text-ink tabular-nums">
              {exportMetrics.totalReports}
            </p>
          </div>
          <div className="px-4 sm:px-5 py-3.5">
            <p className="text-xs text-ink-muted">Total Case</p>
            <p className="mt-0.5 text-lg font-bold text-ink tabular-nums">
              {exportMetrics.totalCases}
            </p>
          </div>
          <div className="px-4 sm:px-5 py-3.5">
            <p className="text-xs text-ink-muted">Total Military</p>
            <p className="mt-0.5 text-lg font-bold text-accent-text tabular-nums">
              {exportMetrics.totalMilitary}
            </p>
            <p className="text-[11px] text-ink-muted tabular-nums">
              Akumulasi {exportMetrics.totalCases} case
            </p>
          </div>
          <div className="px-4 sm:px-5 py-3.5">
            <p className="text-xs text-ink-muted">Total Stability</p>
            <p className="mt-0.5 text-lg font-bold text-[#164A56] dark:text-[#96CCD9] tabular-nums">
              {exportMetrics.totalStabilityTests > exportMetrics.totalStability
                ? `${exportMetrics.totalStability} Siklus`
                : exportMetrics.totalStability}
            </p>
            {exportMetrics.totalStabilityTests > exportMetrics.totalStability && (
              <p className="text-[11px] text-ink-muted tabular-nums">
                ({exportMetrics.totalStabilityTests}x Uji · {exportMetrics.totalCases} case)
              </p>
            )}
          </div>
        </div>

        {/* Download Footer */}
        <div className="px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-xs font-medium text-ink">
              Siap unduh {previewRows.length} baris laporan
            </p>
            <p className="text-[11px] text-ink-muted font-mono truncate">
              File: {targetFilename}
            </p>
          </div>

          <button
            type="button"
            disabled={exporting || previewRows.length === 0}
            onClick={handleExportExcel}
            className="w-full sm:w-auto min-h-[46px] px-6 py-2.5 rounded-full bg-accent hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold shadow-md shadow-accent/20 dark:shadow-none hover:shadow-lg active:scale-[0.98] inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap"
          >
            {exporting ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>{exporting ? 'Menyiapkan Excel...' : 'Unduh Excel (.xlsx)'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
