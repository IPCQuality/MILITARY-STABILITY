import { useMemo, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import type { HandoverReport } from '../../shared/types/handover';
import {
  buildHandoverFilename,
  downloadHandoverExcel,
} from '../../domain/handover/excelExport';
import {
  computeCaseDurations,
  filterAndSortReports,
} from '../../domain/handover/handoverLogic';
import {
  areExportWindowsEqual,
  EXPORT_QUERY_LIMIT,
  mergeReportsById,
  type ExportQueryWindow,
} from '../../domain/handover/queryWindow';
import { HandoverFilterBar, type UniformFilterPatch } from '../ui/HandoverFilterBar';

interface ExportViewProps {
  filters: ExportQueryWindow;
  appliedWindow: ExportQueryWindow | null;
  exportReports: HandoverReport[];
  durationContextReports: HandoverReport[];
  loading: boolean;
  statusMsg: { ok: boolean; text: string } | null;
  machineOptions?: readonly string[];
  showFilterFields?: boolean;
  onChangeFilters: (next: ExportQueryWindow) => void;
  onApplyFilters: () => void;
  onResetFilters: () => void;
  onSetStatusMsg: (msg: { ok: boolean; text: string } | null) => void;
}

export function ExportView({
  filters,
  appliedWindow,
  exportReports,
  durationContextReports,
  loading,
  statusMsg,
  machineOptions,
  showFilterFields = true,
  onChangeFilters,
  onApplyFilters,
  onResetFilters,
  onSetStatusMsg,
}: ExportViewProps) {
  const [exporting, setExporting] = useState(false);

  const isFilterApplied = useMemo(
    () => areExportWindowsEqual(filters, appliedWindow),
    [filters, appliedWindow]
  );

  const filterBarReports = useMemo(
    () => mergeReportsById(durationContextReports, exportReports),
    [durationContextReports, exportReports]
  );

  const durationPool = useMemo(
    () => mergeReportsById(durationContextReports, exportReports),
    [durationContextReports, exportReports]
  );

  const allDurations = useMemo(() => computeCaseDurations(durationPool), [durationPool]);

  const previewRows = useMemo(() => {
    if (!isFilterApplied) return [];
    return filterAndSortReports(exportReports, {
      date: '',
      startDate: filters.startDate,
      endDate: filters.endDate,
      shift: 'ALL',
      category: filters.category,
      machine: filters.machine,
      keyword: '',
    });
  }, [isFilterApplied, exportReports, filters]);

  const exportMetrics = useMemo(() => {
    if (!isFilterApplied) {
      return {
        totalReports: 0,
        totalCases: 0,
        totalMilitary: 0,
        totalStability: 0,
        totalStabilityTests: 0,
      };
    }
    const casePreviewIdSet = new Set(
      previewRows
        .filter((r) => r.category !== 'STABILITY RUTIN')
        .map((r) => r.id)
    );
    const matchingCases = allDurations.filter((item) =>
      item.reportIds.some((id) => casePreviewIdSet.has(id))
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
  }, [isFilterApplied, previewRows, allDurations]);

  function handleFilterChange(patch: UniformFilterPatch) {
    onSetStatusMsg(null);
    onChangeFilters({
      startDate: patch.startDate !== undefined ? patch.startDate : filters.startDate,
      endDate: patch.endDate !== undefined ? patch.endDate : filters.endDate,
      machine: patch.machine !== undefined ? patch.machine : filters.machine,
      category: patch.category !== undefined ? patch.category : filters.category,
    });
  }

  function handleExportXlsx() {
    if (!isFilterApplied || loading || exporting) return;
    onSetStatusMsg(null);
    setExporting(true);
    try {
      if (previewRows.length === 0) {
        onSetStatusMsg({
          ok: false,
          text: 'Tidak ada data laporan yang sesuai filter untuk diekspor.',
        });
        return;
      }

      const filename = buildHandoverFilename();
      const res = downloadHandoverExcel(previewRows, filename, durationPool);
      onSetStatusMsg({
        ok: true,
        text: `File "${res.filename}" berhasil diunduh (${res.rowCount} baris laporan).`,
      });
    } catch (err) {
      onSetStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Gagal mengunduh file Excel (.xlsx).',
      });
    } finally {
      setExporting(false);
    }
  }

  const canDownload = isFilterApplied && !loading && !exporting && previewRows.length > 0;
  const isTruncated = isFilterApplied && exportReports.length >= EXPORT_QUERY_LIMIT;

  return (
    <div className="w-full">
      {/* Uniform Filter Section */}
      <HandoverFilterBar
        idPrefix="export"
        reports={filterBarReports}
        startDate={filters.startDate}
        endDate={filters.endDate}
        machine={filters.machine}
        machineOptions={machineOptions}
        category={filters.category}
        keyword=""
        showFilterFields={showFilterFields}
        showSearch={false}
        showApplyButton={!isFilterApplied || loading}
        applyButtonLabel={loading ? 'Memuat...' : 'Terapkan Filter'}
        applyDisabled={loading || exporting}
        onApplyFilters={onApplyFilters}
        onChange={handleFilterChange}
        onReset={onResetFilters}
        summaryNode={
          <p className="text-xs text-ink-muted tabular-nums truncate">
            {loading ? (
              <span>Memuat data ekspor...</span>
            ) : !isFilterApplied ? (
              <span>Filter belum diterapkan</span>
            ) : (
              <>
                <span className="font-bold text-ink">{previewRows.length}</span>{' '}
                siap ekspor
              </>
            )}
          </p>
        }
      />

      <div className="w-full px-3 sm:px-5 lg:px-6 py-3 sm:py-4 space-y-4">
        {statusMsg && (
          <div
            role="status"
            className={`animate-toast-enter p-3.5 rounded-2xl border shadow-xs text-xs sm:text-sm ${
              statusMsg.ok
                ? 'bg-[#E9F6F0] border-[#B6DFCD] text-[#115E46] dark:bg-[#122921] dark:border-[#224A3B] dark:text-[#8CD9BC]'
                : 'bg-[#FDF0F1] border-[#F0C2C8] text-[#9F2433] dark:bg-[#2B1519] dark:border-[#4D232A] dark:text-[#F2A6B0]'
            }`}
          >
            {statusMsg.text}
          </div>
        )}

        {isTruncated && (
          <div
            role="alert"
            data-testid="export-truncation-warning"
            className="p-3.5 rounded-2xl border border-[#EED29F] dark:border-[#4A3A20] bg-[#FDF5E6] dark:bg-[#271F12] text-[#8A5311] dark:text-[#F0C67F] text-xs sm:text-sm shadow-xs"
          >
            Data mencapai batas <span className="font-mono font-semibold">{EXPORT_QUERY_LIMIT}</span> baris laporan. Persempit rentang tanggal atau pilih mesin/kategori agar tidak ada data yang terpotong saat ekspor Excel.
          </div>
        )}

        <section className="rounded-2xl border border-line bg-surface shadow-xs dark:shadow-black/25 overflow-hidden">
          <div className="px-4 py-2.5 sm:py-3 border-b border-line flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-ink text-sm">
              Ringkasan Ekspor Excel (.xlsx)
            </span>
            <span className="font-mono text-xs text-ink-muted tabular-nums shrink-0">
              {loading
                ? 'Menyinkronkan...'
                : !isFilterApplied
                  ? 'Menunggu filter'
                  : `${previewRows.length} baris`}
            </span>
          </div>

          {/* Summary Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-line bg-surface">
            <div className="px-4 py-3.5">
              <p className="text-xs font-medium text-ink-muted">Baris Laporan</p>
              <p
                className={`mt-1 font-mono text-lg sm:text-xl font-bold tabular-nums ${
                  isFilterApplied ? 'text-ink' : 'text-ink-subtle'
                }`}
              >
                {isFilterApplied ? exportMetrics.totalReports : '-'}
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-xs font-medium text-ink-muted">Total Kasus</p>
              <p
                className={`mt-1 font-mono text-lg sm:text-xl font-bold tabular-nums ${
                  isFilterApplied ? 'text-ink' : 'text-ink-subtle'
                }`}
              >
                {isFilterApplied ? exportMetrics.totalCases : '-'}
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-xs font-medium text-ink-muted">Total Military</p>
              <p
                className={`mt-1 font-mono text-lg sm:text-xl font-bold tabular-nums ${
                  isFilterApplied ? 'text-accent-text' : 'text-ink-subtle'
                }`}
              >
                {isFilterApplied ? exportMetrics.totalMilitary : '-'}
              </p>
              {isFilterApplied && (
                <p className="text-[11px] text-ink-muted tabular-nums mt-0.5">
                  Akumulasi {exportMetrics.totalCases} kasus
                </p>
              )}
            </div>
            <div className="px-4 py-3.5">
              <p className="text-xs font-medium text-ink-muted">Total Stability</p>
              <p
                className={`mt-1 font-mono text-lg sm:text-xl font-bold tabular-nums ${
                  isFilterApplied
                    ? 'text-[#164A56] dark:text-[#96CCD9]'
                    : 'text-ink-subtle'
                }`}
              >
                {!isFilterApplied
                  ? '-'
                  : exportMetrics.totalStabilityTests > exportMetrics.totalStability
                    ? `${exportMetrics.totalStability} Siklus`
                    : exportMetrics.totalStability}
              </p>
              {isFilterApplied &&
                exportMetrics.totalStabilityTests > exportMetrics.totalStability && (
                  <p className="text-[11px] text-ink-muted tabular-nums mt-0.5">
                    ({exportMetrics.totalStabilityTests}x Uji · {exportMetrics.totalCases} kasus)
                  </p>
                )}
            </div>
          </div>

          {/* Excel (.xlsx) Export Footer */}
          <div className="px-4 py-3 border-t border-line bg-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            {!isFilterApplied ? (
              <p className="text-xs text-ink-muted">
                Wajib klik <span className="font-semibold text-ink">Terapkan Filter</span> terlebih dahulu untuk mengaktifkan tombol Unduh Excel.
              </p>
            ) : previewRows.length === 0 ? (
              <p className="text-xs text-ink-muted">
                Tidak ada data laporan yang sesuai filter untuk diekspor.
              </p>
            ) : (
              <span className="hidden sm:block" aria-hidden="true" />
            )}
            <button
              type="button"
              disabled={!canDownload}
              onClick={handleExportXlsx}
              data-testid="export-xlsx-btn"
              className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-full bg-accent hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold shadow-md shadow-accent/25 dark:shadow-black/45 hover:shadow-lg active:scale-[0.98] inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap shrink-0"
            >
              {exporting ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>{exporting ? 'Menyiapkan File...' : 'Unduh Excel (.xlsx)'}</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
