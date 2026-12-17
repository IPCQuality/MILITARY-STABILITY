import {
  createUserWithEmailAndPassword,
  getAdditionalUserInfo,
  GoogleAuthProvider,
  linkWithPopup,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromCache,
  serverTimestamp,
  setDoc,
  updateDoc,
  type DocumentData,
} from 'firebase/firestore';
import type { ApprovalStatus, UserProfile, UserRole } from '../../shared/types/handover';
import { extractOAuthErrorFromUrl, mapAuthErrorMessage } from '../../domain/handover/handoverLogic';
import { auth, db } from '../config/firebase';
import {
  clearCachedUserProfile,
  extractPhotoUrlFromFirebaseUser,
  formatCaughtError,
  handleFirestoreError,
  isFirestoreOfflineError,
  normalizeApprovalStatus,
  normalizePhotoUrl,
  normalizeUserRole,
  OperationType,
  PRIMARY_ADMIN_EMAIL,
  readCachedUserProfile,
  saveCachedUserProfile,
} from './firebaseShared';

export { extractOAuthErrorFromUrl, mapAuthErrorMessage };

async function resolveFirebaseUserPhotoUrl(
  firebaseUser: User,
  explicitPhotoUrl?: string | null,
  forceTokenRefresh = false
): Promise<string | null> {
  let resolved = extractPhotoUrlFromFirebaseUser(firebaseUser, explicitPhotoUrl);

  if (!resolved) {
    try {
      const tokenRes = await firebaseUser.getIdTokenResult(forceTokenRefresh);
      const claimPic = tokenRes?.claims?.picture;
      resolved = normalizePhotoUrl(claimPic);
    } catch {
      // ignore token inspection errors
    }
  }

  if (resolved && normalizePhotoUrl(firebaseUser.photoURL) !== resolved) {
    await updateProfile(firebaseUser, { photoURL: resolved }).catch(() => undefined);
  }

  return resolved;
}

