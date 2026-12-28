import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  type DocumentData,
} from 'firebase/firestore';
import type {
  ProductVariant,
  ProductVariantInput,
  UserProfile,
} from '../../shared/types/handover';
import {
  canManageProductVariants,
  DEFAULT_PRODUCT_VARIANTS,
  planInitialVariantSeedBatch,
  validateProductVariantInput,
} from '../../domain/handover/variantCatalog';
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

const BUNDLE_COLLECTION_NAME = 'varian_catalog';
const VARIANT_CACHE_KEY = 'ms_varian_catalog_cache_v1';
const VARIANT_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 jam

function buildDefaultBundleVariants(): ProductVariant[] {
  return DEFAULT_PRODUCT_VARIANTS.map((item) => ({
    id: item.mid,
    mid: item.mid,
    description: item.description,
    source: 'default' as const,
  }));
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
      !Array.isArray(parsed.items) ||
      parsed.items.length === 0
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
  if (typeof window === 'undefined' || items.length === 0) return;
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

async function loadLiveVariantBundle(): Promise<ProductVariant[]> {
  const bundleSnap = await getDoc(doc(db, BUNDLE_COLLECTION_NAME, WORKSPACE_ID));
  if (bundleSnap.exists()) {
    const mapped = mapCatalogBundleToVariants(bundleSnap.data());
    if (mapped.length > 0) {
      return mapped;
    }
  }
  return readCachedVariants() ?? buildDefaultBundleVariants();
}

/**
 * Mengambil katalog varian tunggal dari /varian_catalog/military-stability (1 read saja).
 * Bila dokumen belum ada atau kosong, otomatis fallback & (untuk Admin/Supervisor) mengisi ulang dari katalog bawaan.
 */
export async function loadProductVariantsFirebase(
  forceRefresh = false,
  actorUser?: UserProfile | null
): Promise<{ variants: ProductVariant[]; fromCache: boolean; error?: string }> {
  if (!forceRefresh) {
    const cached = readCachedVariants();
    if (cached && cached.length > 0) {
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
    const fallback = readCachedVariants() ?? buildDefaultBundleVariants();
    if (isFirestoreOfflineError(bundleErr) || isFirestoreInternalAssertionError(bundleErr)) {
      return {
        variants: fallback,
        fromCache: true,
        error: 'Katalog varian sedang offline; menampilkan data tersimpan.',
      };
    }
    try {
      handleFirestoreError(
        bundleErr,
        OperationType.GET,
        `${BUNDLE_COLLECTION_NAME}/${WORKSPACE_ID}`
      );
    } catch (thrown) {
      return {
        variants: fallback,
        fromCache: Boolean(readCachedVariants()),
        error: formatCaughtError(thrown, 'Gagal memuat katalog varian dari Master Data.'),
      };
    }
  }

  const defaults = buildDefaultBundleVariants();
  if (actorUser && canManageProductVariants(actorUser)) {
    const seeded = planInitialVariantSeedBatch([]).map((item) => ({
      id: item.mid,
      mid: item.mid,
      description: item.description,
      source: 'firebase' as const,
    }));
    if (seeded.length > 0) {
      try {
        await syncVarianCatalogBundle(seeded, actorUser);
        writeCachedVariants(seeded);
        return { variants: seeded, fromCache: false };
      } catch (seedErr) {
        try {
          handleFirestoreError(
            seedErr,
            OperationType.WRITE,
            `${BUNDLE_COLLECTION_NAME}/${WORKSPACE_ID}`
          );
        } catch (thrown) {
          return {
            variants: defaults,
            fromCache: false,
            error: formatCaughtError(
              thrown,
              'Gagal mengisi katalog varian ke Firebase; menampilkan daftar bawaan sementara.'
            ),
          };
        }
      }
    }
  }

  return { variants: defaults, fromCache: false };
}

export async function seedInitialVariantsToMasterData(
  actorUser: UserProfile,
  existingVariants: readonly ProductVariant[]
): Promise<{ insertedCount: number; skippedCount: number; error?: string }> {
  if (!canManageProductVariants(actorUser)) {
    return {
      insertedCount: 0,
      skippedCount: existingVariants.length,
      error: 'Hanya Admin atau Supervisor yang dapat mengisi katalog varian.',
    };
  }

  const persistedVariants = existingVariants.filter((v) => v.source === 'firebase');
  const itemsToInsert = planInitialVariantSeedBatch(persistedVariants);
  if (itemsToInsert.length === 0) {
    return { insertedCount: 0, skippedCount: persistedVariants.length };
  }

  try {
    const liveVariants = await loadLiveVariantBundle().catch(() => [...persistedVariants]);
    const mergedForBundle: ProductVariant[] = [
      ...liveVariants,
      ...itemsToInsert.map((item) => ({
        id: item.mid,
        mid: item.mid,
        description: item.description,
        source: 'firebase' as const,
      })),
    ];
    await syncVarianCatalogBundle(mergedForBundle, actorUser);
    writeCachedVariants(sortVariantsNewestFirst(mergedForBundle));
    return {
      insertedCount: itemsToInsert.length,
      skippedCount: persistedVariants.length,
    };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, `${BUNDLE_COLLECTION_NAME}/${WORKSPACE_ID}`);
    } catch (thrown) {
      return {
        insertedCount: 0,
        skippedCount: persistedVariants.length,
        error: formatCaughtError(
          thrown,
          'Gagal mengisi data MID & Deskripsi ke katalog varian.'
        ),
      };
    }
  }
}

