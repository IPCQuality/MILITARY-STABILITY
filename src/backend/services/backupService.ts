import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  where,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import type {
  ActivityStage,
  CategoryType,
  HandoverReport,
  MilitaryStatus,
  ShiftType,
  StabilityPhase,
  StabilityStatus,
  UserProfile,
} from '../../shared/types/handover';
import type {
  PressTestCategory,
  PressTestLeakItem,
  PressTestRecord,
} from '../../shared/types/pressTest';
import {
  buildMonthlyBackupFilenames,
  extractLeakPhotosFromPressTests,
  getMonthDateRange,
  type MonthlyBackupEntry,
} from '../../domain/backup/monthlyBackup';
import {
  buildHandoverWorkbook,
  serializeHandoverWorkbook,
} from '../../domain/handover/excelExport';
import {
  buildPressTestWorkbook,
  serializePressTestWorkbook,
} from '../../domain/pressTest/pressTestExcelExport';
import { db } from '../config/firebase';
import {
  formatCaughtError,
  handleFirestoreError,
  OperationType,
  toIsoString,
  WORKSPACE_ID,
} from './firebaseShared';
import {
  ensureDriveFolder,
  getDriveAccessToken,
  getDriveConnectedEmail,
  uploadBinaryFileToDrive,
} from './googleDriveService';

const HANDOVER_COLLECTION = 'handover_reports';
const PRESS_TEST_COLLECTION = 'presstest';
const WORKSPACE_META_COLLECTION = 'workspace_meta';
const MONTHLY_BACKUP_LOG_DOC_ID = 'monthly_backup_log';

const MS_XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface MonthlyBackupPreview {
  yearMonth: string;
  label: string;
  startDate: string;
  endDate: string;
  msReports: HandoverReport[];
  pressTestRecords: PressTestRecord[];
  photoCount: number;
}

export interface MonthlyBackupProgress {
  phase:
    | 'preparing'
    | 'creating_folders'
    | 'uploading_excel'
    | 'uploading_photos'
    | 'saving_log'
    | 'deleting_presstest'
    | 'done';
  message: string;
  completedUnits: number;
  totalUnits: number;
}

export interface MonthlyBackupExecutionResult {
  ok: boolean;
  entry?: MonthlyBackupEntry;
  error?: string;
}

function mapBackupHandoverDoc(id: string, data: DocumentData): HandoverReport {
  return {
    id,
    reportDate: String(data.reportDate ?? ''),
    shift: (data.shift as ShiftType) ?? 'Shift 1',
    category: (data.category as CategoryType) ?? 'OVERHAUL',
    machine: data.machine ? String(data.machine) : null,
    information: String(data.information ?? ''),
    followUp: String(data.followUp ?? ''),
    palletLocation: String(data.palletLocation ?? ''),
    variant:
      typeof data.variant === 'string' && data.variant.trim()
        ? data.variant.trim()
        : undefined,
    routineStabilityPercent:
      typeof data.routineStabilityPercent === 'number'
        ? data.routineStabilityPercent
        : undefined,
    isCompleted: Boolean(data.isCompleted),
    isRepairStart:
      typeof data.isRepairStart === 'boolean' ? data.isRepairStart : undefined,
    activityStage:
      typeof data.activityStage === 'string'
        ? (data.activityStage as ActivityStage)
        : undefined,
    militaryRound:
      typeof data.militaryRound === 'number' ? data.militaryRound : undefined,
    militaryStatus:
      typeof data.militaryStatus === 'string'
        ? (data.militaryStatus as MilitaryStatus)
        : undefined,
    militaryLeakBoxes:
      typeof data.militaryLeakBoxes === 'number'
        ? data.militaryLeakBoxes
        : undefined,
    stabilityPhase:
      typeof data.stabilityPhase === 'string'
        ? (data.stabilityPhase as StabilityPhase)
        : undefined,
    stabilityStatus:
      typeof data.stabilityStatus === 'string'
        ? (data.stabilityStatus as StabilityStatus)
        : undefined,
    leakLine:
      typeof data.leakLine === 'string' && data.leakLine.trim()
        ? data.leakLine.trim()
        : undefined,
    createdBy: String(data.createdBy ?? ''),
    createdByName: String(data.createdByName ?? ''),
    updatedBy: data.updatedBy ? String(data.updatedBy) : null,
    updatedByName: data.updatedByName ? String(data.updatedByName) : null,
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
    syncStatus: 'synced',
  };
}

