import { useMemo } from 'react';
import { ChevronRight, Pencil } from 'lucide-react';
import type {
  HandoverReport,
  HistoryFilters,
  UserProfile,
} from '../../shared/types/handover';
import {
  canEditReport,
  computeCaseDurations,
  filterAndSortReports,
  formatCompactWorkflowBadge,
  formatDateTimeId,
  formatDisplayDate,
  formatLeakLineDisplay,
  formatReportInformationDisplay,
} from '../../domain/handover/handoverLogic';
import { HandoverFilterBar } from '../ui/HandoverFilterBar';

interface HistoryViewProps {
  reports: HandoverReport[];
  loading: boolean;
  currentUser: UserProfile;
  filters: HistoryFilters;
  showFilterFields?: boolean;
  onChangeFilters: (next: HistoryFilters) => void;
  onSelectReport: (report: HandoverReport) => void;
  onEditReport: (report: HandoverReport) => void;
}

export function HistoryView({
  reports,
  loading,
  currentUser,
  filters,
  showFilterFields = true,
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
    <div className="w-full">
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
        showFilterFields={showFilterFields}
        onChange={(patch) => onChangeFilters({ ...filters, ...patch })}
        onReset={resetFilters}
        summaryNode={
          <p className="text-xs text-ink-muted tabular-nums truncate">
            <span className="font-bold text-ink">{filteredReports.length}</span>{' '}
            dari <span className="font-bold text-ink">{reports.length}</span>{' '}
            laporan
          </p>
        }
      />

      {/* Card List Results (Unified width with Beranda across Mobile, Tablet & Desktop) */}
      <div className="w-full px-3 sm:px-5 lg:px-6 py-3 sm:py-4">
        {loading ? (
          <div className="rounded-2xl border border-line bg-surface py-12 px-4 flex flex-col items-center justify-center gap-3 text-center text-sm text-ink-muted shadow-xs">
            <div
              aria-hidden="true"
              className="w-36 h-1 rounded-full overflow-hidden bg-accent-soft border border-accent-border/40"
            >
              <div className="h-full w-2/5 rounded-full bg-accent animate-loading-sweep" />
            </div>
            <span>Memuat data laporan...</span>
          </div>
        ) : filteredReports.length === 0 ? (
          <div className="rounded-2xl border border-line bg-surface py-12 px-4 text-center shadow-xs">
            <p className="text-sm text-ink-muted">
              Tidak ada laporan yang cocok dengan filter saat ini.
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-3 min-h-[40px] px-4 py-2 rounded-xl border border-line-strong bg-subtle hover:bg-elevated text-xs font-semibold text-ink shadow-xs hover:shadow-sm active:scale-[0.97] transition-all"
              >
                Tampilkan Semua Laporan
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 sm:gap-4 items-stretch">
            {filteredReports.map((rep) => {
              const editable = canEditReport(rep, currentUser);
              const durationShifts = durationByReportId.get(rep.id);
              const badge = formatCompactWorkflowBadge(rep);
              const isLeakReport =
                (rep.activityStage === 'MILITARY' && rep.militaryStatus === 'LEAK') ||
                (rep.activityStage === 'STABILITY' && rep.stabilityStatus === 'LEAK');
              const cleanLeakLine = formatLeakLineDisplay(rep.leakLine);
              const followUpText = (rep.followUp ?? '').trim();
              const palletText = (rep.palletLocation ?? '').trim();
              const variantText = (rep.variant ?? '').trim();

              return (
                <article
                  key={rep.id}
                  className="h-full rounded-2xl border border-line bg-surface shadow-xs dark:shadow-black/25 hover:shadow-md hover:border-line-strong transition-all duration-200 overflow-hidden flex flex-col justify-between"
                >
                  <button
                    type="button"
                    onClick={() => onSelectReport(rep)}
                    aria-label={`Buka detail laporan ${rep.machine || 'Umum'} ${rep.shift} ${formatDisplayDate(rep.reportDate)}`}
                    className="flex-1 w-full text-left flex flex-col focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                  >
                    {/* Card Top Metadata Strip */}
                    <div className="w-full px-4 py-2.5 border-b border-line flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 truncate">
                        <span className="font-bold text-ink">{rep.shift}</span>
                        <span className="text-ink-subtle" aria-hidden="true">
                          {' · '}
                        </span>
                        <span className="text-[11px] font-medium tracking-wide uppercase text-ink-muted">
                          {rep.category}
                        </span>
                      </div>
                      <span className="font-mono text-xs text-ink-muted tabular-nums shrink-0">
                        {formatDisplayDate(rep.reportDate)}
                      </span>
                    </div>

                    {/* Card Main Body */}
                    <div className="w-full px-4 py-3.5 space-y-2.5 flex-1">
                      <div className="flex items-center justify-between gap-2.5">
                        <div className="min-w-0 truncate">
                          <span className="font-mono text-sm sm:text-[15px] font-bold text-accent-text">
                            {rep.machine || 'Umum / Non-Mesin'}
                          </span>
                          {durationShifts !== undefined && (
                            <span className="text-xs font-medium text-ink-muted">
                              {' · '}
                              Durasi: {durationShifts} Shift
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {badge ? (
                            <span
                              className={`inline-block px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap ${badge.badgeClass}`}
                            >
                              {badge.badgeLabel}
                            </span>
                          ) : rep.isCompleted ? (
                            <span className="inline-block px-2.5 py-0.5 rounded-lg border bg-[#E9F6F0] text-[#115E46] border-[#B6DFCD] dark:bg-[#122921] dark:text-[#8CD9BC] dark:border-[#224A3B] text-[11px] font-semibold whitespace-nowrap">
                              Selesai
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <p className="text-sm sm:text-[15px] font-medium text-ink leading-snug line-clamp-3">
                        {formatReportInformationDisplay(rep.information)}
                      </p>

                      <div className="pt-2 border-t border-line/60 space-y-1 text-xs">
                        {isLeakReport && (
                          <div className="grid grid-cols-[92px_1fr] gap-x-1.5 items-baseline text-[#9F2433] dark:text-[#F2A6B0]">
                            <span className="font-semibold">Bocor :</span>
                            <span className="font-mono font-semibold break-words">
                              {rep.militaryLeakBoxes ?? 0} Box
                            </span>
                          </div>
                        )}
                        {cleanLeakLine && (
                          <div className="grid grid-cols-[92px_1fr] gap-x-1.5 items-baseline text-[#9F2433] dark:text-[#F2A6B0]">
                            <span className="font-semibold">Line bocor :</span>
                            <span className="font-mono font-semibold break-words">
                              {cleanLeakLine}
                            </span>
                          </div>
                        )}
                        {followUpText && (
                          <div className="grid grid-cols-[92px_1fr] gap-x-1.5 items-baseline text-ink-muted">
                            <span className="font-semibold text-ink">
                              Tindak lanjut :
                            </span>
                            <span className="break-words line-clamp-2">
                              {followUpText}
                            </span>
                          </div>
                        )}
                        {palletText && (
                          <div className="grid grid-cols-[92px_1fr] gap-x-1.5 items-baseline text-ink-muted">
                            <span className="font-semibold text-ink">
                              Lokasi Palet :
                            </span>
                            <span className="font-mono break-words">
                              {palletText}
                            </span>
                          </div>
                        )}
                        <div className="grid grid-cols-[92px_1fr] gap-x-1.5 items-baseline text-ink-muted">
                          <span className="font-semibold text-ink">
                            Varian :
                          </span>
                          <span
                            className={`break-words ${variantText ? '' : 'text-ink-subtle'}`}
                          >
                            {variantText || '-'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </button>

                  {/* Card Footer */}
                  <div className="px-4 py-2.5 border-t border-line bg-surface flex items-center justify-between gap-2">
                    <div className="min-w-0 truncate text-xs text-ink-muted">
                      <span className="font-medium text-ink">
                        {rep.createdByName}
                      </span>
                      <span className="text-ink-subtle" aria-hidden="true">
                        {' · '}
                      </span>
                      <span className="font-mono text-ink-subtle tabular-nums">
                        {formatDateTimeId(rep.updatedAt)}
                      </span>
                    </div>

                    <div className="shrink-0 flex items-center gap-1.5">
                      {editable ? (
                        <button
                          type="button"
                          onClick={() => onEditReport(rep)}
                          aria-label={`Edit laporan ${rep.machine || 'Umum'} ${rep.shift}`}
                          title="Edit Laporan"
                          className="w-9 h-9 rounded-full bg-accent hover:bg-accent-hover text-white shadow-sm shadow-accent/25 dark:shadow-black/35 active:scale-[0.95] inline-flex items-center justify-center transition-all"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSelectReport(rep)}
                          aria-label={`Lihat detail laporan ${rep.machine || 'Umum'}`}
                          className="w-8 h-8 rounded-full hover:bg-hover text-ink-subtle hover:text-ink inline-flex items-center justify-center transition-colors"
                        >
                          <ChevronRight className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
