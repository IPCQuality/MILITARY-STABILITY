export {
  attemptFirestoreClientRecovery,
  clearCachedUserProfile,
  clearLegacyDemoStorage,
  extractPhotoUrlFromFirebaseUser,
  firebaseProjectConfig,
  handleFirestoreError,
  isFirestoreInternalAssertionError,
  normalizeApprovalStatus,
  normalizePhotoUrl,
  normalizeUserRole,
  OperationType,
  PRIMARY_ADMIN_EMAIL,
  saveCachedUserProfile,
  testFirestoreConnection,
  WORKSPACE_ID,
  type FirestoreErrorInfo,
} from './firebaseShared';

export {
  ensureFirebaseUserProfile,
  extractOAuthErrorFromUrl,
  mapAuthErrorMessage,
  resetPasswordFirebase,
  signInFirebase,
  signInWithGoogleFirebase,
  signOutFirebase,
  signUpFirebase,
  syncGoogleProfilePhotoFirebase,
} from './authService';

export {
  getPendingUsersCountForAdmin,
  loadUsersForAdminFirebase,
  subscribeUsersForAdmin,
  updateUserApprovalByAdmin,
  type AdminManagedUser,
} from './adminService';

export {
  createBatchReportsFirebase,
  createReportFirebase,
  loadDashboardReportsFirebase,
  loadExportReportsCacheFirstFirebase,
  loadHistoryReportsCacheFirstFirebase,
  loadReportsFirebase,
  queryHistoryReportsFirebase,
  saveRoutineEscalationFirebase,
  subscribeDashboardReportsFirebase,
  subscribeRecentDashboardDeltaFirebase,
  updateReportFirebase,
  type TargetedReportQueryOptions,
  type TargetedReportQueryResult,
} from './reportService';

export { deleteReportFirebase } from './deleteReportService';

export {
  createOrUpdateProductVariantFirebase,
  deleteProductVariantFirebase,
  invalidateProductVariantsCache,
  loadProductVariantsFirebase,
  seedInitialVariantsToMasterData,
} from './variantService';

export {
  backfillActiveCasesIfNeeded,
  subscribeActiveCasesFirebase,
} from './activeCaseService';

export {
  createOrUpdateMachineFirebase,
  deleteMachineFirebase,
  invalidateMachinesCache,
  loadMachinesFirebase,
} from './machineService';

export {
  createPressTestFirebase,
  deletePressTestFirebase,
  loadPressTestsByDateRangeFirebase,
  subscribePressTestsByDateRangeFirebase,
  updatePressTestFirebase,
} from './pressTestService';

export {
  flushOfflineQueue,
  getPendingMsReportsLocal,
  getPendingPressTestsLocal,
  isDeviceOffline,
  notifyOfflineSyncChanged,
  subscribeOfflineSync,
  type FlushOfflineResult,
  type OfflineSyncSnapshot,
} from './offlineSyncService';

export {
  clearDriveSession,
  connectAdminGoogleDriveFirebase,
  DriveAuthExpiredError,
  getDriveAccessToken,
  getDriveConnectedEmail,
  hasDriveConnection,
} from './googleDriveService';

export {
  deleteMonthlyPressTestPhotosAfterBackup,
  executeMonthlyDriveBackup,
  executeMonthlyOfflineBackup,
  loadFullMonthPressTestsForBackup,
  loadFullMonthReportsForBackup,
  loadMonthEndActivitySignal,
  loadMonthlyBackupHistory,
  loadMonthlyBackupHistoryAdmin,
  loadMonthlyBackupPreview,
  loadMonthlyPressTestPhotoTargets,
  markEmptyMonthBackupComplete,
  type MonthlyBackupExecutionResult,
  type MonthlyBackupPreview,
  type MonthlyBackupProgress,
  type PressTestPhotoTarget,
} from './backupService';
