import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { FolderOpen, Loader2, Plus, Search, Tag, Trash2, Wrench, X } from 'lucide-react';
import type {
  MachineItem,
  ProductVariant,
  UserProfile,
} from '../../shared/types/handover';
import {
  createOrUpdateMachineFirebase,
  createOrUpdateProductVariantFirebase,
  deleteMachineFirebase,
  deleteProductVariantFirebase,
} from '../../backend/services';
import {
  canManageProductVariants,
  searchProductVariants,
} from '../../domain/handover/variantCatalog';
import {
  canManageMachines,
  DEFAULT_MACHINES,
  searchMachines,
} from '../../domain/handover/machineCatalog';
import { DeleteConfirmSheet } from './DeleteConfirmSheet';
import { getMachineTypeMeta, MachineTypeBadgeIcon } from './MachineTypeIcon';

interface CatalogManagementSectionProps {
  currentUser: UserProfile;
  variants?: readonly ProductVariant[];
  machines?: readonly MachineItem[];
  variantsLoaded?: boolean;
  machinesLoaded?: boolean;
  onRequestLoadVariants?: () => Promise<void> | void;
  onRequestLoadMachines?: () => Promise<void> | void;
  onVariantsChanged?: () => void;
  onMachinesChanged?: () => void;
}

