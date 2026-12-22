import { useEffect, useRef } from 'react';
import { engine, useCloud } from '../context/cloudStore';
import { getClientId } from '../services/cloud/identity';
import { freshItems } from '../utils/notifications';

/**
 * Perubahan RAB dari perangkat lain pada dokumen aktif (umpan riwayat perubahan item, 20 terakhir).
 * Entri yang sudah ada saat mulai berlangganan tidak diumumkan; entri gabungan yang diperbarui dihitung baru.
 * @param {{ docId: string|null, onChanges: (entries: Array) => void }} options
 */
export function useRemoteChanges({ docId, onChanges }) {
  const ready = useCloud((snapshot) => snapshot.ready);
  const callback = useRef(onChanges);
  callback.current = onChanges;

  useEffect(() => {
    if (!ready || !docId) return undefined;
    const me = getClientId();
    let seen = null;
    let stop = () => {};
    try {
      stop = engine.watchChangeHistory(
        docId,
        (entries) => {
          const result = freshItems(seen, entries, (entry) => `${entry.id}:${entry.at}`);
          seen = result.seen;
          const remote = result.fresh.filter((entry) => entry.by?.id && entry.by.id !== me);
          if (remote.length) callback.current(remote);
        },
        () => {},
        { limit: 20 }
      );
    } catch {
      /* belum tersambung */
    }
    return () => stop();
  }, [ready, docId]);
}
