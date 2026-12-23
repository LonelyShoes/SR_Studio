/**
 * Dialog konfirmasi aplikasi (pengganti window.confirm / window.prompt).
 *
 *   if (!(await confirmDialog({ title: 'Hapus item?', message: '…', confirmLabel: 'Hapus', danger: true }))) return;
 *
 * Permintaan yang datang saat dialog lain terbuka mengantre. Tampilannya ada di components/common/ConfirmHost.jsx.
 */
let queue = [];
let nextId = 1;
const listeners = new Set();

const publish = (next) => {
  queue = next;
  for (const listener of listeners) listener();
};

export const subscribeConfirm = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Permintaan yang sedang tampil, atau null. */
export const currentConfirm = () => queue[0] || null;

const ask = (request) =>
  new Promise((resolve) => {
    publish([...queue, { ...request, id: nextId++, resolve }]);
  });

/**
 * @param {{ title: string, message?: string, confirmLabel?: string, cancelLabel?: string, danger?: boolean }} options
 * @returns {Promise<boolean>} true bila pengguna menyetujui
 */
export const confirmDialog = ({ title, message = '', confirmLabel = 'Lanjutkan', cancelLabel = 'Batal', danger = false }) =>
  ask({ title, message, confirmLabel, cancelLabel, danger });

/** Menampilkan teks untuk disalin manual (saat papan klip ditolak browser). */
export const copyDialog = ({ title, value }) => ask({ title, message: '', copyValue: value, confirmLabel: 'Tutup', cancelLabel: '', danger: false });

/** Menjawab permintaan `id`; jawaban ganda diabaikan. */
export const settleConfirm = (id, answer) => {
  const request = queue.find((entry) => entry.id === id);
  if (!request) return;
  publish(queue.filter((entry) => entry.id !== id));
  request.resolve(answer);
};
