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
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import type {
  ProductVariant,
  ProductVariantInput,
  UserProfile,
} from '../../shared/types/handover';
import {
  canManageProductVariants,
  planInitialVariantSeedBatch,
  validateProductVariantInput,
} from '../../domain/handover/variantCatalog';
import { db } from '../config/firebase';
import {
  formatCaughtError,
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
  toIsoString,
  WORKSPACE_ID,
} from './firebaseShared';

const COLLECTION_NAME = 'varian';
const BUNDLE_COLLECTION_NAME = 'varian_catalog';
const VARIANT_CACHE_KEY = 'ms_varian_catalog_cache_v1';
const VARIANT_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 jam

function mapDocToProductVariant(id: string, data: DocumentData): ProductVariant {
  return {
    id,
    mid: String(data.mid ?? id).trim(),
    description: String(data.deskripsi ?? data.description ?? '').trim(),
    source: 'firebase',
    createdBy: data.createdBy ? String(data.createdBy) : undefined,
    createdByName: data.createdByName ? String(data.createdByName) : undefined,
    createdAt: data.createdAt ? toIsoString(data.createdAt) : undefined,
    updatedAt: data.updatedAt ? toIsoString(data.updatedAt) : undefined,
  };
}

function mapCatalogBundleToVariants(data: DocumentData): ProductVariant[] {
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const updatedAt = data.updatedAt ? toIsoString(data.updatedAt) : undefined;
  const out: ProductVariant[] = [];
  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue;
    const mid = String((entry as Record<string, unknown>).mid ?? '').trim();
    const deskripsi = String(
      (entry as Record<string, unknown>).deskripsi ??
        (entry as Record<string, unknown>).description ??
        ''
    ).trim();
    if (!mid || !deskripsi) continue;
    out.push({
      id: mid,
      mid,
      description: deskripsi,
      source: 'firebase',
      updatedAt,
    });
  }
  return out;
}

async function syncVarianCatalogBundle(
  variants: readonly ProductVariant[],
  actorUser: UserProfile
): Promise<void> {
  if (!canManageProductVariants(actorUser)) return;
  const fallbackActor = actorUser.role === 'supervisor' ? 'Supervisor' : 'Admin';
  const actorName = (actorUser.fullName || fallbackActor).trim().slice(0, 120) || fallbackActor;
  const deduped = new Map<string, { mid: string; deskripsi: string }>();
  for (const v of variants) {
    const mid = v.mid.trim();
    const deskripsi = v.description.trim();
    if (!mid || !deskripsi) continue;
    deduped.set(mid, { mid, deskripsi });
  }
  const items = Array.from(deduped.values())
    .sort((a, b) => a.mid.localeCompare(b.mid, 'id'))
    .slice(0, 2000);

  await setDoc(doc(db, BUNDLE_COLLECTION_NAME, WORKSPACE_ID), {
    id: WORKSPACE_ID,
    workspaceId: WORKSPACE_ID,
    items,
    updatedBy: actorUser.id,
    updatedByName: actorName,
    updatedAt: serverTimestamp(),
  });
}

function sortVariantsNewestFirst(items: ProductVariant[]): ProductVariant[] {
  return [...items].sort((a, b) => {
    const aTime = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
    const bTime = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
    if (bTime !== aTime) return bTime - aTime;
    return a.mid.localeCompare(b.mid, 'id');
  });
}

function readCachedVariants(): ProductVariant[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(VARIANT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; items?: ProductVariant[] };
    if (
      !parsed ||
      typeof parsed.savedAt !== 'number' ||
      !Array.isArray(parsed.items)
    ) {
      return null;
    }
    if (Date.now() - parsed.savedAt > VARIANT_CACHE_TTL_MS) {
      return null;
    }
    return parsed.items;
  } catch {
    return null;
  }
}

function writeCachedVariants(items: ProductVariant[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      VARIANT_CACHE_KEY,
      JSON.stringify({ savedAt: Date.now(), items })
    );
  } catch {
    // Abaikan kuota storage
  }
}

export function invalidateProductVariantsCache(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(VARIANT_CACHE_KEY);
  } catch {
    // Abaikan
  }
}

/**
 * Mengambil katalog varian secara super hemat:
 * 1. Baca cache localStorage (6 jam, 0 read)
 * 2. Baca 1 dokumen bundel /varian_catalog/military-stability (1 read saja untuk semua varian)
 * 3. Fallback ke koleksi /varian hanya bila bundel belum pernah dibuat, lalu backfill otomatis bila Admin/Supervisor.
 */
