import { useMemo, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import type {
  CategoryType,
  HandoverReport,
} from '../../shared/types/handover';
import { loadReportsFirebase } from '../../backend/services';
import {
  buildHandoverFilename,
  downloadHandoverExcel,
} from '../../domain/handover/excelExport';
import {
  computeCaseDurations,
  filterAndSortReports,
} from '../../domain/handover/handoverLogic';
import { HandoverFilterBar, type UniformFilterPatch } from '../ui/HandoverFilterBar';

interface ExportViewProps {
  reports: HandoverReport[];
  onRefreshReports: (nextReports: HandoverReport[]) => void;
}

export function ExportView({ reports, onRefreshReports }: ExportViewProps) {
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [exportCategory, setExportCategory] = useState<CategoryType | 'ALL'>('ALL');
  const [exportMachine, setExportMachine] = useState<string>('ALL');
  const [keyword, setKeyword] = useState('');
  const [exporting, setExporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const allDurations = useMemo(() => computeCaseDurations(reports), [reports]);

  const previewRows = useMemo(
    () =>
      filterAndSortReports(reports, {
        date: '',
        startDate,
        endDate,
        shift: 'ALL',
        category: exportCategory,
        machine: exportMachine,
        keyword,
      }),
    [reports, startDate, endDate, exportCategory, exportMachine, keyword]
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

  const targetFilename = buildHandoverFilename();

  function handleFilterChange(patch: UniformFilterPatch) {
    if (patch.startDate !== undefined) setStartDate(patch.startDate);
    if (patch.endDate !== undefined) setEndDate(patch.endDate);
    if (patch.machine !== undefined) setExportMachine(patch.machine);
    if (patch.category !== undefined) setExportCategory(patch.category);
    if (patch.keyword !== undefined) setKeyword(patch.keyword);
  }

  function handleResetFilters() {
    setStartDate('');
    setEndDate('');
    setExportMachine('ALL');
    setExportCategory('ALL');
    setKeyword('');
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
        shift: 'ALL',
        category: exportCategory,
        machine: exportMachine,
        keyword,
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
      {/* Uniform Filter Section */}
      <div className="bg-surface divide-y divide-line">
        <HandoverFilterBar
          idPrefix="export"
          reports={reports}
          startDate={startDate}
          endDate={endDate}
          machine={exportMachine}
          category={exportCategory}
          keyword={keyword}
          onChange={handleFilterChange}
          onReset={handleResetFilters}
          summaryNode={
            <p className="text-xs text-ink-muted tabular-nums">
              <span className="font-semibold text-ink">{previewRows.length}</span>{' '}
              baris laporan siap diekspor
            </p>
          }
        />

        {statusMsg && (
          <div className="px-4 sm:px-5 py-3">
            <div
              role="status"
              className={`animate-toast-enter p-3.5 rounded-xl border shadow-sm text-sm ${
                statusMsg.ok
                  ? 'bg-[#E9F6F0] border-[#B6DFCD] text-[#115E46] dark:bg-[#122921] dark:border-[#224A3B] dark:text-[#8CD9BC]'
                  : 'bg-[#FDF0F1] border-[#F0C2C8] text-[#9F2433] dark:bg-[#2B1519] dark:border-[#4D232A] dark:text-[#F2A6B0]'
              }`}
            >
              {statusMsg.text}
            </div>
          </div>
        )}

        {/* Summary Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-line bg-subtle shadow-xs dark:shadow-black/25">
          <div className="px-4 sm:px-5 py-3.5">
            <p className="text-xs text-ink-muted">Baris Laporan</p>
            <p className="mt-0.5 text-lg font-bold text-ink tabular-nums">
              {exportMetrics.totalReports}
            </p>
          </div>
          <div className="px-4 sm:px-5 py-3.5">
            <p className="text-xs text-ink-muted">Total Kasus</p>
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
              Akumulasi {exportMetrics.totalCases} kasus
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
                ({exportMetrics.totalStabilityTests}x Uji · {exportMetrics.totalCases} kasus)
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
            className="w-full sm:w-auto min-h-[46px] px-6 py-2.5 rounded-full bg-accent hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold shadow-md shadow-accent/25 dark:shadow-black/45 hover:shadow-lg active:scale-[0.98] inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap"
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
