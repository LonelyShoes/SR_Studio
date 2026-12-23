import { useCallback, useEffect, useRef } from 'react';
import { buildRoute, parseRoute } from '../utils/routes';

/**
 * Menyelaraskan proyek & tab aktif dengan hash URL (`#/proyek/<id>/<tab>`):
 *   - tautan yang dibuka diterapkan setelah sesi, daftar proyek, dan izin per proyek siap;
 *   - setiap perpindahan proyek/tab menambah riwayat peramban → tombol Back/Forward berfungsi;
 *   - mengubah hash secara manual juga diterapkan.
 *
 * @param {object} options
 * @param {boolean} options.ready        sesi + Library + izin proyek sudah dimuat
 * @param {string|null} options.projectId proyek aktif
 * @param {string} options.tab           tab aktif
 * @param {(id: string) => boolean} options.hasProject
 * @param {(id: string) => void} options.openProject   membuka proyek (memilih tab bawaan sesuai peran)
 * @param {(tab: string, projectId: string|null) => boolean} options.canOpenTab
 * @param {(tab: string) => void} options.showTab       pindah tab tanpa pemeriksaan ulang
 * @param {(text: string, type?: string) => void} options.notify
 */
export function useUrlRoute({ ready, projectId, tab, hasProject, openProject, canOpenTab, showTab, notify }) {
  const latest = useRef(null);
  latest.current = { projectId, tab, hasProject, openProject, canOpenTab, showTab, notify };
  const pending = useRef(typeof window === 'undefined' ? null : parseRoute(window.location.hash));
  const initialized = useRef(false);
  const fromUrl = useRef(false);

  const apply = useCallback((route) => {
    const current = latest.current;
    if (!route.valid) return;
    let targetProject = current.projectId;
    if (route.projectId && route.projectId !== current.projectId) {
      if (!current.hasProject(route.projectId)) {
        current.notify('Proyek pada tautan tidak ditemukan, sudah dihapus, atau Anda belum punya akses.', 'error');
        return;
      }
      fromUrl.current = true;
      current.openProject(route.projectId);
      targetProject = route.projectId;
    }
    // Membuka proyek memilih tab bawaan peran, jadi tab pada tautan harus diterapkan lagi walau sama dengan tab semula.
    if (route.tab && (route.tab !== current.tab || targetProject !== current.projectId)) {
      if (current.canOpenTab(route.tab, targetProject)) {
        fromUrl.current = true;
        current.showTab(route.tab);
      } else {
        current.notify('Tab pada tautan khusus Editor — dibuka di tab yang tersedia untuk peran Anda.', 'info');
      }
    }
  }, []);

  // Tautan awal diterapkan sekali saat semuanya siap; tanpa tautan, keadaan sekarang dicatat ke URL.
  useEffect(() => {
    if (!ready || initialized.current) return;
    initialized.current = true;
    const route = pending.current;
    pending.current = null;
    if (route?.valid) apply(route);
    else window.history.replaceState(window.history.state, '', buildRoute({ projectId: latest.current.projectId, tab: latest.current.tab }));
  }, [ready, apply]);

  // Back/Forward & hash yang diketik manual.
  useEffect(() => {
    const onNavigate = () => {
      const route = parseRoute(window.location.hash);
      if (!initialized.current) {
        pending.current = route;
        return;
      }
      apply(route);
    };
    window.addEventListener('popstate', onNavigate);
    window.addEventListener('hashchange', onNavigate);
    return () => {
      window.removeEventListener('popstate', onNavigate);
      window.removeEventListener('hashchange', onNavigate);
    };
  }, [apply]);

  // Keadaan → URL (entri riwayat baru untuk navigasi pengguna, ganti entri untuk hasil tautan).
  useEffect(() => {
    if (!initialized.current) return;
    const hash = buildRoute({ projectId, tab });
    if (window.location.hash === hash) {
      fromUrl.current = false;
      return;
    }
    if (fromUrl.current) {
      window.history.replaceState(window.history.state, '', hash);
      fromUrl.current = false;
    } else {
      window.history.pushState(null, '', hash);
    }
  }, [projectId, tab]);
}