function mapBackupPressTestDoc(id: string, data: DocumentData): PressTestRecord {
  const rawLeaks = Array.isArray(data.leaks) ? data.leaks : [];
  const leaks: PressTestLeakItem[] = rawLeaks
    .filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === 'object'
    )
    .map((item) => ({
      leakType: String(item.leakType ?? ''),
      lineNozzle: String(item.lineNozzle ?? ''),
      ...(typeof item.photoDataUrl === 'string' && item.photoDataUrl
        ? { photoDataUrl: item.photoDataUrl }
        : {}),
    }));

  return {
    id,
    workspaceId: String(data.workspaceId ?? WORKSPACE_ID),
    reportDate: String(data.reportDate ?? ''),
    shift: (data.shift as ShiftType) ?? 'Shift 1',
    machine: String(data.machine ?? ''),
    variant: String(data.variant ?? ''),
    category: (data.category as PressTestCategory) ?? 'OH',
    turunanCount: Number(data.turunanCount ?? 5),
    hasLeak: Boolean(data.hasLeak),
    leaks,
    notes: String(data.notes ?? ''),
    createdBy: String(data.createdBy ?? ''),
    createdByName: String(data.createdByName ?? 'Operator'),
    updatedBy: String(data.updatedBy ?? ''),
    updatedByName: String(data.updatedByName ?? 'Operator'),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
    syncStatus: 'synced',
  };
}

export async function loadFullMonthReportsForBackup(
  startDate: string,
  endDate: string
): Promise<HandoverReport[]> {
  const PAGE_SIZE = 400;
  const allReports: HandoverReport[] = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;

  try {
    while (true) {
      const q: Query<DocumentData> = cursor
        ? query(
            collection(db, HANDOVER_COLLECTION),
            where('workspaceId', '==', WORKSPACE_ID),
            where('reportDate', '>=', startDate),
            where('reportDate', '<=', endDate),
            orderBy('reportDate', 'desc'),
            startAfter(cursor),
            limit(PAGE_SIZE)
          )
        : query(
            collection(db, HANDOVER_COLLECTION),
            where('workspaceId', '==', WORKSPACE_ID),
            where('reportDate', '>=', startDate),
            where('reportDate', '<=', endDate),
            orderBy('reportDate', 'desc'),
            limit(PAGE_SIZE)
          );

      const snap: QuerySnapshot<DocumentData> = await getDocs(q);
      for (const docSnap of snap.docs) {
        allReports.push(mapBackupHandoverDoc(docSnap.id, docSnap.data()));
      }
      if (snap.docs.length < PAGE_SIZE) {
        break;
      }
      cursor = snap.docs[snap.docs.length - 1];
    }
    return allReports;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, HANDOVER_COLLECTION);
  }
}

export async function loadFullMonthPressTestsForBackup(
  startDate: string,
  endDate: string
): Promise<PressTestRecord[]> {
  const PAGE_SIZE = 250;
  const allRecords: PressTestRecord[] = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;

  try {
    while (true) {
      const q: Query<DocumentData> = cursor
        ? query(
            collection(db, PRESS_TEST_COLLECTION),
            where('workspaceId', '==', WORKSPACE_ID),
            where('reportDate', '>=', startDate),
            where('reportDate', '<=', endDate),
            orderBy('reportDate', 'desc'),
            startAfter(cursor),
            limit(PAGE_SIZE)
          )
        : query(
            collection(db, PRESS_TEST_COLLECTION),
            where('workspaceId', '==', WORKSPACE_ID),
            where('reportDate', '>=', startDate),
            where('reportDate', '<=', endDate),
            orderBy('reportDate', 'desc'),
            limit(PAGE_SIZE)
          );

      const snap: QuerySnapshot<DocumentData> = await getDocs(q);
      for (const docSnap of snap.docs) {
        allRecords.push(mapBackupPressTestDoc(docSnap.id, docSnap.data()));
      }
      if (snap.docs.length < PAGE_SIZE) {
        break;
      }
      cursor = snap.docs[snap.docs.length - 1];
    }
    return allRecords;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, PRESS_TEST_COLLECTION);
  }
}

