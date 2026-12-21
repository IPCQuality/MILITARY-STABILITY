import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
} from 'firebase/firestore';
import type {
  MachineInput,
  MachineItem,
  UserProfile,
} from '../../shared/types/handover';
import {
  buildMachineDocId,
  canManageMachines,
  clearDeletedMachineKey,
  DEFAULT_MACHINES,
  MACHINE_ID_PATTERN,
  readDeletedMachineKeys,
  recordDeletedMachineKey,
  validateMachineInput,
} from '../../domain/handover/machineCatalog';
import { db } from '../config/firebase';
import {
  formatCaughtError,
  handleFirestoreError,
  isFirestoreInternalAssertionError,
  isFirestoreOfflineError,
  OperationType,
  toIsoString,
  WORKSPACE_ID,
} from './firebaseShared';

const COLLECTION_NAME = 'machines';
const BUNDLE_COLLECTION_NAME = 'machine_catalog';
const MACHINE_CACHE_KEY = 'ms_machine_catalog_cache_v1';
const MACHINE_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 jam

function mapDocToMachine(id: string, data: DocumentData): MachineItem {
  return {
    id,
    name: String(data.name ?? id).trim(),
    source: 'firebase',
    createdBy: data.createdBy ? String(data.createdBy) : undefined,
    createdByName: data.createdByName ? String(data.createdByName) : undefined,
    createdAt: data.createdAt ? toIsoString(data.createdAt) : undefined,
    updatedAt: data.updatedAt ? toIsoString(data.updatedAt) : undefined,
  };
}

function mapCatalogBundleToMachines(data: DocumentData): MachineItem[] {
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const updatedAt = data.updatedAt ? toIsoString(data.updatedAt) : undefined;
  const out: MachineItem[] = [];
  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue;
    const rawId = String((entry as Record<string, unknown>).id ?? '').trim();
    const name = String((entry as Record<string, unknown>).name ?? '').trim();
    if (!name) continue;
    const id = rawId && MACHINE_ID_PATTERN.test(rawId) ? rawId : buildMachineDocId(name);
    out.push({
      id,
      name,
      source: 'firebase',
      updatedAt,
    });
  }
  return out;
}

async function syncMachineCatalogBundle(
  machines: readonly MachineItem[],
  actorUser: UserProfile
): Promise<void> {
  if (!canManageMachines(actorUser)) return;
  const fallbackActor = actorUser.role === 'supervisor' ? 'Supervisor' : 'Admin';
  const actorName =
    (actorUser.fullName || fallbackActor).trim().slice(0, 120) || fallbackActor;
  const deduped = new Map<string, { id: string; name: string }>();
  for (const m of machines) {
    const name = m.name.trim();
    if (!name) continue;
    const id = m.id && MACHINE_ID_PATTERN.test(m.id) ? m.id : buildMachineDocId(name);
    deduped.set(id, { id, name });
  }
  const items = Array.from(deduped.values())
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
    .slice(0, 500);

  await setDoc(doc(db, BUNDLE_COLLECTION_NAME, WORKSPACE_ID), {
    id: WORKSPACE_ID,
    workspaceId: WORKSPACE_ID,
    items,
    updatedBy: actorUser.id,
    updatedByName: actorName,
    updatedAt: serverTimestamp(),
  });
}

function sortMachinesNewestFirst(items: MachineItem[]): MachineItem[] {
  return [...items].sort((a, b) => {
    const aTime = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
    const bTime = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
    if (bTime !== aTime) return bTime - aTime;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  });
}

function readCachedMachines(): MachineItem[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(MACHINE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; items?: MachineItem[] };
    if (
      !parsed ||
      typeof parsed.savedAt !== 'number' ||
      !Array.isArray(parsed.items)
    ) {
      return null;
    }
    if (Date.now() - parsed.savedAt > MACHINE_CACHE_TTL_MS) {
      return null;
    }
    return parsed.items;
  } catch {
    return null;
  }
}

function writeCachedMachines(items: MachineItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      MACHINE_CACHE_KEY,
      JSON.stringify({ savedAt: Date.now(), items })
    );
  } catch {
    // Abaikan kuota storage
  }
}

export function invalidateMachinesCache(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(MACHINE_CACHE_KEY);
  } catch {
    // Abaikan
  }
}

