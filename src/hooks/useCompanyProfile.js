import { useEffect, useState } from 'react';
import { engine, useCloud } from '../context/cloudStore';
import { DEFAULT_COMPANY, DEFAULT_LOGO_URL, normalizeCompany } from '../utils/company';

const DEFAULT_PROFILE = Object.freeze(normalizeCompany(DEFAULT_COMPANY));

/** Sumber gambar logo kop (logo unggahan atau logo bawaan aplikasi). */
export const logoSrc = (company) => company?.logo || DEFAULT_LOGO_URL;

/**
 * Profil perusahaan workspace (kop surat, penanda tangan, penomoran). Selama belum tersambung/belum
 * diatur, nilai bawaan dipakai.
 * @returns {{ company: object, stored: boolean, loaded: boolean }}
 */
export function useCompanyProfile() {
  const ready = useCloud((snapshot) => snapshot.ready);
  const [state, setState] = useState({ company: DEFAULT_PROFILE, stored: false, loaded: false });

  useEffect(() => {
    if (!ready) return undefined;
    let stop = () => {};
    try {
      stop = engine.watchCompany(
        ({ company, stored }) => setState({ company, stored, loaded: true }),
        () => setState((current) => ({ ...current, loaded: true }))
      );
    } catch {
      /* belum tersambung → bawaan */
    }
    return () => stop();
  }, [ready]);

  return state;
}

/**
 * Nomor dokumen yang sudah terbit untuk satu proyek (terbaru di depan), per jenis.
 * @returns {Array<{ id, type, number, seq, date, by }>}
 */
export function useIssuedDocs(projectId) {
  const ready = useCloud((snapshot) => snapshot.ready);
  const [state, setState] = useState({ projectId: null, list: [] });

  useEffect(() => {
    if (!ready || !projectId) return undefined;
    let stop = () => {};
    try {
      stop = engine.watchIssuedDocs((list) => setState({ projectId, list }), () => {}, { projectId });
    } catch {
      /* belum tersambung */
    }
    return () => stop();
  }, [ready, projectId]);

  return state.projectId === projectId ? state.list : [];
}