export async function loadMonthlyBackupPreview(
  yearMonth: string
): Promise<{ preview?: MonthlyBackupPreview; error?: string }> {
  try {
    const range = getMonthDateRange(yearMonth);
    const [msReports, pressTestRecords] = await Promise.all([
      loadFullMonthReportsForBackup(range.startDate, range.endDate),
      loadFullMonthPressTestsForBackup(range.startDate, range.endDate),
    ]);
    const { photos } = extractLeakPhotosFromPressTests(pressTestRecords);
    return {
      preview: {
        yearMonth: range.yearMonth,
        label: range.label,
        startDate: range.startDate,
        endDate: range.endDate,
        msReports,
        pressTestRecords,
        photoCount: photos.length,
      },
    };
  } catch (err) {
    return {
      error: formatCaughtError(err, 'Gagal membaca data bulanan dari database.'),
    };
  }
}

export async function loadMonthlyBackupHistoryAdmin(): Promise<{
  entries: Record<string, MonthlyBackupEntry>;
  error?: string;
}> {
  const path = `${WORKSPACE_META_COLLECTION}/${MONTHLY_BACKUP_LOG_DOC_ID}`;
  try {
    const snap = await getDoc(doc(db, WORKSPACE_META_COLLECTION, MONTHLY_BACKUP_LOG_DOC_ID));
    if (!snap.exists()) {
      return { entries: {} };
    }
    const data = snap.data();
    const rawMonths =
      data.months && typeof data.months === 'object'
        ? (data.months as Record<string, unknown>)
        : {};
    const entries: Record<string, MonthlyBackupEntry> = {};
    for (const [ym, raw] of Object.entries(rawMonths)) {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym) || !raw || typeof raw !== 'object') {
        continue;
      }
      const item = raw as Record<string, unknown>;
      entries[ym] = {
        yearMonth: ym,
        backedUpAt: String(item.backedUpAt ?? ''),
        backedUpByEmail: String(item.backedUpByEmail ?? ''),
        ...(typeof item.folderId === 'string' && item.folderId
          ? { folderId: item.folderId }
          : {}),
        ...(typeof item.folderUrl === 'string' && item.folderUrl
          ? { folderUrl: item.folderUrl }
          : {}),
        msReportCount: Number(item.msReportCount ?? 0),
        pressTestRecordCount: Number(item.pressTestRecordCount ?? 0),
        photoCount: Number(item.photoCount ?? 0),
        deletedPressTestCount: Number(item.deletedPressTestCount ?? 0),
      };
    }
    return { entries };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.GET, path);
    } catch (thrown) {
      return {
        entries: {},
        error: formatCaughtError(thrown, 'Gagal memuat riwayat backup bulanan.'),
      };
    }
  }
}

