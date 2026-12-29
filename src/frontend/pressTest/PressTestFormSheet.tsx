import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ImagePlus,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { SHIFTS, type ShiftType } from '../../shared/types/handover';
import {
  PRESS_TEST_CATEGORIES,
  PRESS_TEST_MAX_LEAK_ITEMS,
  PRESS_TEST_MAX_TOTAL_PHOTOS,
  type PressTestCategory,
  type PressTestFormInput,
  type PressTestRecord,
} from '../../shared/types/pressTest';
import {
  estimateDataUrlBytes,
  formatShortDateId,
  validatePressTestInput,
} from '../../domain/pressTest/pressTestLogic';
import {
  getCurrentShiftStatus,
  getOperationalDateString,
} from '../../domain/handover/handoverLogic';
import { MachinePicker } from '../ui/MachinePicker';
import { compressLeakPhotoFile } from './compressLeakPhoto';

interface LeakDraft {
  id: string;
  preset: 'PH' | 'PV' | 'EC' | 'Luka Kemasan' | 'MANUAL';
  customType: string;
  lineNozzle: string;
  photoDataUrl?: string;
}

interface PressTestFormSheetProps {
  open: boolean;
  editingRecord: PressTestRecord | null;
  customMachines: readonly string[];
  saving: boolean;
  onClose: () => void;
  onSubmit: (
    input: PressTestFormInput,
    editingRecord: PressTestRecord | null
  ) => Promise<{ ok: boolean; error?: string }>;
}