async function loadLiveMachineBundle(): Promise<{
  machines: MachineItem[];
  exists: boolean;
}> {
  const bundleSnap = await getDoc(doc(db, BUNDLE_COLLECTION_NAME, WORKSPACE_ID));
  if (!bundleSnap.exists()) {
    return {
      machines: [...(DEFAULT_MACHINES as MachineItem[])],
      exists: false,
    };
  }
  return {
    machines: mapCatalogBundleToMachines(bundleSnap.data()),
    exists: true,
  };
}

/**
 * Mengambil katalog mesin dari Firestore secara hemat kuota:
 * 1. Cache localStorage (6 jam, 0 read)
 * 2. 1 dokumen bundel /machine_catalog/military-stability (1 read)
 * 3. Jika belum pernah di-seed, inisialisasi dengan DEFAULT_MACHINES
 */
export async function loadMachinesFirebase(
  forceRefresh = false,
  actorUser?: UserProfile | null
): Promise<{ machines: MachineItem[]; fromCache: boolean; error?: string }> {
  const deletedKeys = readDeletedMachineKeys();
  const filterDeleted = (list: MachineItem[]) =>
    list.filter(
      (m) =>
        !deletedKeys.has(m.id.toUpperCase()) &&
        !deletedKeys.has(m.name.trim().toUpperCase())
    );

  if (!forceRefresh) {
    const cached = readCachedMachines();
    if (cached) {
      return { machines: filterDeleted(cached), fromCache: true };
    }
  }

  try {
    const bundleSnap = await getDoc(doc(db, BUNDLE_COLLECTION_NAME, WORKSPACE_ID));
    if (bundleSnap.exists()) {
      const mappedBundle = filterDeleted(
        sortMachinesNewestFirst(mapCatalogBundleToMachines(bundleSnap.data()))
      );
      writeCachedMachines(mappedBundle);
      return { machines: mappedBundle, fromCache: false };
    }
  } catch (bundleErr) {
    if (isFirestoreOfflineError(bundleErr) || isFirestoreInternalAssertionError(bundleErr)) {
      const cached = readCachedMachines();
      return {
        machines: filterDeleted(cached ?? (DEFAULT_MACHINES as MachineItem[])),
        fromCache: true,
        error: 'Katalog mesin sedang offline; menampilkan data tersimpan.',
      };
    }
    const cached = readCachedMachines();
    try {
      handleFirestoreError(
        bundleErr,
        OperationType.GET,
        `${BUNDLE_COLLECTION_NAME}/${WORKSPACE_ID}`
      );
    } catch (thrown) {
      return {
        machines: filterDeleted(cached ?? (DEFAULT_MACHINES as MachineItem[])),
        fromCache: Boolean(cached),
        error: formatCaughtError(thrown, 'Gagal memuat katalog mesin dari Master Data.'),
      };
    }
  }

  // Jika bundel belum ada di Firestore, inisialisasi dari DEFAULT_MACHINES jika Admin/Supervisor
  const initialBase = filterDeleted(DEFAULT_MACHINES as MachineItem[]);
  if (actorUser && canManageMachines(actorUser)) {
    try {
      await syncMachineCatalogBundle(initialBase, actorUser);
    } catch {
      // Tetap kembalikan daftar default agar UI tetap bisa digunakan; error akan muncul saat mutasi
    }
  }
  writeCachedMachines(initialBase);
  return { machines: initialBase, fromCache: false };
}

