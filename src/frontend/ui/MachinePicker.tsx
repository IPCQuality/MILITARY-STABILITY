import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import {
  APK_MACHINES,
  APLS_MACHINES,
  AST_MACHINES,
  MACHINE_OPTIONS,
  OTHER_MACHINES,
} from '../../shared/types/handover';
import { MachineTypeBadgeIcon } from './MachineTypeIcon';

interface MachinePickerProps {
  id: string;
  value: string;
  activeMachines?: string[];
  customMachines?: readonly string[];
  required?: boolean;
  onChange: (nextMachine: string) => void;
}

export function MachinePicker({
  id,
  value,
  activeMachines = [],
  customMachines = [],
  required = false,
  onChange,
}: MachinePickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 10);

    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const normalizedQuery = query.trim().toLowerCase();

  const defaultMachineSet = useMemo(
    () => new Set(MACHINE_OPTIONS.map((m) => m.toUpperCase())),
    []
  );

  const extraCustomMachines = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of customMachines) {
      const name = raw.trim();
      if (!name) continue;
      const key = name.toUpperCase();
      if (defaultMachineSet.has(key) || seen.has(key)) continue;
      seen.add(key);
      out.push(name);
    }
    return out;
  }, [customMachines, defaultMachineSet]);

  const knownMachineSet = useMemo(() => {
    const set = new Set(defaultMachineSet);
    for (const name of extraCustomMachines) {
      set.add(name.toUpperCase());
    }
    return set;
  }, [defaultMachineSet, extraCustomMachines]);

  const isCustomLegacyMachine =
    Boolean(value) && !knownMachineSet.has(value.toUpperCase());

  const activeSet = useMemo(
    () => new Set(activeMachines.map((m) => m.toUpperCase())),
    [activeMachines]
  );

  const filteredGroups = useMemo(() => {
    const match = (name: string) =>
      !normalizedQuery || name.toLowerCase().includes(normalizedQuery);

    const groups: { label: string; isActiveGroup?: boolean; items: string[] }[] = [];

    if (activeMachines.length > 0) {
      const matchedActive = activeMachines.filter(match);
      if (matchedActive.length > 0) {
        groups.push({
          label: `Sedang Aktif (${matchedActive.length})`,
          isActiveGroup: true,
          items: matchedActive,
        });
      }
    }

    if (isCustomLegacyMachine && match(value)) {
      groups.push({
        label: 'Mesin Tersimpan',
        items: [value],
      });
    }

    const matchedCustom = extraCustomMachines.filter(match);
    if (matchedCustom.length > 0) {
      groups.push({
        label: `Mesin Tambahan (${matchedCustom.length})`,
        items: matchedCustom,
      });
    }

    const ast = AST_MACHINES.filter((m) => match(m));
    if (ast.length > 0) {
      groups.push({ label: `Seri AST (${ast.length})`, items: [...ast] });
    }

    const apk = APK_MACHINES.filter((m) => match(m));
    if (apk.length > 0) {
      groups.push({ label: `Seri APK (${apk.length})`, items: [...apk] });
    }

    const apls = APLS_MACHINES.filter((m) => match(m));
    if (apls.length > 0) {
      groups.push({ label: `Seri APLS (${apls.length})`, items: [...apls] });
    }

    const other = OTHER_MACHINES.filter((m) => match(m));
    if (other.length > 0) {
      groups.push({ label: `Lainnya (${other.length})`, items: [...other] });
    }

    return groups;
  }, [activeMachines, extraCustomMachines, isCustomLegacyMachine, value, normalizedQuery]);

  function handleSelect(machineName: string) {
    onChange(machineName);
    setOpen(false);
    setQuery('');
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-required={required}
        onClick={() => setOpen((prev) => !prev)}
        className={`w-full min-h-[42px] px-3.5 py-2 text-sm font-mono border rounded-xl bg-input shadow-xs dark:shadow-black/25 flex items-center justify-between gap-2 text-left transition-all focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent ${
          open
            ? 'border-accent ring-2 ring-accent/20'
            : 'border-line-strong hover:border-ink-subtle'
        }`}
      >
        <span
          className={`truncate flex items-center gap-2 ${
            value
              ? 'text-ink font-semibold'
              : 'text-ink-subtle font-sans font-normal'
          }`}
        >
          {value && <MachineTypeBadgeIcon machineName={value} size="sm" />}
          {value && activeSet.has(value.toUpperCase()) && (
            <span
              className="w-2 h-2 rounded-full bg-[#B7721B] dark:bg-[#E0A756] shrink-0"
              aria-hidden="true"
            />
          )}
          <span className="truncate">{value || 'Pilih atau cari mesin...'}</span>
        </span>
        <ChevronDown
          className={`w-4 h-4 text-ink-muted shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Daftar Pilihan Mesin"
          className="absolute left-0 right-0 mt-1.5 z-40 bg-surface rounded-xl border border-line-strong shadow-xl shadow-[#0D1213]/15 dark:shadow-black/60 overflow-hidden"
        >
          {/* Search Input */}
          <div className="p-2 border-b border-line bg-subtle">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari mesin (misal: AST 25, APK 19, APLS 45, K1)..."
                aria-label="Cari kode mesin"
                className="w-full min-h-[36px] pl-8 pr-8 py-1.5 text-xs sm:text-sm border border-line-strong rounded-lg bg-input text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Hapus pencarian mesin"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md text-ink-subtle hover:text-ink hover:bg-elevated flex items-center justify-center"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Options List */}
          <div className="max-h-64 overflow-y-auto overscroll-contain divide-y divide-line">
            {filteredGroups.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-ink-muted">
                Mesin &ldquo;{query}&rdquo; tidak ditemukan.
              </div>
            ) : (
              filteredGroups.map((group) => (
                <div key={group.label} className="py-1">
                  <div
                    className={`px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider ${
                      group.isActiveGroup
                        ? 'text-[#8A5311] dark:text-[#F0C67F] bg-[#FDF5E6] dark:bg-[#271F12]'
                        : 'text-ink-muted bg-subtle'
                    }`}
                  >
                    {group.label}
                  </div>
                  <div className="py-0.5">
                    {group.items.map((item) => {
                      const selected = value.toUpperCase() === item.toUpperCase();
                      const isActive = activeSet.has(item.toUpperCase());
                      return (
                        <button
                          key={`${group.label}-${item}`}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onClick={() => handleSelect(item)}
                          className={`w-full px-3.5 py-2 text-left text-xs sm:text-sm font-mono flex items-center justify-between gap-2 transition-colors ${
                            selected
                              ? 'bg-accent-soft text-accent-text font-bold'
                              : 'text-ink hover:bg-hover'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0 truncate">
                            <MachineTypeBadgeIcon machineName={item} size="sm" />
                            {isActive && (
                              <span
                                className="w-2 h-2 rounded-full bg-[#B7721B] dark:bg-[#E0A756] shrink-0"
                                aria-hidden="true"
                              />
                            )}
                            <span className="truncate">{item}</span>
                          </span>
                          {selected && (
                            <Check className="w-4 h-4 text-accent-text shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
