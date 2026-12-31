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
  isBackupMonthUnlockedForUser,
  type BackupMethod,
  type MonthEndActivityInput,
  type MonthEndActivitySignal,
  type MonthlyBackupEntry,
} from '../../domain/backup/monthlyBackup';
import { createZipArchive, type ZipInputEntry } from '../../domain/backup/zipArchive';
import {
  buildHandoverWorkbook,
  serializeHandoverWorkbook,
} from '../../domain/handover/excelExport';
import {
  buildPressTestWorkbook,
  serializePressTestWorkbook,
} from '../../domain/pressTest/pressTestExcelExport';
import {
  canAccessBackup,
  canAccessMilitaryStability,
  canAccessPressTest,
} from '../../domain/pressTest/pressTestLogic';
import {
  getBrowserLocalStorage,
  readMonthEndActivityCache,
  readMonthlyBackupHistoryCache,
  writeMonthEndActivityCache,
  writeMonthlyBackupHistoryCache,
} from '../../domain/handover/reportCache';
import { db } from '../config/firebase';
import {
  formatCaughtError,
  handleFirestoreError,
  isFirestoreOfflineError,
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
const USER_BACKUP_LOGS_COLLECTION = 'user_backup_logs';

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
  canAccessMs: boolean;
  canAccessPt: boolean;
}

export interface MonthlyBackupProgress {
  phase:
    | 'preparing'
    | 'creating_folders'
    | 'uploading_excel'
    | 'uploading_photos'
    | 'packaging_zip'
    | 'saving_log'
    | 'deleting_presstest'
    | 'done';
  message: string;
  completedUnits: number;
  totalUnits: number;
}

export interface PressTestPhotoTarget {
  recordId: string;
  leaks: PressTestLeakItem[];
  photoCount: number;
}

export interface MonthlyBackupExecutionResult {
  ok: boolean;
  emptyMonth?: boolean;
  entry?: MonthlyBackupEntry;
  downloadedFilename?: string;
  pressTestRecordIds: string[];
  photoCount?: number;
  photoTargets?: PressTestPhotoTarget[];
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
  yearMonth: string,
  user?: UserProfile | null
): Promise<{ preview?: MonthlyBackupPreview; error?: string }> {
  try {
    const range = getMonthDateRange(yearMonth);
    const hasBackupPerm = user ? canAccessBackup(user) : true;
    const allowMs = hasBackupPerm || (user ? canAccessMilitaryStability(user) : true);
    const allowPt = hasBackupPerm || (user ? canAccessPressTest(user) : true);

    const [msReports, pressTestRecords] = await Promise.all([
      allowMs
        ? loadFullMonthReportsForBackup(range.startDate, range.endDate)
        : Promise.resolve<HandoverReport[]>([]),
      allowPt
        ? loadFullMonthPressTestsForBackup(range.startDate, range.endDate)
        : Promise.resolve<PressTestRecord[]>([]),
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
        canAccessMs: allowMs,
        canAccessPt: allowPt,
      },
    };
  } catch (err) {
    return {
      error: formatCaughtError(err, 'Gagal membaca data bulanan dari database.'),
    };
  }
}