export function CatalogManagementSection({
  currentUser,
  variants = [],
  machines = DEFAULT_MACHINES,
  variantsLoaded = true,
  machinesLoaded = true,
  onRequestLoadVariants,
  onRequestLoadMachines,
  onVariantsChanged,
  onMachinesChanged,
}: CatalogManagementSectionProps) {
  const canManageVariants = canManageProductVariants(currentUser);
  const canManageMachineCatalog = canManageMachines(currentUser);

  const [midInput, setMidInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [savingVariant, setSavingVariant] = useState(false);
  const [pendingDeleteVariant, setPendingDeleteVariant] = useState<ProductVariant | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [variantMsg, setVariantMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [variantSearch, setVariantSearch] = useState('');
  const [variantModalOpen, setVariantModalOpen] = useState(false);
  const [loadingVariants, setLoadingVariants] = useState(false);
  const variantSearchRef = useRef<HTMLInputElement | null>(null);

  const [machineNameInput, setMachineNameInput] = useState('');
  const [savingMachine, setSavingMachine] = useState(false);
  const [pendingDeleteMachine, setPendingDeleteMachine] = useState<MachineItem | null>(null);
  const [deletingMachineId, setDeletingMachineId] = useState<string | null>(null);
  const [machineMsg, setMachineMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [machineSearch, setMachineSearch] = useState('');
  const [machineModalOpen, setMachineModalOpen] = useState(false);
  const [loadingMachines, setLoadingMachines] = useState(false);
  const machineSearchRef = useRef<HTMLInputElement | null>(null);

  async function handleOpenVariantModal() {
    setVariantModalOpen(true);
    if (!variantsLoaded && onRequestLoadVariants && !loadingVariants) {
      setLoadingVariants(true);
      try {
        await onRequestLoadVariants();
      } finally {
        setLoadingVariants(false);
      }
    }
  }

  async function handleOpenMachineModal() {
    setMachineModalOpen(true);
    if (!machinesLoaded && onRequestLoadMachines && !loadingMachines) {
      setLoadingMachines(true);
      try {
        await onRequestLoadMachines();
      } finally {
        setLoadingMachines(false);
      }
    }
  }

  useEffect(() => {
    if (!variantModalOpen && !machineModalOpen) return;
    const focusTimer = window.setTimeout(() => {
      if (variantModalOpen) {
        variantSearchRef.current?.focus();
      } else if (machineModalOpen) {
        machineSearchRef.current?.focus();
      }
    }, 20);
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setVariantModalOpen(false);
        setMachineModalOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [variantModalOpen, machineModalOpen]);

  const filteredCatalog = useMemo(
    () => searchProductVariants(variants, variantSearch, 40),
    [variants, variantSearch]
  );

  const filteredMachines = useMemo(
    () => searchMachines(machines, machineSearch, 200),
    [machines, machineSearch]
  );

  if (!canManageVariants && !canManageMachineCatalog) {
    return null;
  }

  async function handleAddVariant(e: FormEvent) {
    e.preventDefault();
    if (savingVariant) return;
    setVariantMsg(null);
    setSavingVariant(true);
    try {
      const res = await createOrUpdateProductVariantFirebase(
        { mid: midInput, description: descInput },
        currentUser
      );
      if (res.error || !res.variant) {
        setVariantMsg({
          ok: false,
          text: res.error || 'Gagal menyimpan data varian ke Master Data.',
        });
        return;
      }
      setVariantMsg({
        ok: true,
        text: res.updatedExisting
          ? `MID ${res.variant.mid} (${res.variant.description}) berhasil diperbarui di katalog.`
          : `MID ${res.variant.mid} (${res.variant.description}) berhasil ditambahkan ke katalog.`,
      });
      setMidInput('');
      setDescInput('');
      onVariantsChanged?.();
    } finally {
      setSavingVariant(false);
    }
  }

  async function handleDeleteVariant(item: ProductVariant) {
    if (deletingId) return;
    setVariantMsg(null);
    setDeletingId(item.id);
    try {
      const res = await deleteProductVariantFirebase(item.id, currentUser);
      if (!res.ok) {
        setVariantMsg({
          ok: false,
          text: res.error || 'Gagal menghapus varian dari katalog.',
        });
        return;
      }
      setVariantMsg({
        ok: true,
        text: `MID ${item.mid} (${item.description}) dihapus dari katalog.`,
      });
      onVariantsChanged?.();
    } finally {
      setDeletingId(null);
      setPendingDeleteVariant(null);
    }
  }

  async function handleAddMachine(e: FormEvent) {
    e.preventDefault();
    if (savingMachine) return;
    setMachineMsg(null);
    setSavingMachine(true);
    try {
      const res = await createOrUpdateMachineFirebase(
        { name: machineNameInput },
        currentUser
      );
      if (res.error || !res.machine) {
        setMachineMsg({
          ok: false,
          text: res.error || 'Gagal menyimpan data mesin.',
        });
        return;
      }
      setMachineMsg({
        ok: true,
        text: res.updatedExisting
          ? `Mesin ${res.machine.name} berhasil diperbarui.`
          : `Mesin ${res.machine.name} berhasil ditambahkan.`,
      });
      setMachineNameInput('');
      onMachinesChanged?.();
    } finally {
      setSavingMachine(false);
    }
  }

  async function handleDeleteMachine(item: MachineItem) {
    if (deletingMachineId) return;
    setMachineMsg(null);
    setDeletingMachineId(item.id);
    try {
      const res = await deleteMachineFirebase(item.id, currentUser, item.name);
      if (!res.ok) {
        setMachineMsg({
          ok: false,
          text: res.error || 'Gagal menghapus mesin.',
        });
        return;
      }
      setMachineMsg({
        ok: true,
        text: `Mesin ${item.name} berhasil dihapus.`,
      });
      onMachinesChanged?.();
    } finally {
      setDeletingMachineId(null);
      setPendingDeleteMachine(null);
    }
  }

  return (
    <>
      {canManageVariants && (
        <section
          aria-label="Kelola MID dan Deskripsi Varian"
          className="rounded-2xl border border-line bg-surface shadow-xs dark:shadow-black/25 overflow-hidden"
        >
          <div className="px-4 py-2.5 sm:py-3 border-b border-line bg-subtle flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Tag className="w-4 h-4 text-accent-text shrink-0" />
              <h3 className="text-sm font-bold text-ink truncate">
                Tambah MID &amp; Deskripsi Varian
              </h3>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {variantsLoaded && (
                <span className="font-mono text-xs text-ink-muted tabular-nums">
                  {variants.length} di katalog
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  void handleOpenVariantModal();
                }}
                data-testid="open-variant-catalog-btn"
                aria-label="Muat dan cari MID atau deskripsi katalog"
                title="Buka katalog MID & Deskripsi"
                className="w-8 h-8 rounded-lg border border-line-strong bg-surface hover:bg-hover text-ink-muted hover:text-accent-text shadow-xs active:scale-[0.95] inline-flex items-center justify-center transition-colors shrink-0"
              >
                <FolderOpen className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="p-4 space-y-4">
            <form onSubmit={handleAddVariant} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-4">
                <label
                  htmlFor="admin-variant-mid"
                  className="block text-xs font-semibold text-ink-muted mb-1.5"
                >
                  MID (Angka) <span className="text-[#B42334] dark:text-[#F2A6B0]">*</span>
                </label>
                <input
                  id="admin-variant-mid"
                  type="tel"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  enterKeyHint="next"
                  maxLength={32}
                  value={midInput}
                  onChange={(e) => setMidInput(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="Contoh: 17009612"
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm font-mono border border-line-strong bg-input text-ink placeholder:text-ink-subtle rounded-xl shadow-xs dark:shadow-black/25 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
                />
              </div>

              <div className="sm:col-span-5">
                <label
                  htmlFor="admin-variant-desc"
                  className="block text-xs font-semibold text-ink-muted mb-1.5"
                >
                  Deskripsi Varian <span className="text-[#B42334] dark:text-[#F2A6B0]">*</span>
                </label>
                <input
                  id="admin-variant-desc"
                  type="text"
                  maxLength={200}
                  value={descInput}
                  onChange={(e) => setDescInput(e.target.value)}
                  placeholder="Contoh: Soklin Liq Sct 40Ml Ultra Clean"
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm border border-line-strong bg-input text-ink placeholder:text-ink-subtle rounded-xl shadow-xs dark:shadow-black/25 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
                />
              </div>

              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={savingVariant}
                  data-testid="admin-add-variant-btn"
                  className="w-full min-h-[42px] px-4 py-2 rounded-full bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-sm font-semibold shadow-sm shadow-accent/25 dark:shadow-black/40 active:scale-[0.98] inline-flex items-center justify-center gap-1.5 transition-all whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>{savingVariant ? 'Menyimpan...' : 'Tambah Varian'}</span>
                </button>
              </div>
            </form>

            {variantMsg && (
              <div
                role="status"
                className={`animate-toast-enter p-3 rounded-xl border text-xs sm:text-sm ${
                  variantMsg.ok
                    ? 'bg-[#E9F6F0] border-[#B6DFCD] text-[#115E46] dark:bg-[#122921] dark:border-[#224A3B] dark:text-[#8CD9BC]'
                    : 'bg-[#FDF0F1] border-[#F0C2C8] text-[#9F2433] dark:bg-[#2B1519] dark:border-[#4D232A] dark:text-[#F2A6B0]'
                }`}
              >
                {variantMsg.text}
              </div>
            )}
          </div>
        </section>
      )}

      {canManageMachineCatalog && (
        <section
          aria-label="Kelola Daftar Mesin"
          className="rounded-2xl border border-line bg-surface shadow-xs dark:shadow-black/25 overflow-hidden"
        >
          <div className="px-4 py-2.5 sm:py-3 border-b border-line bg-subtle flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Wrench className="w-4 h-4 text-accent-text shrink-0" />
              <h3 className="text-sm font-bold text-ink truncate">
                Tambah Mesin
              </h3>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {machinesLoaded && (
                <span className="font-mono text-xs text-ink-muted tabular-nums">
                  {machines.length} mesin
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  void handleOpenMachineModal();
                }}
                data-testid="open-machine-catalog-btn"
                aria-label="Muat dan cari mesin"
                title="Buka daftar mesin"
                className="w-8 h-8 rounded-lg border border-line-strong bg-surface hover:bg-hover text-ink-muted hover:text-accent-text shadow-xs active:scale-[0.95] inline-flex items-center justify-center transition-colors shrink-0"
              >
                <FolderOpen className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="p-4 space-y-4">
            <form onSubmit={handleAddMachine} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-9">
                <label
                  htmlFor="admin-machine-name"
                  className="block text-xs font-semibold text-ink-muted mb-1.5"
                >
                  Nama Mesin <span className="text-[#B42334] dark:text-[#F2A6B0]">*</span>
                </label>
                <input
                  id="admin-machine-name"
                  type="text"
                  autoComplete="off"
                  maxLength={64}
                  value={machineNameInput}
                  onChange={(e) => setMachineNameInput(e.target.value)}
                  placeholder="Contoh: AST 75-16L"
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm font-mono border border-line-strong bg-input text-ink placeholder:text-ink-subtle rounded-xl shadow-xs dark:shadow-black/25 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
                />
              </div>

              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={savingMachine}
                  data-testid="admin-add-machine-btn"
                  className="w-full min-h-[42px] px-4 py-2 rounded-full bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-sm font-semibold shadow-sm shadow-accent/25 dark:shadow-black/40 active:scale-[0.98] inline-flex items-center justify-center gap-1.5 transition-all whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>{savingMachine ? 'Menyimpan...' : 'Tambah Mesin'}</span>
                </button>
              </div>
            </form>

            {machineMsg && (
              <div
                role="status"
                className={`animate-toast-enter p-3 rounded-xl border text-xs sm:text-sm ${
                  machineMsg.ok
                    ? 'bg-[#E9F6F0] border-[#B6DFCD] text-[#115E46] dark:bg-[#122921] dark:border-[#224A3B] dark:text-[#8CD9BC]'
                    : 'bg-[#FDF0F1] border-[#F0C2C8] text-[#9F2433] dark:bg-[#2B1519] dark:border-[#4D232A] dark:text-[#F2A6B0]'
                }`}
              >
                {machineMsg.text}
              </div>
            )}
          </div>
        </section>
      )}

      {canManageVariants && variantModalOpen && createPortal(
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setVariantModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Katalog MID dan Deskripsi Varian"
            data-testid="variant-catalog-modal"
            className="w-full sm:max-w-xl max-h-[85vh] bg-surface border border-line rounded-t-2xl sm:rounded-2xl shadow-xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-line bg-subtle flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <FolderOpen className="w-4 h-4 text-accent-text shrink-0" />
                <h4 className="text-sm font-bold text-ink truncate">
                  Katalog MID &amp; Deskripsi
                </h4>
                {variantsLoaded && (
                  <span className="font-mono text-xs text-ink-muted tabular-nums shrink-0">
                    ({variants.length})
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setVariantModalOpen(false)}
                aria-label="Tutup katalog MID"
                className="w-8 h-8 rounded-lg hover:bg-hover text-ink-muted hover:text-ink inline-flex items-center justify-center transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-line bg-surface shrink-0 space-y-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={variantSearchRef}
                  id="admin-variant-search"
                  type="text"
                  value={variantSearch}
                  onChange={(e) => setVariantSearch(e.target.value)}
                  placeholder="Cari MID atau deskripsi di katalog..."
                  className="w-full min-h-[40px] pl-8 pr-8 py-1.5 text-xs sm:text-sm border border-line-strong rounded-xl bg-subtle text-ink placeholder:text-ink-subtle focus:outline-none focus:bg-input focus:ring-2 focus:ring-accent/25 focus:border-accent"
                />
                {variantSearch && (
                  <button
                    type="button"
                    onClick={() => setVariantSearch('')}
                    aria-label="Hapus pencarian varian"
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full text-ink-subtle hover:text-ink hover:bg-hover inline-flex items-center justify-center"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
              {variantMsg && (
                <div
                  role="status"
                  className={`p-2.5 rounded-xl border text-xs ${
                    variantMsg.ok
                      ? 'bg-[#E9F6F0] border-[#B6DFCD] text-[#115E46] dark:bg-[#122921] dark:border-[#224A3B] dark:text-[#8CD9BC]'
                      : 'bg-[#FDF0F1] border-[#F0C2C8] text-[#9F2433] dark:bg-[#2B1519] dark:border-[#4D232A] dark:text-[#F2A6B0]'
                  }`}
                >
                  {variantMsg.text}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain divide-y divide-line">
              {loadingVariants || !variantsLoaded ? (
                <div className="px-4 py-10 flex flex-col items-center justify-center gap-2 text-ink-muted">
                  <Loader2 className="w-5 h-5 animate-spin text-accent-text" />
                  <p className="text-xs font-medium">Memuat katalog varian...</p>
                </div>
              ) : filteredCatalog.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-ink-muted">
                  {variants.length === 0
                    ? 'Belum ada data MID & Deskripsi di katalog.'
                    : 'Tidak ada data MID atau deskripsi yang cocok.'}
                </p>
              ) : (
                filteredCatalog.map((item) => (
                  <div
                    key={`${item.id}-${item.mid}`}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-2.5 hover:bg-hover transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md border border-line-strong bg-subtle text-ink shrink-0 tabular-nums">
                        {item.mid}
                      </span>
                      <span className="text-xs sm:text-sm font-medium text-ink truncate">
                        {item.description}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={Boolean(deletingId)}
                      onClick={() => {
                        setVariantMsg(null);
                        setPendingDeleteVariant(item);
                      }}
                      aria-label={`Hapus varian ${item.mid}`}
                      title={`Hapus varian ${item.mid} dari katalog`}
                      className="w-8 h-8 rounded-lg border border-line bg-subtle hover:bg-[#FDF0F1] dark:hover:bg-[#2B1519] text-ink-subtle hover:text-[#9F2433] dark:hover:text-[#F2A6B0] disabled:opacity-50 inline-flex items-center justify-center shrink-0 transition-colors active:scale-95"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      <DeleteConfirmSheet
        open={Boolean(canManageVariants && variantModalOpen && pendingDeleteVariant)}
        title="Hapus Varian MID?"
        description={
          pendingDeleteVariant ? (
            <>
              Yakin ingin menghapus MID{' '}
              <span className="font-mono font-semibold text-ink">
                {pendingDeleteVariant.mid}
              </span>{' '}
              ({pendingDeleteVariant.description}) dari katalog?
            </>
          ) : null
        }
        confirmLabel="Ya, Hapus"
        isDeleting={Boolean(pendingDeleteVariant && deletingId === pendingDeleteVariant.id)}
        testId="variant-delete-confirm-sheet"
        onCancel={() => {
          if (!deletingId) setPendingDeleteVariant(null);
        }}
        onConfirm={async () => {
          if (!pendingDeleteVariant) return;
          await handleDeleteVariant(pendingDeleteVariant);
        }}
      />

      {canManageMachineCatalog && machineModalOpen && createPortal(
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setMachineModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Daftar Mesin"
            data-testid="machine-catalog-modal"
            className="w-full sm:max-w-lg max-h-[85vh] bg-surface border border-line rounded-t-2xl sm:rounded-2xl shadow-xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-line bg-subtle flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <FolderOpen className="w-4 h-4 text-accent-text shrink-0" />
                <h4 className="text-sm font-bold text-ink truncate">
                  Daftar Mesin
                </h4>
                {machinesLoaded && (
                  <span className="font-mono text-xs text-ink-muted tabular-nums shrink-0">
                    ({machines.length})
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setMachineModalOpen(false)}
                aria-label="Tutup daftar mesin"
                className="w-8 h-8 rounded-lg hover:bg-hover text-ink-muted hover:text-ink inline-flex items-center justify-center transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-line bg-surface shrink-0 space-y-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={machineSearchRef}
                  id="admin-machine-search"
                  type="text"
                  value={machineSearch}
                  onChange={(e) => setMachineSearch(e.target.value)}
                  placeholder="Cari mesin..."
                  className="w-full min-h-[40px] pl-8 pr-8 py-1.5 text-xs sm:text-sm border border-line-strong rounded-xl bg-subtle text-ink placeholder:text-ink-subtle focus:outline-none focus:bg-input focus:ring-2 focus:ring-accent/25 focus:border-accent"
                />
                {machineSearch && (
                  <button
                    type="button"
                    onClick={() => setMachineSearch('')}
                    aria-label="Hapus pencarian mesin"
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full text-ink-subtle hover:text-ink hover:bg-hover inline-flex items-center justify-center"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
              {machineMsg && (
                <div
                  role="status"
                  className={`p-2.5 rounded-xl border text-xs ${
                    machineMsg.ok
                      ? 'bg-[#E9F6F0] border-[#B6DFCD] text-[#115E46] dark:bg-[#122921] dark:border-[#224A3B] dark:text-[#8CD9BC]'
                      : 'bg-[#FDF0F1] border-[#F0C2C8] text-[#9F2433] dark:bg-[#2B1519] dark:border-[#4D232A] dark:text-[#F2A6B0]'
                  }`}
                >
                  {machineMsg.text}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain divide-y divide-line">
              {loadingMachines || !machinesLoaded ? (
                <div className="px-4 py-10 flex flex-col items-center justify-center gap-2 text-ink-muted">
                  <Loader2 className="w-5 h-5 animate-spin text-accent-text" />
                  <p className="text-xs font-medium">Memuat daftar mesin...</p>
                </div>
              ) : filteredMachines.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-ink-muted">
                  Tidak ada mesin yang cocok dengan pencarian.
                </p>
              ) : (
                filteredMachines.map((item) => {
                  const typeMeta = getMachineTypeMeta(item.name);
                  return (
                    <div
                      key={`${item.id}-${item.name}`}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2.5 hover:bg-hover transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <MachineTypeBadgeIcon machineName={item.name} size="md" />
                        <div className="min-w-0 leading-tight">
                          <span className="block font-mono text-xs sm:text-sm font-semibold text-ink truncate">
                            {item.name}
                          </span>
                          <span className="block text-[11px] font-medium text-ink-muted truncate">
                            {typeMeta.label}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={Boolean(deletingMachineId)}
                        onClick={() => {
                          setMachineMsg(null);
                          setPendingDeleteMachine(item);
                        }}
                        aria-label={`Hapus mesin ${item.name}`}
                        title={`Hapus mesin ${item.name}`}
                        className="w-8 h-8 rounded-lg border border-line bg-subtle hover:bg-[#FDF0F1] dark:hover:bg-[#2B1519] text-ink-subtle hover:text-[#9F2433] dark:hover:text-[#F2A6B0] disabled:opacity-50 inline-flex items-center justify-center shrink-0 transition-colors active:scale-95"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      <DeleteConfirmSheet
        open={Boolean(canManageMachineCatalog && machineModalOpen && pendingDeleteMachine)}
        title="Hapus Mesin?"
        description={
          pendingDeleteMachine ? (
            <>
              Yakin ingin menghapus mesin{' '}
              <span className="font-mono font-semibold text-ink">
                {pendingDeleteMachine.name}
              </span>
              ?
            </>
          ) : null
        }
        confirmLabel="Ya, Hapus"
        isDeleting={Boolean(
          pendingDeleteMachine && deletingMachineId === pendingDeleteMachine.id
        )}
        testId="machine-delete-confirm-sheet"
        onCancel={() => {
          if (!deletingMachineId) setPendingDeleteMachine(null);
        }}
        onConfirm={async () => {
          if (!pendingDeleteMachine) return;
          await handleDeleteMachine(pendingDeleteMachine);
        }}
      />
    </>
  );
}
