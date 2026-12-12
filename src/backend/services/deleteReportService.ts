import {
  deleteDoc,
  doc,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import {
  formatCaughtError,
  handleFirestoreError,
  OperationType,
} from './firebaseShared';
import type { UserProfile } from '../../shared/types/handover';

export async function deleteReportFirebase(
  reportId: string,
  user: UserProfile
): Promise<{ ok: boolean; error?: string }> {
  if (user.role !== 'admin' && user.role !== 'supervisor') {
    return {
      ok: false,
      error: 'Hanya Admin atau Supervisor yang memiliki izin untuk menghapus laporan.',
    };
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
          'Gagal menghapus laporan. Pastikan izin Firestore mengizinkan Admin/Supervisor.'
        ),
      };
    }
    return { ok: false, error: 'Gagal menghapus laporan.' };
  }
}