export async function createOrUpdateProductVariantFirebase(
  input: ProductVariantInput,
  actorUser: UserProfile
): Promise<{ variant?: ProductVariant; updatedExisting?: boolean; error?: string }> {
  if (!canManageProductVariants(actorUser)) {
    return {
      error: 'Hanya Admin atau Supervisor yang dapat menambah atau mengubah MID & Deskripsi varian.',
    };
  }

  const validation = validateProductVariantInput(input);
  if (!validation.valid) {
    const firstErr = Object.values(validation.errors)[0] || 'Data MID/Deskripsi tidak valid.';
    return { error: firstErr };
  }

  const docId = validation.mid;
  const docPath = `${BUNDLE_COLLECTION_NAME}/${WORKSPACE_ID}`;
  const fallbackActor = actorUser.role === 'supervisor' ? 'Supervisor' : 'Admin';
  const actorName = (actorUser.fullName || fallbackActor).trim().slice(0, 120) || fallbackActor;
  const nowIso = new Date().toISOString();

  let opType: OperationType = OperationType.GET;
  try {
    const baseVariants = await loadLiveVariantBundle();
    const existing = baseVariants.find((v) => v.mid === validation.mid || v.id === docId);
    const savedVariant: ProductVariant = {
      id: docId,
      mid: validation.mid,
      description: validation.description,
      source: 'firebase',
      createdBy: existing?.createdBy ?? actorUser.id,
      createdByName: existing?.createdByName ?? actorName,
      createdAt: existing?.createdAt ?? nowIso,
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
      updatedExisting: Boolean(existing),
      variant: savedVariant,
    };
  } catch (err) {
    try {
      handleFirestoreError(err, opType, docPath);
    } catch (thrown) {
      return {
        error: formatCaughtError(thrown, 'Gagal menyimpan data MID & Deskripsi ke katalog.'),
      };
    }
  }
}

export async function deleteProductVariantFirebase(
  variantId: string,
  actorUser: UserProfile
): Promise<{ ok: boolean; error?: string }> {
  if (!canManageProductVariants(actorUser)) {
    return {
      ok: false,
      error: 'Hanya Admin atau Supervisor yang dapat menghapus varian dari katalog.',
    };
  }

  const docPath = `${BUNDLE_COLLECTION_NAME}/${WORKSPACE_ID}`;
  let opType: OperationType = OperationType.GET;
  try {
    const baseVariants = await loadLiveVariantBundle();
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
        error: formatCaughtError(thrown, 'Gagal menghapus varian dari katalog.'),
      };
    }
  }
}
