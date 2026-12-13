import { describe, expect, it } from 'vitest';
import { createRulesEngine } from './rulesSimulator.js';

/** Memastikan simulator meniru semantik dasar Firebase yang diandalkan rules.test.js. */
describe('rulesSimulator', () => {
  const engine = createRulesEngine({
    rules: {
      '.read': false,
      '.write': false,
      open: { '.read': true, '.write': true, locked: { '.write': false } },
      users: {
        $uid: {
          '.read': 'auth != null && auth.uid == $uid',
          '.write': 'auth != null && auth.uid == $uid',
          '.validate': "newData.hasChildren(['name'])",
          name: { '.validate': 'newData.isString() && newData.val().length <= 5' },
        },
      },
      crash: { '.write': 'data.child(null).exists()' },
    },
  });
  const ctx = (uid) => ({ auth: uid ? { uid, token: {} } : null, now: 1000 });
  const write = (tree, patch, uid) => {
    const next = structuredClone(tree);
    for (const [path, value] of Object.entries(patch)) {
      const segments = path.split('/');
      let node = next;
      for (const segment of segments.slice(0, -1)) node = node[segment] ??= {};
      if (value === null) delete node[segments.at(-1)];
      else node[segments.at(-1)] = value;
    }
    return engine.canWrite(tree, next, Object.keys(patch), ctx(uid)).allowed;
  };

  it('akses menurun dari leluhur dan tidak bisa dicabut oleh aturan di bawahnya', () => {
    expect(engine.canRead({}, 'open/a/b', ctx())).toBe(true);
    expect(write({}, { 'open/locked/x': 1 })).toBe(true); // .write true di /open menang
    expect(engine.canRead({}, 'users', ctx('u1'))).toBe(false); // aturan anak tidak memberi akses ke atas
    expect(write({}, { other: 1 })).toBe(false);
  });

  it('variabel $wildcard, auth, dan validasi leluhur ikut dievaluasi', () => {
    expect(write({}, { 'users/u1': { name: 'Budi' } }, 'u1')).toBe(true);
    expect(write({}, { 'users/u1': { name: 'Budi' } }, 'u2')).toBe(false);
    expect(write({}, { 'users/u1': { name: 'Nama Terlalu Panjang' } }, 'u1')).toBe(false);
    // Menulis anak lain tanpa `name` melanggar .validate di leluhur (users/$uid).
    expect(write({}, { 'users/u1/age': 20 }, 'u1')).toBe(false);
    expect(write({ users: { u1: { name: 'Budi' } } }, { 'users/u1/age': 20 }, 'u1')).toBe(true);
    // Penghapusan tidak divalidasi.
    expect(write({ users: { u1: { name: 'Budi' } } }, { 'users/u1': null }, 'u1')).toBe(true);
  });

  it('ekspresi yang galat bernilai false', () => {
    expect(write({}, { crash: 1 })).toBe(false);
  });
});
