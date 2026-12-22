/**
 * Instans tunggal SyncEngine untuk aplikasi + hook pembacanya.
 *
 * Status cloud (koneksi, pengguna online, log aktivitas, izin proyek) sengaja TIDAK dimasukkan ke
 * BoQContext: nilainya berubah sangat sering, dan memasukkannya ke context akan me-render
 * ulang seluruh kalkulator pada setiap perubahan. Komponen yang membutuhkannya berlangganan
 * langsung ke engine lewat `useCloud(selector)`.
 */

import { APP_VERSION } from '../services/appUpdate';
import { useSyncExternalStore } from 'react';
import { SyncEngine } from '../services/cloud/engine.js';
import { isAuthConfigured, MASTER_EMAIL, resolveDatabaseUrl } from '../services/cloud/config.js';
import { createFirebaseDriver } from '../services/cloud/drivers/firebaseDriver.js';
import { createAuthApi, loadFirebase } from '../services/cloud/firebaseApp.js';
import { AccessClient } from '../services/cloud/access.js';
import { AuthService } from '../services/cloud/auth.js';
import { defaultDisplayName, getClientId, getSessionId } from '../services/cloud/identity.js';
import { createLibraryCache } from '../services/storage/libraryCache.js';
import { localStore } from '../services/storage/localStore.js';
import { calculatorStore } from '../hooks/usePersistentCalculatorState.js';

const noop = () => {};

/** Jembatan ke provider React: diisi oleh BoQProvider saat mount. */
export const engineBridge = {
  identity: { id: getClientId(), uid: null, sessionId: getSessionId(), name: defaultDisplayName('client'), role: 'guest' },
  applyBoq: noop,
  applySchedule: noop,
  onDocChange: noop,
  notify: noop,
};

const firebase = () => loadFirebase(resolveDatabaseUrl(localStore.raw));

/**
 * Build uji browser (VITE_E2E_HARNESS=1): server memori + simulator aturan + akun tiruan.
 * Pada build biasa cabang ini dihapus Vite (nilai env diganti statis), jadi harness tidak ikut bundle.
 */
const harness =
  import.meta.env.VITE_E2E_HARNESS === '1'
    ? import('../services/cloud/testing/e2eHarness.js').then((module) => module.createHarness())
    : null;

/** Satu driver database untuk seluruh aplikasi (engine + pemeriksaan keanggotaan). */
let driverPromise = null;
export function getDriver() {
  if (harness) return harness.then((h) => h.driver);
  if (!driverPromise) {
    driverPromise = firebase()
      .then(createFirebaseDriver)
      .catch((error) => {
        driverPromise = null;
        throw error;
      });
  }
  return driverPromise;
}

let accessClient = null;
export async function getAccess() {
  if (!accessClient) accessClient = new AccessClient({ driver: await getDriver() });
  return accessClient;
}

export const authService = new AuthService({
  configured: harness ? true : isAuthConfigured(),
  loadApi: harness ? () => harness.then((h) => h.authApi) : () => firebase().then(createAuthApi),
  getAccess,
  ownerEmail: MASTER_EMAIL,
  store: localStore,
});

/** Status login & keanggotaan (lihat `AuthService`). */
export function useAuth() {
  return useSyncExternalStore(authService.subscribe, authService.getSnapshot, authService.getSnapshot);
}

export const engine = new SyncEngine({
  createDriver: getDriver,
  store: localStore,
  cache: createLibraryCache(),
  calcStore: calculatorStore,
  getIdentity: () => engineBridge.identity,
  hooks: {
    applyBoq: (updater) => engineBridge.applyBoq(updater),
    applySchedule: (updater) => engineBridge.applySchedule(updater),
    onDocChange: (docId, info) => engineBridge.onDocChange(docId, info),
    notify: (text, type) => engineBridge.notify(text, type),
  },
});

/** Konteks laporan error (versi, rute, peramban ringkas). */
function errorContext(kind) {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent.replace(/\s+/g, ' ').slice(0, 160) : '';
  return { kind, version: APP_VERSION, route: typeof location !== 'undefined' ? location.hash.slice(0, 200) : '', ua };
}
export const reportError = (error, kind = 'error') => engine.reportError(error, errorContext(kind));
if (typeof window !== 'undefined') {
  window.addEventListener('error', (event) => reportError(event.error || event.message, 'error'));
  window.addEventListener('unhandledrejection', (event) => reportError(event.reason, 'promise'));
}

const identity = (snapshot) => snapshot;

/**
 * Berlangganan ke status cloud. `selector` harus mengembalikan referensi yang stabil
 * (ambil satu field, jangan membuat objek baru) agar komponen hanya render saat field itu berubah.
 */
export function useCloud(selector = identity) {
  return useSyncExternalStore(
    engine.subscribe,
    () => selector(engine.getSnapshot()),
    () => selector(engine.getSnapshot())
  );
}

/** Label & warna status sinkronisasi untuk ditampilkan di UI. */
export function describeSyncPhase(phase, pending = 0) {
  switch (phase) {
    case 'synced':
      return { label: 'Realtime', detail: 'Semua perubahan tersimpan di cloud', tone: 'ok' };
    case 'syncing':
      return { label: 'Menyimpan…', detail: `${pending} perubahan sedang dikirim`, tone: 'busy' };
    case 'migrating':
      return { label: 'Menyiapkan…', detail: 'Menghubungkan & memeriksa data', tone: 'busy' };
    case 'connecting':
    case 'starting':
      return { label: 'Menghubungkan…', detail: 'Membuka koneksi ke cloud', tone: 'busy' };
    case 'offline':
      return {
        label: 'Offline',
        detail: pending > 0 ? `${pending} perubahan menunggu koneksi` : 'Perubahan disimpan di perangkat & dikirim saat online',
        tone: 'warn',
      };
    case 'error':
      return { label: 'Gangguan', detail: 'Sinkronisasi bermasalah, mencoba lagi…', tone: 'error' };
    default:
      return { label: 'Cloud', detail: '', tone: 'busy' };
  }
}
