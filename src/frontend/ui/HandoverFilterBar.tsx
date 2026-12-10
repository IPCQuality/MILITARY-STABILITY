import { useMemo, type ReactNode } from 'react';
import { RotateCcw, Search, X } from 'lucide-react';
import {
  CATEGORIES,
  MACHINE_OPTIONS,
  type CategoryType,
  type HandoverReport,
} from '../../shared/types/handover';
import { getOperationalDateString } from '../../domain/handover/handoverLogic';

export interface UniformFilterPatch {
  date?: string;
  startDate?: string;
  endDate?: string;
  machine?: string;
  category?: CategoryType | 'ALL';
  keyword?: string;
}

interface HandoverFilterBarProps {
  idPrefix: string;
  reports: HandoverReport[];
  legacyDate?: string;
  startDate: string;
  endDate: string;
  machine: string;
  category: CategoryType | 'ALL';
  keyword: string;
  onChange: (patch: UniformFilterPatch) => void;
  onReset: () => void;
  summaryNode?: ReactNode;
}

export function HandoverFilterBar({
  idPrefix,
  reports,
  legacyDate = '',
  startDate,
  endDate,
  machine,
  category,
  keyword,
  onChange,
  onReset,
  summaryNode,
}: HandoverFilterBarProps) {
  const operationalToday = getOperationalDateString();

  const isTodayActive = startDate === operationalToday && endDate === operationalToday;
  const isAllActive = !startDate && !endDate && !legacyDate;

  const { activeMachines, otherMachines, hasNonMachineReports } = useMemo(() => {
    const activeMap = new Map<string, string>();
    let hasUmum = false;

    for (const rep of reports) {
      if (category !== 'ALL' && rep.category !== category) continue;
      const trimmed = (rep.machine ?? '').trim();
      if (!trimmed) {
        hasUmum = true;
        continue;
      }
      const key = trimmed.toUpperCase();
      if (!activeMap.has(key)) {
        activeMap.set(key, trimmed);
      }
    }

    const activeList = Array.from(activeMap.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
    const otherList = MACHINE_OPTIONS.filter((m) => !activeMap.has(m.toUpperCase()));

    return {
      activeMachines: activeList,
      otherMachines: otherList,
      hasNonMachineReports: hasUmum,
    };
  }, [reports, category]);

  const hasActiveFilters =
    Boolean(legacyDate) ||
    Boolean(startDate) ||
    Boolean(endDate) ||
    (machine !== '' && machine !== 'ALL') ||
    category !== 'ALL' ||
    Boolean(keyword.trim());

  return (
    <div className="bg-surface px-4 sm:px-5 py-3.5 space-y-2.5">
      {/* Row 1: Kolom Search | Hari Ini / Semua */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:gap-3 items-center">
        <div className="relative min-w-0">
          <Search className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id={`${idPrefix}-keyword`}
            aria-label="Cari mesin, palet, keterangan, atau PIC"
            type="text"
            value={keyword}
            onChange={(e) => onChange({ keyword: e.target.value })}
            placeholder="Cari mesin, palet, PIC..."
            className="w-full min-h-[40px] pl-9 pr-8 py-1.5 text-xs sm:text-sm border border-line-strong rounded-xl bg-input text-ink shadow-xs dark:shadow-black/25 placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent transition-colors"
          />
          {keyword && (
            <button
              type="button"
              onClick={() => onChange({ keyword: '' })}
              aria-label="Hapus pencarian"
              className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full text-ink-subtle hover:text-ink hover:bg-hover inline-flex items-center justify-center transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div
          role="group"
          aria-label="Preset rentang tanggal cepat"
          className="relative grid grid-cols-2 p-1 rounded-xl bg-subtle border border-line shadow-xs dark:shadow-black/25 w-[124px] sm:w-[164px] shrink-0"
        >
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-lg bg-surface dark:bg-elevated shadow-sm dark:shadow-black/40 transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
              isTodayActive || isAllActive ? 'opacity-100' : 'opacity-0'
            }`}
            style={{
              transform: isAllActive ? 'translateX(100%)' : 'translateX(0%)',
            }}
          />
          <button
            type="button"
            onClick={() =>
              onChange({
                date: '',
                startDate: operationalToday,
                endDate: operationalToday,
              })
            }
            aria-pressed={isTodayActive}
            className={`relative z-10 min-h-[32px] px-1.5 sm:px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-colors ${
              isTodayActive ? 'text-accent-text' : 'text-ink-muted hover:text-ink'
            }`}
          >
            Hari Ini
          </button>
          <button
            type="button"
            onClick={() =>
              onChange({
                date: '',
                startDate: '',
                endDate: '',
              })
            }
            aria-pressed={isAllActive}
            className={`relative z-10 min-h-[32px] px-1.5 sm:px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-colors ${
              isAllActive ? 'text-accent-text' : 'text-ink-muted hover:text-ink'
            }`}
          >
            Semua
          </button>
        </div>
      </div>

      {/* Row 2: Dari Tanggal | Sampai Tanggal */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        <div className="min-w-0">
          <label
            htmlFor={`${idPrefix}-start-date`}
            className="block text-[11px] sm:text-xs font-semibold text-ink-muted mb-1"
          >
            Dari Tanggal
          </label>
          <input
            id={`${idPrefix}-start-date`}
            type="date"
            value={startDate}
            onChange={(e) => onChange({ date: '', startDate: e.target.value })}
            className="w-full min-h-[40px] px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-mono border border-line-strong rounded-xl bg-input text-ink shadow-xs dark:shadow-black/25 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent transition-colors"
          />
        </div>

        <div className="min-w-0">
          <label
            htmlFor={`${idPrefix}-end-date`}
            className="block text-[11px] sm:text-xs font-semibold text-ink-muted mb-1"
          >
            Sampai Tanggal
          </label>
          <input
            id={`${idPrefix}-end-date`}
            type="date"
            value={endDate}
            onChange={(e) => onChange({ date: '', endDate: e.target.value })}
            className="w-full min-h-[40px] px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-mono border border-line-strong rounded-xl bg-input text-ink shadow-xs dark:shadow-black/25 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent transition-colors"
          />
        </div>
      </div>

      {/* Row 3: Mesin | Kategori */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        <div className="min-w-0">
          <label
            htmlFor={`${idPrefix}-machine`}
            className="block text-[11px] sm:text-xs font-semibold text-ink-muted mb-1"
          >
            Mesin
          </label>
          <select
            id={`${idPrefix}-machine`}
            value={machine || 'ALL'}
            onChange={(e) => onChange({ machine: e.target.value })}
            className="w-full min-h-[40px] px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm border border-line-strong rounded-xl bg-input text-ink shadow-xs dark:shadow-black/25 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent transition-colors"
          >
            <option value="ALL">Semua Mesin</option>
            {activeMachines.length > 0 && (
              <optgroup label="Mesin di Laporan">
                {activeMachines.map((m) => (
                  <option key={`active-${m}`} value={m}>
                    {m}
                  </option>
                ))}
              </optgroup>
            )}
            {hasNonMachineReports && (
              <option value="__UMUM__">Umum / Non-Mesin</option>
            )}
            <optgroup
              label={activeMachines.length > 0 ? 'Daftar Mesin Lainnya' : 'Daftar Mesin'}
            >
              {otherMachines.map((m) => (
                <option key={`opt-${m}`} value={m}>
                  {m}
                </option>
              ))}
            </optgroup>
          </select>
        </div>

        <div className="min-w-0">
          <label
            htmlFor={`${idPrefix}-category`}
            className="block text-[11px] sm:text-xs font-semibold text-ink-muted mb-1"
          >
            Kategori
          </label>
          <select
            id={`${idPrefix}-category`}
            value={category}
            onChange={(e) =>
              onChange({ category: e.target.value as CategoryType | 'ALL' })
            }
            className="w-full min-h-[40px] px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm border border-line-strong rounded-xl bg-input text-ink shadow-xs dark:shadow-black/25 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent transition-colors"
          >
            <option value="ALL">Semua Kategori</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Summary & Optional Reset Bar */}
      {(summaryNode || hasActiveFilters) && (
        <div className="flex items-center justify-between gap-2 pt-0.5 text-xs text-ink-muted">
          <div className="min-w-0">{summaryNode ?? <span />}</div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={onReset}
              aria-label="Reset Filter"
              title="Reset Filter"
              className="min-w-[34px] min-h-[34px] rounded-full border border-line-strong bg-subtle hover:bg-hover text-ink-muted hover:text-accent-text shadow-xs hover:shadow-sm active:scale-[0.95] flex items-center justify-center transition-all shrink-0"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
