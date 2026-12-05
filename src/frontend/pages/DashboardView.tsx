import { useEffect, useMemo, useState } from 'react';
import { ClipboardList, Plus } from 'lucide-react';
import {
  CATEGORIES,
  type CategoryType,
  type HandoverFormInput,
  type HandoverReport,
  type UserProfile,
} from '../../shared/types/handover';
import {
  formatReportInformationDisplay,
  formatWorkflowBadge,
  getCurrentShiftStatus,
  getOperationalDateString,
  groupActiveDashboardCases,
} from '../../domain/handover/handoverLogic';

interface DashboardViewProps {
  reports: HandoverReport[];
  loading: boolean;
  currentUser: UserProfile;
  onSelectReport: (report: HandoverReport) => void;
  onCreatePreset: (preset: Partial<HandoverFormInput>) => void;
}

const OTHER_CATEGORIES: CategoryType[] = CATEGORIES.filter(
  (category) => category !== 'OVERHAUL'
);

const CATEGORY_HEADER_STYLES: Record<
  CategoryType,
  {
    headerBg: string;
    titleText: string;
    countText: string;
    addBtn: string;
  }
> = {
  OVERHAUL: {
    headerBg: 'bg-amber-800 dark:bg-amber-950/95 border-b border-amber-900 dark:border-amber-800/70',
    titleText: 'text-white dark:text-amber-100',
    countText: 'text-amber-100/90 dark:text-amber-200/80',
    addBtn:
      'bg-amber-900/60 hover:bg-amber-900 text-white border border-amber-600/70 dark:bg-amber-900/50 dark:hover:bg-amber-800/70 dark:text-amber-100 dark:border-amber-700/70',
  },
  'STABILITY TINGGI': {
    headerBg: 'bg-sky-800 dark:bg-sky-950/95 border-b border-sky-900 dark:border-sky-800/70',
    titleText: 'text-white dark:text-sky-100',
    countText: 'text-sky-100/90 dark:text-sky-200/80',
    addBtn:
      'bg-sky-900/60 hover:bg-sky-900 text-white border border-sky-600/70 dark:bg-sky-900/50 dark:hover:bg-sky-800/70 dark:text-sky-100 dark:border-sky-700/70',
  },
  'CASE PERBAIKAN PART': {
    headerBg: 'bg-teal-800 dark:bg-teal-950/95 border-b border-teal-900 dark:border-teal-800/70',
    titleText: 'text-white dark:text-teal-100',
    countText: 'text-teal-100/90 dark:text-teal-200/80',
    addBtn:
      'bg-teal-900/60 hover:bg-teal-900 text-white border border-teal-600/70 dark:bg-teal-900/50 dark:hover:bg-teal-800/70 dark:text-teal-100 dark:border-teal-700/70',
  },
  'COMMISSIONING / TRIAL / CHANGE OVER': {
    headerBg: 'bg-slate-800 dark:bg-zinc-900 border-b border-slate-900 dark:border-zinc-700/80',
    titleText: 'text-white dark:text-zinc-100',
    countText: 'text-slate-200 dark:text-zinc-300',
    addBtn:
      'bg-slate-700/80 hover:bg-slate-700 text-white border border-slate-500/70 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-100 dark:border-zinc-600',
  },
};

