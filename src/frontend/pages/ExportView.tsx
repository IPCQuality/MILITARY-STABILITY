import { useEffect, useMemo, useRef, useState } from 'react';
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
import {
  EXPORT_QUERY_LIMIT,
  getExportDefaultDateRange,
  isExportFilterCoveredByFetchedRange,
  type ExportQueryWindow,
} from '../../domain/handover/queryWindow';
import { HandoverFilterBar, type UniformFilterPatch } from '../ui/HandoverFilterBar';

interface ExportViewProps {
  reports: HandoverReport[];
  showFilterFields?: boolean;
  refreshNonce?: number;
  onRefreshReports: (nextReports: HandoverReport[]) => void;
}

export function ExportView({
  reports,
  showFilterFields = true,
  refreshNonce = 0,
  onRefreshReports,
}: ExportViewProps) {
  const initialRange = useMemo(() => getExportDefaultDateRange(), []);
  const [startDate, setStartDate] = useState(() => initialRange.startDate);
  const [endDate, setEndDate] = useState(() => initialRange.endDate);
  const [exportCategory, setExportCategory] = useState<CategoryType | 'ALL'>('ALL');
  const [exportMachine, setExportMachine] = useState<string>('ALL');
  const [loadingDirect, setLoadingDirect] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [hasFreshSnapshot, setHasFreshSnapshot] = useState(false);
  const [fetchedWindow, setFetchedWindow] = useState<ExportQueryWindow | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const onRefreshReportsRef = useRef(onRefreshReports);
  onRefreshReportsRef.current = onRefreshReports;

  const draftWindow = useMemo<ExportQueryWindow>(
    () => ({
      startDate,
      endDate,
      machine: exportMachine,
      category: exportCategory,
    }),
    [startDate, endDate, exportMachine, exportCategory]
  );

  const draftWindowRef = useRef(draftWindow);
  draftWindowRef.current = draftWindow;

  const needsServerFetch = useMemo(
    () => !hasFreshSnapshot || !isExportFilterCoveredByFetchedRange(draftWindow, fetchedWindow),
    [hasFreshSnapshot, draftWindow, fetchedWindow]
  );

  async function fetchServerExportReports(
    targetWindow: ExportQueryWindow,
    options?: { notifyOnSuccess?: boolean }
  ) {
    setLoadingDirect(true);
    try {
      const fresh = await loadReportsFirebase({
        startDate: targetWindow.startDate || undefined,
        endDate: targetWindow.endDate || undefined,
        machine: targetWindow.machine,
        category: targetWindow.category === 'ALL' ? undefined : targetWindow.category,
        limitCount: EXPORT_QUERY_LIMIT,
      });
      if (fresh.error) {
        setStatusMsg({ ok: false, text: fresh.error });
        return fresh;
      }
      setFetchedWindow(targetWindow);
      setHasFreshSnapshot(true);
      onRefreshReportsRef.current(fresh.reports);
      if (options?.notifyOnSuccess) {
        setStatusMsg({ ok: true, text: 'Data ekspor terbaru berhasil dimuat dari server.' });
      }
      return fresh;
    } finally {
      setLoadingDirect(false);
    }
  }

  // Halaman Ekspor mengambil snapshot 30 hari terakhir saat dibuka / tombol Refresh header ditekan;
  // perubahan filter selanjutnya difilter di memori selama masih tercakup rentang yang sudah dimuat.
  useEffect(() => {
    let cancelled = false;
    const targetWindow = draftWindowRef.current;
    setLoadingDirect(true);
    void loadReportsFirebase({
      startDate: targetWindow.startDate || undefined,
      endDate: targetWindow.endDate || undefined,
      machine: targetWindow.machine,
      category: targetWindow.category === 'ALL' ? undefined : targetWindow.category,
      limitCount: EXPORT_QUERY_LIMIT,
    }).then((fresh) => {
      if (cancelled) return;
      setLoadingDirect(false);
      if (fresh.error) {
        setStatusMsg({ ok: false, text: fresh.error });
        return;
      }
      setFetchedWindow(targetWindow);
      setHasFreshSnapshot(true);
      onRefreshReportsRef.current(fresh.reports);
      if (refreshNonce > 0) {
        setStatusMsg({ ok: true, text: 'Data ekspor terbaru berhasil dimuat dari server.' });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [refreshNonce]);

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
        keyword: '',
      }),
    [reports, startDate, endDate, exportCategory, exportMachine]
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

  function handleFilterChange(patch: UniformFilterPatch) {
    if (patch.startDate !== undefined) setStartDate(patch.startDate);
    if (patch.endDate !== undefined) setEndDate(patch.endDate);
    if (patch.machine !== undefined) setExportMachine(patch.machine);
    if (patch.category !== undefined) setExportCategory(patch.category);
  }

  function handleResetFilters() {
    const defaultRange = getExportDefaultDateRange();
    setStartDate(defaultRange.startDate);
    setEndDate(defaultRange.endDate);
    setExportMachine('ALL');
    setExportCategory('ALL');
  }

  async function handleExportXlsx() {
    setStatusMsg(null);
    setExporting(true);
    try {
      let sourceReports = reports;
      if (needsServerFetch) {
        const fresh = await fetchServerExportReports(draftWindow);
        if (!fresh || fresh.error) {
          setStatusMsg({
            ok: false,
            text: `Gagal mengambil data terbaru sebelum ekspor: ${fresh?.error ?? 'Kesalahan jaringan'}`,
          });
          return;
        }
        sourceReports = fresh.reports;
      }

      const filteredForExport = filterAndSortReports(sourceReports, {
        date: '',
        startDate,
        endDate,
        shift: 'ALL',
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

      const filename = buildHandoverFilename();
      const res = downloadHandoverExcel(filteredForExport, filename, sourceReports);
      setStatusMsg({
        ok: true,
        text: `File "${res.filename}" berhasil diunduh (${res.rowCount} baris laporan).`,
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Gagal mengunduh file Excel (.xlsx).',
      });
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="w-full">
      {/* Uniform Filter Section */}
      <HandoverFilterBar
        idPrefix="export"
        reports={reports}
        startDate={startDate}
        endDate={endDate}
        machine={exportMachine}
        category={exportCategory}
        keyword=""
        showFilterFields={showFilterFields}
        showSearch={false}
        showApplyButton={needsServerFetch}
        applyButtonLabel="Muat Data"
        applyDisabled={loadingDirect || exporting}
        onApplyFilters={() => {
          setStatusMsg(null);
          void fetchServerExportReports(draftWindow, { notifyOnSuccess: true });
        }}
        onChange={handleFilterChange}
        onReset={handleResetFilters}
        summaryNode={
          <p className="text-xs text-ink-muted tabular-nums truncate">
            {loadingDirect ? (
              <span>Memuat data server...</span>
            ) : (
              <>
                <span className="font-bold text-ink">{previewRows.length}</span>{' '}
                siap ekspor
                {needsServerFetch && hasFreshSnapshot && (
                  <span className="text-ink-subtle"> · rentang baru</span>
                )}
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

        <section className="rounded-2xl border border-line bg-surface shadow-xs dark:shadow-black/25 overflow-hidden">
          <div className="px-4 py-2.5 sm:py-3 border-b border-line flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-ink text-sm">
              Ringkasan Ekspor Excel (.xlsx)
            </span>
            <span className="font-mono text-xs text-ink-muted tabular-nums shrink-0">
              {loadingDirect ? 'Menyinkronkan...' : `${previewRows.length} baris`}
            </span>
          </div>

          {/* Summary Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-line bg-surface">
            <div className="px-4 py-3.5">
              <p className="text-xs font-medium text-ink-muted">Baris Laporan</p>
              <p className="mt-1 font-mono text-lg sm:text-xl font-bold text-ink tabular-nums">
                {exportMetrics.totalReports}
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-xs font-medium text-ink-muted">Total Kasus</p>
              <p className="mt-1 font-mono text-lg sm:text-xl font-bold text-ink tabular-nums">
                {exportMetrics.totalCases}
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-xs font-medium text-ink-muted">Total Military</p>
              <p className="mt-1 font-mono text-lg sm:text-xl font-bold text-accent-text tabular-nums">
                {exportMetrics.totalMilitary}
              </p>
              <p className="text-[11px] text-ink-muted tabular-nums mt-0.5">
                Akumulasi {exportMetrics.totalCases} kasus
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-xs font-medium text-ink-muted">Total Stability</p>
              <p className="mt-1 font-mono text-lg sm:text-xl font-bold text-[#164A56] dark:text-[#96CCD9] tabular-nums">
                {exportMetrics.totalStabilityTests > exportMetrics.totalStability
                  ? `${exportMetrics.totalStability} Siklus`
                  : exportMetrics.totalStability}
              </p>
              {exportMetrics.totalStabilityTests > exportMetrics.totalStability && (
                <p className="text-[11px] text-ink-muted tabular-nums mt-0.5">
                  ({exportMetrics.totalStabilityTests}x Uji · {exportMetrics.totalCases} kasus)
                </p>
              )}
            </div>
          </div>

          {/* Excel (.xlsx) Export Footer */}
          <div className="px-4 py-3 border-t border-line bg-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            {needsServerFetch && hasFreshSnapshot ? (
              <p className="text-xs text-ink-muted">
                Filter mencakup tanggal di luar data yang dimuat. Klik{' '}
                <span className="font-semibold text-ink">Muat Data</span> atau langsung unduh Excel.
              </p>
            ) : (
              <span className="hidden sm:block" aria-hidden="true" />
            )}
            <button
              type="button"
              disabled={exporting || loadingDirect || (!needsServerFetch && previewRows.length === 0)}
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
