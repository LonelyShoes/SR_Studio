/**
 * Satu instans Firebase App untuk Authentication + Realtime Database.
 *
 * Keduanya WAJIB berbagi app yang sama: SDK database mengambil token login dari komponen auth
 * milik app tersebut, sehingga setiap baca/tulis membawa identitas pengguna yang diperiksa oleh
 * Security Rules. SDK dimuat secara lazy agar tidak membebani bundle awal.
 *
 * Auth diinisialisasi TANPA popup/redirect resolver (hanya email + kata sandi), sehingga tidak
 * ada iframe/skrip pihak ketiga yang dimuat dan CSP cukup mengizinkan endpoint REST Google.
 */

import { FIREBASE_AUTH_CONFIG } from './config.js';

let loading = null;

/** @returns {Promise<{ app, auth, authSdk, database, dbSdk, databaseUrl }>} */
export function loadFirebase(databaseUrl) {
  if (!loading) {
    loading = (async () => {
      const [appSdk, dbSdk, authSdk] = await Promise.all([
        import('@firebase/app'),
        import('@firebase/database'),
        import('@firebase/auth'),
      ]);
      const app = appSdk.initializeApp({ ...FIREBASE_AUTH_CONFIG, databaseURL: databaseUrl }, 'sr-studio');
      const auth = authSdk.initializeAuth(app, {
        persistence: [authSdk.indexedDBLocalPersistence, authSdk.browserLocalPersistence],
      });
      auth.languageCode = 'id';
      const database = dbSdk.getDatabase(app);
      return { app, auth, authSdk, database, dbSdk, databaseUrl };
    })().catch((error) => {
      loading = null; // izinkan percobaan ulang (mis. chunk gagal diunduh saat offline)
      throw error;
    });
  }
  return loading;
}

/**
 * Adaptor tipis Firebase Auth untuk `AuthService` (agar logikanya bisa diuji tanpa SDK).
 * @param {Awaited<ReturnType<typeof loadFirebase>>} firebase
 */
export function createAuthApi({ auth, authSdk: sdk }) {
  const describe = (user) =>
    user
      ? { uid: user.uid, email: user.email || '', emailVerified: Boolean(user.emailVerified), displayName: user.displayName || '' }
      : null;

  return {
    onUserChanged: (callback) => sdk.onAuthStateChanged(auth, (user) => callback(describe(user))),
    currentUser: () => describe(auth.currentUser),
    async signIn(email, password) {
      await sdk.signInWithEmailAndPassword(auth, email, password);
    },
    async signUp(email, password, displayName) {
      const { user } = await sdk.createUserWithEmailAndPassword(auth, email, password);
      if (displayName) await sdk.updateProfile(user, { displayName });
      await sdk.sendEmailVerification(user);
    },
    async sendVerification() {
      if (auth.currentUser) await sdk.sendEmailVerification(auth.currentUser);
    },
    /** Memuat ulang status akun + memaksa token baru (klaim `email_verified` terbaru untuk Rules). */
    async refresh() {
      const user = auth.currentUser;
      if (!user) return null;
      await sdk.reload(user);
      await user.getIdToken(true);
      return describe(auth.currentUser);
    },
    async updateDisplayName(displayName) {
      if (auth.currentUser) await sdk.updateProfile(auth.currentUser, { displayName });
    },
    resetPassword: (email) => sdk.sendPasswordResetEmail(auth, email),
    // Tautan email (verifikasi / atur ulang sandi) ditangani halaman aplikasi sendiri, memakai
    // API key Web app — halaman bawaan Firebase membawa key dari tautan yang ditolak API.
    applyActionCode: (code) => sdk.applyActionCode(auth, code),
    verifyPasswordResetCode: (code) => sdk.verifyPasswordResetCode(auth, code),
    confirmPasswordReset: (code, password) => sdk.confirmPasswordReset(auth, code, password),
    signOut: () => sdk.signOut(auth),
  };
}
