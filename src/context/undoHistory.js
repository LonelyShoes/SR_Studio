/**
 * Undo/redo dokumen BoQ yang aman untuk kolaborasi realtime (murni, tanpa React).
 *
 * Setiap edit lokal dicatat sebagai pasangan patch pada pohon dokumen (`stateToDoc`):
 *   forward  = path → nilai SESUDAH edit   (null = dihapus)
 *   backward = path → nilai SEBELUM edit
 *
 * Undo hanya membalik path yang nilainya MASIH sama dengan hasil edit kita. Bila pengguna lain
 * sudah mengubah path itu sesudahnya, path tersebut dilewati (tidak menimpa pekerjaan orang lain)
 * dan jumlahnya dilaporkan. Redo berlaku simetris. Perubahan dari server tidak pernah dicatat,
 * sehingga undo hanya membatalkan pekerjaan pengguna ini sendiri.
 *
 * Ketikan beruntun pada field yang sama (dalam `coalesceMs`) digabung menjadi satu langkah.
 */

import { applyPatch, diffTree, isEmptyPatch, isPlainObject, sanitizeTree, treeEqual } from '../services/cloud/tree.js';
import { describeRecords, summarizePatch, valueAtPath } from '../services/cloud/changes.js';
import { docToState, stateToDoc } from '../services/cloud/codec.js';
import { ensureOrder } from '../utils/normalize.js';

const CONTAINERS = new Set(['cats', 'items', 'queue']);

/** Record induk yang wajib ada agar `path` boleh diterapkan ('' = akar dokumen). */
export function anchorOf(path) {
  const segments = String(path).split('/');
  segments.pop();
  if (segments.length && CONTAINERS.has(segments[segments.length - 1])) segments.pop();
  return segments.join('/');
}

/**
 * Menerapkan patch hanya pada path yang record induknya masih ada, sehingga undo tidak pernah
 * menghidupkan setengah item yang sudah dihapus orang lain (record tanpa `order`).
 */
export function applyGuarded(tree, patch) {
  const safe = {};
  let dropped = 0;
  for (const path of Object.keys(patch || {})) {
    const anchor = anchorOf(path);
    if (anchor && !isPlainObject(valueAtPath(tree, anchor))) {
      dropped += 1;
      continue;
    }
    safe[path] = patch[path];
  }
  return { tree: isEmptyPatch(safe) ? tree : applyPatch(tree, safe), dropped, applied: Object.keys(safe).length };
}

const trees = new WeakMap();
/** Pohon dokumen dari state BoQ (dimemo per objek; state React tidak pernah dimutasi di tempat). */
export function treeOf(state) {
  if (!state || typeof state !== 'object') return undefined;
  if (!trees.has(state)) trees.set(state, sanitizeTree(stateToDoc(state)));
  return trees.get(state);
}

/**
 * Menerapkan patch dokumen ke state BoQ. Preferensi tampilan (kategori terbuka, libraryId)
 * dipertahankan dari `prev`. Mengembalikan `prev` apa adanya bila tidak ada yang berubah.
 */
export function applyDocPatch(prev, patch) {
  const tree = treeOf(prev);
  const result = applyGuarded(tree, patch);
  if (treeEqual(result.tree, tree)) return prev;
  return ensureOrder(docToState(result.tree, prev));
}

const SNAPSHOT_EMPTY = Object.freeze({ canUndo: false, canRedo: false, undoLabel: null, redoLabel: null, size: 0 });

export class UndoHistory {
  constructor({ limit = 100, coalesceMs = 1500, clock = () => Date.now() } = {}) {
    this.limit = limit;
    this.coalesceMs = coalesceMs;
    this.clock = clock;
    this.undoStack = [];
    this.redoStack = [];
    // Keadaan tumpukan sebelum setiap transaksi terakhir: updater React bisa dijalankan dua kali
    // (StrictMode / render ulang) — transaksi yang sama dicatat ulang dari keadaan sebelumnya.
    this.txLog = new Map();
    this.listeners = new Set();
    this.snapshot = SNAPSHOT_EMPTY;
  }

