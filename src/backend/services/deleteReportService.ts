import {
  deleteDoc,
  doc,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import {
  formatCaughtError,
  handleFirestoreError,
  OperationType,
} from './firebaseShared';
import { canDeleteReport } from '../../domain/handover/handoverLogic';
import type { HandoverReport, UserProfile } from '../../shared/types/handover';

export async function deleteReportFirebase(
  reportId: string,
  user: UserProfile,
  existingReport?: Pick<HandoverReport, 'createdBy'> | null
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
    await deleteDoc(reportRef);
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
