import { useMemo, type ReactNode } from 'react';
import { ChevronDown, RotateCcw, Search, X } from 'lucide-react';
import {
  CATEGORIES,
  MACHINE_OPTIONS,
  type CategoryType,
  type HandoverReport,
} from '../../shared/types/handover';
import { formatDisplayDate } from '../../domain/handover/handoverLogic';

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
  machineOptions?: readonly string[];
  category: CategoryType | 'ALL';
  keyword: string;
  showFilterFields?: boolean;
  showSearch?: boolean;
  showApplyButton?: boolean;
  applyButtonLabel?: string;
  applyDisabled?: boolean;
  onApplyFilters?: () => void;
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
  machineOptions = MACHINE_OPTIONS,
  category,
  keyword,
  showFilterFields = true,
  showSearch = true,
  showApplyButton = false,
  applyButtonLabel = 'Terapkan',
  applyDisabled = false,
  onApplyFilters,
  onChange,
  onReset,
  summaryNode,
}: HandoverFilterBarProps) {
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
    const otherList = machineOptions.filter((m) => !activeMap.has(m.toUpperCase()));

    return {
      activeMachines: activeList,
      otherMachines: otherList,
      hasNonMachineReports: hasUmum,
    };
  }, [reports, category, machineOptions]);

  const hasActiveFilters =
    Boolean(legacyDate) ||
    Boolean(startDate) ||
    Boolean(endDate) ||
    (machine !== '' && machine !== 'ALL') ||
    category !== 'ALL' ||
    Boolean(showSearch && keyword.trim());

  function handleOpenDatePicker(target: HTMLInputElement) {
    try {
      (target as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
    } catch {
      // Abaikan jika browser tidak mendukung showPicker()
    }
  }

  return (
    <div className="bg-surface border-b border-line shadow-xs dark:shadow-black/25">
      <div className="w-full px-3 sm:px-5 lg:px-6 py-3 space-y-2.5">
        {showFilterFields && (
          <div className="space-y-2.5 animate-fade-in">
            {/* Row 1: Dari | S/d */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="relative min-w-0">
                <input
                  id={`${idPrefix}-start-date`}
                  aria-label="Dari Tanggal"
                  type="date"
                  value={startDate}
                  onClick={(e) => handleOpenDatePicker(e.currentTarget)}
                  onChange={(e) => onChange({ date: '', startDate: e.target.value })}
                  className="peer absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                />
                <div className="min-h-[40px] px-3 py-1.5 rounded-xl border border-line-strong bg-surface shadow-xs dark:shadow-black/25 peer-focus-visible:ring-2 peer-focus-visible:ring-accent/25 peer-focus-visible:border-accent flex items-center justify-between gap-2 transition-colors">
                  <span
                    className={`text-xs sm:text-sm truncate ${
                      startDate ? 'font-mono font-semibold text-ink' : 'text-ink-subtle font-medium'
                    }`}
                  >
                    {startDate ? formatDisplayDate(startDate) : 'Dari'}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    {startDate && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onChange({ date: '', startDate: '' });
                        }}
                        aria-label="Hapus tanggal mulai"
                        className="relative z-20 w-5 h-5 rounded-full text-ink-subtle hover:text-ink hover:bg-hover inline-flex items-center justify-center"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                    <ChevronDown className="w-4 h-4 text-ink-muted pointer-events-none" aria-hidden="true" />
                  </div>
                </div>
              </div>

              <div className="relative min-w-0">
                <input
                  id={`${idPrefix}-end-date`}
                  aria-label="Sampai Tanggal"
                  type="date"
                  value={endDate}
                  onClick={(e) => handleOpenDatePicker(e.currentTarget)}
                  onChange={(e) => onChange({ date: '', endDate: e.target.value })}
                  className="peer absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                />
                <div className="min-h-[40px] px-3 py-1.5 rounded-xl border border-line-strong bg-surface shadow-xs dark:shadow-black/25 peer-focus-visible:ring-2 peer-focus-visible:ring-accent/25 peer-focus-visible:border-accent flex items-center justify-between gap-2 transition-colors">
                  <span
                    className={`text-xs sm:text-sm truncate ${
                      endDate ? 'font-mono font-semibold text-ink' : 'text-ink-subtle font-medium'
                    }`}
                  >
                    {endDate ? formatDisplayDate(endDate) : 'S/d'}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    {endDate && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onChange({ date: '', endDate: '' });
                        }}
                        aria-label="Hapus tanggal akhir"
                        className="relative z-20 w-5 h-5 rounded-full text-ink-subtle hover:text-ink hover:bg-hover inline-flex items-center justify-center"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                    <ChevronDown className="w-4 h-4 text-ink-muted pointer-events-none" aria-hidden="true" />
                  </div>
                </div>
              </div>
            </div>

            {/* Row 2: Mesin: Semua Mesin | Kat: Semua Kategori */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="relative min-w-0 flex items-center min-h-[40px] px-3 rounded-xl border border-line-strong bg-surface shadow-xs dark:shadow-black/25 focus-within:ring-2 focus-within:ring-accent/25 focus-within:border-accent transition-colors">
                <span className="text-xs sm:text-sm text-ink-subtle mr-1.5 shrink-0 select-none">
                  Mesin:
                </span>
                <select
                  id={`${idPrefix}-machine`}
                  aria-label="Filter Mesin"
                  value={machine || 'ALL'}
                  onChange={(e) => onChange({ machine: e.target.value })}
                  className="w-full min-w-0 appearance-none bg-transparent pr-5 py-1.5 text-xs sm:text-sm font-medium text-ink focus:outline-none truncate cursor-pointer"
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
                <ChevronDown
                  className="w-4 h-4 text-ink-muted pointer-events-none shrink-0 -ml-4"
                  aria-hidden="true"
                />
              </div>

              <div className="relative min-w-0 flex items-center min-h-[40px] px-3 rounded-xl border border-line-strong bg-surface shadow-xs dark:shadow-black/25 focus-within:ring-2 focus-within:ring-accent/25 focus-within:border-accent transition-colors">
                <span className="text-xs sm:text-sm text-ink-subtle mr-1.5 shrink-0 select-none">
                  Kat:
                </span>
                <select
                  id={`${idPrefix}-category`}
                  aria-label="Filter Kategori"
                  value={category}
                  onChange={(e) =>
                    onChange({ category: e.target.value as CategoryType | 'ALL' })
                  }
                  className="w-full min-w-0 appearance-none bg-transparent pr-5 py-1.5 text-xs sm:text-sm font-medium text-ink focus:outline-none truncate cursor-pointer"
                >
                  <option value="ALL">Semua Kategori</option>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="w-4 h-4 text-ink-muted pointer-events-none shrink-0 -ml-4"
                  aria-hidden="true"
                />
              </div>
            </div>
          </div>
        )}

        {/* Row 3: Count Indicator | Compact Search Input */}
        <div
          className={`flex items-center justify-between gap-2.5 ${
            showFilterFields ? 'pt-2 border-t border-line' : ''
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              aria-hidden="true"
              className="w-2 h-2 rounded-full bg-accent shrink-0"
            />
            <div className="min-w-0 truncate">{summaryNode}</div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={onReset}
                aria-label="Reset Filter"
                title="Reset Filter"
                className="w-7 h-7 rounded-full border border-line-strong bg-subtle hover:bg-hover text-ink-muted hover:text-accent-text active:scale-[0.95] inline-flex items-center justify-center shrink-0 transition-all"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {showApplyButton && onApplyFilters && (
              <button
                type="button"
                disabled={applyDisabled}
                onClick={onApplyFilters}
                data-testid={`${idPrefix}-apply-filters-btn`}
                className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-semibold shadow-xs active:scale-[0.97] transition-all whitespace-nowrap"
              >
                {applyButtonLabel}
              </button>
            )}

            {showSearch && (
              <div className="relative flex-1 max-w-[175px] sm:max-w-[280px] md:max-w-[360px] lg:max-w-[460px] min-w-[130px] shrink-0">
                <Search className="w-3.5 h-3.5 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id={`${idPrefix}-keyword`}
                  aria-label="Cari PH, line, palet, atau operator"
                  type="text"
                  value={keyword}
                  onChange={(e) => onChange({ keyword: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && onApplyFilters) {
                      e.preventDefault();
                      onApplyFilters();
                    }
                  }}
                  placeholder="Cari PH, operator..."
                  className="w-full min-h-[36px] pl-8 pr-7 py-1.5 text-xs sm:text-sm border border-line rounded-xl bg-subtle text-ink placeholder:text-ink-subtle focus:outline-none focus:bg-input focus:ring-2 focus:ring-accent/25 focus:border-accent transition-colors"
                />
                {keyword && (
                  <button
                    type="button"
                    onClick={() => onChange({ keyword: '' })}
                    aria-label="Hapus pencarian"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full text-ink-subtle hover:text-ink hover:bg-hover inline-flex items-center justify-center transition-colors"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
