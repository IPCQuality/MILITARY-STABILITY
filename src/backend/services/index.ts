export {
  clearLegacyDemoStorage,
  extractPhotoUrlFromFirebaseUser,
  firebaseProjectConfig,
  handleFirestoreError,
  normalizeApprovalStatus,
  normalizePhotoUrl,
  normalizeUserRole,
  OperationType,
  PRIMARY_ADMIN_EMAIL,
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
  subscribeUsersForAdmin,
  updateUserApprovalByAdmin,
  type AdminManagedUser,
} from './adminService';

export {
  createBatchReportsFirebase,
  createReportFirebase,
  loadReportsFirebase,
  subscribeReportsFirebase,
  updateReportFirebase,
} from './reportService';

export { deleteReportFirebase } from './deleteReportService';

export {
  createOrUpdateProductVariantFirebase,
  deleteProductVariantFirebase,
  seedInitialVariantsToMasterData,
  subscribeProductVariantsFirebase,
} from './variantService';