export async function loadProductVariantsFirebase(
  forceRefresh = false,
  actorUser?: UserProfile | null
): Promise<{ variants: ProductVariant[]; fromCache: boolean; error?: string }> {
  if (!forceRefresh) {
    const cached = readCachedVariants();
    if (cached) {
      return { variants: cached, fromCache: true };
    }
  }

  try {
    const bundleSnap = await getDoc(doc(db, BUNDLE_COLLECTION_NAME, WORKSPACE_ID));
    if (bundleSnap.exists()) {
      const mappedBundle = sortVariantsNewestFirst(
        mapCatalogBundleToVariants(bundleSnap.data())
      );
      if (mappedBundle.length > 0) {
        writeCachedVariants(mappedBundle);
        return { variants: mappedBundle, fromCache: false };
      }
    }
  } catch (bundleErr) {
    if (isFirestoreOfflineError(bundleErr)) {
      const cached = readCachedVariants();
      return {
        variants: cached ?? [],
        fromCache: true,
        error: 'Katalog varian sedang offline; menampilkan data tersimpan.',
      };
    }
    // Jika bundle belum diizinkan/tersedia sementara, lanjut cek fallback koleksi /varian
  }

  const q = query(
    collection(db, COLLECTION_NAME),
    where('workspaceId', '==', WORKSPACE_ID),
    limit(1000)
  );

  try {
    const snapshot = await getDocs(q);
    const mapped = sortVariantsNewestFirst(
      snapshot.docs.map((d) => mapDocToProductVariant(d.id, d.data()))
    );
    writeCachedVariants(mapped);
    if (mapped.length > 0 && actorUser && canManageProductVariants(actorUser)) {
      void syncVarianCatalogBundle(mapped, actorUser).catch(() => undefined);
    }
    return { variants: mapped, fromCache: false };
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      const cached = readCachedVariants();
      return {
        variants: cached ?? [],
        fromCache: true,
        error: 'Katalog varian sedang offline; menampilkan data tersimpan.',
      };
    }
    try {
      handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
    } catch (thrown) {
      return {
        variants: [],
        fromCache: false,
        error: formatCaughtError(thrown, 'Gagal memuat katalog varian dari Master Data.'),
      };
    }
  }
}

