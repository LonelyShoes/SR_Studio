import { useEffect, useState } from 'react';
import { engine, useCloud } from '../context/cloudStore';

const EMPTY = Object.freeze({});

/**
 * Catatan pengadaan proyek `docId` (realtime): { [kunciMaterial]: catatan mentah }.
 * @returns {{ records: object, loading: boolean, error: string }}
 */
export function useProcurement(docId) {
  const ready = useCloud((snapshot) => snapshot.ready);
  const [state, setState] = useState({ docId: null, records: EMPTY, error: '' });

  useEffect(() => {
    if (!ready || !docId) return undefined;
    let stop = () => {};
    try {
      stop = engine.watchProcurement(
        docId,
        (records) => setState({ docId, records, error: '' }),
        (error) => setState({ docId, records: EMPTY, error: error?.message || String(error) })
      );
    } catch (error) {
      queueMicrotask(() => setState({ docId, records: EMPTY, error: error?.message || String(error) }));
    }
    return () => stop();
  }, [ready, docId]);

  if (!docId) return { records: EMPTY, loading: false, error: '' };
  if (state.docId !== docId) return { records: EMPTY, loading: true, error: '' };
  return { records: state.records, loading: false, error: state.error };
}