export async function loadMonthlyBackupHistory(
  userId: string,
  forceRefresh = false
): Promise<{
  entries: Record<string, MonthlyBackupEntry>;
  fromCache?: boolean;
  error?: string;
}> {
  const cleanUserId = (userId ?? '').trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(cleanUserId)) {
    return { entries: {} };
  }

  const storage = getBrowserLocalStorage();
  if (!forceRefresh) {
    const cached = readMonthlyBackupHistoryCache<MonthlyBackupEntry>(
      storage,
      cleanUserId
    );
    if (cached) {
      return { entries: cached, fromCache: true };
    }
  }

  const path = `${USER_BACKUP_LOGS_COLLECTION}/${cleanUserId}`;
  try {
    const snap = await getDoc(doc(db, USER_BACKUP_LOGS_COLLECTION, cleanUserId));
    if (!snap.exists()) {
      writeMonthlyBackupHistoryCache(storage, cleanUserId, {});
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
      const rawMethod =
        item.backupMethod === 'offline' || item.backupMethod === 'gdrive'
          ? (item.backupMethod as BackupMethod)
          : undefined;
      entries[ym] = {
        yearMonth: ym,
        backedUpAt: String(item.backedUpAt ?? ''),
        backedUpByEmail: String(item.backedUpByEmail ?? ''),
        ...(typeof item.backedUpByName === 'string' && item.backedUpByName
          ? { backedUpByName: item.backedUpByName }
          : {}),
        ...(rawMethod ? { backupMethod: rawMethod } : {}),
        ...(typeof item.folderId === 'string' && item.folderId
          ? { folderId: item.folderId }
          : {}),
        ...(typeof item.folderUrl === 'string' && item.folderUrl
          ? { folderUrl: item.folderUrl }
          : {}),
        msReportCount: Number(item.msReportCount ?? 0),
        pressTestRecordCount: Number(item.pressTestRecordCount ?? 0),
        photoCount: Number(item.photoCount ?? 0),
        ...(typeof item.deletedPhotoCount === 'number'
          ? { deletedPhotoCount: Number(item.deletedPhotoCount) }
          : {}),
        deletedPressTestCount: Number(item.deletedPressTestCount ?? 0),
      };
    }
    writeMonthlyBackupHistoryCache(storage, cleanUserId, entries);
    return { entries };
  } catch (err) {
    if (isFirestoreOfflineError(err)) {
      const stale = readMonthlyBackupHistoryCache<MonthlyBackupEntry>(
        storage,
        cleanUserId,
        {
          allowExpired: true,
        }
      );
      if (stale) {
        return { entries: stale, fromCache: true };
      }
    }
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

export const loadMonthlyBackupHistoryAdmin = loadMonthlyBackupHistory;

function extractDocTimestampMs(data: DocumentData): number | null {
  const updatedIso = toIsoString(data.updatedAt);
  const createdIso = toIsoString(data.createdAt);
  const updatedMs = updatedIso ? Date.parse(updatedIso) : NaN;
  const createdMs = createdIso ? Date.parse(createdIso) : NaN;
  const best = Math.max(
    Number.isFinite(updatedMs) ? updatedMs : 0,
    Number.isFinite(createdMs) ? createdMs : 0
  );
  return best > 0 ? best : null;
}

export async function loadMonthEndActivitySignal(
  yearMonth: string,
  forceRefresh = false
): Promise<{
  signal: MonthEndActivitySignal;
  fromCache?: boolean;
  error?: string;
}> {
  const range = getMonthDateRange(yearMonth);
  const storage = getBrowserLocalStorage();
  if (!forceRefresh) {
    const cached = readMonthEndActivityCache(storage, range.yearMonth);
    if (cached) {
      return { signal: cached, fromCache: true };
    }
  }

  try {
    const msQuery = query(
      collection(db, HANDOVER_COLLECTION),
      where('workspaceId', '==', WORKSPACE_ID),
      where('reportDate', '==', range.endDate),
      limit(150)
    );
    const ptQuery = query(
      collection(db, PRESS_TEST_COLLECTION),
      where('workspaceId', '==', WORKSPACE_ID),
      where('reportDate', '==', range.endDate),
      limit(150)
    );

    const [msResult, ptResult] = await Promise.allSettled([
      getDocs(msQuery),
      getDocs(ptQuery),
    ]);

    let hasLastDayActivity = false;
    let latestShift3TimestampMs: number | null = null;

    const inspectSnap = (snap: QuerySnapshot<DocumentData>) => {
      if (!snap.empty) {
        hasLastDayActivity = true;
      }
      for (const docSnap of snap.docs) {
        const data = docSnap.data();
        if (data.shift === 'Shift 3') {
          const tsMs = extractDocTimestampMs(data);
          if (
            tsMs !== null &&
            (latestShift3TimestampMs === null || tsMs > latestShift3TimestampMs)
          ) {
            latestShift3TimestampMs = tsMs;
          }
        }
      }
    };

    if (msResult.status === 'fulfilled') {
      inspectSnap(msResult.value);
    }
    if (ptResult.status === 'fulfilled') {
      inspectSnap(ptResult.value);
    }

    if (msResult.status === 'rejected' && ptResult.status === 'rejected') {
      throw msResult.reason;
    }

    const signal: MonthEndActivitySignal = {
      yearMonth: range.yearMonth,
      hasLastDayActivity,
      latestShift3TimestampMs,
    };
    writeMonthEndActivityCache(storage, signal);
    return { signal };
  } catch (err) {
    return {
      signal: {
        yearMonth: range.yearMonth,
        hasLastDayActivity: false,
        latestShift3TimestampMs: null,
      },
      error: formatCaughtError(
        err,
        'Gagal memeriksa aktivitas akhir bulan.'
      ),
    };
  }
}

async function saveMonthlyBackupLogEntry(
  entry: MonthlyBackupEntry,
  existingEntries: Record<string, MonthlyBackupEntry>,
  actorUser: UserProfile
): Promise<void> {
  const path = `${USER_BACKUP_LOGS_COLLECTION}/${actorUser.id}`;
  const allEntries: Record<string, MonthlyBackupEntry> = {
    ...existingEntries,
    [entry.yearMonth]: entry,
  };
  const sortedKeys = Object.keys(allEntries).sort().slice(-36);
  const compactMonths: Record<string, Record<string, unknown>> = {};
  const retainedEntries: Record<string, MonthlyBackupEntry> = {};
  for (const key of sortedKeys) {
    const val = allEntries[key];
    retainedEntries[key] = val;
    compactMonths[key] = {
      yearMonth: val.yearMonth.slice(0, 7),
      backedUpAt: val.backedUpAt.slice(0, 64),
      backedUpByEmail: val.backedUpByEmail.slice(0, 200),
      ...(val.backedUpByName
        ? { backedUpByName: val.backedUpByName.slice(0, 120) }
        : {}),
      ...(val.backupMethod ? { backupMethod: val.backupMethod } : {}),
      ...(val.folderId ? { folderId: val.folderId.slice(0, 200) } : {}),
      ...(val.folderUrl ? { folderUrl: val.folderUrl.slice(0, 500) } : {}),
      msReportCount: Math.max(0, Math.round(val.msReportCount)),
      pressTestRecordCount: Math.max(0, Math.round(val.pressTestRecordCount)),
      photoCount: Math.max(0, Math.round(val.photoCount)),
      deletedPhotoCount: Math.max(0, Math.round(val.deletedPhotoCount ?? 0)),
      deletedPressTestCount: Math.max(0, Math.round(val.deletedPressTestCount)),
    };
  }

  try {
    await setDoc(doc(db, USER_BACKUP_LOGS_COLLECTION, actorUser.id), {
      id: actorUser.id,
      workspaceId: WORKSPACE_ID,
      months: compactMonths,
      updatedBy: actorUser.id,
      updatedByName: (actorUser.fullName || 'Pengguna').trim().slice(0, 120) || 'Pengguna',
      updatedAt: serverTimestamp(),
    });
    writeMonthlyBackupHistoryCache(
      getBrowserLocalStorage(),
      actorUser.id,
      retainedEntries
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function buildPressTestPhotoTargets(
  records: readonly PressTestRecord[]
): PressTestPhotoTarget[] {
  const targets: PressTestPhotoTarget[] = [];
  for (const r of records) {
    const photoCount = r.leaks.reduce(
      (sum, item) => sum + (item.photoDataUrl ? 1 : 0),
      0
    );
    if (photoCount > 0) {
      targets.push({
        recordId: r.id,
        leaks: r.leaks,
        photoCount,
      });
    }
  }
  return targets;
}

async function stripPressTestPhotosBatch(
  targets: readonly PressTestPhotoTarget[],
  actorUser: UserProfile,
  onChunkDone?: (processedPhotos: number) => void
): Promise<{ updatedDocs: number; deletedPhotos: number }> {
  const withPhotos = targets.filter((t) =>
    t.leaks.some((item) => Boolean(item.photoDataUrl))
  );
  if (withPhotos.length === 0) {
    return { updatedDocs: 0, deletedPhotos: 0 };
  }
  const actorName =
    (actorUser.fullName || 'Pengguna').trim().slice(0, 120) || 'Pengguna';
  const CHUNK_SIZE = 400;
  let updatedDocs = 0;
  let deletedPhotos = 0;

  try {
    for (let offset = 0; offset < withPhotos.length; offset += CHUNK_SIZE) {
      const chunk = withPhotos.slice(offset, offset + CHUNK_SIZE);
      const batch = writeBatch(db);
      let chunkPhotoCount = 0;
      for (const target of chunk) {
        const cleanedLeaks = target.leaks.map((item) => ({
          leakType: item.leakType.trim().slice(0, 80),
          lineNozzle: item.lineNozzle.trim().slice(0, 120),
        }));
        chunkPhotoCount += target.leaks.reduce(
          (sum, item) => sum + (item.photoDataUrl ? 1 : 0),
          0
        );
        batch.update(doc(db, PRESS_TEST_COLLECTION, target.recordId), {
          leaks: cleanedLeaks,
          updatedBy: actorUser.id,
          updatedByName: actorName,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      updatedDocs += chunk.length;
      deletedPhotos += chunkPhotoCount;
      onChunkDone?.(deletedPhotos);
    }
    return { updatedDocs, deletedPhotos };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, PRESS_TEST_COLLECTION);
  }
}

function triggerBrowserZipDownload(bytes: Uint8Array, filename: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    throw new Error('Unduhan file offline hanya tersedia di browser.');
  }
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function executeMonthlyOfflineBackup(params: {
  yearMonth: string;
  actorUser: UserProfile;
  existingHistory?: Record<string, MonthlyBackupEntry>;
  preview?: MonthlyBackupPreview;
  activitySignal?: MonthEndActivityInput;
  onProgress?: (progress: MonthlyBackupProgress) => void;
}): Promise<MonthlyBackupExecutionResult> {
  const { yearMonth, actorUser, existingHistory = {}, onProgress } = params;

  if (!canAccessBackup(actorUser)) {
    return {
      ok: false,
      pressTestRecordIds: [],
      error: 'Akun ini tidak memiliki izin untuk membuka menu backup data.',
    };
  }

  const backedUpMonthsSet = new Set(Object.keys(existingHistory));
  let isUnlocked = isBackupMonthUnlockedForUser({
    targetYearMonth: yearMonth,
    isAdmin: actorUser.role === 'admin',
    backedUpMonths: backedUpMonthsSet,
    activitySignal: params.activitySignal,
  });

  if (!isUnlocked && actorUser.role !== 'admin' && !params.activitySignal) {
    const activityRes = await loadMonthEndActivitySignal(yearMonth);
    isUnlocked = isBackupMonthUnlockedForUser({
      targetYearMonth: yearMonth,
      isAdmin: false,
      backedUpMonths: backedUpMonthsSet,
      activitySignal: activityRes.signal,
    });
  }

  if (!isUnlocked) {
    return {
      ok: false,
      pressTestRecordIds: [],
      error: 'Menu backup untuk bulan ini belum terbuka.',
    };
  }

  try {
    const range = getMonthDateRange(yearMonth);
    const filenames = buildMonthlyBackupFilenames(range.yearMonth);

    onProgress?.({
      phase: 'preparing',
      message: `Mengumpulkan data ${range.label} untuk unduhan offline...`,
      completedUnits: 0,
      totalUnits: 3,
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
        emptyMonth: true,
        pressTestRecordIds: [],
        error: `Tidak ada data Military & Stability maupun Press-Test pada bulan ${range.label}.`,
      };
    }

    onProgress?.({
      phase: 'packaging_zip',
      message: `Menyusun arsip ZIP (${msReports.length} M&S, ${pressTestRecords.length} Press-Test, ${photos.length} foto)...`,
      completedUnits: 1,
      totalUnits: 3,
    });

    const zipEntries: ZipInputEntry[] = [];
    const msWb = buildHandoverWorkbook(msReports);
    const msBytes = serializeHandoverWorkbook(msWb);
    zipEntries.push({
      path: filenames.msExcelFilename,
      bytes: msBytes,
    });
    const ptWb = buildPressTestWorkbook(pressTestRecords, {
      photoNamesByRecordId,
      title: `Data Press-Test - ${range.label}`,
    });
    const ptBytes = serializePressTestWorkbook(ptWb);
    zipEntries.push({
      path: filenames.pressTestExcelFilename,
      bytes: ptBytes,
    });
    for (const photo of photos) {
      zipEntries.push({
        path: `${filenames.photoFolderName}/${photo.filename}`,
        bytes: photo.bytes,
      });
    }

    const zipBytes = createZipArchive(zipEntries);
    triggerBrowserZipDownload(zipBytes, filenames.offlineZipFilename);

    const prevEntry = existingHistory[range.yearMonth];
    const prevDeletedPhotos = prevEntry?.deletedPhotoCount ?? 0;
    const preservedPhotoCount =
      photos.length === 0 && prevDeletedPhotos > 0
        ? prevEntry?.photoCount ?? 0
        : Math.max(photos.length, prevDeletedPhotos > 0 ? prevEntry?.photoCount ?? 0 : 0);
    const entry: MonthlyBackupEntry = {
      yearMonth: range.yearMonth,
      backedUpAt: new Date().toISOString(),
      backedUpByEmail: actorUser.email,
      backedUpByName: actorUser.fullName,
      backupMethod: 'offline',
      ...(prevEntry?.folderId ? { folderId: prevEntry.folderId } : {}),
      ...(prevEntry?.folderUrl ? { folderUrl: prevEntry.folderUrl } : {}),
      msReportCount: msReports.length,
      pressTestRecordCount: pressTestRecords.length,
      photoCount: preservedPhotoCount,
      deletedPhotoCount: prevDeletedPhotos,
      deletedPressTestCount: prevEntry?.deletedPressTestCount ?? 0,
    };

    onProgress?.({
      phase: 'saving_log',
      message: 'Mencatat status backup bulanan...',
      completedUnits: 2,
      totalUnits: 3,
    });

    await saveMonthlyBackupLogEntry(entry, existingHistory, actorUser);

    onProgress?.({
      phase: 'done',
      message: `Backup offline ${range.label} selesai diunduh!`,
      completedUnits: 3,
      totalUnits: 3,
    });

    const photoTargets = buildPressTestPhotoTargets(pressTestRecords);
    return {
      ok: true,
      entry,
      downloadedFilename: filenames.offlineZipFilename,
      pressTestRecordIds: pressTestRecords.map((r) => r.id),
      photoCount: photos.length,
      photoTargets,
    };
  } catch (err) {
    return {
      ok: false,
      pressTestRecordIds: [],
      error: formatCaughtError(
        err,
        'Gagal membuat file backup offline. Tidak ada data yang dihapus.'
      ),
    };
  }
}

export async function executeMonthlyDriveBackup(params: {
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
      pressTestRecordIds: [],
      error: 'Fitur backup Google Drive hanya dapat dijalankan oleh akun Admin.',
    };
  }

  const accessToken = getDriveAccessToken();
  if (!accessToken) {
    return {
      ok: false,
      pressTestRecordIds: [],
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
        emptyMonth: true,
        pressTestRecordIds: [],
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

    const prevEntry = existingHistory[range.yearMonth];
    const prevDeletedPhotos = prevEntry?.deletedPhotoCount ?? 0;
    const preservedPhotoCount =
      photos.length === 0 && prevDeletedPhotos > 0
        ? prevEntry?.photoCount ?? 0
        : Math.max(photos.length, prevDeletedPhotos > 0 ? prevEntry?.photoCount ?? 0 : 0);
    const entry: MonthlyBackupEntry = {
      yearMonth: range.yearMonth,
      backedUpAt: new Date().toISOString(),
      backedUpByEmail: getDriveConnectedEmail() || adminUser.email,
      backedUpByName: adminUser.fullName,
      backupMethod: 'gdrive',
      folderId: monthFolder.id,
      folderUrl:
        monthFolder.webViewLink ||
        `https://drive.google.com/drive/folders/${monthFolder.id}`,
      msReportCount: msReports.length,
      pressTestRecordCount: pressTestRecords.length,
      photoCount: preservedPhotoCount,
      deletedPhotoCount: prevDeletedPhotos,
      deletedPressTestCount: prevEntry?.deletedPressTestCount ?? 0,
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
      message: `Backup ${range.label} ke Google Drive selesai!`,
      completedUnits: totalUploadUnits,
      totalUnits: totalUploadUnits,
    });

    const photoTargets = buildPressTestPhotoTargets(pressTestRecords);
    return {
      ok: true,
      entry,
      pressTestRecordIds: pressTestRecords.map((r) => r.id),
      photoCount: photos.length,
      photoTargets,
    };
  } catch (err) {
    return {
      ok: false,
      pressTestRecordIds: [],
      error: formatCaughtError(
        err,
        'Backup ke Google Drive gagal. Data Press-Test di Firebase tetap aman dan tidak dihapus.'
      ),
    };
  }
}

export async function deleteMonthlyPressTestPhotosAfterBackup(params: {
  yearMonth: string;
  photoTargets?: readonly PressTestPhotoTarget[];
  actorUser: UserProfile;
  existingHistory: Record<string, MonthlyBackupEntry>;
}): Promise<{
  ok: boolean;
  updatedDocs: number;
  deletedPhotoCount: number;
  entry?: MonthlyBackupEntry;
  error?: string;
}> {
  const { yearMonth, actorUser, existingHistory } = params;

  if (actorUser.role !== 'admin' && actorUser.role !== 'supervisor') {
    return {
      ok: false,
      updatedDocs: 0,
      deletedPhotoCount: 0,
      error: 'Penghapusan foto Press-Test hanya dapat dilakukan oleh Supervisor atau Admin.',
    };
  }

  try {
    const range = getMonthDateRange(yearMonth);
    const targets =
      params.photoTargets !== undefined
        ? params.photoTargets
        : buildPressTestPhotoTargets(
            await loadFullMonthPressTestsForBackup(range.startDate, range.endDate)
          );

    const { updatedDocs, deletedPhotos } = await stripPressTestPhotosBatch(
      targets,
      actorUser
    );
    const prev = existingHistory[yearMonth];
    const computedDeleted = (prev?.deletedPhotoCount ?? 0) + deletedPhotos;
    const nextDeletedPhotos =
      deletedPhotos === 0 && prev && prev.photoCount > (prev.deletedPhotoCount ?? 0)
        ? prev.photoCount
        : computedDeleted;
    const updatedEntry: MonthlyBackupEntry = prev
      ? {
          ...prev,
          photoCount: Math.max(prev.photoCount, nextDeletedPhotos),
          deletedPhotoCount: nextDeletedPhotos,
        }
      : {
          yearMonth,
          backedUpAt: new Date().toISOString(),
          backedUpByEmail: actorUser.email,
          backedUpByName: actorUser.fullName,
          backupMethod: 'offline',
          msReportCount: 0,
          pressTestRecordCount: updatedDocs,
          photoCount: nextDeletedPhotos,
          deletedPhotoCount: nextDeletedPhotos,
          deletedPressTestCount: 0,
        };

    await saveMonthlyBackupLogEntry(updatedEntry, existingHistory, actorUser);
    return {
      ok: true,
      updatedDocs,
      deletedPhotoCount: deletedPhotos,
      entry: updatedEntry,
    };
  } catch (err) {
    return {
      ok: false,
      updatedDocs: 0,
      deletedPhotoCount: 0,
      error: formatCaughtError(
        err,
        'Gagal menghapus foto Press-Test bulan tersebut di Firebase.'
      ),
    };
  }
}

export async function loadMonthlyPressTestPhotoTargets(
  yearMonth: string
): Promise<{ targets: PressTestPhotoTarget[]; totalPhotos: number; error?: string }> {
  try {
    const range = getMonthDateRange(yearMonth);
    const records = await loadFullMonthPressTestsForBackup(
      range.startDate,
      range.endDate
    );
    const targets = buildPressTestPhotoTargets(records);
    const totalPhotos = targets.reduce((sum, t) => sum + t.photoCount, 0);
    return { targets, totalPhotos };
  } catch (err) {
    return {
      targets: [],
      totalPhotos: 0,
      error: formatCaughtError(err, 'Gagal membaca foto Press-Test bulan tersebut.'),
    };
  }
}

export async function markEmptyMonthBackupComplete(params: {
  yearMonth: string;
  actorUser: UserProfile;
  existingHistory: Record<string, MonthlyBackupEntry>;
}): Promise<{ ok: boolean; entry?: MonthlyBackupEntry; error?: string }> {
  const { yearMonth, actorUser, existingHistory } = params;
  if (!canAccessBackup(actorUser)) {
    return { ok: false, error: 'Akun tidak memiliki izin mencatat status backup.' };
  }

  try {
    const range = getMonthDateRange(yearMonth);
    const entry: MonthlyBackupEntry = {
      yearMonth: range.yearMonth,
      backedUpAt: new Date().toISOString(),
      backedUpByEmail: actorUser.email,
      backedUpByName: actorUser.fullName,
      backupMethod: 'offline',
      msReportCount: 0,
      pressTestRecordCount: 0,
      photoCount: 0,
      deletedPressTestCount: 0,
    };
    await saveMonthlyBackupLogEntry(entry, existingHistory, actorUser);
    return { ok: true, entry };
  } catch (err) {
    return {
      ok: false,
      error: formatCaughtError(err, 'Gagal mencatat konfirmasi bulan kosong.'),
    };
  }
}
