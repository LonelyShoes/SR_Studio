/**
 * Laporan error klien ke `errors/<id>` (tambah-saja oleh anggota, dibaca & dibersihkan Master).
 */
import { decodeKey, paths } from './keys.js';
import { isPlainObject, sanitizeTree } from './tree.js';

const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');

export function decodeErrorEntry(id, raw) {
  const source = isPlainObject(raw) ? raw : {};
  return {
    id,
    at: Number(source.at) || 0,
    message: text(source.message, 500),
    stack: text(source.stack, 2000),
    kind: text(source.kind, 20) || 'error',
    version: text(source.version, 20),
    route: text(source.route, 200),
    ua: text(source.ua, 200),
    uid: text(source.uid, 128),
    name: text(source.name, 80),
  };
}

export class MonitorClient {
  /** @param {{ workspace: import('./workspace.js').WorkspaceClient }} options */
  constructor({ workspace }) {
    this.workspace = workspace;
    this.driver = workspace.driver;
  }

  report({ message, stack, kind, version, route, ua }) {
    const who = this.workspace.who();
    if (!who.uid) return Promise.resolve();
    const id = this.driver.newId();
    return this.driver.write({
      [this.workspace.abs(paths.errorEntry(id))]: sanitizeTree({
        at: this.driver.timestamp,
        message: text(message, 500) || 'Error tanpa pesan',
        stack: text(stack, 2000) || undefined,
        kind: text(kind, 20) || 'error',
        version: text(version, 20) || undefined,
        route: text(route, 200) || undefined,
        ua: text(ua, 200) || undefined,
        uid: who.uid,
        name: text(who.name, 80) || undefined,
      }),
    });
  }

  /** Master: error terbaru (maks. `limit`). */
  watch(callback, onError, { limit = 300 } = {}) {
    return this.driver.listen(
      this.workspace.abs(paths.errors),
      (value) => {
        const list = isPlainObject(value) ? Object.keys(value).map((key) => decodeErrorEntry(decodeKey(key), value[key])) : [];
        list.sort((a, b) => b.at - a.at);
        callback(list);
      },
      onError,
      { limitToLast: limit }
    );
  }

  remove(ids) {
    const patch = {};
    for (const id of ids) patch[this.workspace.abs(paths.errorEntry(id))] = null;
    return Object.keys(patch).length ? this.driver.write(patch) : Promise.resolve();
  }

  /** Master: membuang error yang lebih tua dari masa simpan (100 tertua per panggilan). */
  async prune(retentionMs, now = this.driver.now()) {
    const oldest = await this.driver.readOldest(this.workspace.abs(paths.errors), 100);
    const stale = Object.keys(oldest || {}).filter((key) => (Number(oldest[key]?.at) || 0) < now - retentionMs);
    if (stale.length) await this.remove(stale.map((key) => decodeKey(key)));
    return stale.length;
  }
}