export async function seedInitialVariantsToMasterData(
  actorUser: UserProfile,
  existingVariants: readonly ProductVariant[]
): Promise<{ insertedCount: number; skippedCount: number; error?: string }> {
  if (!canManageProductVariants(actorUser)) {
    return {
      insertedCount: 0,
      skippedCount: existingVariants.length,
      error: 'Hanya Admin atau Supervisor yang dapat mengisi Master Data varian.',
    };
  }

  const itemsToInsert = planInitialVariantSeedBatch(existingVariants);
  if (itemsToInsert.length === 0) {
    return { insertedCount: 0, skippedCount: existingVariants.length };
  }

  const fallbackActor = actorUser.role === 'supervisor' ? 'Supervisor' : 'Admin';
  const actorName = (actorUser.fullName || fallbackActor).trim().slice(0, 120) || fallbackActor;
  const CHUNK_SIZE = 200;

  try {
    for (let offset = 0; offset < itemsToInsert.length; offset += CHUNK_SIZE) {
      const chunk = itemsToInsert.slice(offset, offset + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const item of chunk) {
        const ref = doc(db, COLLECTION_NAME, item.mid);
        batch.set(ref, {
          id: item.mid,
          workspaceId: WORKSPACE_ID,
          mid: item.mid,
          deskripsi: item.description,
          createdBy: actorUser.id,
          createdByName: actorName,
          updatedBy: actorUser.id,
          updatedByName: actorName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    const mergedForBundle: ProductVariant[] = [
      ...existingVariants,
      ...itemsToInsert.map((item) => ({
        id: item.mid,
        mid: item.mid,
        description: item.description,
        source: 'firebase' as const,
      })),
    ];
    await syncVarianCatalogBundle(mergedForBundle, actorUser).catch(() => undefined);
    writeCachedVariants(sortVariantsNewestFirst(mergedForBundle));
    return {
      insertedCount: itemsToInsert.length,
      skippedCount: existingVariants.length,
    };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, COLLECTION_NAME);
    } catch (thrown) {
      return {
        insertedCount: 0,
        skippedCount: existingVariants.length,
        error: formatCaughtError(
          thrown,
          'Gagal mengisi data MID & Deskripsi ke Master Data.'
        ),
      };
    }
  }
}

async function loadLiveVariantBundle(): Promise<ProductVariant[]> {
  const bundleSnap = await getDoc(doc(db, BUNDLE_COLLECTION_NAME, WORKSPACE_ID));
  if (!bundleSnap.exists()) {
    return readCachedVariants() ?? [];
  }
  return mapCatalogBundleToVariants(bundleSnap.data());
}

export async function createOrUpdateProductVariantFirebase(
  input: ProductVariantInput,
  actorUser: UserProfile
): Promise<{ variant?: ProductVariant; updatedExisting?: boolean; error?: string }> {
  if (!canManageProductVariants(actorUser)) {
    return { error: 'Hanya Admin atau Supervisor yang dapat menambah atau mengubah MID & Deskripsi varian.' };
  }

  const validation = validateProductVariantInput(input);
  if (!validation.valid) {
    const firstErr = Object.values(validation.errors)[0] || 'Data MID/Deskripsi tidak valid.';
    return { error: firstErr };
  }

  const docId = validation.mid;
  const docPath = `${COLLECTION_NAME}/${docId}`;
  const ref = doc(db, COLLECTION_NAME, docId);
  const fallbackActor = actorUser.role === 'supervisor' ? 'Supervisor' : 'Admin';
  const actorName = (actorUser.fullName || fallbackActor).trim().slice(0, 120) || fallbackActor;
  const nowIso = new Date().toISOString();

  let opType: OperationType = OperationType.GET;
  try {
    const [existingSnap, baseVariants] = await Promise.all([
      getDoc(ref),
      loadLiveVariantBundle().catch(() => readCachedVariants() ?? []),
    ]);
    if (existingSnap.exists()) {
      opType = OperationType.UPDATE;
      await updateDoc(ref, {
        deskripsi: validation.description,
        updatedBy: actorUser.id,
        updatedByName: actorName,
        updatedAt: serverTimestamp(),
      });
      const existingData = existingSnap.data();
      const savedVariant: ProductVariant = {
        id: docId,
        mid: validation.mid,
        description: validation.description,
        source: 'firebase',
        createdBy: String(existingData.createdBy ?? actorUser.id),
        createdByName: String(existingData.createdByName ?? actorName),
        createdAt: existingData.createdAt ? toIsoString(existingData.createdAt) : nowIso,
        updatedAt: nowIso,
      };
      const nextBundle = [
        savedVariant,
        ...baseVariants.filter((v) => v.mid !== validation.mid && v.id !== docId),
      ];
      opType = OperationType.WRITE;
      await syncVarianCatalogBundle(nextBundle, actorUser);
      writeCachedVariants(sortVariantsNewestFirst(nextBundle));
      return {
        updatedExisting: true,
        variant: savedVariant,
      };
    }

    opType = OperationType.CREATE;
    await setDoc(ref, {
      id: docId,
      workspaceId: WORKSPACE_ID,
      mid: validation.mid,
      deskripsi: validation.description,
      createdBy: actorUser.id,
      createdByName: actorName,
      updatedBy: actorUser.id,
      updatedByName: actorName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const createdVariant: ProductVariant = {
      id: docId,
      mid: validation.mid,
      description: validation.description,
      source: 'firebase',
      createdBy: actorUser.id,
      createdByName: actorName,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const nextBundle = [
      createdVariant,
      ...baseVariants.filter((v) => v.mid !== validation.mid && v.id !== docId),
    ];
    opType = OperationType.WRITE;
    await syncVarianCatalogBundle(nextBundle, actorUser);
    writeCachedVariants(sortVariantsNewestFirst(nextBundle));
    return {
      updatedExisting: false,
      variant: createdVariant,
    };
  } catch (err) {
    try {
      handleFirestoreError(err, opType, docPath);
    } catch (thrown) {
      return {
        error: formatCaughtError(thrown, 'Gagal menyimpan data MID & Deskripsi ke Master Data.'),
      };
    }
  }
}

export async function deleteProductVariantFirebase(
  variantId: string,
  actorUser: UserProfile
): Promise<{ ok: boolean; error?: string }> {
  if (!canManageProductVariants(actorUser)) {
    return { ok: false, error: 'Hanya Admin atau Supervisor yang dapat menghapus varian dari Master Data.' };
  }

  const docPath = `${COLLECTION_NAME}/${variantId}`;
  let opType: OperationType = OperationType.GET;
  try {
    const baseVariants = await loadLiveVariantBundle();
    opType = OperationType.DELETE;
    await deleteDoc(doc(db, COLLECTION_NAME, variantId));
    const nextBundle = baseVariants.filter(
      (v) => v.id !== variantId && v.mid !== variantId
    );
    opType = OperationType.WRITE;
    await syncVarianCatalogBundle(nextBundle, actorUser);
    writeCachedVariants(sortVariantsNewestFirst(nextBundle));
    return { ok: true };
  } catch (err) {
    try {
      handleFirestoreError(err, opType, docPath);
    } catch (thrown) {
      return {
        ok: false,
        error: formatCaughtError(thrown, 'Gagal menghapus varian dari Master Data.'),
      };
    }
  }
}
