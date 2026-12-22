/**
 * Simulator Firebase Realtime Database Security Rules untuk pengujian (bukan untuk produksi).
 *
 * Meniru semantik yang dipakai aturan SR Studio:
 *   - `.read` / `.write` menurun: akses diberikan bila aturan di lokasi itu ATAU leluhurnya bernilai
 *     true; aturan di bawah lokasi tidak pernah dipakai untuk memberi akses ke atas.
 *   - `.validate` dievaluasi untuk lokasi yang ditulis, semua leluhurnya, dan seluruh turunan yang
 *     ditulis — hanya bila nilai barunya ada (penghapusan tidak divalidasi).
 *   - Update multi-path: setiap path dicek terpisah, tetapi `newData` adalah pohon SETELAH seluruh
 *     update diterapkan; satu path ditolak → seluruh update ditolak.
 *   - Variabel `$wildcard`, `auth`, `now`, `root`, `data`, `newData` dan metode snapshot
 *     (`child`, `parent`, `val`, `exists`, `hasChild`, `hasChildren`, `isString`, `isNumber`, …).
 *   - Ekspresi yang galat (mis. memanggil metode pada null) bernilai false, seperti di Firebase.
 *
 * Ekspresi aturan RTDB adalah subset sintaks JavaScript, jadi dievaluasi dengan `new Function`.
 * Perbedaan halus dengan server asli tetap mungkin; aturan final sebaiknya juga dicoba di
 * Rules Playground Firebase Console sebelum dipublikasikan.
 */

import { isPlainObject } from '../tree.js';

const split = (path) => String(path || '').split('/').filter(Boolean);

function valueAt(tree, segments) {
  let node = tree;
  for (const segment of segments) {
    if (!isPlainObject(node)) return null;
    node = node[segment];
    if (node === undefined) return null;
  }
  return node === undefined ? null : node;
}

class Snapshot {
  constructor(tree, segments) {
    this.tree = tree;
    this.segments = segments;
  }

  val() {
    return valueAt(this.tree, this.segments);
  }

  exists() {
    const value = this.val();
    return value !== null && !(isPlainObject(value) && Object.keys(value).length === 0);
  }

  child(path) {
    if (typeof path !== 'string') throw new TypeError('child() membutuhkan string');
    return new Snapshot(this.tree, [...this.segments, ...split(path)]);
  }

  parent() {
    if (this.segments.length === 0) throw new Error('root tidak punya parent');
    return new Snapshot(this.tree, this.segments.slice(0, -1));
  }

  hasChild(path) {
    return this.child(path).exists();
  }

  hasChildren(keys) {
    const value = this.val();
    if (!isPlainObject(value)) return false;
    if (!keys) return Object.keys(value).length > 0;
    return keys.every((key) => this.child(key).exists());
  }

  isString() {
    return typeof this.val() === 'string';
  }

  isNumber() {
    return typeof this.val() === 'number';
  }

  isBoolean() {
    return typeof this.val() === 'boolean';
  }
}

const compiled = new Map();

function evaluate(expression, scope) {
  if (typeof expression === 'boolean') return expression;
  const names = Object.keys(scope);
  const key = `${names.join(',')}|${expression}`;
  let fn = compiled.get(key);
  if (!fn) {
    // Metode string RTDB → padanan JavaScript (beginsWith/contains).
    const js = expression.replace(/\.beginsWith\(/g, '.startsWith(').replace(/\.contains\(/g, '.includes(');
    // eslint-disable-next-line no-new-func
    fn = new Function(...names, `return (${js});`);
    compiled.set(key, fn);
  }
  try {
    return fn(...names.map((name) => scope[name])) === true;
  } catch {
    return false;
  }
}

/** Menelusuri pohon aturan mengikuti segmen path; mengembalikan node aturan per kedalaman. */
function ruleChain(rules, segments) {
  const chain = [{ node: rules, vars: {} }];
  let node = rules;
  let vars = {};
  for (const segment of segments) {
    if (!isPlainObject(node)) break;
    let next = node[segment];
    if (next === undefined) {
      const wildcard = Object.keys(node).find((key) => key.startsWith('$'));
      if (!wildcard) break;
      next = node[wildcard];
      vars = { ...vars, [wildcard]: segment };
    }
    node = next;
    chain.push({ node, vars });
  }
  return chain;
}

export function createRulesEngine(rulesDocument) {
  const rules = rulesDocument.rules;

  function grant(kind, segments, { oldTree, newTree, auth, now }) {
    const chain = ruleChain(rules, segments);
    for (let depth = 0; depth < chain.length; depth++) {
      const { node, vars } = chain[depth];
      if (!isPlainObject(node) || node[kind] === undefined) continue;
      const path = segments.slice(0, depth);
      const scope = {
        auth: auth || null,
        now,
        root: new Snapshot(oldTree, []),
        data: new Snapshot(oldTree, path),
        newData: new Snapshot(newTree ?? oldTree, path),
        ...vars,
      };
      if (evaluate(node[kind], scope)) return true;
    }
    return false;
  }

  function validateNode(segments, context) {
    const chain = ruleChain(rules, segments);
    if (chain.length !== segments.length + 1) return true; // tidak ada aturan sedalam ini
    const { node, vars } = chain[chain.length - 1];
    if (!isPlainObject(node) || node['.validate'] === undefined) return true;
    const newData = new Snapshot(context.newTree, segments);
    if (!newData.exists()) return true;
    return evaluate(node['.validate'], {
      auth: context.auth || null,
      now: context.now,
      root: new Snapshot(context.oldTree, []),
      data: new Snapshot(context.oldTree, segments),
      newData,
      ...vars,
    });
  }

  function validateTree(segments, context) {
    if (!validateNode(segments, context)) return false;
    const value = valueAt(context.newTree, segments);
    if (!isPlainObject(value)) return true;
    return Object.keys(value).every((key) => validateTree([...segments, key], context));
  }

  return {
    canRead(tree, path, { auth, now }) {
      return grant('.read', split(path), { oldTree: tree, newTree: tree, auth, now });
    },

    /**
     * @param {object} oldTree pohon sebelum update
     * @param {object} newTree pohon setelah SELURUH update diterapkan
     * @param {string[]} paths path yang ditulis
     */
    canWrite(oldTree, newTree, paths, { auth, now }) {
      const context = { oldTree, newTree, auth, now };
      for (const path of paths) {
        const segments = split(path);
        if (!grant('.write', segments, context)) return { allowed: false, path, reason: 'write' };
        for (let depth = 0; depth < segments.length; depth++) {
          if (!validateNode(segments.slice(0, depth), context)) return { allowed: false, path, reason: 'validate' };
        }
        if (!validateTree(segments, context)) return { allowed: false, path, reason: 'validate' };
      }
      return { allowed: true };
    },
  };
}

export class PermissionDeniedError extends Error {
  constructor(path) {
    super(`PERMISSION_DENIED: ${path}`);
    this.name = 'PermissionDeniedError';
    this.code = 'PERMISSION_DENIED';
  }
}
