import { useEffect, useMemo } from 'react';
import { X, Pencil } from 'lucide-react';
import type { HandoverReport, UserProfile } from '../../shared/types/handover';
import {
  canEditReport,
  computeCaseDurations,
  formatDateTimeId,
  formatDisplayDate,
  formatReportInformationDisplay,
  formatWorkflowBadge,
  getEpisodeReportsForReport,
} from '../../domain/handover/handoverLogic';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface ReportDetailModalProps {
  report: HandoverReport | null;
  currentUser: UserProfile;
  reports?: HandoverReport[];
  onClose: () => void;
  onEdit: (report: HandoverReport) => void;
}

export function ReportDetailModal({
  report,
  currentUser,
  reports = [],
  onClose,
  onEdit,
}: ReportDetailModalProps) {
  useBodyScrollLock(Boolean(report));

  useEffect(() => {
    if (!report) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [report, onClose]);

  const caseMetrics = useMemo(() => {
    if (!report || reports.length === 0) return null;
    const allDurations = computeCaseDurations(reports);
    const matched = allDurations.find(
      (d) => d.reportIds.includes(report.id)
    );
    if (!matched) return null;
    return {
      durationShifts: matched.durationShifts,
      isCompleted: matched.isCompleted,
      totalMilitary: matched.totalMilitary,
      totalStability: matched.totalStability,
      totalStabilityTests: matched.totalStabilityTests,
      reportCount: matched.reportCount,
    };
  }, [report, reports]);

  const episodeTimeline = useMemo(() => {
    if (!report || reports.length === 0) return [];
    return getEpisodeReportsForReport(reports, report);
  }, [report, reports]);

  if (!report) return null;

  const editable = canEditReport(report, currentUser);
  const wfBadge = formatWorkflowBadge(report);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 dark:bg-black/70 backdrop-blur-[2px] p-0 sm:p-4 overscroll-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="detail-modal-title"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-[#161920] w-full sm:max-w-xl rounded-t-2xl sm:rounded-xl border border-slate-200 dark:border-zinc-800 shadow-xl dark:shadow-black/50 max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-zinc-800">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-zinc-400">
              <span className="font-semibold text-slate-800 dark:text-zinc-200">
                {report.shift}
              </span>
              <span aria-hidden="true">·</span>
              <span>{report.category}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {formatDisplayDate(report.reportDate)}
              </span>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
              <h2
                id="detail-modal-title"
                className="text-base sm:text-lg font-bold text-slate-900 dark:text-zinc-100 font-mono"
              >
                {report.machine || 'Umum / Non-Mesin'}
              </h2>
              <span
                className={`text-xs font-semibold px-2 py-0.5 rounded border ${
                  report.isCompleted
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/60'
                    : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60'
                }`}
              >
                {report.isCompleted ? 'Selesai (OK)' : 'Berlanjut'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail laporan"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-[#252A35] hover:text-slate-900 dark:hover:text-zinc-100 active:scale-[0.95] shrink-0 transition-all"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto overscroll-contain text-sm space-y-4">
          {caseMetrics && (
            <div className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-[#1D212A] border border-slate-200 dark:border-zinc-800 text-center">
              <div>
                <span className="text-[10px] sm:text-xs text-slate-500 dark:text-zinc-400 block">
                  Total Durasi Kasus
                </span>
                <span className="font-mono text-xs sm:text-sm font-bold text-teal-700 dark:text-dark-accent">
                  {caseMetrics.durationShifts} Shift
                </span>
              </div>
              <div>
                <span className="text-[10px] sm:text-xs text-slate-500 dark:text-zinc-400 block">
                  Total Military
                </span>
                <span className="font-mono text-xs sm:text-sm font-bold text-slate-900 dark:text-zinc-100">
                  {caseMetrics.totalMilitary}x
                </span>
              </div>
              <div>
                <span className="text-[10px] sm:text-xs text-slate-500 dark:text-zinc-400 block">
                  Total Stability
                </span>
                <span className="font-mono text-xs sm:text-sm font-bold text-teal-700 dark:text-dark-accent block">
                  {caseMetrics.totalStabilityTests > caseMetrics.totalStability
                    ? `${caseMetrics.totalStability} Siklus`
                    : `${caseMetrics.totalStability}x`}
                </span>
                {caseMetrics.totalStabilityTests > caseMetrics.totalStability && (
                  <span className="font-mono text-[10px] sm:text-[11px] font-medium text-slate-500 dark:text-zinc-400 block">
                    ({caseMetrics.totalStabilityTests}x Uji)
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="divide-y divide-slate-100 dark:divide-zinc-800/80">
            {(wfBadge || report.isRepairStart) && (
              <div className="py-3 flex flex-wrap items-center gap-2">
                {wfBadge && (
                  <span
                    className={`text-xs font-semibold px-2.5 py-1 rounded border ${wfBadge.badgeClass}`}
                  >
                    {wfBadge.badgeLabel}
                  </span>
                )}
                {report.isRepairStart && (
                  <span className="text-xs font-medium text-teal-700 dark:text-dark-accent">
                    · Awal Perhitungan Durasi (Shift ke-1)
                  </span>
                )}
              </div>
            )}

            <div className="py-4 first:pt-0 space-y-1.5">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                Update Shift / Keterangan
              </h3>
              <p className="text-slate-900 dark:text-zinc-100 whitespace-pre-wrap leading-relaxed">
                {formatReportInformationDisplay(report.information)}
              </p>
            </div>

            {report.leakLine && (
              <div className="py-4 space-y-1.5">
                <h3 className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                  Line / Nozzle Yang Bocor
                </h3>
                <p className="font-mono font-semibold text-rose-700 dark:text-rose-400 whitespace-pre-wrap">
                  {report.leakLine}
                </p>
              </div>
            )}

            <div className="py-4 space-y-1.5">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                Tindak Lanjut
              </h3>
              <p className="text-slate-800 dark:text-zinc-200 whitespace-pre-wrap leading-relaxed">
                {report.followUp || '—'}
              </p>
            </div>

            {report.palletLocation && (
              <div className="py-4 space-y-1.5">
                <h3 className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                  Lokasi Palet
                </h3>
                <p className="font-mono text-slate-900 dark:text-zinc-100 whitespace-pre-wrap">
                  {report.palletLocation}
                </p>
              </div>
            )}

            <div className="pt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-600 dark:text-zinc-400">
              <div>
                <span className="text-slate-400 dark:text-zinc-500 block">PIC</span>
                <span className="font-medium text-slate-900 dark:text-zinc-100">
                  {report.createdByName}
                </span>
              </div>
              <div>
                <span className="text-slate-400 dark:text-zinc-500 block">
                  Terakhir Diperbarui
                </span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-zinc-100">
                  {formatDateTimeId(report.updatedAt)}
                  {report.updatedByName ? ` · ${report.updatedByName}` : ''}
                </span>
              </div>
            </div>

            {episodeTimeline.length > 0 && (
              <div className="pt-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                    Kronologi Kasus ({episodeTimeline.length} Shift)
                  </h3>
                </div>
                <ol className="space-y-2">
                  {episodeTimeline.map((item, idx) => {
                    const isCurrent = item.id === report.id;
                    const itemBadge = formatWorkflowBadge(item);
                    return (
                      <li
                        key={item.id}
                        className={`p-3 rounded-xl border text-xs transition-colors ${
                          isCurrent
                            ? 'bg-teal-50/70 dark:bg-teal-900/20 border-teal-300 dark:border-teal-800/50'
                            : 'bg-slate-50/70 dark:bg-[#1D212A] border-slate-200/80 dark:border-zinc-800/80'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="font-mono text-[11px] font-bold text-slate-500 dark:text-zinc-400 tabular-nums">
                              #{idx + 1}
                            </span>
                            <span className="font-mono font-semibold text-slate-800 dark:text-zinc-200 tabular-nums">
                              {formatDisplayDate(item.reportDate)}
                            </span>
                            <span className="text-slate-400 dark:text-zinc-600">·</span>
                            <span className="font-medium text-slate-700 dark:text-zinc-300">
                              {item.shift}
                            </span>
                            {isCurrent && (
                              <span className="px-1.5 py-0.5 rounded bg-teal-700 dark:bg-teal-700 text-white text-[10px] font-semibold">
                                Sedang dibuka
                              </span>
                            )}
                          </div>
                          {itemBadge && (
                            <span
                              className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${itemBadge.badgeClass}`}
                            >
                              {itemBadge.badgeLabel}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-slate-800 dark:text-zinc-200 line-clamp-2 leading-snug">
                          {formatReportInformationDisplay(item.information)}
                        </p>
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3 bg-slate-50 dark:bg-[#1D212A]">
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            {editable
              ? 'Anda dapat mengedit laporan ini.'
              : 'Hanya PIC laporan atau Supervisor/Admin yang dapat mengedit.'}
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-5 py-2 rounded-full border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#252A35] hover:bg-slate-50 dark:hover:bg-[#2E3442] text-slate-700 dark:text-zinc-200 text-sm font-semibold shadow-xs hover:shadow-sm active:scale-[0.97] transition-all"
            >
              Tutup
            </button>
            {editable && (
              <button
                type="button"
                onClick={() => onEdit(report)}
                className="min-h-[40px] px-5 py-2 rounded-full bg-teal-700 hover:bg-teal-800 dark:bg-teal-700 dark:hover:bg-teal-600 text-white text-sm font-semibold shadow-sm shadow-teal-700/25 dark:shadow-none hover:shadow-md active:scale-[0.97] inline-flex items-center gap-2 transition-all"
              >
                <Pencil className="w-4 h-4" />
                Edit
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