export function DashboardView({
  reports,
  loading,
  currentUser,
  onSelectReport,
  onCreatePreset,
}: DashboardViewProps) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const today = getOperationalDateString(now);
  const liveShiftStatus = useMemo(() => getCurrentShiftStatus(now), [now]);
  const grouped = useMemo(
    () => groupActiveDashboardCases(reports, now, currentUser),
    [reports, now, currentUser]
  );

  const activeOtherCategories = OTHER_CATEGORIES.filter(
    (category) => grouped[category].length > 0
  );
  const emptyCategories = CATEGORIES.filter(
    (category) => grouped[category].length === 0
  );
  const hasOverhaulActive = grouped['OVERHAUL'].length > 0;
  const totalActiveMachines = CATEGORIES.reduce(
    (sum, cat) => sum + grouped[cat].length,
    0
  );

  function renderCategoryCard(category: CategoryType) {
    const machineGroups = grouped[category];
    if (machineGroups.length === 0) return null;
    const catStyle = CATEGORY_HEADER_STYLES[category];

    return (
      <section
        key={category}
        aria-label={category}
        data-testid={`category-card-${category}`}
        className="w-full bg-white dark:bg-[#14171D]"
      >
        {/* Level 1: High-Contrast Category Header Band */}
        <div
          className={`px-4 sm:px-5 py-3 flex items-center justify-between gap-2 ${catStyle.headerBg}`}
        >
          <div className="flex items-baseline gap-2 min-w-0">
            <h3
              className={`text-sm sm:text-base font-extrabold tracking-wide truncate ${catStyle.titleText}`}
            >
              {category}
            </h3>
            <span className={`text-xs font-medium tabular-nums shrink-0 ${catStyle.countText}`}>
              · {machineGroups.length} mesin
            </span>
          </div>
          <button
            type="button"
            onClick={() =>
              onCreatePreset({
                reportDate: today,
                shift: liveShiftStatus.primaryShift,
                category,
              })
            }
            aria-label={`Tambah mesin di ${category}`}
            className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold active:scale-[0.97] inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${catStyle.addBtn}`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Tambah</span>
          </button>
        </div>

        {/* Machine Blocks */}
        <div className="divide-y-2 divide-slate-300 dark:divide-zinc-700/80">
          {machineGroups.map((group) => (
            <div key={group.machineName}>
              {/* Level 2: Machine Identity Band (Clear Surface Contrast Over Shift Rows) */}
              <div
                className={`px-4 sm:px-5 py-2.5 border-b flex items-center justify-between gap-3 ${
                  group.isCompleted
                    ? 'bg-emerald-100/90 dark:bg-emerald-950/55 border-emerald-200 dark:border-emerald-800/70'
                    : !group.hasStartedRepair
                      ? 'bg-slate-200/85 dark:bg-[#222733] border-slate-300/90 dark:border-zinc-700/80'
                      : 'bg-slate-200/75 dark:bg-[#1E232E] border-slate-300/80 dark:border-zinc-700/80'
                }`}
              >
                <span
                  data-machine-status={group.isCompleted ? 'ok' : 'in-progress'}
                  className={`font-mono text-base font-extrabold tracking-tight truncate ${
                    group.isCompleted
                      ? 'text-emerald-950 dark:text-emerald-200'
                      : 'text-slate-950 dark:text-white'
                  }`}
                >
                  {group.machineName}
                </span>
                <span
                  className={`text-xs font-bold tabular-nums shrink-0 ${
                    group.isCompleted
                      ? 'text-emerald-800 dark:text-emerald-300'
                      : !group.hasStartedRepair
                        ? 'text-slate-700 dark:text-zinc-300'
                        : 'text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {group.isCompleted
                    ? group.durationShifts > 0
                      ? `Selesai (OK) · ${group.durationShifts} shift`
                      : 'Selesai (OK)'
                    : !group.hasStartedRepair
                      ? 'Menunggu Perbaikan (OH)'
                      : `Berjalan · ${group.durationShifts} shift`}
                </span>
              </div>

              {/* Level 3: Shift Rows (Compact Left Shift Rail + Clean White/Dark Content Panel) */}
              <div className="divide-y divide-slate-200 dark:divide-zinc-800/90">
                {group.rows.map((row) => {
                  const shiftRailBg = row.isOk
                    ? 'bg-emerald-50 dark:bg-emerald-950/35'
                    : row.isRunningShift
                      ? 'bg-teal-50/90 dark:bg-teal-950/40'
                      : row.isCarryOver
                        ? 'bg-amber-50/70 dark:bg-amber-950/25'
                        : 'bg-slate-100/80 dark:bg-[#191D26]';

                  const contentBg = row.isOk
                    ? 'bg-emerald-50/40 dark:bg-emerald-950/15'
                    : 'bg-white dark:bg-[#14171D]';

                  const reportHoverClass = row.isOk
                    ? 'hover:bg-emerald-100/50 dark:hover:bg-emerald-950/35'
                    : 'hover:bg-slate-50 dark:hover:bg-[#1C2029]';

                  return (
                    <div
                      key={row.key}
                      data-shift-ok={row.isOk ? 'true' : 'false'}
                      className={`flex items-stretch min-w-0 ${contentBg}`}
                    >
                      {/* Compact Fixed-Width Shift Column */}
                      <div
                        className={`w-24 sm:w-28 shrink-0 px-3.5 sm:px-4 py-3 border-r border-slate-200 dark:border-zinc-800/90 flex flex-col justify-center gap-0.5 ${shiftRailBg}`}
                      >
                        <span
                          className={`text-xs sm:text-sm font-bold whitespace-nowrap ${
                            row.isOk
                              ? 'text-emerald-950 dark:text-emerald-200'
                              : row.isRunningShift
                                ? 'text-teal-800 dark:text-teal-300'
                                : 'text-slate-900 dark:text-zinc-100'
                          }`}
                        >
                          {row.shift}
                        </span>
                        {(row.isOk || row.isRunningShift || row.isCarryOver) && (
                          <span
                            className={`text-[11px] font-semibold leading-tight ${
                              row.isOk
                                ? 'text-emerald-700 dark:text-emerald-300'
                                : row.isRunningShift
                                  ? 'text-teal-700 dark:text-dark-accent'
                                  : 'text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {row.isOk
                              ? 'Selesai'
                              : row.isRunningShift
                                ? 'Aktif'
                                : row.carryOverLabel}
                          </span>
                        )}
                      </div>

                      {/* Shift Report Content Column */}
                      <div className="flex-1 min-w-0 flex items-stretch">
                        {row.reports.length > 0 ? (
                          <div className="flex-1 min-w-0 divide-y divide-slate-200/80 dark:divide-zinc-800/80">
                            {row.reports.map((rep) => {
                              const badge = formatWorkflowBadge(rep);
                              return (
                                <button
                                  key={rep.id}
                                  type="button"
                                  onClick={() => onSelectReport(rep)}
                                  className={`w-full min-h-[46px] px-4 sm:px-5 py-3 text-left transition-colors block ${reportHoverClass}`}
                                >
                                  {badge && (
                                    <div className="mb-1">
                                      <span
                                        className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${badge.badgeClass}`}
                                      >
                                        {badge.badgeLabel}
                                      </span>
                                    </div>
                                  )}

                                  <p className="text-sm font-medium text-slate-950 dark:text-zinc-100 leading-snug whitespace-pre-wrap break-words">
                                    {formatReportInformationDisplay(rep.information)}
                                  </p>

                                  {(rep.leakLine || rep.followUp || rep.palletLocation) && (
                                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-zinc-400">
                                      {rep.leakLine && (
                                        <span className="font-mono font-semibold text-rose-700 dark:text-rose-300">
                                          Line Bocor: {rep.leakLine}
                                        </span>
                                      )}
                                      {rep.leakLine && (rep.followUp || rep.palletLocation) && (
                                        <span aria-hidden="true">·</span>
                                      )}
                                      {rep.followUp && (
                                        <span className="text-teal-800 dark:text-dark-accent font-medium break-words">
                                          {rep.followUp}
                                        </span>
                                      )}
                                      {rep.followUp && rep.palletLocation && (
                                        <span aria-hidden="true">·</span>
                                      )}
                                      {rep.palletLocation && (
                                        <span className="font-mono text-slate-700 dark:text-zinc-300">
                                          Palet: {rep.palletLocation}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </button>
                              );
                            })}
                            {row.canFill && !group.isCompleted && (
                              <button
                                type="button"
                                onClick={() =>
                                  onCreatePreset({
                                    reportDate: today,
                                    shift: row.shift,
                                    category,
                                    machine: group.rawMachine ?? '',
                                  })
                                }
                                className="w-full min-h-[38px] px-4 sm:px-5 py-2 text-left text-xs text-teal-800 dark:text-dark-accent font-semibold hover:bg-teal-50/70 dark:hover:bg-teal-900/25 transition-colors flex items-center gap-1.5"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Update baru</span>
                              </button>
                            )}
                          </div>
                        ) : row.canFill ? (
                          <button
                            type="button"
                            onClick={() =>
                              onCreatePreset({
                                reportDate: today,
                                shift: row.shift,
                                category,
                                machine: group.rawMachine ?? '',
                              })
                            }
                            className="w-full min-h-[46px] px-4 sm:px-5 py-3 text-left text-xs sm:text-sm text-teal-800 dark:text-dark-accent font-semibold hover:bg-teal-50/60 dark:hover:bg-teal-900/25 transition-colors flex items-center gap-1.5"
                          >
                            <Plus className="w-3.5 h-3.5 shrink-0" />
                            <span>Isi {row.shift}</span>
                          </button>
                        ) : (
                          <div className="w-full min-h-[46px] px-4 sm:px-5 py-3 text-left text-xs text-slate-500 dark:text-zinc-500 flex items-center">
                            <span>Belum ada update</span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  }

  return (
    <div className="w-full divide-y divide-slate-200 dark:divide-zinc-800/90">
      {loading ? (
        <div className="bg-white dark:bg-[#161920] py-12 px-4 text-center text-sm text-slate-500 dark:text-zinc-400">
          Memuat catatan handover hari ini...
        </div>
      ) : totalActiveMachines === 0 ? (
        <div className="bg-white dark:bg-[#161920] p-6 sm:p-10 text-center space-y-4">
          <div className="w-11 h-11 rounded-lg bg-teal-50 dark:bg-teal-900/25 text-teal-700 dark:text-dark-accent flex items-center justify-center mx-auto">
            <ClipboardList className="w-5 h-5" />
          </div>
          <div className="max-w-md mx-auto space-y-1">
            <h2 className="text-base font-bold text-slate-900 dark:text-zinc-100">
              Belum Ada Mesin Aktif Hari Ini
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-zinc-400 leading-relaxed">
              Semua kasus sebelumnya sudah selesai atau belum ada laporan untuk shift berjalan.
              Pilih kategori di bawah untuk mulai mencatat.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {CATEGORIES.map((category) => (
              <button
                key={category}
                type="button"
                onClick={() =>
                  onCreatePreset({
                    reportDate: today,
                    shift: liveShiftStatus.primaryShift,
                    category,
                  })
                }
                className="min-h-[40px] px-4 py-2 rounded-lg border border-teal-200 dark:border-zinc-700 bg-teal-50/70 dark:bg-[#1D212A] hover:bg-teal-100/80 dark:hover:bg-[#252A35] text-xs font-semibold text-teal-800 dark:text-dark-accent inline-flex items-center gap-1.5 transition-colors active:scale-[0.98]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{category}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="w-full divide-y divide-slate-200 dark:divide-zinc-800/90">
          {/* Active Category Sections — Full-Width Edge-to-Edge */}
          {hasOverhaulActive && (
            <div data-testid="dashboard-col-overhaul" className="divide-y divide-slate-200 dark:divide-zinc-800/90">
              {renderCategoryCard('OVERHAUL')}
            </div>
          )}
          {activeOtherCategories.length > 0 && (
            <div data-testid="dashboard-col-others" className="divide-y divide-slate-200 dark:divide-zinc-800/90">
              {activeOtherCategories.map((category) => renderCategoryCard(category))}
            </div>
          )}

          {/* Compact Quick-Add Strip for Empty Categories */}
          {emptyCategories.length > 0 && (
            <section
              aria-label="Tambah ke kategori lain"
              className="bg-white dark:bg-[#161920] px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-2.5"
            >
              <span className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                Kategori kosong — tambah cepat:
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {emptyCategories.map((category) => (
                  <button
                    key={category}
                    type="button"
                    data-testid={`category-card-${category}`}
                    onClick={() =>
                      onCreatePreset({
                        reportDate: today,
                        shift: liveShiftStatus.primaryShift,
                        category,
                      })
                    }
                    className="min-h-[34px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700/80 bg-slate-50/70 dark:bg-[#1D212A] hover:border-teal-300 dark:hover:border-teal-700/80 hover:bg-teal-50/60 dark:hover:bg-[#252A35] text-xs font-semibold text-slate-700 dark:text-zinc-300 hover:text-teal-800 dark:hover:text-dark-accent inline-flex items-center gap-1 transition-colors active:scale-[0.97] whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5 text-teal-700 dark:text-dark-accent shrink-0" />
                    <span>{category}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
