import {
  doc,
  getDoc,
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
} from './activeCaseService';
import { canDeleteReport } from '../../domain/handover/handoverLogic';
import type { CategoryType, HandoverReport, UserProfile } from '../../shared/types/handover';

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

    const activeCaseOps = targetGroup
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
    try {
      handleFirestoreError(err, OperationType.DELETE, docPath);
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
