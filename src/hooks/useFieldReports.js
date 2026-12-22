import { useEffect, useState } from 'react';
import { engine, useCloud } from '../context/cloudStore';

const EMPTY = Object.freeze([]);

/**
 * Laporan lapangan proyek `docId` (realtime, terbaru di depan).
 * @returns {{ reports: Array<object>, loading: boolean, error: string }}
 */
export function useFieldReports(docId) {
  const ready = useCloud((snapshot) => snapshot.ready);
  const [state, setState] = useState({ docId: null, reports: EMPTY, error: '' });

  useEffect(() => {
    if (!ready || !docId) return undefined;
    let stop = () => {};
    try {
      stop = engine.watchFieldReports(
        docId,
        (reports) => setState({ docId, reports, error: '' }),
        (error) => setState({ docId, reports: EMPTY, error: error?.message || String(error) })
      );
    } catch (error) {
      queueMicrotask(() => setState({ docId, reports: EMPTY, error: error?.message || String(error) }));
    }
    return () => stop();
  }, [ready, docId]);

  if (!docId) return { reports: EMPTY, loading: false, error: '' };
  if (state.docId !== docId) return { reports: EMPTY, loading: true, error: '' };
  return { reports: state.reports, loading: false, error: state.error };
}
