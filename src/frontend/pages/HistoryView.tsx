import { useMemo, useState } from 'react';
import { ChevronDown, Eye, Pencil, RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import {
  CATEGORIES,
  SHIFTS,
  type CategoryType,
  type HandoverReport,
  type HistoryFilters,
  type ShiftType,
  type UserProfile,
} from '../../shared/types/handover';
import {
  canEditReport,
  computeCaseDurations,
  filterAndSortReports,
  formatDateTimeId,
  formatDisplayDate,
  formatReportInformationDisplay,
  formatWorkflowBadge,
  getOperationalDateString,
} from '../../domain/handover/handoverLogic';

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
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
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
  const statusFilter = filters.status ?? 'ALL';

  const activeExtraFilterCount =
    (startDate ? 1 : 0) +
    (endDate ? 1 : 0) +
    (filters.shift !== 'ALL' ? 1 : 0) +
    (filters.category !== 'ALL' ? 1 : 0) +
    (statusFilter !== 'ALL' ? 1 : 0);

  const hasActiveFilters =
    Boolean(filters.date) ||
    Boolean(startDate) ||
    Boolean(endDate) ||
    filters.shift !== 'ALL' ||
    filters.category !== 'ALL' ||
    statusFilter !== 'ALL' ||
    Boolean(filters.keyword.trim());

  function resetFilters() {
    onChangeFilters({
      date: '',
      startDate: '',
      endDate: '',
      shift: 'ALL',
      category: 'ALL',
      status: 'ALL',
      keyword: '',
    });
  }

  function applyDatePreset(preset: 'all' | 'today' | '7days' | 'month') {
    if (preset === 'all') {
      onChangeFilters({ ...filters, date: '', startDate: '', endDate: '' });
    } else if (preset === 'today') {
      onChangeFilters({
        ...filters,
        date: '',
        startDate: operationalToday,
        endDate: operationalToday,
      });
    } else if (preset === '7days') {
      onChangeFilters({
        ...filters,
        date: '',
        startDate: past7DateStr,
        endDate: operationalToday,
      });
    } else if (preset === 'month') {
      onChangeFilters({
        ...filters,
        date: '',
        startDate: monthStartStr,
        endDate: operationalToday,
      });
    }
  }

  return (
    <div className="w-full divide-y divide-line">
      {/* Filter Bar */}
      <div className="bg-surface px-4 sm:px-5 py-3.5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="filter-keyword"
              aria-label="Cari mesin, palet, atau PIC"
              type="text"
              value={filters.keyword}
              onChange={(e) => onChangeFilters({ ...filters, keyword: e.target.value })}
              placeholder="Cari mesin, palet, keterangan, atau PIC..."
              className="w-full min-h-[42px] pl-9 pr-3 py-1.5 text-sm border border-line-strong rounded-xl bg-input text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
            />
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
            <button
              type="button"
              aria-expanded={showAdvancedFilters}
              onClick={() => setShowAdvancedFilters((prev) => !prev)}
              className={`min-h-[42px] px-3.5 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
                showAdvancedFilters || activeExtraFilterCount > 0
                  ? 'border-accent-border bg-accent-soft text-accent-text'
                  : 'border-line-strong bg-subtle hover:bg-elevated text-ink'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filter</span>
              {activeExtraFilterCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-accent text-white text-[10px] font-bold tabular-nums leading-none">
                  {activeExtraFilterCount}
                </span>
              )}
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${
                  showAdvancedFilters ? 'rotate-180' : ''
                }`}
              />
            </button>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="min-h-[42px] px-3 py-1.5 rounded-xl border border-line-strong bg-subtle hover:bg-elevated text-xs font-semibold text-ink active:scale-[0.97] inline-flex items-center gap-1.5 whitespace-nowrap transition-all"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-subtle border border-line">
            <button
              type="button"
              onClick={() => applyDatePreset('all')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${
                !startDate && !endDate && !filters.date
                  ? 'bg-surface dark:bg-elevated text-accent-text shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Semua
            </button>
            <button
              type="button"
              onClick={() => applyDatePreset('today')}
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
              onClick={() => applyDatePreset('7days')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${
                startDate === past7DateStr && endDate === operationalToday
                  ? 'bg-surface dark:bg-elevated text-accent-text shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              7 Hari
            </button>
            <button
              type="button"
              onClick={() => applyDatePreset('month')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${
                startDate === monthStartStr && endDate === operationalToday
                  ? 'bg-surface dark:bg-elevated text-accent-text shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Bulan Ini
            </button>
          </div>

          <p className="text-xs text-ink-muted tabular-nums">
            <span className="font-semibold text-ink">
              {filteredReports.length}
            </span>{' '}
            dari{' '}
            <span className="font-semibold text-ink">
              {reports.length}
            </span>{' '}
            laporan
          </p>
        </div>

        {showAdvancedFilters && (
          <div className="pt-3 border-t border-line grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label
                htmlFor="filter-start-date"
                className="block text-xs font-semibold text-ink-muted mb-1"
              >
                Dari Tanggal
              </label>
              <input
                id="filter-start-date"
                type="date"
                value={startDate}
                onChange={(e) =>
                  onChangeFilters({ ...filters, date: '', startDate: e.target.value })
                }
                className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono border border-line-strong rounded-lg bg-input text-ink focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
              />
            </div>

            <div>
              <label
                htmlFor="filter-end-date"
                className="block text-xs font-semibold text-ink-muted mb-1"
              >
                Sampai Tanggal
              </label>
              <input
                id="filter-end-date"
                type="date"
                value={endDate}
                onChange={(e) =>
                  onChangeFilters({ ...filters, date: '', endDate: e.target.value })
                }
                className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono border border-line-strong rounded-lg bg-input text-ink focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
              />
            </div>

            <div>
              <label
                htmlFor="filter-shift"
                className="block text-xs font-semibold text-ink-muted mb-1"
              >
                Shift
              </label>
              <select
                id="filter-shift"
                value={filters.shift}
                onChange={(e) =>
                  onChangeFilters({ ...filters, shift: e.target.value as ShiftType | 'ALL' })
                }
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
                htmlFor="filter-category"
                className="block text-xs font-semibold text-ink-muted mb-1"
              >
                Kategori
              </label>
              <select
                id="filter-category"
                value={filters.category}
                onChange={(e) =>
                  onChangeFilters({
                    ...filters,
                    category: e.target.value as CategoryType | 'ALL',
                  })
                }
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
                htmlFor="filter-status"
                className="block text-xs font-semibold text-ink-muted mb-1"
              >
                Status
              </label>
              <select
                id="filter-status"
                value={statusFilter}
                onChange={(e) =>
                  onChangeFilters({
                    ...filters,
                    status: e.target.value as 'ALL' | 'OPEN' | 'COMPLETED',
                  })
                }
                className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-line-strong rounded-lg bg-input text-ink focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
              >
                <option value="ALL">Semua Status</option>
                <option value="OPEN">Berlanjut</option>
                <option value="COMPLETED">Selesai (OK)</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* Results */}
      <div className="bg-surface">
        {loading ? (
          <div className="py-12 text-center text-sm text-ink-muted">
            Memuat data laporan...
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
                          <p className="font-mono text-xs font-semibold text-accent-text whitespace-nowrap">
                            {rep.machine || '—'}
                            {durationShifts !== undefined && (
                              <span className="text-ink-muted font-medium">
                                {' '}
                                · Total: {durationShifts} Shift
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
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onSelectReport(rep)}
                              aria-label={`Detail laporan ${rep.reportDate} ${rep.shift}`}
                              className="min-h-[34px] px-3 py-1 rounded-full border border-line-strong bg-subtle hover:bg-elevated text-xs font-semibold text-ink shadow-xs hover:shadow-sm active:scale-[0.97] inline-flex items-center gap-1 transition-all"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Detail</span>
                            </button>
                            {editable && (
                              <button
                                type="button"
                                onClick={() => onEditReport(rep)}
                                aria-label={`Edit laporan ${rep.reportDate} ${rep.shift}`}
                                className="min-h-[34px] px-3 py-1 rounded-full bg-accent hover:bg-accent-hover text-xs font-semibold text-white shadow-xs shadow-accent/20 dark:shadow-none hover:shadow-sm active:scale-[0.97] inline-flex items-center gap-1 transition-all"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>Edit</span>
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
                              · Total: {durationShifts} Shift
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
                            className="min-h-[36px] px-3.5 py-1 rounded-full bg-accent hover:bg-accent-hover text-white font-semibold shadow-sm shadow-accent/20 dark:shadow-none active:scale-[0.97] inline-flex items-center gap-1 transition-all"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                        ) : (
                          <span className="text-[11px] font-medium text-accent-text">
                            Ketuk kartu →
                          </span>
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
