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
    headerBg: 'bg-[#3E3022] dark:bg-[#2A2218] border-b border-[#2D2218] dark:border-[#493A28]',
    titleText: 'text-[#FDF9F3] dark:text-[#F5DEC0]',
    countText: 'text-[#EBD8BF] dark:text-[#DFC29B]',
    addBtn:
      'bg-[#2C2117]/75 hover:bg-[#231A12] text-[#FDF9F3] border border-[#725B42] dark:bg-[#3A2E21] dark:hover:bg-[#493A29] dark:text-[#F5DEC0] dark:border-[#5D4B34]',
  },
  'STABILITY TINGGI': {
    headerBg: 'bg-[#164A56] dark:bg-[#142B33] border-b border-[#103841] dark:border-[#234855]',
    titleText: 'text-[#F2FAFC] dark:text-[#BBE4EE]',
    countText: 'text-[#C6E8F0] dark:text-[#96CCD9]',
    addBtn:
      'bg-[#103841]/75 hover:bg-[#0B2B32] text-[#F2FAFC] border border-[#2C7283] dark:bg-[#1C3B46] dark:hover:bg-[#244A58] dark:text-[#BBE4EE] dark:border-[#2F5E6F]',
  },
  'CASE PERBAIKAN PART': {
    headerBg: 'bg-accent dark:bg-[#13322F] border-b border-[#0A5953] dark:border-[#22544E]',
    titleText: 'text-white dark:text-[#A9DFD8]',
    countText: 'text-[#D6F3EE] dark:text-[#86C7BE]',
    addBtn:
      'bg-[#0A5953]/75 hover:bg-[#084742] text-white border border-[#299389] dark:bg-[#1B4440] dark:hover:bg-[#235651] dark:text-[#A9DFD8] dark:border-[#2C6B63]',
  },
  'COMMISSIONING / TRIAL / CHANGE OVER': {
    headerBg: 'bg-[#283B38] dark:bg-[#1D282A] border-b border-[#1C2B28] dark:border-[#304144]',
    titleText: 'text-[#F2F7F6] dark:text-[#D5E2E0]',
    countText: 'text-[#C8D9D6] dark:text-[#A4B8B5]',
    addBtn:
      'bg-[#1D2C29]/75 hover:bg-[#15211F] text-[#F2F7F6] border border-[#47635F] dark:bg-[#273639] dark:hover:bg-[#324548] dark:text-[#D5E2E0] dark:border-[#3E5458]',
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
        className="w-full bg-surface shadow-sm shadow-[#0D1213]/[0.05] dark:shadow-black/30"
      >
        {/* Level 1: High-Contrast Category Header Band */}
        <div
          className={`px-4 sm:px-5 py-3 flex items-center justify-between gap-2 ${catStyle.headerBg}`}
        >
          <div className="flex items-baseline gap-2 min-w-0">
            <h3
              className={`text-sm sm:text-base font-bold tracking-wide truncate ${catStyle.titleText}`}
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
            aria-label={`Tambah laporan di ${category}`}
            title={`Tambah di ${category}`}
            className={`min-w-[34px] min-h-[34px] rounded-xl shadow-xs active:scale-[0.95] inline-flex items-center justify-center shrink-0 transition-all ${catStyle.addBtn}`}
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {/* Machine Blocks */}
        <div className="divide-y-2 divide-line-strong">
          {machineGroups.map((group) => (
            <div key={group.machineName}>
              {/* Level 2: Machine Identity Band (Clear Surface Contrast Over Shift Rows) */}
              <div
                className={`px-4 sm:px-5 py-2.5 border-b flex items-center justify-between gap-3 ${
                  group.isCompleted
                    ? 'bg-[#E2F2EC] dark:bg-[#132922] border-[#BBDCD0] dark:border-[#234B3E]'
                    : 'bg-elevated border-line-strong'
                }`}
              >
                <span
                  data-machine-status={group.isCompleted ? 'ok' : 'in-progress'}
                  className={`font-mono text-base font-bold tracking-tight truncate ${
                    group.isCompleted
                      ? 'text-[#0E3A2D] dark:text-[#9CE0C8]'
                      : 'text-ink'
                  }`}
                >
                  {group.machineName}
                </span>
                <span
                  className={`text-xs font-bold tabular-nums shrink-0 ${
                    group.isCompleted
                      ? 'text-[#115E46] dark:text-[#8CD9BC]'
                      : !group.hasStartedRepair
                        ? 'text-ink-muted'
                        : 'text-[#8A5311] dark:text-[#F0C67F]'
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

              {/* Level 3: Shift Rows (Compact Left Shift Rail + Clean Surface Content Panel) */}
              <div className="divide-y divide-line">
                {group.rows.map((row) => {
                  const shiftRailBg = row.isOk
                    ? 'bg-[#EBF6F1] dark:bg-[#142720]'
                    : row.isRunningShift
                      ? 'bg-accent-soft'
                      : row.isCarryOver
                        ? 'bg-[#FBF3E4] dark:bg-[#272014]'
                        : 'bg-subtle';

                  const contentBg = row.isOk
                    ? 'bg-[#F4FAF7] dark:bg-[#111F1B]'
                    : 'bg-surface';

                  const reportHoverClass = row.isOk
                    ? 'hover:bg-[#E7F4EE] dark:hover:bg-[#162B24]'
                    : 'hover:bg-hover';

                  return (
                    <div
                      key={row.key}
                      data-shift-ok={row.isOk ? 'true' : 'false'}
                      className={`flex items-stretch min-w-0 ${contentBg}`}
                    >
                      {/* Compact Fixed-Width Shift Column */}
                      <div
                        className={`w-24 sm:w-28 shrink-0 px-3.5 sm:px-4 py-3 border-r border-line flex flex-col justify-center gap-0.5 ${shiftRailBg}`}
                      >
                        <span
                          className={`text-xs sm:text-sm font-bold whitespace-nowrap ${
                            row.isOk
                              ? 'text-[#0E3A2D] dark:text-[#9CE0C8]'
                              : row.isRunningShift
                                ? 'text-accent-text'
                                : 'text-ink'
                          }`}
                        >
                          {row.shift}
                        </span>
                        {(row.isOk || row.isRunningShift || row.isCarryOver) && (
                          <span
                            className={`text-[11px] font-semibold leading-tight ${
                              row.isOk
                                ? 'text-[#115E46] dark:text-[#8CD9BC]'
                                : row.isRunningShift
                                  ? 'text-accent-text'
                                  : 'text-[#8A5311] dark:text-[#F0C67F]'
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
                          <div className="flex-1 min-w-0 divide-y divide-line">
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

                                  <p className="text-sm font-medium text-ink leading-snug whitespace-pre-wrap break-words">
                                    {formatReportInformationDisplay(rep.information)}
                                  </p>

                                  {(rep.leakLine || rep.followUp || rep.palletLocation) && (
                                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted">
                                      {rep.leakLine && (
                                        <span className="font-mono font-semibold text-[#9F2433] dark:text-[#F2A6B0]">
                                          Line Bocor: {rep.leakLine}
                                        </span>
                                      )}
                                      {rep.leakLine && (rep.followUp || rep.palletLocation) && (
                                        <span aria-hidden="true">·</span>
                                      )}
                                      {rep.followUp && (
                                        <span className="text-accent-text font-medium break-words">
                                          {rep.followUp}
                                        </span>
                                      )}
                                      {rep.followUp && rep.palletLocation && (
                                        <span aria-hidden="true">·</span>
                                      )}
                                      {rep.palletLocation && (
                                        <span className="font-mono text-ink-muted">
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
                                aria-label={`Tambah update ${row.shift} untuk ${group.machineName}`}
                                title={`Tambah update ${row.shift}`}
                                className="w-full min-h-[38px] px-4 sm:px-5 py-1.5 text-accent-text hover:bg-accent-soft transition-colors flex items-center justify-center"
                              >
                                <Plus className="w-4 h-4" />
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
                            className="w-full min-h-[46px] px-4 sm:px-5 py-3 text-left text-xs sm:text-sm text-accent-text font-semibold hover:bg-accent-soft transition-colors flex items-center gap-1.5"
                          >
                            <Plus className="w-3.5 h-3.5 shrink-0" />
                            <span>Isi {row.shift}</span>
                          </button>
                        ) : (
                          <div className="w-full min-h-[46px] px-4 sm:px-5 py-3 text-left text-xs text-ink-subtle flex items-center">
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
    <div className="w-full divide-y divide-line">
      {loading ? (
        <div className="bg-surface py-12 px-4 flex flex-col items-center justify-center gap-3 text-center text-sm text-ink-muted">
          <div
            aria-hidden="true"
            className="w-36 h-1 rounded-full overflow-hidden bg-accent-soft border border-accent-border/40"
          >
            <div className="h-full w-2/5 rounded-full bg-accent animate-loading-sweep" />
          </div>
          <span>Memuat catatan handover hari ini...</span>
        </div>
      ) : totalActiveMachines === 0 ? (
        <div className="bg-surface p-6 sm:p-10 text-center space-y-4">
          <div className="w-11 h-11 rounded-lg bg-accent-soft text-accent-text border border-accent-border flex items-center justify-center mx-auto">
            <ClipboardList className="w-5 h-5" />
          </div>
          <div className="max-w-md mx-auto space-y-1">
            <h2 className="text-base font-bold text-ink">
              Belum Ada Mesin Aktif Hari Ini
            </h2>
            <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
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
                className="min-h-[40px] px-4 py-2 rounded-xl border border-accent-border bg-accent-soft hover:bg-elevated text-xs font-semibold text-accent-text shadow-xs dark:shadow-black/25 hover:shadow-sm inline-flex items-center gap-1.5 transition-all active:scale-[0.98]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{category}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="w-full divide-y divide-line">
          {/* Active Category Sections — Full-Width Edge-to-Edge */}
          {hasOverhaulActive && (
            <div data-testid="dashboard-col-overhaul" className="divide-y divide-line">
              {renderCategoryCard('OVERHAUL')}
            </div>
          )}
          {activeOtherCategories.length > 0 && (
            <div data-testid="dashboard-col-others" className="divide-y divide-line">
              {activeOtherCategories.map((category) => renderCategoryCard(category))}
            </div>
          )}

          {/* Compact Quick-Add Strip for Empty Categories */}
          {emptyCategories.length > 0 && (
            <section
              aria-label="Tambah ke kategori lain"
              className="bg-surface px-4 sm:px-5 py-3.5 flex flex-wrap items-center gap-2"
            >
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
                  className="min-h-[36px] px-3 py-1.5 rounded-xl border border-line-strong bg-subtle hover:border-accent-border hover:bg-accent-soft text-xs font-semibold text-ink-muted hover:text-accent-text shadow-xs dark:shadow-black/25 hover:shadow-sm inline-flex items-center gap-1.5 transition-all active:scale-[0.97] whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 text-accent-text shrink-0" />
                  <span>{category}</span>
                </button>
              ))}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