export async function createOrUpdateMachineFirebase(
  input: MachineInput,
  actorUser: UserProfile
): Promise<{ machine?: MachineItem; updatedExisting?: boolean; error?: string }> {
  if (!canManageMachines(actorUser)) {
    return {
      error: 'Hanya Admin atau Supervisor yang dapat menambah atau mengubah data mesin.',
    };
  }

  const validation = validateMachineInput(input);
  if (!validation.valid) {
    const firstErr = Object.values(validation.errors)[0] || 'Nama mesin tidak valid.';
    return { error: firstErr };
  }

  const docId = validation.id;
  const docPath = `${COLLECTION_NAME}/${docId}`;
  const ref = doc(db, COLLECTION_NAME, docId);
  const fallbackActor = actorUser.role === 'supervisor' ? 'Supervisor' : 'Admin';
  const actorName =
    (actorUser.fullName || fallbackActor).trim().slice(0, 120) || fallbackActor;
  const nowIso = new Date().toISOString();

  let opType: OperationType = OperationType.GET;
  try {
    const [existingSnap, liveBundle] = await Promise.all([
      getDoc(ref),
      loadLiveMachineBundle().catch(() => ({
        machines: readCachedMachines() ?? (DEFAULT_MACHINES as MachineItem[]),
        exists: false,
      })),
    ]);

    if (existingSnap.exists()) {
      opType = OperationType.UPDATE;
      await updateDoc(ref, {
        name: validation.name,
        updatedBy: actorUser.id,
        updatedByName: actorName,
        updatedAt: serverTimestamp(),
      });
      const existingData = existingSnap.data();
      const savedMachine: MachineItem = {
        id: docId,
        name: validation.name,
        source: 'firebase',
        createdBy: String(existingData.createdBy ?? actorUser.id),
        createdByName: String(existingData.createdByName ?? actorName),
        createdAt: existingData.createdAt ? toIsoString(existingData.createdAt) : nowIso,
        updatedAt: nowIso,
      };
      const nextBundle = [
        savedMachine,
        ...liveBundle.machines.filter(
          (m) => m.id !== docId && m.name.toUpperCase() !== validation.name.toUpperCase()
        ),
      ];
      opType = OperationType.WRITE;
      await syncMachineCatalogBundle(nextBundle, actorUser);
      clearDeletedMachineKey(docId);
      clearDeletedMachineKey(validation.name);
      writeCachedMachines(sortMachinesNewestFirst(nextBundle));
      return {
        updatedExisting: true,
        machine: savedMachine,
      };
    }

    opType = OperationType.CREATE;
    await setDoc(ref, {
      id: docId,
      workspaceId: WORKSPACE_ID,
      name: validation.name,
      createdBy: actorUser.id,
      createdByName: actorName,
      updatedBy: actorUser.id,
      updatedByName: actorName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const createdMachine: MachineItem = {
      id: docId,
      name: validation.name,
      source: 'firebase',
      createdBy: actorUser.id,
      createdByName: actorName,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const nextBundle = [
      createdMachine,
      ...liveBundle.machines.filter(
        (m) => m.id !== docId && m.name.toUpperCase() !== validation.name.toUpperCase()
      ),
    ];
    opType = OperationType.WRITE;
    await syncMachineCatalogBundle(nextBundle, actorUser);
    clearDeletedMachineKey(docId);
    clearDeletedMachineKey(validation.name);
    writeCachedMachines(sortMachinesNewestFirst(nextBundle));
    return {
      updatedExisting: false,
      machine: createdMachine,
    };
  } catch (err) {
    try {
      handleFirestoreError(err, opType, docPath);
    } catch (thrown) {
      return {
        error: formatCaughtError(thrown, 'Gagal menyimpan data mesin ke Master Data.'),
      };
    }
  }
}

export async function deleteMachineFirebase(
  machineId: string,
  actorUser: UserProfile,
  machineName?: string
): Promise<{ ok: boolean; error?: string }> {
  if (!canManageMachines(actorUser)) {
    return {
      ok: false,
      error: 'Hanya Admin atau Supervisor yang dapat menghapus mesin dari Master Data.',
    };
  }

  const docPath = `${COLLECTION_NAME}/${machineId}`;
  let opType: OperationType = OperationType.GET;
  try {
    // 1. Baca bundel terbaru dari server agar tidak menimpa perubahan admin lain / menghidupkan ulang mesin terhapus
    const liveBundle = await loadLiveMachineBundle();

    // 2. Hapus dokumen /machines/{id} bila memang ada
    opType = OperationType.DELETE;
    const docRef = doc(db, COLLECTION_NAME, machineId);
    const existingDoc = await getDoc(docRef);
    if (existingDoc.exists()) {
      await deleteDoc(docRef);
    }

    // 3. Sinkronkan bundel /machine_catalog/military-stability ke server
    const nextBundle = liveBundle.machines.filter(
      (m) =>
        m.id.toUpperCase() !== machineId.toUpperCase() &&
        (!machineName || m.name.trim().toUpperCase() !== machineName.trim().toUpperCase())
    );
    opType = OperationType.WRITE;
    await syncMachineCatalogBundle(nextBundle, actorUser);

    // 4. Catat ke cache & deleted keys lokal hanya setelah server berhasil diperbarui
    recordDeletedMachineKey(machineId);
    if (machineName) {
      recordDeletedMachineKey(machineName);
    }
    writeCachedMachines(sortMachinesNewestFirst(nextBundle));
    return { ok: true };
  } catch (err) {
    try {
      handleFirestoreError(err, opType, docPath);
    } catch (thrown) {
      return {
        ok: false,
        error: formatCaughtError(thrown, 'Gagal menghapus mesin dari Master Data.'),
      };
    }
  }
}
