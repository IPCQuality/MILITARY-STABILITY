import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ClipboardList,
  Copy,
  MessageCircle,
  Plus,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import {
  DASHBOARD_CATEGORIES,
  type CategoryType,
  type HandoverFormInput,
  type HandoverReport,
  type UserProfile,
} from '../../shared/types/handover';
import {
  formatCompactWorkflowBadge,
  formatLeakLineDisplay,
  formatReportInformationDisplay,
  getCurrentShiftStatus,
  getOperationalDateString,
  groupActiveDashboardCases,
  isReadOnlyUser,
} from '../../domain/handover/handoverLogic';
import {
  appendWhatsAppReportNote,
  buildDashboardWhatsAppBody,
  buildWhatsAppShareUrl,
  canForwardToWhatsApp,
} from '../../domain/handover/whatsappReport';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { SyncStatusBadge } from '../ui/SyncStatusBadge';

interface DashboardViewProps {
  reports: HandoverReport[];
  loading: boolean;
  currentUser: UserProfile;
  onSelectReport: (report: HandoverReport) => void;
  onCreatePreset: (preset: Partial<HandoverFormInput>) => void;
}

const OTHER_CATEGORIES: CategoryType[] = DASHBOARD_CATEGORIES.filter(
  (category) => category !== 'OVERHAUL'
);

const QUICK_ADD_CATEGORIES: readonly CategoryType[] = [
  ...DASHBOARD_CATEGORIES,
  'STABILITY RUTIN',
];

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
    headerBg: 'bg-[#3E3022] dark:bg-[#2A2218] border border-[#2D2218] dark:border-[#493A28]',
    titleText: 'text-[#FDF9F3] dark:text-[#F5DEC0]',
    countText: 'text-[#EBD8BF] dark:text-[#DFC29B]',
    addBtn:
      'bg-[#2C2117]/75 hover:bg-[#231A12] text-[#FDF9F3] border border-[#725B42] dark:bg-[#3A2E21] dark:hover:bg-[#493A29] dark:text-[#F5DEC0] dark:border-[#5D4B34]',
  },
  'STABILITY TINGGI': {
    headerBg: 'bg-[#164A56] dark:bg-[#142B33] border border-[#103841] dark:border-[#234855]',
    titleText: 'text-[#F2FAFC] dark:text-[#BBE4EE]',
    countText: 'text-[#C6E8F0] dark:text-[#96CCD9]',
    addBtn:
      'bg-[#103841]/75 hover:bg-[#0B2B32] text-[#F2FAFC] border border-[#2C7283] dark:bg-[#1C3B46] dark:hover:bg-[#244A58] dark:text-[#BBE4EE] dark:border-[#2F5E6F]',
  },
  'CASE PERBAIKAN PART': {
    headerBg: 'bg-accent dark:bg-[#13322F] border border-[#0A5953] dark:border-[#22544E]',
    titleText: 'text-white dark:text-[#A9DFD8]',
    countText: 'text-[#D6F3EE] dark:text-[#86C7BE]',
    addBtn:
      'bg-[#0A5953]/75 hover:bg-[#084742] text-white border border-[#299389] dark:bg-[#1B4440] dark:hover:bg-[#235651] dark:text-[#A9DFD8] dark:border-[#2C6B63]',
  },
  'COMMISSIONING / TRIAL / CHANGE OVER': {
    headerBg: 'bg-[#283B38] dark:bg-[#1D282A] border border-[#1C2B28] dark:border-[#304144]',
    titleText: 'text-[#F2F7F6] dark:text-[#D5E2E0]',
    countText: 'text-[#C8D9D6] dark:text-[#A4B8B5]',
    addBtn:
      'bg-[#1D2C29]/75 hover:bg-[#15211F] text-[#F2F7F6] border border-[#47635F] dark:bg-[#273639] dark:hover:bg-[#324548] dark:text-[#D5E2E0] dark:border-[#3E5458]',
  },
  'STABILITY RUTIN': {
    headerBg: 'bg-[#115E46] dark:bg-[#122921] border border-[#0D4A37] dark:border-[#224A3B]',
    titleText: 'text-[#F0FAF5] dark:text-[#8CD9BC]',
    countText: 'text-[#C6EBD9] dark:text-[#6EC6A5]',
    addBtn:
      'bg-[#0D4A37]/75 hover:bg-[#093628] text-[#F0FAF5] border border-[#228566] dark:bg-[#193A2E] dark:hover:bg-[#214B3C] dark:text-[#8CD9BC] dark:border-[#2D624F]',
  },
};

