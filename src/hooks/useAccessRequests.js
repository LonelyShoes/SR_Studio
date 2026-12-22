import { useEffect, useState } from 'react';
import { getAccess } from '../context/cloudStore';

const EMPTY = Object.freeze({ joins: [], projects: [], own: [], loaded: false });

/**
 * Permintaan akses yang relevan untuk akun ini (realtime):
 *   - Master: permintaan bergabung (`requests`) + permintaan akses proyek semua anggota;
 *   - anggota lain: permintaan akses proyek miliknya sendiri.
 * `loaded` = semua daftar sudah diterima sekali (untuk membedakan "kosong" dari "belum dimuat").
 */
export function useAccessRequests({ uid, isMaster, enabled = true }) {
  const [state, setState] = useState({ key: null, joins: [], projects: [], own: [], got: {} });
  const key = enabled && uid ? `${uid}:${isMaster ? 'm' : 'u'}` : null;

  useEffect(() => {
    if (!key) return undefined;
    let cancelled = false;
    let stops = [];
    getAccess()
      .then((access) => {
        if (cancelled) return;
        const onError = () => {};
        // Pergantian akun: data akun sebelumnya tidak terbawa.
        const update = (field, value) =>
          setState((current) => {
            const base = current.key === key ? current : { joins: [], projects: [], own: [], got: {} };
            return { ...base, key, [field]: value, got: { ...base.got, [field]: true } };
          });
        stops = isMaster
          ? [access.watchRequests((joins) => update('joins', joins), onError), access.watchProjectRequests((projects) => update('projects', projects), onError)]
          : [access.watchOwnProjectRequests(uid, (own) => update('own', own), onError)];
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      stops.forEach((stop) => stop());
    };
  }, [key, uid, isMaster]);

  if (state.key !== key) return EMPTY;
  const loaded = isMaster ? Boolean(state.got.joins && state.got.projects) : Boolean(state.got.own);
  return { joins: state.joins, projects: state.projects, own: state.own, loaded };
}