async function saveMonthlyBackupLogEntry(
  entry: MonthlyBackupEntry,
  existingEntries: Record<string, MonthlyBackupEntry>,
  adminUser: UserProfile
): Promise<void> {
  const path = `${WORKSPACE_META_COLLECTION}/${MONTHLY_BACKUP_LOG_DOC_ID}`;
  const allEntries: Record<string, MonthlyBackupEntry> = {
    ...existingEntries,
    [entry.yearMonth]: entry,
  };
  const sortedKeys = Object.keys(allEntries).sort().slice(-36);
  const compactMonths: Record<string, Record<string, unknown>> = {};
  for (const key of sortedKeys) {
    const val = allEntries[key];
    compactMonths[key] = {
      yearMonth: val.yearMonth.slice(0, 7),
      backedUpAt: val.backedUpAt.slice(0, 64),
      backedUpByEmail: val.backedUpByEmail.slice(0, 200),
      ...(val.folderId ? { folderId: val.folderId.slice(0, 200) } : {}),
      ...(val.folderUrl ? { folderUrl: val.folderUrl.slice(0, 500) } : {}),
      msReportCount: Math.max(0, Math.round(val.msReportCount)),
      pressTestRecordCount: Math.max(0, Math.round(val.pressTestRecordCount)),
      photoCount: Math.max(0, Math.round(val.photoCount)),
      deletedPressTestCount: Math.max(0, Math.round(val.deletedPressTestCount)),
    };
  }

  try {
    await setDoc(doc(db, WORKSPACE_META_COLLECTION, MONTHLY_BACKUP_LOG_DOC_ID), {
      id: MONTHLY_BACKUP_LOG_DOC_ID,
      workspaceId: WORKSPACE_ID,
      months: compactMonths,
      updatedBy: adminUser.id,
      updatedByName: (adminUser.fullName || 'Admin').trim().slice(0, 120) || 'Admin',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

async function deleteBackedUpPressTestsBatch(
  recordIds: readonly string[],
  onChunkDone?: (deletedSoFar: number) => void
): Promise<number> {
  if (recordIds.length === 0) return 0;
  const CHUNK_SIZE = 450;
  let deleted = 0;

  try {
    for (let offset = 0; offset < recordIds.length; offset += CHUNK_SIZE) {
      const chunk = recordIds.slice(offset, offset + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, PRESS_TEST_COLLECTION, id));
      }
      await batch.commit();
      deleted += chunk.length;
      onChunkDone?.(deleted);
    }
    return deleted;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, PRESS_TEST_COLLECTION);
  }
}

export async function executeMonthlyDriveBackupAndCleanup(params: {
  yearMonth: string;
  adminUser: UserProfile;
  existingHistory?: Record<string, MonthlyBackupEntry>;
  preview?: MonthlyBackupPreview;
  onProgress?: (progress: MonthlyBackupProgress) => void;
}): Promise<MonthlyBackupExecutionResult> {
  const { yearMonth, adminUser, existingHistory = {}, onProgress } = params;

  if (adminUser.role !== 'admin') {
    return {
      ok: false,
      error: 'Fitur backup Google Drive hanya dapat dijalankan oleh akun Admin.',
    };
  }

  const accessToken = getDriveAccessToken();
  if (!accessToken) {
    return {
      ok: false,
      error: 'Google Drive belum terhubung. Klik Hubungkan Google Drive terlebih dahulu.',
    };
  }

  try {
    const range = getMonthDateRange(yearMonth);
    const filenames = buildMonthlyBackupFilenames(range.yearMonth);

    onProgress?.({
      phase: 'preparing',
      message: `Mengumpulkan seluruh data ${range.label}...`,
      completedUnits: 0,
      totalUnits: 1,
    });

    const msReports =
      params.preview?.yearMonth === range.yearMonth
        ? params.preview.msReports
        : await loadFullMonthReportsForBackup(range.startDate, range.endDate);
    const pressTestRecords =
      params.preview?.yearMonth === range.yearMonth
        ? params.preview.pressTestRecords
        : await loadFullMonthPressTestsForBackup(range.startDate, range.endDate);

    const { photos, photoNamesByRecordId } =
      extractLeakPhotosFromPressTests(pressTestRecords);

    if (msReports.length === 0 && pressTestRecords.length === 0) {
      return {
        ok: false,
        error: `Tidak ada data Military & Stability maupun Press-Test pada bulan ${range.label}.`,
      };
    }

    const totalUploadUnits = 2 + photos.length;
    let uploadedUnits = 0;

    onProgress?.({
      phase: 'creating_folders',
      message: `Menyiapkan folder ${filenames.rootFolderName} / ${filenames.monthFolderName}...`,
      completedUnits: 0,
      totalUnits: totalUploadUnits,
    });

    const rootFolder = await ensureDriveFolder(
      accessToken,
      filenames.rootFolderName
    );
    const monthFolder = await ensureDriveFolder(
      accessToken,
      filenames.monthFolderName,
      rootFolder.id
    );
    const photoFolder =
      photos.length > 0
        ? await ensureDriveFolder(
            accessToken,
            filenames.photoFolderName,
            monthFolder.id
          )
        : null;

    onProgress?.({
      phase: 'uploading_excel',
      message: `Membuat & mengunggah Excel Military & Stability (${msReports.length} laporan)...`,
      completedUnits: uploadedUnits,
      totalUnits: totalUploadUnits,
    });

    const msWb = buildHandoverWorkbook(msReports);
    const msBytes = serializeHandoverWorkbook(msWb);
    await uploadBinaryFileToDrive(accessToken, {
      filename: filenames.msExcelFilename,
      mimeType: MS_XLSX_MIME,
      bytes: msBytes,
      parentId: monthFolder.id,
    });
    uploadedUnits += 1;

    onProgress?.({
      phase: 'uploading_excel',
      message: `Membuat & mengunggah Excel Press-Test (${pressTestRecords.length} data)...`,
      completedUnits: uploadedUnits,
      totalUnits: totalUploadUnits,
    });

    const ptWb = buildPressTestWorkbook(pressTestRecords, {
      photoNamesByRecordId,
      title: `Data Press-Test - ${range.label}`,
    });
    const ptBytes = serializePressTestWorkbook(ptWb);
    await uploadBinaryFileToDrive(accessToken, {
      filename: filenames.pressTestExcelFilename,
      mimeType: MS_XLSX_MIME,
      bytes: ptBytes,
      parentId: monthFolder.id,
    });
    uploadedUnits += 1;

    if (photos.length > 0 && photoFolder) {
      for (let idx = 0; idx < photos.length; idx += 1) {
        const photo = photos[idx];
        onProgress?.({
          phase: 'uploading_photos',
          message: `Mengunggah foto ${idx + 1}/${photos.length}: ${photo.filename}`,
          completedUnits: uploadedUnits,
          totalUnits: totalUploadUnits,
        });
        await uploadBinaryFileToDrive(accessToken, {
          filename: photo.filename,
          mimeType: photo.mimeType,
          bytes: photo.bytes,
          parentId: photoFolder.id,
        });
        uploadedUnits += 1;
      }
    }

    // Semua file Excel dan foto telah sukses terunggah ke Google Drive sebelum menghapus data Press-Test di Firebase
    let deletedPressTestCount = 0;
    if (pressTestRecords.length > 0) {
      onProgress?.({
        phase: 'deleting_presstest',
        message: `Menghapus ${pressTestRecords.length} data Press-Test bulan ${range.label} di Firebase...`,
        completedUnits: uploadedUnits,
        totalUnits: totalUploadUnits,
      });
      deletedPressTestCount = await deleteBackedUpPressTestsBatch(
        pressTestRecords.map((r) => r.id)
      );
    }

    const entry: MonthlyBackupEntry = {
      yearMonth: range.yearMonth,
      backedUpAt: new Date().toISOString(),
      backedUpByEmail: getDriveConnectedEmail() || adminUser.email,
      folderId: monthFolder.id,
      folderUrl:
        monthFolder.webViewLink ||
        `https://drive.google.com/drive/folders/${monthFolder.id}`,
      msReportCount: msReports.length,
      pressTestRecordCount: pressTestRecords.length,
      photoCount: photos.length,
      deletedPressTestCount,
    };

    onProgress?.({
      phase: 'saving_log',
      message: 'Mencatat status backup bulanan...',
      completedUnits: uploadedUnits,
      totalUnits: totalUploadUnits,
    });

    await saveMonthlyBackupLogEntry(entry, existingHistory, adminUser);

    onProgress?.({
      phase: 'done',
      message: `Backup ${range.label} selesai!`,
      completedUnits: totalUploadUnits,
      totalUnits: totalUploadUnits,
    });

    return { ok: true, entry };
  } catch (err) {
    return {
      ok: false,
      error: formatCaughtError(
        err,
        'Backup ke Google Drive gagal. Data Press-Test di Firebase tetap aman dan tidak dihapus.'
      ),
    };
  }
}
