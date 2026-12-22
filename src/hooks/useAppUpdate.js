import { useEffect, useState } from 'react';
import { engine } from '../context/cloudStore';
import { APP_VERSION, fetchDeployedVersion, isUpdateAvailable } from '../services/appUpdate';

const CHECK_INTERVAL_MS = 10 * 60 * 1000;

/**
 * Memeriksa rilis baru saat dibuka, tiap 10 menit, dan saat tab kembali terlihat.
 * @returns {string|null} versi baru yang tersedia
 */
export function useAppUpdate() {
  const [available, setAvailable] = useState(null);

  useEffect(() => {
    if (!import.meta.env.PROD || APP_VERSION === 'dev') return undefined;
    let stopped = false;
    const check = async () => {
      try {
        const deployed = await fetchDeployedVersion();
        if (stopped || !isUpdateAvailable(deployed)) return;
        setAvailable(deployed);
        // Ambil service worker baru juga agar muat ulang berikutnya langsung memakai rilis terbaru.
        navigator.serviceWorker?.getRegistration?.().then((registration) => registration?.update()).catch(() => {});
      } catch {
        // Offline / jaringan bermasalah → coba lagi nanti.
      }
    };
    check();
    const timer = setInterval(check, CHECK_INTERVAL_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Rilis baru tersedia → muat ulang otomatis saat tab disembunyikan dan tidak ada perubahan tertunda.
  useEffect(() => {
    if (!available) return undefined;
    const onHidden = () => {
      if (document.visibilityState !== 'hidden' || engine.getSnapshot().pending > 0) return;
      engine.commit();
      window.location.reload();
    };
    document.addEventListener('visibilitychange', onHidden);
    return () => document.removeEventListener('visibilitychange', onHidden);
  }, [available]);

  return available;
}
