import { useMemo } from 'react';
import { ChevronRight, Eye, Pencil } from 'lucide-react';
import type {
  HandoverReport,
  HistoryFilters,
  UserProfile,
} from '../../shared/types/handover';
import {
  canEditReport,
  computeCaseDurations,
  filterAndSortReports,
  formatDateTimeId,
  formatDisplayDate,
  formatReportInformationDisplay,
  formatWorkflowBadge,
} from '../../domain/handover/handoverLogic';
import { HandoverFilterBar } from '../ui/HandoverFilterBar';

interface HistoryViewProps {
  reports: HandoverReport[];
  loading: boolean;
  currentUser: UserProfile;
  filters: HistoryFilters;
  onChangeFilters: (next: HistoryFilters) => void;
  onSelectReport: (report: HandoverReport) => void;
  onEditReport: (report: HandoverReport) => void;
}

export function HistoryView({
  reports,
  loading,
  currentUser,
  filters,
  onChangeFilters,
  onSelectReport,
  onEditReport,
}: HistoryViewProps) {
  const filteredReports = useMemo(
    () => filterAndSortReports(reports, filters),
    [reports, filters]
  );

  const durationByReportId = useMemo(() => {
    const map = new Map<string, number>();
    const allDurations = computeCaseDurations(reports);
    for (const item of allDurations) {
      for (const reportId of item.reportIds) {
        map.set(
          reportId,
          item.countedReportIds.includes(reportId) ? item.durationShifts : 0
        );
      }
    }
    return map;
  }, [reports]);

  const startDate = filters.startDate ?? '';
  const endDate = filters.endDate ?? '';
  const machineFilter = filters.machine ?? 'ALL';

  const hasActiveFilters =
    Boolean(filters.date) ||
    Boolean(startDate) ||
    Boolean(endDate) ||
    filters.category !== 'ALL' ||
    (machineFilter !== '' && machineFilter !== 'ALL') ||
    Boolean(filters.keyword.trim());

  function resetFilters() {
    onChangeFilters({
      date: '',
      startDate: '',
      endDate: '',
      shift: 'ALL',
      category: 'ALL',
      machine: 'ALL',
      status: 'ALL',
      keyword: '',
    });
  }

  return (
    <div className="w-full divide-y divide-line">
      {/* Uniform Filter Bar */}
      <HandoverFilterBar
        idPrefix="history"
        reports={reports}
        legacyDate={filters.date}
        startDate={startDate}
        endDate={endDate}
        machine={machineFilter}
        category={filters.category}
        keyword={filters.keyword}
        onChange={(patch) => onChangeFilters({ ...filters, ...patch })}
        onReset={resetFilters}
        summaryNode={
          <p className="text-xs text-ink-muted tabular-nums">
            <span className="font-semibold text-ink">{filteredReports.length}</span>{' '}
            dari <span className="font-semibold text-ink">{reports.length}</span>{' '}
            laporan
          </p>
        }
      />

      {/* Results */}
      <div className="bg-surface">
        {loading ? (
          <div className="py-12 px-4 flex flex-col items-center justify-center gap-3 text-center text-sm text-ink-muted">
            <div
              aria-hidden="true"
              className="w-36 h-1 rounded-full overflow-hidden bg-accent-soft border border-accent-border/40"
            >
              <div className="h-full w-2/5 rounded-full bg-accent animate-loading-sweep" />
            </div>
            <span>Memuat data laporan...</span>
          </div>
        ) : filteredReports.length === 0 ? (
          <div className="py-12 px-4 text-center">
            <p className="text-sm text-ink-muted">
              Tidak ada laporan yang cocok dengan filter saat ini.
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-3 min-h-[40px] px-4 py-2 rounded-lg border border-line-strong bg-subtle hover:bg-elevated text-xs font-semibold text-ink shadow-xs hover:shadow-sm active:scale-[0.97] transition-all"
              >
                Tampilkan Semua Laporan
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[780px] text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-subtle border-b border-line text-xs font-semibold text-ink-muted">
                    <th className="py-3 px-4">Waktu &amp; Shift</th>
                    <th className="py-3 px-4">Mesin &amp; Kategori</th>
                    <th className="py-3 px-4">Tahap &amp; Keterangan</th>
                    <th className="py-3 px-4">Lokasi Palet</th>
                    <th className="py-3 px-4">PIC</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredReports.map((rep) => {
                    const editable = canEditReport(rep, currentUser);
                    const durationShifts = durationByReportId.get(rep.id);
                    const badge = formatWorkflowBadge(rep);
                    return (
                      <tr
                        key={rep.id}
                        className="hover:bg-hover align-top transition-colors"
                      >
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <p className="font-mono text-xs font-semibold tabular-nums text-ink">
                            {formatDisplayDate(rep.reportDate)}
                          </p>
                          <p className="text-xs text-ink-muted mt-0.5">
                            {rep.shift}
                          </p>
                        </td>

                        <td className="py-3.5 px-4">
                          <p className="font-mono text-xs font-bold text-accent-text whitespace-nowrap">
                            {rep.machine || '—'}
                            {durationShifts !== undefined && (
                              <span className="text-ink-muted font-medium">
                                {' '}
                                · Durasi: {durationShifts} Shift
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-ink-muted mt-0.5">
                            {rep.category}
                          </p>
                        </td>

                        <td className="py-3.5 px-4 max-w-md space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            {badge && (
                              <span
                                className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${badge.badgeClass}`}
                              >
                                {badge.badgeLabel}
                              </span>
                            )}
                            {rep.isCompleted && (
                              <span className="text-[11px] font-semibold text-[#115E46] dark:text-[#8CD9BC]">
                                · Selesai (OK)
                              </span>
                            )}
                          </div>
                          <p className="text-xs sm:text-sm text-ink line-clamp-2 leading-snug">
                            {formatReportInformationDisplay(rep.information)}
                          </p>
                          {rep.leakLine && (
                            <p className="font-mono text-xs font-semibold text-[#9F2433] dark:text-[#F2A6B0]">
                              Line Bocor: {rep.leakLine}
                            </p>
                          )}
                          {rep.followUp && (
                            <p className="text-xs text-ink-muted line-clamp-1">
                              {rep.followUp}
                            </p>
                          )}
                        </td>

                        <td className="py-3.5 px-4 font-mono text-xs text-ink-muted whitespace-nowrap">
                          {rep.palletLocation || '—'}
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <p className="text-xs font-medium text-ink">
                            {rep.createdByName}
                          </p>
                          <p className="font-mono text-[11px] tabular-nums text-ink-subtle mt-0.5">
                            {formatDateTimeId(rep.updatedAt)}
                          </p>
                        </td>

                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onSelectReport(rep)}
                              aria-label={`Detail laporan ${rep.reportDate} ${rep.shift}`}
                              title="Lihat Detail"
                              className="min-w-[36px] min-h-[36px] rounded-full border border-line-strong bg-subtle hover:bg-elevated text-ink shadow-xs dark:shadow-black/30 hover:shadow-sm active:scale-[0.95] inline-flex items-center justify-center transition-all"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            {editable && (
                              <button
                                type="button"
                                onClick={() => onEditReport(rep)}
                                aria-label={`Edit laporan ${rep.reportDate} ${rep.shift}`}
                                title="Edit Laporan"
                                className="min-w-[36px] min-h-[36px] rounded-full bg-accent hover:bg-accent-hover text-white shadow-sm shadow-accent/25 dark:shadow-black/40 hover:shadow-md active:scale-[0.95] inline-flex items-center justify-center transition-all"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile List */}
            <div className="md:hidden divide-y divide-line">
              {filteredReports.map((rep) => {
                const editable = canEditReport(rep, currentUser);
                const durationShifts = durationByReportId.get(rep.id);
                const badge = formatWorkflowBadge(rep);
                return (
                  <article key={rep.id} className="p-4 space-y-2.5">
                    <button
                      type="button"
                      onClick={() => onSelectReport(rep)}
                      aria-label={`Buka detail laporan ${rep.machine || 'Umum'} ${rep.shift} ${formatDisplayDate(rep.reportDate)}`}
                      className="w-full text-left space-y-2 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                        <div className="min-w-0 truncate">
                          <span className="font-semibold text-ink">
                            {rep.shift}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span>{rep.category}</span>
                        </div>
                        <span className="font-mono tabular-nums shrink-0">
                          {formatDisplayDate(rep.reportDate)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-mono text-sm font-bold text-accent-text">
                          {rep.machine || 'Umum / Non-Mesin'}
                          {durationShifts !== undefined && (
                            <span className="text-ink-muted font-medium text-xs">
                              {' '}
                              · Durasi: {durationShifts} Shift
                            </span>
                          )}
                        </p>
                        {rep.isCompleted && (
                          <span className="text-xs font-semibold text-[#115E46] dark:text-[#8CD9BC]">
                            Selesai (OK)
                          </span>
                        )}
                      </div>

                      {badge && (
                        <div>
                          <span
                            className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${badge.badgeClass}`}
                          >
                            {badge.badgeLabel}
                          </span>
                        </div>
                      )}

                      <p className="text-sm text-ink leading-relaxed line-clamp-3">
                        {formatReportInformationDisplay(rep.information)}
                      </p>

                      {(rep.leakLine || rep.followUp || rep.palletLocation) && (
                        <div className="text-xs text-ink-muted space-y-0.5">
                          {rep.leakLine && (
                            <p className="font-mono font-semibold text-[#9F2433] dark:text-[#F2A6B0]">
                              Line Bocor: {rep.leakLine}
                            </p>
                          )}
                          {rep.followUp && <p>{rep.followUp}</p>}
                          {rep.palletLocation && (
                            <p className="font-mono">Palet: {rep.palletLocation}</p>
                          )}
                        </div>
                      )}
                    </button>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-line text-xs text-ink-muted">
                      <div className="min-w-0 truncate">
                        <span className="font-medium text-ink">
                          {rep.createdByName}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono tabular-nums">
                          {formatDateTimeId(rep.updatedAt)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {editable ? (
                          <button
                            type="button"
                            onClick={() => onEditReport(rep)}
                            aria-label={`Edit laporan ${rep.machine || 'Umum'} ${rep.shift}`}
                            title="Edit Laporan"
                            className="min-w-[38px] min-h-[38px] rounded-full bg-accent hover:bg-accent-hover text-white shadow-sm shadow-accent/25 dark:shadow-black/40 active:scale-[0.95] inline-flex items-center justify-center transition-all"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        ) : (
                          <ChevronRight className="w-4 h-4 text-ink-subtle" aria-hidden="true" />
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