function makeDraftId(): string {
  return `leak-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function createEmptyLeakDraft(): LeakDraft {
  return {
    id: makeDraftId(),
    preset: 'PH',
    customType: '',
    lineNozzle: '',
  };
}

function mapExistingLeakToDraft(item: {
  leakType: string;
  lineNozzle: string;
  photoDataUrl?: string;
}): LeakDraft {
  const raw = item.leakType.trim();
  if (raw === 'PH' || raw === 'PV' || raw === 'EC' || raw === 'Luka Kemasan') {
    return {
      id: makeDraftId(),
      preset: raw,
      customType: '',
      lineNozzle: item.lineNozzle,
      photoDataUrl: item.photoDataUrl,
    };
  }
  return {
    id: makeDraftId(),
    preset: 'MANUAL',
    customType: raw,
    lineNozzle: item.lineNozzle,
    photoDataUrl: item.photoDataUrl,
  };
}

export function PressTestFormSheet({
  open,
  editingRecord,
  customMachines,
  saving,
  onClose,
  onSubmit,
}: PressTestFormSheetProps) {
  const defaultStatus = getCurrentShiftStatus(new Date());
  const defaultShift: ShiftType =
    defaultStatus.activeShifts[0] ?? defaultStatus.primaryShift ?? 'Shift 1';

  const [reportDate, setReportDate] = useState(() => getOperationalDateString());
  const [shift, setShift] = useState<ShiftType>(defaultShift);
  const [machine, setMachine] = useState('');
  const [variant, setVariant] = useState('');
  const [category, setCategory] = useState<PressTestCategory>('OH');
  const [turunanMode, setTurunanMode] = useState<'5' | '10' | 'manual'>('5');
  const [turunanManual, setTurunanManual] = useState('');
  const [hasLeak, setHasLeak] = useState(false);
  const [leaks, setLeaks] = useState<LeakDraft[]>([createEmptyLeakDraft()]);
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [compressingIdx, setCompressingIdx] = useState<number | null>(null);

  const cameraInputsRef = useRef<Record<string, HTMLInputElement | null>>({});
  const galleryInputsRef = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setSubmitError(null);
    if (editingRecord) {
      setReportDate(editingRecord.reportDate);
      setShift(editingRecord.shift);
      setMachine(editingRecord.machine);
      setVariant(editingRecord.variant);
      setCategory(editingRecord.category);
      if (editingRecord.turunanCount === 5) {
        setTurunanMode('5');
        setTurunanManual('');
      } else if (editingRecord.turunanCount === 10) {
        setTurunanMode('10');
        setTurunanManual('');
      } else {
        setTurunanMode('manual');
        setTurunanManual(String(editingRecord.turunanCount));
      }
      setHasLeak(editingRecord.hasLeak);
      setLeaks(
        editingRecord.leaks.length > 0
          ? editingRecord.leaks.map(mapExistingLeakToDraft)
          : [createEmptyLeakDraft()]
      );
      setNotes(editingRecord.notes);
    } else {
      const nowStatus = getCurrentShiftStatus(new Date());
      setReportDate(getOperationalDateString());
      setShift(nowStatus.activeShifts[0] ?? nowStatus.primaryShift ?? 'Shift 1');
      setMachine('');
      setVariant('');
      setCategory('OH');
      setTurunanMode('5');
      setTurunanManual('');
      setHasLeak(false);
      setLeaks([createEmptyLeakDraft()]);
      setNotes('');
    }
  }, [open, editingRecord]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onClose]);

  if (!open) return null;

  const totalPhotosAttached = leaks.filter((l) => Boolean(l.photoDataUrl)).length;

  function updateLeak(idx: number, patch: Partial<LeakDraft>) {
    setLeaks((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
    setErrors((prev) => {
      const next = { ...prev };
      delete next.leaks;
      delete next[`leak_${idx}_type`];
      delete next[`leak_${idx}_line`];
      delete next[`leak_${idx}_photo`];
      return next;
    });
  }

  async function handlePhotoSelected(idx: number, file: File | undefined) {
    if (!file) return;
    const currentItemHasPhoto = Boolean(leaks[idx]?.photoDataUrl);
    if (!currentItemHasPhoto && totalPhotosAttached >= PRESS_TEST_MAX_TOTAL_PHOTOS) {
      setErrors((prev) => ({
        ...prev,
        [`leak_${idx}_photo`]: `Maksimal ${PRESS_TEST_MAX_TOTAL_PHOTOS} foto bukti per 1 laporan.`,
      }));
      return;
    }

    setCompressingIdx(idx);
    try {
      const res = await compressLeakPhotoFile(file);
      if (res.error || !res.dataUrl) {
        setErrors((prev) => ({
          ...prev,
          [`leak_${idx}_photo`]: res.error || 'Gagal memproses foto.',
        }));
        return;
      }
      updateLeak(idx, { photoDataUrl: res.dataUrl });
    } finally {
      setCompressingIdx(null);
    }
  }

  async function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSubmitError(null);

    const parsedTurunan =
      turunanMode === '5'
        ? 5
        : turunanMode === '10'
          ? 10
          : Number.parseInt(turunanManual.trim(), 10);

    const formInput: PressTestFormInput = {
      reportDate,
      shift,
      machine: machine.trim(),
      variant: variant.trim(),
      category,
      turunanCount: Number.isFinite(parsedTurunan) ? parsedTurunan : 0,
      hasLeak,
      leaks: hasLeak
        ? leaks.map((item) => ({
            leakType:
              item.preset === 'MANUAL' ? item.customType.trim() : item.preset,
            lineNozzle: item.lineNozzle.trim(),
            ...(item.photoDataUrl ? { photoDataUrl: item.photoDataUrl } : {}),
          }))
        : [],
      notes: notes.trim(),
    };

    const validation = validatePressTestInput(formInput);
    if (!validation.valid) {
      setErrors(validation.errors);
      const firstErr = Object.values(validation.errors)[0];
      if (firstErr) setSubmitError(firstErr);
      return;
    }

    const res = await onSubmit(formInput, editingRecord);
    if (!res.ok) {
      setSubmitError(res.error || 'Gagal menyimpan data Press-Test.');
      return;
    }
    onClose();
  }

  return (
    <div
      data-testid="press-test-form-sheet"
      className="w-full px-3 sm:px-5 lg:px-6 py-3 sm:py-4 space-y-4"
    >
      <form
        id="press-test-form"
        onSubmit={handleFormSubmit}
        className="space-y-4"
      >
        {submitError && (
          <div
            role="alert"
            className="px-4 py-3 rounded-2xl border border-[#F0C2C8] dark:border-[#4D232A] bg-[#FDF0F1] dark:bg-[#2B1519] text-xs sm:text-sm font-medium text-[#9F2433] dark:text-[#F2A6B0] shadow-xs"
          >
            {submitError}
          </div>
        )}

        {/* 1. JADWAL, MESIN, VARIAN & KATEGORI */}
        <section className="relative z-20 rounded-2xl border border-line bg-surface shadow-xs dark:shadow-black/25">
          <div className="px-4 py-2.5 sm:py-3 border-b border-line rounded-t-2xl flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-ink text-sm">
              {editingRecord ? 'Edit Data Press Test' : 'Jadwal, Mesin & Varian'}
            </span>
            <span className="font-mono text-ink-muted tabular-nums shrink-0">
              {formatShortDateId(reportDate)} · {shift}
            </span>
          </div>

          <div className="px-4 py-4 space-y-4">
            {/* Tanggal Operasional & Shift */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl border border-line bg-subtle/60">
              <div>
                <label
                  htmlFor="pt-date"
                  className="block text-xs font-semibold text-ink-muted mb-1.5"
                >
                  Tanggal Operasional
                </label>
                <input
                  id="pt-date"
                  type="date"
                  value={reportDate}
                  onChange={(e) => {
                    setReportDate(e.target.value);
                    setErrors((prev) => ({ ...prev, reportDate: '' }));
                  }}
                  className="w-full min-h-[42px] px-3 py-2 text-xs sm:text-sm font-mono border border-line-strong rounded-xl bg-input text-ink focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
                />
              </div>

              <div>
                <label
                  htmlFor="pt-shift"
                  className="block text-xs font-semibold text-ink-muted mb-1.5"
                >
                  Shift
                </label>
                <select
                  id="pt-shift"
                  value={shift}
                  onChange={(e) => setShift(e.target.value as ShiftType)}
                  className="w-full min-h-[42px] px-3 py-2 text-xs sm:text-sm font-medium border border-line-strong rounded-xl bg-input text-ink focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
                >
                  {SHIFTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 1. Mesin */}
            <div>
              <label
                htmlFor="pt-machine"
                className="flex items-center gap-2 text-sm font-semibold text-ink mb-2"
              >
                <span className="w-6 h-6 rounded-lg bg-accent-soft text-accent-text text-xs font-bold inline-flex items-center justify-center">
                  1
                </span>
                <span>Mesin</span>
              </label>
              <MachinePicker
                id="pt-machine"
                value={machine}
                customMachines={customMachines}
                required
                onChange={(next) => {
                  setMachine(next);
                  setErrors((prev) => ({ ...prev, machine: '' }));
                }}
              />
              {errors.machine && (
                <p className="mt-1 text-xs text-[#B42334] dark:text-[#F2A6B0]">
                  {errors.machine}
                </p>
              )}
            </div>

            {/* 2. Varian (Manual Typing Only — No Dropdown) */}
            <div>
              <label
                htmlFor="pt-variant"
                className="flex items-center gap-2 text-sm font-semibold text-ink mb-2"
              >
                <span className="w-6 h-6 rounded-lg bg-accent-soft text-accent-text text-xs font-bold inline-flex items-center justify-center">
                  2
                </span>
                <span>Varian</span>
              </label>
              <input
                id="pt-variant"
                type="text"
                maxLength={200}
                value={variant}
                onChange={(e) => {
                  setVariant(e.target.value);
                  setErrors((prev) => ({ ...prev, variant: '' }));
                }}
                placeholder="Ketik nama varian / MID..."
                className="w-full min-h-[42px] px-3.5 py-2 text-sm border border-line-strong rounded-xl bg-input text-ink placeholder:text-ink-subtle shadow-xs dark:shadow-black/25 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
              />
              {errors.variant && (
                <p className="mt-1 text-xs text-[#B42334] dark:text-[#F2A6B0]">
                  {errors.variant}
                </p>
              )}
            </div>

            {/* 3. Kategori */}
            <div>
              <p className="flex items-center gap-2 text-sm font-semibold text-ink mb-2">
                <span className="w-6 h-6 rounded-lg bg-accent-soft text-accent-text text-xs font-bold inline-flex items-center justify-center">
                  3
                </span>
                <span>Kategori</span>
              </p>
              <div className="grid grid-cols-3 gap-2">
                {PRESS_TEST_CATEGORIES.map((cat) => {
                  const active = category === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setCategory(cat)}
                      className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-all active:scale-[0.97] ${
                        active
                          ? 'bg-accent border-accent text-white shadow-sm shadow-accent/25'
                          : 'bg-surface border-line-strong text-ink hover:bg-hover'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* 2. TURUNAN, HASIL KEBOCORAN & CATATAN */}
        <section className="relative z-10 rounded-2xl border border-line bg-surface shadow-xs dark:shadow-black/25">
          <div className="px-4 py-2.5 sm:py-3 border-b border-line rounded-t-2xl flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-ink text-sm">
              Hasil Pengujian &amp; Catatan
            </span>
          </div>

          <div className="px-4 py-4 space-y-5">
            {/* 4. Berapa Turunan */}
            <div>
              <p className="flex items-center gap-2 text-sm font-semibold text-ink mb-2">
                <span className="w-6 h-6 rounded-lg bg-accent-soft text-accent-text text-xs font-bold inline-flex items-center justify-center">
                  4
                </span>
                <span>Berapa Turunan</span>
              </p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: '5', label: '5 Turunan' },
                    { id: '10', label: '10 Turunan' },
                    { id: 'manual', label: 'Masukan manual' },
                  ] as const
                ).map((opt) => {
                  const active = turunanMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setTurunanMode(opt.id);
                        setErrors((prev) => ({ ...prev, turunanCount: '' }));
                      }}
                      className={`min-h-[44px] px-2 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-all active:scale-[0.97] ${
                        active
                          ? 'bg-accent border-accent text-white shadow-sm shadow-accent/25'
                          : 'bg-surface border-line-strong text-ink hover:bg-hover'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              {turunanMode === 'manual' && (
                <div className="mt-2.5 animate-fade-in">
                  <input
                    id="pt-turunan-manual"
                    type="number"
                    min={1}
                    max={500}
                    inputMode="numeric"
                    value={turunanManual}
                    onChange={(e) => {
                      setTurunanManual(e.target.value);
                      setErrors((prev) => ({ ...prev, turunanCount: '' }));
                    }}
                    placeholder="Masukkan jumlah turunan (contoh: 15)"
                    className="w-full min-h-[42px] px-3.5 py-2 text-sm font-mono border border-line-strong rounded-xl bg-input text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
                  />
                </div>
              )}
              {errors.turunanCount && (
                <p className="mt-1 text-xs text-[#B42334] dark:text-[#F2A6B0]">
                  {errors.turunanCount}
                </p>
              )}
            </div>

            {/* 5. Jenis Bocor & Line */}
            <div className="space-y-3">
              <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                <span className="w-6 h-6 rounded-lg bg-accent-soft text-accent-text text-xs font-bold inline-flex items-center justify-center">
                  5
                </span>
                <span>Jenis Bocor &amp; Line</span>
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  aria-pressed={!hasLeak}
                  data-testid="pt-status-ok"
                  onClick={() => {
                    setHasLeak(false);
                    setErrors((prev) => ({ ...prev, leaks: '' }));
                  }}
                  className={`min-h-[46px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] ${
                    !hasLeak
                      ? 'bg-[#0C8356] border-[#0C8356] text-white shadow-sm'
                      : 'bg-surface border-line-strong text-ink hover:bg-hover'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>OK (Nihil)</span>
                </button>

                <button
                  type="button"
                  aria-pressed={hasLeak}
                  data-testid="pt-status-leak"
                  onClick={() => {
                    setHasLeak(true);
                    if (leaks.length === 0) {
                      setLeaks([createEmptyLeakDraft()]);
                    }
                  }}
                  className={`min-h-[46px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] ${
                    hasLeak
                      ? 'bg-[#BE123C] border-[#BE123C] text-white shadow-sm'
                      : 'bg-surface border-line-strong text-ink hover:bg-hover'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4" />
                  <span>Ada Bocor</span>
                </button>
              </div>

              {hasLeak && (
                <div className="space-y-3 animate-fade-in">
                  {leaks.map((item, idx) => {
                    const photoKb = item.photoDataUrl
                      ? Math.max(1, Math.round(estimateDataUrlBytes(item.photoDataUrl) / 1024))
                      : 0;
                    return (
                      <div
                        key={item.id}
                        className="rounded-2xl border border-[#F0C2C8] dark:border-[#4D232A] bg-[#FDF5F6] dark:bg-[#2B1519]/70 p-3.5 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#9F2433] dark:text-[#F2A6B0]">
                            Bocor #{idx + 1}
                          </span>
                          {leaks.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setLeaks((prev) => prev.filter((_, i) => i !== idx))
                              }
                              aria-label={`Hapus Bocor #${idx + 1}`}
                              className="w-7 h-7 rounded-lg hover:bg-[#F5D6DA] dark:hover:bg-[#3F1F25] text-[#9F2433] dark:text-[#F2A6B0] inline-flex items-center justify-center transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        {/* Row 1: PH | PV | EC */}
                        <div className="grid grid-cols-3 gap-2">
                          {(['PH', 'PV', 'EC'] as const).map((preset) => {
                            const active = item.preset === preset;
                            return (
                              <button
                                key={preset}
                                type="button"
                                aria-pressed={active}
                                onClick={() => updateLeak(idx, { preset })}
                                className={`min-h-[40px] rounded-xl border text-xs sm:text-sm font-bold transition-all active:scale-[0.97] ${
                                  active
                                    ? 'bg-[#BE123C] border-[#BE123C] text-white shadow-xs'
                                    : 'bg-surface border-line-strong text-ink hover:bg-hover'
                                }`}
                              >
                                {preset}
                              </button>
                            );
                          })}
                        </div>

                        {/* Row 2: Luka Kemasan | Masukan manual */}
                        <div className="grid grid-cols-2 gap-2">
                          {(
                            [
                              { id: 'Luka Kemasan', label: 'Luka Kemasan' },
                              { id: 'MANUAL', label: 'Masukan manual' },
                            ] as const
                          ).map((opt) => {
                            const active = item.preset === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                aria-pressed={active}
                                onClick={() => updateLeak(idx, { preset: opt.id })}
                                className={`min-h-[40px] px-2 rounded-xl border text-xs sm:text-sm font-semibold transition-all active:scale-[0.97] ${
                                  active
                                    ? 'bg-[#BE123C] border-[#BE123C] text-white shadow-xs'
                                    : 'bg-surface border-line-strong text-ink hover:bg-hover'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>

                        {item.preset === 'MANUAL' && (
                          <input
                            type="text"
                            maxLength={80}
                            value={item.customType}
                            onChange={(e) =>
                              updateLeak(idx, { customType: e.target.value })
                            }
                            placeholder="Ketik jenis bocor..."
                            className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-[#F0C2C8] dark:border-[#5C2A32] rounded-xl bg-input text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-[#BE123C]/30"
                          />
                        )}
                        {errors[`leak_${idx}_type`] && (
                          <p className="text-xs text-[#B42334] dark:text-[#F2A6B0]">
                            {errors[`leak_${idx}_type`]}
                          </p>
                        )}

                        {/* Line / Nozzle */}
                        <input
                          type="text"
                          maxLength={120}
                          value={item.lineNozzle}
                          onChange={(e) =>
                            updateLeak(idx, { lineNozzle: e.target.value })
                          }
                          placeholder="Line / Nozzle (misal: L1, L3N6)"
                          className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono border border-[#F0C2C8] dark:border-[#5C2A32] rounded-xl bg-input text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-[#BE123C]/30"
                        />
                        {errors[`leak_${idx}_line`] && (
                          <p className="text-xs text-[#B42334] dark:text-[#F2A6B0]">
                            {errors[`leak_${idx}_line`]}
                          </p>
                        )}

                        {/* Photo Capture / Gallery */}
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            ref={(el) => {
                              cameraInputsRef.current[item.id] = el;
                            }}
                            type="file"
                            accept="image/*"
                            capture="environment"
                            className="sr-only"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              void handlePhotoSelected(idx, file);
                            }}
                          />
                          <input
                            ref={(el) => {
                              galleryInputsRef.current[item.id] = el;
                            }}
                            type="file"
                            accept="image/*"
                            className="sr-only"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              void handlePhotoSelected(idx, file);
                            }}
                          />
                          <button
                            type="button"
                            disabled={compressingIdx === idx}
                            onClick={() => cameraInputsRef.current[item.id]?.click()}
                            className="min-h-[40px] px-3 rounded-xl border border-accent-border bg-surface hover:bg-hover text-xs font-semibold text-accent-text inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.97]"
                          >
                            <Camera className="w-4 h-4" />
                            <span>
                              {compressingIdx === idx ? 'Memproses...' : 'Foto Kamera'}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={compressingIdx === idx}
                            onClick={() => galleryInputsRef.current[item.id]?.click()}
                            className="min-h-[40px] px-3 rounded-xl border border-line-strong bg-surface hover:bg-hover text-xs font-semibold text-ink inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.97]"
                          >
                            <ImagePlus className="w-4 h-4" />
                            <span>Pilih Galeri</span>
                          </button>
                        </div>

                        {item.photoDataUrl && (
                          <div className="flex items-center gap-3 p-2 rounded-xl border border-line bg-surface">
                            <img
                              src={item.photoDataUrl}
                              alt={`Bukti bocor #${idx + 1}`}
                              className="w-14 h-14 rounded-lg object-cover border border-line shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-ink truncate">
                                Foto bukti terlampir
                              </p>
                              <p className="text-[11px] font-mono text-ink-muted">
                                ±{photoKb} KB (dikompresi)
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                updateLeak(idx, { photoDataUrl: undefined })
                              }
                              aria-label={`Hapus foto Bocor #${idx + 1}`}
                              className="w-8 h-8 rounded-lg hover:bg-[#FDF0F1] dark:hover:bg-[#3F1F25] text-[#9F2433] dark:text-[#F2A6B0] inline-flex items-center justify-center shrink-0"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        )}

                        {errors[`leak_${idx}_photo`] && (
                          <p className="text-xs text-[#B42334] dark:text-[#F2A6B0]">
                            {errors[`leak_${idx}_photo`]}
                          </p>
                        )}
                      </div>
                    );
                  })}

                  {leaks.length < PRESS_TEST_MAX_LEAK_ITEMS && (
                    <button
                      type="button"
                      onClick={() =>
                        setLeaks((prev) => [...prev, createEmptyLeakDraft()])
                      }
                      className="w-full min-h-[44px] rounded-xl border border-dashed border-[#E69AA5] dark:border-[#6B333C] bg-surface hover:bg-[#FDF5F6] dark:hover:bg-[#2B1519]/50 text-xs sm:text-sm font-semibold text-[#9F2433] dark:text-[#F2A6B0] inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.98]"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Tambah Jenis Bocor &amp; Line</span>
                    </button>
                  )}

                  <div className="flex items-center justify-between gap-2 text-[11px] text-ink-subtle px-0.5">
                    <span>Foto bukti kebocoran opsional per line</span>
                    <span className="font-mono">Maks. ±205 KB/foto</span>
                  </div>

                  {errors.leaks && (
                    <p className="text-xs text-[#B42334] dark:text-[#F2A6B0]">
                      {errors.leaks}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Catatan Tambahan (Opsional) */}
            <div>
              <label
                htmlFor="pt-notes"
                className="block text-sm font-semibold text-ink mb-2"
              >
                Catatan Tambahan (Opsional)
              </label>
              <textarea
                id="pt-notes"
                rows={2}
                maxLength={1000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Catatan singkat jika diperlukan..."
                className="w-full px-3.5 py-2.5 text-sm border border-line-strong rounded-xl bg-input text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent resize-none"
              />
            </div>
          </div>

          {submitError && (
            <div className="px-4 pb-3">
              <div
                role="alert"
                className="rounded-xl border border-[#F0C2C8] dark:border-[#4D232A] px-3.5 py-2.5 bg-[#FDF0F1] dark:bg-[#2B1519] text-[#9F2433] dark:text-[#F2A6B0] text-xs sm:text-sm"
              >
                {submitError}
              </div>
            </div>
          )}

          {/* Footer Actions (identik dengan footer form Military & Stability) */}
          <div className="px-4 py-3 border-t border-line rounded-b-2xl bg-subtle flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="min-h-[42px] px-6 py-2 rounded-full border border-line-strong bg-surface dark:bg-elevated hover:bg-hover text-ink text-sm font-semibold shadow-xs dark:shadow-black/30 hover:shadow-sm active:scale-[0.98] inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-all"
            >
              <span>Batal</span>
            </button>
            <button
              type="submit"
              disabled={saving || compressingIdx !== null}
              data-testid="pt-submit-btn"
              className="min-h-[42px] px-7 py-2 rounded-full bg-accent hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold shadow-md shadow-accent/25 dark:shadow-black/45 hover:shadow-lg active:scale-[0.98] inline-flex items-center justify-center gap-2 transition-all"
            >
              <Save className="w-4 h-4" />
              <span>
                {saving
                  ? 'Menyimpan...'
                  : editingRecord
                    ? 'Perbarui Press Test'
                    : 'Simpan Press Test'}
              </span>
            </button>
          </div>
        </section>
      </form>
    </div>
  );
}