function formatDateDmy(dateStr: string): string {
  if (!dateStr) return '-';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

export function DashboardView({
  reports,
  loading,
  currentUser,
  onSelectReport,
  onCreatePreset,
}: DashboardViewProps) {
  const [now, setNow] = useState(() => new Date());
  const [waModalOpen, setWaModalOpen] = useState(false);
  const [waNote, setWaNote] = useState('');
  const [waCustomText, setWaCustomText] = useState<string | null>(null);
  const [waCopied, setWaCopied] = useState(false);
  const waTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useBodyScrollLock(waModalOpen);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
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
  const quickAddCategories = QUICK_ADD_CATEGORIES.filter(
    (category) => category === 'STABILITY RUTIN' || grouped[category].length === 0
  );
  const hasOverhaulActive = grouped['OVERHAUL'].length > 0;
  const isReadOnly = isReadOnlyUser(currentUser);
  const canShareWhatsApp = canForwardToWhatsApp(currentUser);
  const totalActiveMachines = DASHBOARD_CATEGORIES.reduce(
    (sum, cat) => sum + grouped[cat].length,
    0
  );

  useEffect(() => {
    if (!waModalOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setWaModalOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [waModalOpen]);

  const generatedWaBody = useMemo(
    () =>
      canShareWhatsApp && totalActiveMachines > 0
        ? buildDashboardWhatsAppBody({
            groupedCases: grouped,
            now,
          })
        : '',
    [canShareWhatsApp, totalActiveMachines, grouped, now]
  );

  const generatedWaText = useMemo(
    () => (generatedWaBody ? appendWhatsAppReportNote(generatedWaBody, waNote) : ''),
    [generatedWaBody, waNote]
  );
  const activeWaText = waCustomText ?? generatedWaText;

  function handleOpenWaModal() {
    if (!canShareWhatsApp) return;
    setWaNote('');
    setWaCustomText(null);
    setWaCopied(false);
    setWaModalOpen(true);
  }

  async function handleCopyWaText() {
    if (!activeWaText) return;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(activeWaText);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied && waTextareaRef.current) {
      waTextareaRef.current.focus();
      waTextareaRef.current.select();
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setWaCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setWaCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    }
  }

  function renderCategoryCard(category: CategoryType) {
    const machineGroups = grouped[category];
    if (machineGroups.length === 0) return null;
    const catStyle = CATEGORY_HEADER_STYLES[category];

    return (
      <section
        key={category}
        aria-label={category}
        data-testid={`category-card-${category}`}
        className="w-full space-y-2.5 sm:space-y-3"
      >
        {/* Banner Judul Kategori (Terpisah dengan Laporan) */}
        <div
          className={`w-full rounded-2xl shadow-xs dark:shadow-black/25 px-4 py-2.5 sm:py-3 flex items-center justify-between gap-2 ${catStyle.headerBg}`}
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
          {!isReadOnly && (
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
          )}
        </div>

        {/* Kartu Laporan Per Mesin (Terpisah dari Banner Kategori) */}
        <div className="space-y-3">
          {machineGroups.map((group) => (
            <div
              key={group.machineName}
              className="rounded-2xl border border-line bg-surface shadow-xs dark:shadow-black/25 overflow-hidden"
            >
              {/* Header Identitas Mesin */}
              <div
                className={`px-3.5 sm:px-4 py-2.5 border-b flex items-center justify-between gap-3 ${
                  group.isCompleted
                    ? 'bg-[#E2F2EC] dark:bg-[#132922] border-[#BBDCD0] dark:border-[#234B3E]'
                    : 'bg-elevated border-line-strong'
                }`}
              >
                <span
                  data-machine-status={group.isCompleted ? 'ok' : 'in-progress'}
                  className={`font-mono text-sm sm:text-[15px] font-bold tracking-tight truncate ${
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
                      ? category === 'OVERHAUL'
                        ? 'OH'
                        : 'Menunggu Perbaikan'
                      : `Berjalan · ${group.durationShifts} shift`}
                </span>
              </div>

              {/* Baris Shift (Kolom Shift di kiri, Laporan di kanan) */}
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
                      {/* Kolom Shift di Kiri */}
                      <div
                        className={`w-[74px] sm:w-28 shrink-0 px-2 sm:px-3.5 py-3 border-r border-line flex flex-col justify-center gap-0.5 ${shiftRailBg}`}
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

                      {/* Kolom Isi Laporan di Kanan */}
                      <div className="flex-1 min-w-0 flex items-stretch">
                        {row.reports.length > 0 ? (
                          <div className="flex-1 min-w-0 divide-y divide-line">
                            {row.reports.map((rep) => {
                              const badge = formatCompactWorkflowBadge(rep);
                              const isLeakReport =
                                (rep.activityStage === 'MILITARY' &&
                                  rep.militaryStatus === 'LEAK') ||
                                (rep.activityStage === 'STABILITY' &&
                                  rep.stabilityStatus === 'LEAK');
                              const cleanLeakLine = formatLeakLineDisplay(rep.leakLine);
                              const followUpText = (rep.followUp ?? '').trim();
                              const palletText = (rep.palletLocation ?? '').trim();
                              const variantText = (rep.variant ?? '').trim();

                              return (
                                <button
                                  key={rep.id}
                                  type="button"
                                  onClick={() => onSelectReport(rep)}
                                  className={`w-full min-h-[46px] px-3.5 sm:px-4 py-3 text-left transition-colors block space-y-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${reportHoverClass}`}
                                >
                                  {/* Baris Header: Tanggal (DD-MM-YYYY) di kiri · Tahap Uji di kanan */}
                                  <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-line/60">
                                    <span className="font-mono text-xs font-semibold text-ink-muted tabular-nums">
                                      {formatDateDmy(rep.reportDate)}
                                    </span>

                                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                      <SyncStatusBadge status={rep.syncStatus} compact />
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

                                  {/* Keterangan */}
                                  <p className="text-sm sm:text-[15px] font-medium text-ink leading-snug whitespace-pre-wrap break-words">
                                    {formatReportInformationDisplay(rep.information)}
                                  </p>

                                  {/* Detail Bocor, Line bocor, Tindak lanjut, Lokasi Palet & Varian (tampil walau varian kosong) */}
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
                                        <span className="break-words">{followUpText}</span>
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
                                className="w-full min-h-[38px] px-3 sm:px-4 py-2 text-xs font-semibold text-accent-text hover:bg-accent-soft transition-colors flex items-center justify-center gap-1.5"
                              >
                                <Plus className="w-3.5 h-3.5 shrink-0" />
                                <span>Tambah Update</span>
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
                            className="w-full min-h-[46px] px-3 sm:px-4 py-3 text-left text-xs sm:text-sm text-accent-text font-semibold hover:bg-accent-soft transition-colors flex items-center gap-1.5"
                          >
                            <Plus className="w-3.5 h-3.5 shrink-0" />
                            <span>Isi {row.shift}</span>
                          </button>
                        ) : (
                          <div className="w-full min-h-[46px] px-3 sm:px-4 py-3 text-left text-xs text-ink-subtle flex items-center">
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
    <div className="w-full px-3 sm:px-5 lg:px-6 py-3 sm:py-4">
      {loading ? (
        <div className="rounded-2xl border border-line bg-surface min-h-[220px] py-12 px-4 flex flex-col items-center justify-center gap-3 text-center text-sm text-ink-muted shadow-xs dark:shadow-black/25">
          <div
            aria-hidden="true"
            className="w-36 h-1 rounded-full overflow-hidden bg-accent-soft border border-accent-border/40"
          >
            <div className="h-full w-2/5 rounded-full bg-accent animate-loading-sweep" />
          </div>
          <span>Memuat catatan handover hari ini...</span>
        </div>
      ) : totalActiveMachines === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-6 sm:p-10 text-center space-y-4 shadow-xs dark:shadow-black/25">
          <div className="w-11 h-11 rounded-xl bg-accent-soft text-accent-text border border-accent-border flex items-center justify-center mx-auto">
            <ClipboardList className="w-5 h-5" />
          </div>
          <div className="max-w-md mx-auto space-y-1">
            <h2 className="text-sm sm:text-base font-bold text-ink">
              Belum Ada Mesin Aktif Hari Ini
            </h2>
            <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
              {isReadOnly
                ? 'Semua kasus sebelumnya sudah selesai atau belum ada laporan untuk shift berjalan.'
                : 'Semua kasus sebelumnya sudah selesai atau belum ada laporan untuk shift berjalan. Pilih kategori di bawah untuk mulai mencatat.'}
            </p>
          </div>
          {!isReadOnly && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {QUICK_ADD_CATEGORIES.map((category) => (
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
          )}
        </div>
      ) : (
        <div className="w-full space-y-5">
          {/* Action Strip: Jumlah mesin & Teruskan Laporan ke WhatsApp (disembunyikan untuk Tamu) */}
          <div className="rounded-2xl border border-line bg-surface shadow-xs dark:shadow-black/25 px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-3">
            <span className="text-xs sm:text-sm font-semibold text-ink-muted tabular-nums truncate">
              {totalActiveMachines} mesin aktif di Beranda
            </span>
            {canShareWhatsApp && (
              <button
                type="button"
                onClick={handleOpenWaModal}
                data-testid="dashboard-wa-share-btn"
                className="min-h-[38px] px-3.5 sm:px-4 rounded-xl bg-[#15803D] hover:bg-[#166534] dark:bg-[#16A34A] dark:hover:bg-[#15803D] text-white text-xs sm:text-sm font-semibold shadow-xs active:scale-[0.98] inline-flex items-center gap-2 transition-all shrink-0 whitespace-nowrap"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>Teruskan ke WhatsApp</span>
              </button>
            )}
          </div>

          {/* Active Category Sections */}
          {hasOverhaulActive && (
            <div data-testid="dashboard-col-overhaul" className="space-y-4">
              {renderCategoryCard('OVERHAUL')}
            </div>
          )}
          {activeOtherCategories.length > 0 && (
            <div data-testid="dashboard-col-others" className="space-y-5">
              {activeOtherCategories.map((category) => renderCategoryCard(category))}
            </div>
          )}

          {/* Compact Quick-Add Strip for Empty Categories & Stability Rutin */}
          {!isReadOnly && quickAddCategories.length > 0 && (
            <section
              aria-label="Tambah ke kategori lain"
              className="rounded-2xl border border-line bg-surface shadow-xs dark:shadow-black/25 px-3.5 sm:px-4 py-3 flex flex-wrap items-center gap-2"
            >
              {quickAddCategories.map((category) => (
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

      {/* WhatsApp Forward Bottom Sheet */}
      {canShareWhatsApp &&
        waModalOpen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="wa-share-modal-title"
            onClick={() => setWaModalOpen(false)}
            className="animate-fade-in fixed inset-0 z-50 bg-[#0D1213]/55 dark:bg-black/70 flex items-end justify-center p-0 sm:px-4 sm:pt-4 sm:pb-0 overscroll-none"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-3xl lg:max-w-4xl max-h-[90vh] rounded-t-3xl sm:rounded-t-2xl border-t sm:border-x sm:border-t border-line bg-surface shadow-2xl dark:shadow-black/70 flex flex-col overflow-hidden animate-sheet-up"
            >
              <div className="pt-2.5 pb-1 flex justify-center shrink-0" aria-hidden="true">
                <div className="w-10 h-1 rounded-full bg-line-strong/80" />
              </div>

              <div className="px-4 sm:px-6 pt-1.5 pb-3 border-b border-line flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#E9F6F0] dark:bg-[#122921] border border-[#B6DFCD] dark:border-[#224A3B] text-[#15803D] dark:text-[#8CD9BC] flex items-center justify-center shrink-0">
                    <MessageCircle className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3
                      id="wa-share-modal-title"
                      className="font-display text-sm sm:text-base font-bold text-ink truncate"
                    >
                      Teruskan Laporan ke WhatsApp
                    </h3>
                    <p className="text-[11px] sm:text-xs text-ink-muted truncate">
                      Periksa format laporan atau tambahkan catatan sebelum mengirim.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setWaModalOpen(false)}
                  aria-label="Tutup jendela WhatsApp"
                  className="min-w-[38px] min-h-[38px] rounded-full hover:bg-hover text-ink-muted hover:text-ink inline-flex items-center justify-center shrink-0 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 sm:p-6 space-y-3.5 overflow-y-auto overscroll-contain flex-1">
                <div className="space-y-1.5">
                  <label
                    htmlFor="wa-note-input"
                    className="block text-xs font-semibold text-ink"
                  >
                    Note Tambahan (Opsional)
                  </label>
                  <input
                    id="wa-note-input"
                    type="text"
                    value={waNote}
                    onChange={(e) => {
                      setWaNote(e.target.value);
                      setWaCustomText(null);
                    }}
                    placeholder="Contoh: Mohon lanjut pantau line bocor di Shift 1..."
                    data-testid="wa-note-input"
                    className="w-full h-10 px-3 text-xs sm:text-sm border border-line-strong rounded-xl bg-input text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="wa-preview-textarea"
                      className="block text-xs font-semibold text-ink"
                    >
                      Pratinjau Pesan WhatsApp
                    </label>
                    {waCustomText !== null && (
                      <button
                        type="button"
                        onClick={() => setWaCustomText(null)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent-text hover:underline"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Susun Ulang</span>
                      </button>
                    )}
                  </div>
                  <textarea
                    id="wa-preview-textarea"
                    ref={waTextareaRef}
                    rows={14}
                    value={activeWaText}
                    onChange={(e) => setWaCustomText(e.target.value)}
                    data-testid="wa-preview-textarea"
                    className="w-full min-h-[240px] p-3.5 text-xs sm:text-[13px] font-mono leading-relaxed border border-line-strong rounded-xl bg-canvas text-ink focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent resize-y"
                  />
                </div>
              </div>

              <div className="px-4 sm:px-6 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] border-t border-line bg-subtle flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopyWaText()}
                  data-testid="wa-copy-btn"
                  className="min-h-[42px] px-4 rounded-xl border border-line-strong bg-surface hover:bg-hover text-xs sm:text-sm font-semibold text-ink inline-flex items-center justify-center gap-2 transition-colors"
                >
                  {waCopied ? (
                    <>
                      <Check className="w-4 h-4 text-[#15803D] dark:text-[#8CD9BC]" />
                      <span>Tersalin</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-ink-muted" />
                      <span>Salin Teks</span>
                    </>
                  )}
                </button>

                <a
                  href={buildWhatsAppShareUrl(activeWaText)}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="wa-open-link"
                  className="min-h-[42px] px-5 rounded-xl bg-[#15803D] hover:bg-[#166534] dark:bg-[#16A34A] dark:hover:bg-[#15803D] text-white text-xs sm:text-sm font-semibold shadow-sm inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <Send className="w-4 h-4 shrink-0" />
                  <span>Buka WhatsApp</span>
                </a>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