  subscribe = (listener) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  #changed() {
    const top = this.undoStack[this.undoStack.length - 1];
    const next = this.redoStack[this.redoStack.length - 1];
    const snapshot = {
      canUndo: Boolean(top),
      canRedo: Boolean(next),
      undoLabel: top?.label || null,
      redoLabel: next?.label || null,
      size: this.undoStack.length,
    };
    const same = Object.keys(snapshot).every((key) => snapshot[key] === this.snapshot[key]);
    if (same) return;
    this.snapshot = snapshot;
    for (const listener of [...this.listeners]) listener();
  }

  clear() {
    this.undoStack = [];
    this.redoStack = [];
    this.txLog.clear();
    this.#changed();
  }

  /**
   * Mencatat satu edit lokal.
   * @param {number} tx id transaksi (unik per pemanggilan `mutate`)
   * @param {object} before pohon dokumen sebelum edit
   * @param {object} after pohon dokumen sesudah edit
   */
  record(tx, before, after) {
    const logged = this.txLog.get(tx);
    if (logged) {
      this.undoStack = logged.undo;
      this.redoStack = logged.redo;
    } else {
      this.txLog.set(tx, { undo: this.undoStack, redo: this.redoStack });
      while (this.txLog.size > 50) this.txLog.delete(this.txLog.keys().next().value);
    }

    const forward = diffTree(before, after);
    if (isEmptyPatch(forward)) {
      this.#changed();
      return;
    }
    const backward = {};
    for (const path of Object.keys(forward)) backward[path] = valueAtPath(before, path) ?? null;
    const now = this.clock();
    const top = this.undoStack[this.undoStack.length - 1];
    const paths = Object.keys(forward);

    const sameTarget =
      top &&
      now - top.at < this.coalesceMs &&
      paths.length === Object.keys(top.forward).length &&
      paths.every((path) => path in top.forward && !isPlainObject(forward[path]) && !isPlainObject(top.forward[path]));

    if (sameTarget) {
      // Ketikan lanjutan pada field yang sama: nilai awal tetap, nilai akhir diperbarui.
      const merged = { ...top, tx, at: now, forward };
      const noop = paths.every((path) => treeEqual(merged.forward[path] ?? undefined, merged.backward[path] ?? undefined));
      this.undoStack = noop ? this.undoStack.slice(0, -1) : [...this.undoStack.slice(0, -1), merged];
    } else {
      const label = describeRecords(summarizePatch(before, forward));
      this.undoStack = [...this.undoStack, { tx, at: now, label, forward, backward }].slice(-this.limit);
    }
    this.redoStack = [];
    this.#changed();
  }

  #take(from, current, { expect, apply }) {
    const source = from === 'undo' ? this.undoStack : this.redoStack;
    const entry = source[source.length - 1];
    if (!entry) return null;
    const patch = {};
    let skipped = 0;
    for (const path of Object.keys(entry[expect])) {
      if (treeEqual(valueAtPath(current, path), entry[expect][path] ?? undefined)) patch[path] = entry[apply][path];
      else skipped += 1;
    }
    // Langkah dipindahkan walau sebagian dilewati: menekan undo lagi lanjut ke langkah sebelumnya.
    const moved = { ...entry, at: 0 }; // at: 0 → tidak pernah digabung dengan ketikan berikutnya
    if (from === 'undo') {
      this.undoStack = this.undoStack.slice(0, -1);
      this.redoStack = [...this.redoStack, moved];
    } else {
      this.redoStack = this.redoStack.slice(0, -1);
      this.undoStack = [...this.undoStack, moved];
    }
    this.txLog.clear();
    this.#changed();
    return { patch, skipped, total: Object.keys(entry[expect]).length, label: entry.label };
  }

  /** Mengambil langkah undo teratas terhadap pohon dokumen saat ini. */
  takeUndo(current) {
    return this.#take('undo', current, { expect: 'forward', apply: 'backward' });
  }

  takeRedo(current) {
    return this.#take('redo', current, { expect: 'backward', apply: 'forward' });
  }
}
