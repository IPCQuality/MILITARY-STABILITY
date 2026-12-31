import {
  deleteDoc,
  doc,
  getDoc,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import {
  formatCaughtError,
  handleFirestoreError,
  OperationType,
} from './firebaseShared';
import {
  applyActiveCaseOpsToBatch,
  prepareActiveCaseSyncOps,
  type ActiveCaseBatchOp,
} from './activeCaseService';
import { canDeleteReport } from '../../domain/handover/handoverLogic';
import type { CategoryType, HandoverReport, UserProfile } from '../../shared/types/handover';

function isPermissionDenied(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '').toLowerCase()
      : '';
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    code === 'permission-denied' ||
    msg.includes('missing or insufficient permissions')
  );
}

export async function deleteReportFirebase(
  reportId: string,
  user: UserProfile,
  existingReport?:
    | (Pick<HandoverReport, 'createdBy'> &
        Partial<Pick<HandoverReport, 'category' | 'machine'>>)
    | null
): Promise<{ ok: boolean; error?: string }> {
  if (user.approvalStatus && user.approvalStatus !== 'approved') {
    return {
      ok: false,
      error: 'Akun Anda belum disetujui untuk menghapus laporan.',
    };
  }

  if (existingReport) {
    if (!canDeleteReport(existingReport, user)) {
      return {
        ok: false,
        error:
          'Anda hanya dapat menghapus laporan yang Anda buat sendiri. Hubungi Supervisor atau Admin untuk laporan lain.',
      };
    }
  }

  const docPath = `handover_reports/${reportId}`;
  const reportRef = doc(db, 'handover_reports', reportId);
  let activeCaseOps: ActiveCaseBatchOp[] = [];

  try {
    let targetGroup: { category: CategoryType; machine?: string | null } | null =
      existingReport?.category
        ? { category: existingReport.category, machine: existingReport.machine }
        : null;

    if (!targetGroup) {
      try {
        const snap = await getDoc(reportRef);
        if (snap.exists()) {
          const data = snap.data();
          if (typeof data.category === 'string') {
            targetGroup = {
              category: data.category as CategoryType,
              machine: data.machine ? String(data.machine) : null,
            };
          }
        }
      } catch {
        // Abaikan jika offline saat membaca grup laporan
      }
    }

    activeCaseOps = targetGroup
      ? await prepareActiveCaseSyncOps({
          groups: [targetGroup],
          deletedIds: new Set([reportId]),
          user,
        })
      : [];

    const batch = writeBatch(db);
    batch.delete(reportRef);
    applyActiveCaseOpsToBatch(batch, activeCaseOps);
    await batch.commit();
    return { ok: true };
  } catch (err) {
    if (isPermissionDenied(err) && activeCaseOps.length > 0) {
      try {
        await deleteDoc(reportRef);
        for (const op of activeCaseOps) {
          const activeRef = doc(db, 'active_cases', op.caseId);
          try {
            if (op.kind === 'set') {
              await setDoc(activeRef, op.data);
            } else {
              await deleteDoc(activeRef);
            }
          } catch (activeErr) {
            try {
              handleFirestoreError(
                activeErr,
                op.kind === 'set' ? OperationType.WRITE : OperationType.DELETE,
                `active_cases/${op.caseId}`
              );
            } catch {
              // Dicatat terpisah agar status hapus laporan tetap akurat
            }
          }
        }
        return { ok: true };
      } catch (isolatedErr) {
        try {
          handleFirestoreError(isolatedErr, OperationType.DELETE, docPath, {
            stage: 'isolated_delete',
            activeCaseOpCount: activeCaseOps.length,
          });
        } catch (thrown) {
          return {
            ok: false,
            error: formatCaughtError(
              thrown,
              'Gagal menghapus laporan. Pengawas hanya dapat menghapus laporan milik sendiri.'
            ),
          };
        }
      }
    }
    try {
      handleFirestoreError(err, OperationType.DELETE, docPath, {
        stage: 'batch_delete',
        activeCaseOpCount: activeCaseOps.length,
      });
    } catch (thrown) {
      return {
        ok: false,
        error: formatCaughtError(
          thrown,
          'Gagal menghapus laporan. Pengawas hanya dapat menghapus laporan milik sendiri.'
        ),
      };
    }
    return { ok: false, error: 'Gagal menghapus laporan.' };
  }
}
