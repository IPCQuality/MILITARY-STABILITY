import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import type { ProductVariant } from '../../shared/types/handover';
import { searchProductVariants } from '../../domain/handover/variantCatalog';

interface VariantAutocompleteInputProps {
  id: string;
  value: string;
  variants?: readonly ProductVariant[];
  required?: boolean;
  placeholder?: string;
  onChange: (nextVariant: string) => void;
}

export function VariantAutocompleteInput({
  id,
  value,
  variants = [],
  required = false,
  placeholder = 'Ketik angka MID atau pilih deskripsi varian...',
  onChange,
}: VariantAutocompleteInputProps) {
  const listboxId = useId();
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  // Default ke mode keyboard PIN (numeric) agar saat tap input MID langsung muncul keypad angka ala aplikasi bank;
  // otomatis beralih ke mode teks jika nilai sudah berisi huruf, atau bisa diganti lewat tombol MID/Teks.
  const [keyboardMode, setKeyboardMode] = useState<'numeric' | 'text'>(() =>
    value.trim() && !/^[0-9]+$/.test(value.trim()) ? 'text' : 'numeric'
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const trimmed = value.trim();
    if (!trimmed) return;
    if (/^[0-9]+$/.test(trimmed)) return;
    setKeyboardMode('text');
  }, [value]);

  const suggestions = useMemo(
    () => searchProductVariants(variants, value, 50),
    [variants, value]
  );

  useEffect(() => {
    if (!open) return;

    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setActiveIndex(-1);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setActiveIndex(-1);
      return;
    }
    setActiveIndex((prev) => {
      if (suggestions.length === 0) return -1;
      if (prev >= suggestions.length) return suggestions.length - 1;
      return prev;
    });
  }, [open, suggestions.length]);

  function handleSelect(item: ProductVariant) {
    onChange(item.description);
    setKeyboardMode('text');
    setOpen(false);
    setActiveIndex(-1);
  }

  function handleSwitchKeyboardMode(nextMode: 'numeric' | 'text') {
    setKeyboardMode(nextMode);
    setOpen(true);
    window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }

  const isNumericMode = keyboardMode === 'numeric';

  return (
    <div ref={containerRef} className="relative">
      <div className="relative flex items-center">
        <Search
          className="w-4 h-4 text-ink-subtle absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          id={id}
          type={isNumericMode ? 'tel' : 'text'}
          inputMode={isNumericMode ? 'numeric' : 'search'}
          pattern={isNumericMode ? '[0-9]*' : undefined}
          autoComplete="off"
          enterKeyHint="search"
          required={required}
          aria-required={required ? 'true' : undefined}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-activedescendant={
            open && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined
          }
          maxLength={200}
          value={value}
          placeholder={
            isNumericMode ? 'Ketik nomor MID (contoh: 62849)...' : placeholder
          }
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            if (!open) setOpen(true);
            setActiveIndex(-1);
          }}
          onKeyDown={(e) => {
            if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              setOpen(true);
              return;
            }
            if (!open) return;

            if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (suggestions.length > 0) {
                setActiveIndex((prev) =>
                  prev < suggestions.length - 1 ? prev + 1 : 0
                );
              }
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              if (suggestions.length > 0) {
                setActiveIndex((prev) =>
                  prev > 0 ? prev - 1 : suggestions.length - 1
                );
              }
            } else if (e.key === 'Enter' && activeIndex >= 0 && suggestions[activeIndex]) {
              e.preventDefault();
              handleSelect(suggestions[activeIndex]);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setOpen(false);
              setActiveIndex(-1);
            }
          }}
          className={`w-full min-h-[42px] pl-10 py-2 text-sm border border-line-strong bg-input text-ink placeholder:text-ink-subtle rounded-xl shadow-xs dark:shadow-black/25 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent ${
            value ? 'pr-28' : 'pr-20'
          } ${isNumericMode ? 'font-mono' : ''}`}
        />

        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
          {value && (
            <button
              type="button"
              onClick={() => {
                onChange('');
                setKeyboardMode('numeric');
                setOpen(true);
                setActiveIndex(-1);
                window.requestAnimationFrame(() => {
                  inputRef.current?.focus();
                });
              }}
              aria-label="Hapus pilihan varian"
              title="Hapus"
              className="w-6 h-6 rounded-full text-ink-subtle hover:text-ink hover:bg-hover inline-flex items-center justify-center transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              handleSwitchKeyboardMode(isNumericMode ? 'text' : 'numeric');
            }}
            aria-label={
              isNumericMode
                ? 'Ubah keyboard ke huruf untuk mencari teks deskripsi'
                : 'Ubah keyboard ke angka PIN untuk mengetik MID'
            }
            aria-pressed={isNumericMode}
            title={isNumericMode ? 'Mode Keyboard PIN (MID)' : 'Mode Keyboard Teks'}
            className={`px-2 py-1 rounded-lg border text-[11px] font-mono font-bold transition-colors ${
              isNumericMode
                ? 'bg-accent-soft border-accent-border text-accent-text'
                : 'bg-subtle border-line-strong text-ink-muted hover:text-ink'
            }`}
          >
            {isNumericMode ? '123' : 'ABC'}
          </button>
        </div>
      </div>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Saran MID dan Deskripsi Varian"
          className="absolute left-0 right-0 mt-1.5 z-40 bg-surface rounded-xl border border-line-strong shadow-xl shadow-[#0D1213]/15 dark:shadow-black/60 overflow-hidden"
        >
          <div className="px-3.5 py-2 border-b border-line bg-subtle flex items-center justify-between gap-2 text-[11px] text-ink-muted">
            <span>
              {variants.length === 0
                ? 'Belum ada katalog MID di Master Data'
                : value.trim()
                  ? `${suggestions.length} saran cocok untuk "${value.trim()}"`
                  : `Pilih saran MID / Deskripsi (${suggestions.length} dari ${variants.length})`}
            </span>
            {value.trim() && (
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onChange('');
                  setKeyboardMode('numeric');
                  setActiveIndex(-1);
                }}
                className="font-semibold text-accent-text hover:underline shrink-0"
              >
                Lihat Semua
              </button>
            )}
          </div>

          <div className="max-h-64 overflow-y-auto overscroll-contain divide-y divide-line">
            {suggestions.length === 0 ? (
              <div className="px-4 py-5 text-center text-xs text-ink-muted">
                {variants.length === 0
                  ? 'Belum ada data MID & Deskripsi di Master Data. Ketik nama varian manual atau minta Admin menambah di Profil.'
                  : 'Tidak ada MID atau deskripsi yang cocok. Teks tetap bisa disimpan sebagai varian manual.'}
              </div>
            ) : (
              suggestions.map((item, idx) => {
                const isSelected =
                  value.trim().toLowerCase() === item.description.trim().toLowerCase();
                const isHighlighted = idx === activeIndex;

                return (
                  <button
                    key={`${item.id}-${item.mid}`}
                    id={`${listboxId}-opt-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelect(item);
                    }}
                    className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition-colors ${
                      isSelected
                        ? 'bg-accent-soft text-accent-text'
                        : isHighlighted
                          ? 'bg-hover text-ink'
                          : 'text-ink hover:bg-hover'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md border border-line-strong bg-subtle text-ink shrink-0 tabular-nums">
                        {item.mid}
                      </span>
                      <span
                        className={`text-xs sm:text-sm truncate ${
                          isSelected ? 'font-bold' : 'font-medium'
                        }`}
                      >
                        {item.description}
                      </span>
                    </div>
                    {isSelected && (
                      <Check className="w-4 h-4 text-accent-text shrink-0" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
