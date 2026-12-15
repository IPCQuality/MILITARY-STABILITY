import { useEffect, useMemo, useState } from 'react';
import { X, Pencil, Trash2 } from 'lucide-react';
import type { HandoverReport, UserProfile } from '../../shared/types/handover';
import {
  canEditReport,
  computeCaseDurations,
  formatDateTimeId,
  formatDisplayDate,
  formatLeakLineDisplay,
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
  onDelete?: (reportId: string) => Promise<void> | void;
}

export function ReportDetailModal({
  report,
  currentUser,
  reports = [],
  onClose,
  onEdit,
  onDelete,
}: ReportDetailModalProps) {
  useBodyScrollLock(Boolean(report));
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setShowDeleteConfirm(false);
    setDeleting(false);
  }, [report?.id]);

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
      className="animate-fade-in fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0D1213]/55 dark:bg-black/70 backdrop-blur-[2px] p-0 sm:p-4 overscroll-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="detail-modal-title"
      onClick={onClose}
    >
      <div
        className="animate-modal-up bg-surface w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl border border-line shadow-2xl dark:shadow-black/70 max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-4 sm:px-5 py-3.5 border-b border-line">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
              <span className="font-bold text-ink">
                {report.shift}
              </span>
              <span className="text-ink-subtle" aria-hidden="true">·</span>
              <span className="text-[11px] font-medium tracking-wide uppercase">
                {report.category}
              </span>
              <span className="text-ink-subtle" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {formatDisplayDate(report.reportDate)}
              </span>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
              <h2
                id="detail-modal-title"
                className="text-base sm:text-lg font-bold text-accent-text font-mono"
              >
                {report.machine || 'Umum / Non-Mesin'}
              </h2>
              <span
                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-lg border ${
                  report.isCompleted
                    ? 'bg-[#E9F6F0] text-[#115E46] border-[#B6DFCD] dark:bg-[#122921] dark:text-[#8CD9BC] dark:border-[#224A3B]'
                    : 'bg-[#FDF5E6] text-[#8A5311] border-[#EED29F] dark:bg-[#271F12] dark:text-[#F0C67F] dark:border-[#4A3A20]'
                }`}
              >
                {report.isCompleted ? 'Selesai (OK)' : 'Berjalan'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail laporan"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-ink-muted hover:bg-hover hover:text-ink active:scale-[0.95] shrink-0 transition-all"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto overscroll-contain text-sm space-y-4">
          {caseMetrics && (
            <div className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-subtle border border-line shadow-xs dark:shadow-black/25 text-center">
              <div>
                <span className="text-xs font-medium text-ink-muted block">
                  Total Durasi
                </span>
                <span className="font-mono text-sm font-bold text-accent-text">
                  {caseMetrics.durationShifts} Shift
                </span>
              </div>
              <div>
                <span className="text-xs font-medium text-ink-muted block">
                  Total Military
                </span>
                <span className="font-mono text-sm font-bold text-ink">
                  {caseMetrics.totalMilitary}x
                </span>
              </div>
              <div>
                <span className="text-xs font-medium text-ink-muted block">
                  Total Stability
                </span>
                <span className="font-mono text-sm font-bold text-accent-text block">
                  {caseMetrics.totalStabilityTests > caseMetrics.totalStability
                    ? `${caseMetrics.totalStability} Siklus`
                    : `${caseMetrics.totalStability}x`}
                </span>
                {caseMetrics.totalStabilityTests > caseMetrics.totalStability && (
                  <span className="font-mono text-[11px] font-medium text-ink-muted block">
                    ({caseMetrics.totalStabilityTests}x Uji)
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="divide-y divide-line">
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
                  <span className="text-xs font-medium text-accent-text">
                    · Awal Perhitungan Durasi (Shift ke-1)
                  </span>
                )}
              </div>
            )}

            <div className="py-4 first:pt-0 space-y-1.5">
              <h3 className="text-xs font-semibold text-ink-muted">
                Keterangan
              </h3>
              <p className="text-sm sm:text-[15px] font-medium text-ink whitespace-pre-wrap leading-snug">
                {formatReportInformationDisplay(report.information)}
              </p>
            </div>

            {(((report.activityStage === 'MILITARY' && report.militaryStatus === 'LEAK') ||
              (report.activityStage === 'STABILITY' && report.stabilityStatus === 'LEAK')) ||
              report.leakLine) && (
              <div className="py-4 space-y-1.5">
                <h3 className="text-xs font-semibold text-ink-muted">
                  Detail Kebocoran
                </h3>
                <div className="rounded-xl border border-[#F3D2D6] dark:border-[#4D232A] bg-[#FDF5F6] dark:bg-[#2B1519]/75 px-3.5 py-2.5 font-mono text-xs space-y-1">
                  {((report.activityStage === 'MILITARY' && report.militaryStatus === 'LEAK') ||
                    (report.activityStage === 'STABILITY' && report.stabilityStatus === 'LEAK')) && (
                    <p className="font-semibold text-[#9F2433] dark:text-[#F2A6B0]">
                      Bocor: {report.militaryLeakBoxes ?? 0} Box
                    </p>
                  )}
                  {report.leakLine && (
                    <p className="font-semibold text-[#9F2433] dark:text-[#F2A6B0] whitespace-pre-wrap">
                      Line Bocor: {formatLeakLineDisplay(report.leakLine)}
                    </p>
                  )}
                </div>
              </div>
            )}

            <div className="py-4 space-y-1.5">
              <h3 className="text-xs font-semibold text-ink-muted">
                Tindak Lanjut
              </h3>
              <p className="text-sm sm:text-[15px] font-medium text-ink whitespace-pre-wrap leading-snug">
                {report.followUp || '—'}
              </p>
            </div>

            {report.palletLocation && (
              <div className="py-4 space-y-1.5">
                <h3 className="text-xs font-semibold text-ink-muted">
                  Lokasi Palet
                </h3>
                <p className="font-mono text-ink whitespace-pre-wrap">
                  {report.palletLocation}
                </p>
              </div>
            )}

            <div className="py-4 space-y-1.5">
              <h3 className="text-xs font-semibold text-ink-muted">
                Varian
              </h3>
              <p className="text-sm sm:text-[15px] font-medium text-ink whitespace-pre-wrap leading-snug">
                {report.variant?.trim() || '—'}
              </p>
            </div>

            <div className="pt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-ink-muted">
              <div>
                <span className="text-ink-subtle block">PIC</span>
                <span className="font-medium text-ink">
                  {report.createdByName}
                </span>
              </div>
              <div>
                <span className="text-ink-subtle block">
                  Terakhir Diperbarui
                </span>
                <span className="font-mono tabular-nums text-ink">
                  {formatDateTimeId(report.updatedAt)}
                  {report.updatedByName ? ` · ${report.updatedByName}` : ''}
                </span>
              </div>
            </div>

            {episodeTimeline.length > 0 && (
              <div className="pt-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-ink-muted">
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
                            ? 'bg-accent-soft border-accent-border shadow-xs dark:shadow-black/25'
                            : 'bg-subtle border-line'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="font-mono text-[11px] font-bold text-ink-muted tabular-nums">
                              #{idx + 1}
                            </span>
                            <span className="font-mono font-semibold text-ink tabular-nums">
                              {formatDisplayDate(item.reportDate)}
                            </span>
                            <span className="text-ink-subtle">·</span>
                            <span className="font-medium text-ink-muted">
                              {item.shift}
                            </span>
                            {isCurrent && (
                              <span className="px-1.5 py-0.5 rounded bg-accent text-white text-[10px] font-semibold">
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
                        <p className="mt-1 text-ink line-clamp-2 leading-snug">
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
        <div className="px-4 sm:px-5 py-3 border-t border-line flex items-center justify-between gap-3 bg-subtle">
          {showDeleteConfirm ? (
            <div className="flex flex-wrap items-center justify-between gap-3 w-full bg-[#FDF0F1] dark:bg-[#2B1519] p-3 rounded-xl border border-[#F0C2C8] dark:border-[#4D232A]">
              <p className="text-xs sm:text-sm font-semibold text-[#9F2433] dark:text-[#F2A6B0]">
                Yakin ingin menghapus laporan ini?
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setShowDeleteConfirm(false)}
                  className="min-h-[38px] px-4 py-1.5 rounded-full border border-line bg-surface text-ink text-xs sm:text-sm font-semibold hover:bg-hover disabled:opacity-50 active:scale-[0.97] transition-all"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={async () => {
                    if (!onDelete || deleting) return;
                    setDeleting(true);
                    try {
                      await onDelete(report.id);
                    } finally {
                      setDeleting(false);
                      setShowDeleteConfirm(false);
                    }
                  }}
                  className="min-h-[38px] px-5 py-1.5 rounded-full bg-[#B42334] hover:bg-[#961B29] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold shadow-xs active:scale-[0.97] transition-all"
                >
                  {deleting ? 'Menghapus...' : 'Ya, Hapus'}
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="text-xs text-ink-muted">
                {editable
                  ? 'Anda dapat mengedit laporan ini.'
                  : 'Hanya PIC laporan atau Supervisor/Admin yang dapat mengedit.'}
              </p>
              <div className="flex items-center gap-2 shrink-0">
                  {(currentUser.role === 'admin' || currentUser.role === 'supervisor') && onDelete && (
                    <button
                      type="button"
                      onClick={() => setShowDeleteConfirm(true)}
                      className="min-h-[40px] px-4 py-2 rounded-full border border-[#F0C2C8] dark:border-[#4D232A] bg-[#FDF0F1] dark:bg-[#2B1519] hover:bg-[#F8D5D8] text-[#9F2433] dark:text-[#F2A6B0] text-sm font-semibold shadow-xs active:scale-[0.97] inline-flex items-center gap-1.5 transition-all"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Hapus</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[40px] px-5 py-2 rounded-full border border-line-strong bg-surface hover:bg-hover text-ink text-sm font-semibold shadow-xs dark:shadow-black/30 hover:shadow-sm active:scale-[0.97] transition-all"
                  >
                    Tutup
                  </button>
                  {editable && (
                    <button
                      type="button"
                      onClick={() => onEdit(report)}
                      className="min-h-[40px] px-5 py-2 rounded-full bg-accent hover:bg-accent-hover text-white text-sm font-semibold shadow-md shadow-accent/25 dark:shadow-black/45 hover:shadow-lg active:scale-[0.97] inline-flex items-center gap-2 transition-all"
                    >
                      <Pencil className="w-4 h-4" />
                      Edit
                    </button>
                  )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