export async function ensureFirebaseUserProfile(
  firebaseUser: User,
  overrideFullName?: string,
  overridePhotoUrl?: string | null,
  options?: { forceRefresh?: boolean }
): Promise<UserProfile> {
  const userEmail = (firebaseUser.email ?? '').trim();
  const isPrimaryAdmin =
    Boolean(firebaseUser.emailVerified) &&
    userEmail.toLowerCase() === PRIMARY_ADMIN_EMAIL;

  const fallbackName = (
    overrideFullName ||
    firebaseUser.displayName ||
    userEmail.split('@')[0] ||
    'Pengawas'
  )
    .trim()
    .slice(0, 120) || 'Pengawas';

  const authPhotoUrl = await resolveFirebaseUserPhotoUrl(firebaseUser, overridePhotoUrl);

  const cachedFreshProfile = readCachedUserProfile(firebaseUser.uid);
  if (
    !options?.forceRefresh &&
    !overrideFullName &&
    !overridePhotoUrl &&
    cachedFreshProfile &&
    cachedFreshProfile.approvalStatus === 'approved'
  ) {
    return {
      ...cachedFreshProfile,
      role: isPrimaryAdmin ? 'admin' : cachedFreshProfile.role,
      canEditAll: isPrimaryAdmin ? true : cachedFreshProfile.canEditAll,
      photoURL: authPhotoUrl ?? normalizePhotoUrl(cachedFreshProfile.photoURL) ?? null,
    };
  }

  const userPath = `users/${firebaseUser.uid}`;
  const userRef = doc(db, 'users', firebaseUser.uid);

  let snapData: DocumentData | undefined;
  let cachedSnapData: DocumentData | undefined;
  if (!options?.forceRefresh) {
    try {
      const cachedSnap = await getDocFromCache(userRef);
      if (cachedSnap.exists()) {
        cachedSnapData = cachedSnap.data();
      }
    } catch {
      // Not in Firestore IndexedDB cache yet
    }
  }

  const cachedLocalProfile = readCachedUserProfile(firebaseUser.uid, { allowExpired: true });
  const hasFastFallback = Boolean(cachedSnapData || cachedLocalProfile || isPrimaryAdmin);

  try {
    const getPromise = getDoc(userRef);
    const snap =
      !options?.forceRefresh && hasFastFallback
        ? await Promise.race([
            getPromise,
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
          ])
        : await getPromise;

    if (snap) {
      snapData = snap.exists() ? snap.data() : undefined;
    } else if (cachedSnapData) {
      snapData = cachedSnapData;
    } else if (cachedLocalProfile) {
      return {
        ...cachedLocalProfile,
        photoURL: authPhotoUrl ?? normalizePhotoUrl(cachedLocalProfile.photoURL) ?? null,
      };
    } else if (isPrimaryAdmin) {
      return {
        id: firebaseUser.uid,
        email: userEmail,
        fullName: fallbackName,
        role: 'admin',
        canEditAll: true,
        approvalStatus: 'approved',
        photoURL: authPhotoUrl,
      };
    }
  } catch (err) {
    if (isFirestoreOfflineError(err)) {
      if (cachedSnapData) {
        snapData = cachedSnapData;
      }

      if (!snapData) {
        if (cachedLocalProfile) {
          return {
            ...cachedLocalProfile,
            photoURL: authPhotoUrl ?? normalizePhotoUrl(cachedLocalProfile.photoURL) ?? null,
          };
        }
        if (isPrimaryAdmin) {
          return {
            id: firebaseUser.uid,
            email: userEmail,
            fullName: fallbackName,
            role: 'admin',
            canEditAll: true,
            approvalStatus: 'approved',
            photoURL: authPhotoUrl,
          };
        }
      }
    }

    if (!snapData) {
      handleFirestoreError(err, OperationType.GET, userPath);
    }
  }

  if (snapData) {
    const existingRole = normalizeUserRole(String(snapData.role ?? 'pengawas'));
    const effectiveRole: UserRole = isPrimaryAdmin ? 'admin' : existingRole;
    const approvalStatus = normalizeApprovalStatus(
      typeof snapData.approvalStatus === 'string' ? snapData.approvalStatus : undefined,
      isPrimaryAdmin
    );
    const storedPhotoUrl = normalizePhotoUrl(snapData.photoURL);
    const effectivePhotoUrl =
      authPhotoUrl ?? storedPhotoUrl ?? normalizePhotoUrl(cachedLocalProfile?.photoURL) ?? null;

    if (authPhotoUrl && authPhotoUrl !== storedPhotoUrl) {
      void updateDoc(userRef, {
        photoURL: authPhotoUrl,
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }

    const resolvedProfile: UserProfile = {
      id: firebaseUser.uid,
      email: String(snapData.email || userEmail),
      fullName: String(snapData.fullName || fallbackName),
      role: effectiveRole,
      canEditAll: Boolean(snapData.canEditAll) || isPrimaryAdmin || effectiveRole !== 'pengawas',
      approvalStatus,
      photoURL: effectivePhotoUrl,
    };
    saveCachedUserProfile(resolvedProfile);
    return resolvedProfile;
  }

  const initialRole: UserRole = isPrimaryAdmin ? 'admin' : 'pengawas';
  const initialCanEditAll = isPrimaryAdmin;
  const initialApprovalStatus: ApprovalStatus = isPrimaryAdmin ? 'approved' : 'pending';

  try {
    await setDoc(userRef, {
      id: firebaseUser.uid,
      email: userEmail.slice(0, 200),
      fullName: fallbackName,
      role: initialRole,
      canEditAll: initialCanEditAll,
      approvalStatus: initialApprovalStatus,
      ...(authPhotoUrl ? { photoURL: authPhotoUrl } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, userPath);
  }

  const createdProfile: UserProfile = {
    id: firebaseUser.uid,
    email: userEmail,
    fullName: fallbackName,
    role: initialRole,
    canEditAll: initialCanEditAll,
    approvalStatus: initialApprovalStatus,
    photoURL: authPhotoUrl,
  };
  saveCachedUserProfile(createdProfile);
  return createdProfile;
}

export async function signInWithGoogleFirebase(): Promise<{
  user?: UserProfile;
  error?: string;
}> {
  const provider = new GoogleAuthProvider();
  provider.addScope('profile');
  provider.addScope('email');
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const cred = await signInWithPopup(auth, provider);
    const additionalInfo = getAdditionalUserInfo(cred);
    const profileObj = additionalInfo?.profile as Record<string, unknown> | undefined;
    const explicitPic = typeof profileObj?.picture === 'string' ? profileObj.picture : null;
    const profile = await ensureFirebaseUserProfile(cred.user, undefined, explicitPic);
    return { user: profile };
  } catch (err) {
    return { error: formatCaughtError(err, 'Gagal login menggunakan Google.') };
  }
}

export async function syncGoogleProfilePhotoFirebase(): Promise<{
  user?: UserProfile;
  error?: string;
}> {
  const current = auth.currentUser;
  if (!current) {
    return { error: 'Sesi pengguna tidak ditemukan.' };
  }

  try {
    await current.reload().catch(() => undefined);
    let resolvedPhoto = await resolveFirebaseUserPhotoUrl(current, null, true);

    if (!resolvedPhoto) {
      const provider = new GoogleAuthProvider();
      provider.addScope('profile');
      provider.addScope('email');
      provider.setCustomParameters({
        prompt: 'select_account',
        ...(current.email ? { login_hint: current.email } : {}),
      });

      let cred;
      try {
        cred = await linkWithPopup(current, provider);
      } catch (linkErr) {
        const code =
          typeof linkErr === 'object' && linkErr !== null && 'code' in linkErr
            ? String((linkErr as { code?: unknown }).code ?? '')
            : '';
        if (
          code === 'auth/provider-already-linked' ||
          code === 'auth/credential-already-in-use'
        ) {
          cred = await reauthenticateWithPopup(current, provider);
        } else {
          throw linkErr;
        }
      }

      const additionalInfo = getAdditionalUserInfo(cred);
      const profileObj = additionalInfo?.profile as Record<string, unknown> | undefined;
      const explicitPic = typeof profileObj?.picture === 'string' ? profileObj.picture : null;
      resolvedPhoto = await resolveFirebaseUserPhotoUrl(cred.user, explicitPic, true);
    }

    if (!resolvedPhoto) {
      return {
        error: 'Akun Google tidak mengembalikan foto profil publik. Pastikan akun Google memiliki foto profil.',
      };
    }

    const updatedProfile = await ensureFirebaseUserProfile(
      auth.currentUser ?? current,
      undefined,
      resolvedPhoto
    );
    return { user: updatedProfile };
  } catch (err) {
    return {
      error: formatCaughtError(err, 'Gagal menyinkronkan foto profil Google.'),
    };
  }
}

export async function signInFirebase(
  email: string,
  password: string
): Promise<{ user?: UserProfile; error?: string }> {
  try {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    if (!cred.user.emailVerified) {
      await sendEmailVerification(cred.user).catch(() => undefined);
      await signOut(auth);
      return {
        error:
          'Email akun Anda belum diverifikasi. Kami telah mengirim ulang email verifikasi; cek inbox Anda lalu login kembali.',
      };
    }
    const profile = await ensureFirebaseUserProfile(cred.user);
    return { user: profile };
  } catch (err) {
    return { error: formatCaughtError(err, 'Gagal login.') };
  }
}

export async function signUpFirebase(params: {
  email: string;
  password: string;
  fullName: string;
}): Promise<{ user?: UserProfile; needsEmailConfirm?: boolean; error?: string }> {
  try {
    const cred = await createUserWithEmailAndPassword(
      auth,
      params.email.trim(),
      params.password
    );
    const trimmedName = params.fullName.trim().slice(0, 120);
    if (trimmedName) {
      await updateProfile(cred.user, { displayName: trimmedName }).catch(() => undefined);
    }

    if (!cred.user.emailVerified) {
      await sendEmailVerification(cred.user).catch(() => undefined);
      await signOut(auth);
      return { needsEmailConfirm: true };
    }

    const profile = await ensureFirebaseUserProfile(cred.user, trimmedName);
    return { user: profile };
  } catch (err) {
    return { error: formatCaughtError(err, 'Gagal membuat akun baru.') };
  }
}

export async function resetPasswordFirebase(
  email: string
): Promise<{ ok: boolean; error?: string }> {
  const trimmed = email.trim();
  if (!trimmed) {
    return { ok: false, error: 'Masukkan alamat email terlebih dahulu.' };
  }
  try {
    await sendPasswordResetEmail(auth, trimmed);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: formatCaughtError(err, 'Gagal mengirim email reset kata sandi.'),
    };
  }
}

export async function signOutFirebase(): Promise<void> {
  clearCachedUserProfile();
  await signOut(auth);
}
