import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronRight,
  FolderOpen,
  LayoutGrid,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Tag,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { DeleteConfirmSheet } from '../ui/DeleteConfirmSheet';
import type {
  MachineItem,
  ProductVariant,
  UserProfile,
  UserRole,
} from '../../shared/types/handover';
import {
  createOrUpdateMachineFirebase,
  createOrUpdateProductVariantFirebase,
  deleteMachineFirebase,
  deleteProductVariantFirebase,
  getPendingUsersCountForAdmin,
  syncGoogleProfilePhotoFirebase,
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
import { PWAInstallButton } from '../ui/PWAInstallButton';
import { UserAvatar } from '../ui/UserAvatar';

interface SettingsViewProps {
  currentUser: UserProfile;
  variants?: readonly ProductVariant[];
  machines?: readonly MachineItem[];
  refreshNonce?: number;
  onLogout: () => void;
  onOpenAdmin?: () => void;
  onSwitchToSelector?: () => void;
  onUserUpdated?: (user: UserProfile) => void;
  onVariantsChanged?: () => void;
  onMachinesChanged?: () => void;
}

function formatRoleLabel(role: UserRole): string {
  if (role === 'admin') return 'Admin';
  if (role === 'supervisor') return 'Supervisor';
  if (role === 'operator') return 'Operator';
  if (role === 'tamu') return 'Tamu (Lihat Saja)';
  return 'Pengawas';
}

export function SettingsView({
  currentUser,
  variants = [],
  machines = DEFAULT_MACHINES,
  refreshNonce = 0,
  onLogout,
  onOpenAdmin,
  onSwitchToSelector,
  onUserUpdated,
  onVariantsChanged,
  onMachinesChanged,
}: SettingsViewProps) {
  const hasFullAccess =
    currentUser.canEditAll || currentUser.role === 'admin' || currentUser.role === 'supervisor';
  const isAdmin = currentUser.role === 'admin';
  const canManageVariants = canManageProductVariants(currentUser);
  const canManageMachineCatalog = canManageMachines(currentUser);

  const [pendingCount, setPendingCount] = useState(0);
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const [syncingPhoto, setSyncingPhoto] = useState(false);
  const [photoMsg, setPhotoMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Admin & Supervisor MID & Deskripsi catalog management (Master Data /varian/{mid}/deskripsi)
  const [midInput, setMidInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [savingVariant, setSavingVariant] = useState(false);
  const [pendingDeleteVariant, setPendingDeleteVariant] = useState<ProductVariant | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [variantMsg, setVariantMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [variantSearch, setVariantSearch] = useState('');
  const [variantModalOpen, setVariantModalOpen] = useState(false);
  const variantSearchRef = useRef<HTMLInputElement | null>(null);

  // Admin & Supervisor Mesin catalog management (Master Data /machines/{id})
  const [machineNameInput, setMachineNameInput] = useState('');
  const [savingMachine, setSavingMachine] = useState(false);
  const [pendingDeleteMachine, setPendingDeleteMachine] = useState<MachineItem | null>(null);
  const [deletingMachineId, setDeletingMachineId] = useState<string | null>(null);
  const [machineMsg, setMachineMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [machineSearch, setMachineSearch] = useState('');
  const [machineModalOpen, setMachineModalOpen] = useState(false);
  const machineSearchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    void getPendingUsersCountForAdmin(refreshNonce > 0).then((count) => {
      if (active) setPendingCount(count);
    });
    return () => {
      active = false;
    };
  }, [isAdmin, refreshNonce]);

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

  async function handleSyncGooglePhoto() {
    setPhotoMsg(null);
    setSyncingPhoto(true);
    try {
      const res = await syncGoogleProfilePhotoFirebase();
      if (res.error || !res.user) {
        setPhotoMsg({
          ok: false,
          text: res.error || 'Gagal menyinkronkan foto profil Google.',
        });
        return;
      }
      onUserUpdated?.(res.user);
      setPhotoMsg({
        ok: true,
        text: 'Foto profil Google berhasil disinkronkan.',
      });
    } finally {
      setSyncingPhoto(false);
    }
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
          ? `MID ${res.variant.mid} (${res.variant.description}) berhasil diperbarui di Master Data.`
          : `MID ${res.variant.mid} (${res.variant.description}) berhasil ditambahkan ke Master Data.`,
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
          text: res.error || 'Gagal menghapus varian dari Master Data.',
        });
        return;
      }
      setVariantMsg({
        ok: true,
        text: `MID ${item.mid} (${item.description}) dihapus dari Master Data.`,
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
          text: res.error || 'Gagal menyimpan data mesin ke Master Data.',
        });
        return;
      }
      setMachineMsg({
        ok: true,
        text: res.updatedExisting
          ? `Mesin ${res.machine.name} berhasil diperbarui di Master Data.`
          : `Mesin ${res.machine.name} berhasil ditambahkan ke Master Data.`,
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
          text: res.error || 'Gagal menghapus mesin dari Master Data.',
        });
        return;
      }
      setMachineMsg({
        ok: true,
        text: `Mesin ${item.name} dihapus dari Master Data.`,
      });
      onMachinesChanged?.();
    } finally {
      setDeletingMachineId(null);
      setPendingDeleteMachine(null);
    }
  }

  return (
    <div className="w-full px-3 sm:px-5 lg:px-6 py-3 sm:py-4 space-y-4">
      {/* Menu Profil Sederhana (Foto Google, Nama, Email) */}
      <section className="rounded-2xl border border-line bg-surface shadow-xs dark:shadow-black/25 overflow-hidden px-4 py-4 space-y-3">
        <div className="flex items-center gap-4">
          <div className="rounded-full shadow-sm dark:shadow-black/35 shrink-0">
            <UserAvatar
              photoURL={currentUser.photoURL}
              fullName={currentUser.fullName}
              email={currentUser.email}
              size="lg"
            />
          </div>

          <div className="min-w-0 flex-1">
            <h2 className="text-sm sm:text-base font-bold text-ink truncate">
              {currentUser.fullName}
            </h2>
            <p className="text-xs font-mono text-ink-muted break-all mt-0.5">
              {currentUser.email}
            </p>
            {!currentUser.photoURL && (
              <button
                type="button"
                disabled={syncingPhoto}
                onClick={handleSyncGooglePhoto}
                className="mt-2 min-h-[34px] px-3 py-1 rounded-full border border-accent-border bg-accent-soft hover:bg-elevated disabled:opacity-50 text-xs font-semibold text-accent-text shadow-xs dark:shadow-black/25 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${syncingPhoto ? 'animate-spin' : ''}`}
                />
                <span>{syncingPhoto ? 'Menyinkronkan...' : 'Sinkronkan Foto Google'}</span>
              </button>
            )}
          </div>
        </div>

        {photoMsg && (
          <div
            role="status"
            className={`animate-toast-enter p-3 rounded-xl border text-xs sm:text-sm ${
              photoMsg.ok
                ? 'bg-[#E9F6F0] border-[#B6DFCD] text-[#115E46] dark:bg-[#122921] dark:border-[#224A3B] dark:text-[#8CD9BC]'
                : 'bg-[#FDF0F1] border-[#F0C2C8] text-[#9F2433] dark:bg-[#2B1519] dark:border-[#4D232A] dark:text-[#F2A6B0]'
            }`}
          >
            {photoMsg.text}
          </div>
        )}
      </section>

      {/* Kartu Instalasi PWA (otomatis tersembunyi jika sudah berjalan di mode aplikasi/standalone) */}
      <PWAInstallButton variant="card" />

      {/* Detail Profil */}
      <section className="rounded-2xl border border-line bg-surface shadow-xs dark:shadow-black/25 overflow-hidden">
        <div className="px-4 py-2.5 sm:py-3 border-b border-line flex items-center justify-between gap-4 bg-subtle">
          <h3 className="text-sm font-bold text-ink">
            Detail Profil
          </h3>
          <span className="text-xs font-semibold text-accent-text">
            {formatRoleLabel(currentUser.role)}
          </span>
        </div>

        <dl className="divide-y divide-line text-sm">
          <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
            <dt className="text-xs font-medium text-ink-muted">
              Nama Lengkap
            </dt>
            <dd className="font-semibold text-ink">
              {currentUser.fullName}
            </dd>
          </div>
          <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
            <dt className="text-xs font-medium text-ink-muted">Email</dt>
            <dd className="font-mono text-xs sm:text-sm text-ink break-all">
              {currentUser.email}
            </dd>
          </div>
          <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
            <dt className="text-xs font-medium text-ink-muted">Peran Akun</dt>
            <dd className="font-semibold text-ink">
              {formatRoleLabel(currentUser.role)}
            </dd>
          </div>
          {isAdmin && (
            <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
              <dt className="text-xs font-medium text-ink-muted">Hak Akses</dt>
              <dd className="font-semibold text-ink">
                {hasFullAccess ? 'Akses Penuh' : 'Akses Terbatas'}
              </dd>
            </div>
          )}
        </dl>
      </section>

      {/* Fitur Tambah MID & Deskripsi Varian (Admin & Supervisor) */}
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
              <span className="font-mono text-xs text-ink-muted tabular-nums">
                {variants.length} di Master Data
              </span>
              <button
                type="button"
                onClick={() => {
                  setVariantModalOpen(true);
                }}
                data-testid="open-variant-catalog-btn"
                aria-label="Cari MID atau deskripsi katalog"
                title="Cari MID atau deskripsi katalog"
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

      {/* Fitur Tambah Mesin (Admin & Supervisor) */}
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
              <span className="font-mono text-xs text-ink-muted tabular-nums">
                {machines.length} di Master Data
              </span>
              <button
                type="button"
                onClick={() => {
                  setMachineModalOpen(true);
                }}
                data-testid="open-machine-catalog-btn"
                aria-label="Cari mesin"
                title="Cari mesin"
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

      {/* Modal Katalog MID & Deskripsi Varian */}
      {canManageVariants && variantModalOpen && createPortal(
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            setVariantModalOpen(false);
          }}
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
                <span className="font-mono text-xs text-ink-muted tabular-nums shrink-0">
                  ({variants.length})
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setVariantModalOpen(false);
                }}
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
              {filteredCatalog.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-ink-muted">
                  {variants.length === 0
                    ? 'Belum ada data MID & Deskripsi di Master Data.'
                    : 'Tidak ada data MID atau deskripsi yang cocok.'}
                </p>
              ) : (
                filteredCatalog.map((item) => {
                  return (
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
                        title={`Hapus varian ${item.mid} dari Master Data`}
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
        open={Boolean(canManageVariants && variantModalOpen && pendingDeleteVariant)}
        title="Hapus Varian MID?"
        description={
          pendingDeleteVariant ? (
            <>
              Yakin ingin menghapus MID{' '}
              <span className="font-mono font-semibold text-ink">
                {pendingDeleteVariant.mid}
              </span>{' '}
              ({pendingDeleteVariant.description}) dari Master Data?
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

      {/* Modal Katalog Mesin */}
      {canManageMachineCatalog && machineModalOpen && createPortal(
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            setMachineModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Katalog Mesin"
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
                <span className="font-mono text-xs text-ink-muted tabular-nums shrink-0">
                  ({machines.length})
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMachineModalOpen(false);
                }}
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
              {filteredMachines.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-ink-muted">
                  Tidak ada mesin yang cocok dengan pencarian.
                </p>
              ) : (
                filteredMachines.map((item) => {
                  const isCustom = item.source === 'firebase';

                  return (
                    <div
                      key={`${item.id}-${item.name}`}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2.5 hover:bg-hover transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-xs sm:text-sm font-semibold text-ink truncate">
                          {item.name}
                        </span>
                        <span className="text-[11px] font-medium text-ink-subtle shrink-0">
                          {isCustom ? 'Master Data' : 'Bawaan'}
                        </span>
                      </div>

                      <button
                        type="button"
                        disabled={Boolean(deletingMachineId)}
                        onClick={() => {
                          setMachineMsg(null);
                          setPendingDeleteMachine(item);
                        }}
                        aria-label={`Hapus mesin ${item.name}`}
                        title={`Hapus mesin ${item.name} dari Master Data`}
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
              </span>{' '}
              dari Master Data?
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

      {/* Tombol Ganti Aplikasi (Admin, Supervisor, Pengawas) */}
      {onSwitchToSelector && (
        <button
          type="button"
          onClick={onSwitchToSelector}
          data-testid="ms-switch-app-btn"
          className="w-full rounded-2xl border border-line bg-surface hover:bg-hover shadow-xs dark:shadow-black/25 hover:border-line-strong px-4 py-3.5 flex items-center justify-between gap-3 text-left transition-all active:scale-[0.99]"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-accent-soft border border-accent-border shadow-xs dark:shadow-black/25 text-accent-text flex items-center justify-center shrink-0">
              <LayoutGrid className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-ink">
                Ganti Aplikasi
              </p>
              <p className="text-xs text-ink-muted mt-0.5 truncate">
                Kembali ke pilihan Military &amp; Stability / Press-Test
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-ink-subtle shrink-0" />
        </button>
      )}

      {/* Tombol Menu Admin (Hanya Admin) */}
      {isAdmin && onOpenAdmin && (
        <button
          type="button"
          onClick={onOpenAdmin}
          className="w-full rounded-2xl border border-line bg-surface hover:bg-hover shadow-xs dark:shadow-black/25 hover:border-line-strong px-4 py-3.5 flex items-center justify-between gap-3 text-left transition-all active:scale-[0.99]"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-accent-soft border border-accent-border shadow-xs dark:shadow-black/25 text-accent-text flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-ink">
                Menu Admin
              </p>
              <p className="text-xs text-ink-muted mt-0.5 truncate">
                Persetujuan akun &amp; peran pengguna
                {pendingCount > 0 && (
                  <span className="font-semibold text-[#8A5311] dark:text-[#F0C67F] tabular-nums">
                    {' '}
                    · {pendingCount} menunggu
                  </span>
                )}
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-ink-subtle shrink-0" />
        </button>
      )}

      {/* Tombol Keluar dengan Konfirmasi Inline */}
      <div className="rounded-2xl border border-line bg-surface shadow-xs dark:shadow-black/25 overflow-hidden px-4 py-3.5">
        {!confirmingLogout ? (
          <button
            type="button"
            onClick={() => setConfirmingLogout(true)}
            className="w-full min-h-[44px] px-5 py-2.5 rounded-full border border-[#F0C2C8] dark:border-[#4D232A] bg-[#FDF0F1] dark:bg-[#2B1519] hover:bg-[#FAE2E5] dark:hover:bg-[#3A1B21] text-[#9F2433] dark:text-[#F2A6B0] text-sm font-semibold shadow-xs dark:shadow-black/30 hover:shadow-sm active:scale-[0.98] inline-flex items-center justify-center gap-2 transition-all"
          >
            <LogOut className="w-4 h-4" />
            <span>Keluar dari Akun</span>
          </button>
        ) : (
          <div className="rounded-xl border border-[#F0C2C8] dark:border-[#4D232A] bg-[#FDF0F1] dark:bg-[#2B1519] shadow-sm dark:shadow-black/40 p-4 space-y-3">
            <p className="text-xs sm:text-sm font-semibold text-[#9F2433] dark:text-[#F2A6B0] text-center">
              Yakin ingin keluar dari akun {currentUser.fullName}?
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmingLogout(false)}
                className="min-h-[42px] px-4 py-2 rounded-full border border-line-strong bg-surface hover:bg-hover text-xs sm:text-sm font-semibold text-ink shadow-xs dark:shadow-black/25 transition-all"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="min-h-[42px] px-4 py-2 rounded-full bg-[#B42334] hover:bg-[#961B29] text-white text-xs sm:text-sm font-semibold shadow-sm shadow-[#B42334]/25 dark:shadow-black/40 inline-flex items-center justify-center gap-1.5 transition-all"
              >
                <LogOut className="w-4 h-4" />
                <span>Ya, Keluar</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
