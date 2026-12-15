import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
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

function sortVariantsNewestFirst(items: ProductVariant[]): ProductVariant[] {
  return [...items].sort((a, b) => {
    const aTime = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
    const bTime = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
    if (bTime !== aTime) return bTime - aTime;
    return a.mid.localeCompare(b.mid, 'id');
  });
}

export function subscribeProductVariantsFirebase(
  onData: (variants: ProductVariant[], meta?: { fromCache: boolean }) => void,
  onError?: (message: string) => void
): () => void {
  const q = query(
    collection(db, COLLECTION_NAME),
    where('workspaceId', '==', WORKSPACE_ID),
    limit(1000)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const mapped = snapshot.docs.map((d) => mapDocToProductVariant(d.id, d.data()));
      onData(sortVariantsNewestFirst(mapped), {
        fromCache: snapshot.metadata.fromCache,
      });
    },
    (error) => {
      if (isFirestoreOfflineError(error)) {
        onError?.('Katalog varian sedang offline; coba muat ulang saat tersambung internet.');
        return;
      }
      try {
        handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
      } catch (thrown) {
        onError?.(formatCaughtError(thrown, 'Gagal memuat katalog varian dari Master Data.'));
      }
    }
  );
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
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      opType = OperationType.UPDATE;
      await updateDoc(ref, {
        deskripsi: validation.description,
        updatedBy: actorUser.id,
        updatedByName: actorName,
        updatedAt: serverTimestamp(),
      });
      const existingData = existingSnap.data();
      return {
        updatedExisting: true,
        variant: {
          id: docId,
          mid: validation.mid,
          description: validation.description,
          source: 'firebase',
          createdBy: String(existingData.createdBy ?? actorUser.id),
          createdByName: String(existingData.createdByName ?? actorName),
          createdAt: existingData.createdAt ? toIsoString(existingData.createdAt) : nowIso,
          updatedAt: nowIso,
        },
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

    return {
      updatedExisting: false,
      variant: {
        id: docId,
        mid: validation.mid,
        description: validation.description,
        source: 'firebase',
        createdBy: actorUser.id,
        createdByName: actorName,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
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
  try {
    await deleteDoc(doc(db, COLLECTION_NAME, variantId));
    return { ok: true };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.DELETE, docPath);
    } catch (thrown) {
      return {
        ok: false,
        error: formatCaughtError(thrown, 'Gagal menghapus varian dari Master Data.'),
      };
    }
  }
}
