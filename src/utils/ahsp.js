/**
 * Analisa Harga Satuan Pekerjaan (AHSP) — fungsi murni.
 *
 * Analisa disimpan pada item RAB (`item.ahsp`) sehingga harga satuannya selalu bisa ditelusuri:
 *
 *   A. Tenaga kerja   Σ koefisien × upah
 *   B. Bahan          Σ koefisien × harga bahan
 *   C. Peralatan      Σ koefisien × sewa alat
 *   D. Jumlah         A + B + C
 *   E. Biaya umum & keuntungan  D × overhead %
 *   F. Harga satuan pekerjaan   D + E   (dibulatkan ke rupiah) → `item.harga`
 *
 * Di dokumen cloud analisa disimpan sebagai SATU string JSON kanonik (`encodeAnalysis`), sehingga
 * perubahannya atomik, mudah dibandingkan, dan bisa dibalik utuh lewat undo / riwayat perubahan.
 */

import { ITEM_DATABASE } from '../data/itemDatabase.js';
import { AHSP_REFERENCES, AHSP_RESOURCES, AHSP_TEMPLATES } from '../data/ahspDatabase.js';
import { AHSP_PREVIOUS } from '../data/ahspPrevious.js';
import { formatNumber } from './formatters.js';

export const AHSP_KINDS = Object.freeze(['upah', 'bahan', 'alat']);
export const KIND_LABELS = Object.freeze({ upah: 'Tenaga kerja', bahan: 'Bahan', alat: 'Peralatan' });
export const KIND_LETTERS = Object.freeze({ upah: 'A', bahan: 'B', alat: 'C' });
export const SOURCE_LABELS = Object.freeze({ sni: 'SNI / AHSP PUPR', estimasi: 'Estimasi', custom: 'Analisa kustom' });
/** Biaya umum & keuntungan bawaan (%). Permen PUPR No. 1/2022 membatasi maksimal 15%. */
export const DEFAULT_OVERHEAD = 10;
export const MAX_RECOMMENDED_OVERHEAD = 15;

const round = (value, digits) => {
  const factor = 10 ** digits;
  return Math.round((Number(value) || 0) * factor) / factor;
};
const finite = (value, fallback = 0) => {
  const parsed = typeof value === 'number' ? value : parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};
const text = (value) => (typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value));

export const kindOfCode = (code) => (/^L\./i.test(code || '') ? 'upah' : /^E\./i.test(code || '') ? 'alat' : 'bahan');

/* ------------------------------------------------------------------ Katalog harga satuan dasar */

let defaultCatalog = null;

/**
 * Katalog Harga Satuan Dasar dari daftar harga. `byCode` memetakan kode → sumber daya pertama
 * dengan kode itu (beberapa kode dipakai untuk ukuran berbeda dengan harga sama, mis. besi beton).
 * @param {Array} [categories] kategori daftar harga (bawaan: Kota Semarang TA 2026)
 */
export function buildCatalog(categories = ITEM_DATABASE.categories) {
  const byCode = new Map();
  const list = [];
  const seen = new Set();
  for (const cat of categories || []) {
    for (const row of cat.items || []) {
      const [code, uraian, satuan, harga, flag] = Array.isArray(row) ? row : [row.code, row.uraian, row.satuan, row.harga, row.source];
      const key = `${code}|${uraian}`.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const entry = {
        code: text(code),
        uraian: text(uraian),
        satuan: text(satuan),
        harga: finite(harga),
        kind: kindOfCode(code),
        estimate: flag === 'E',
      };
      list.push(entry);
      if (entry.code && !byCode.has(entry.code)) byCode.set(entry.code, entry);
    }
  }
  return { byCode, list };
}

export function hsdCatalog() {
  if (!defaultCatalog) defaultCatalog = buildCatalog();
  return defaultCatalog;
}

/** Pencarian sumber daya katalog (kode atau uraian; semua kata harus cocok). */
export function searchCatalog(query, catalog = hsdCatalog(), limit = 30) {
  const words = text(query).toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return catalog.list.slice(0, limit);
  return catalog.list
    .filter((entry) => {
      const hay = `${entry.code} ${entry.uraian}`.toLowerCase();
      return words.every((word) => hay.includes(word));
    })
    .slice(0, limit);
}

/* ------------------------------------------------------------------ Template & pembuatan analisa */

export const ahspTemplates = () => AHSP_TEMPLATES;
export const findTemplate = (id) => AHSP_TEMPLATES.find((template) => template.id === id) || null;

/**
 * Rujukan koefisien sebuah template: dokumen + kode tabel.
 * @returns {{ doc: string, code: string, short: string, title: string, issued: string, legacy?: boolean, label: string } | null}
 */
export function templateReference(template) {
  const doc = template?.ref ? AHSP_REFERENCES[template.ref.doc] : null;
  if (!doc) return null;
  const code = text(template.ref.code);
  return { ...doc, doc: template.ref.doc, code, label: code ? `${doc.short} · ${code}` : doc.short };
}

/** Lencana singkat asal template: tabel resmi terbaru, tabel lama, atau estimasi. */
export function templateBadge(template) {
  const ref = templateReference(template);
  if (template?.legacy || ref?.legacy) return { tone: 'legacy', label: ref?.badge || 'Tabel lama', title: ref?.title || '' };
  if (ref && template.source !== 'estimasi') return { tone: 'official', label: ref.badge, title: `${ref.title} — tabel ${ref.code}` };
  return { tone: 'estimate', label: 'Estimasi', title: template?.note || 'Tidak tercakup tabel resmi — koefisien perkiraan.' };
}

/** Pencarian template (uraian, satuan, id, rujukan; semua kata harus cocok), opsional per kategori BoQ. */
export function searchTemplates(query, { category } = {}) {
  const words = text(query).toLowerCase().split(/\s+/).filter(Boolean);
  return AHSP_TEMPLATES.filter((template) => {
    if (category && template.category !== category) return false;
    const hay = `${template.uraian} ${template.satuan} ${template.id} ${templateReference(template)?.label || ''}`.toLowerCase();
    return words.every((word) => hay.includes(word));
  });
}

let componentCounter = 0;
export const newComponentId = () => `c${Date.now().toString(36)}${(componentCounter++).toString(36)}`;

/** Satu komponen analisa dari referensi template (kode HSD atau kunci `AHSP_RESOURCES`). */
export function resolveComponent(ref, koef, catalog = hsdCatalog()) {
  const resource = AHSP_RESOURCES[ref];
  if (resource) {
    const base = resource.code ? catalog.byCode.get(resource.code) : null;
    const factor = resource.factor ?? 1;
    const component = {
      kind: resource.kind || kindOfCode(resource.code),
      code: resource.code || '',
      uraian: resource.uraian || base?.uraian || ref,
      satuan: resource.satuan || base?.satuan || '',
      koef: round(koef, 6),
      harga: base ? round(base.harga * factor, 2) : round(resource.harga || 0, 2),
    };
    if (factor !== 1) component.factor = factor;
    if (resource.note) component.note = resource.note;
    if (!base && resource.estimate) component.est = true;
    return component;
  }
  const base = catalog.byCode.get(ref);
  if (!base) return { kind: kindOfCode(ref), code: text(ref), uraian: text(ref), satuan: '', koef: round(koef, 6), harga: 0, est: true };
  return { kind: base.kind, code: base.code, uraian: base.uraian, satuan: base.satuan, koef: round(koef, 6), harga: round(base.harga, 2) };
}

/** Analisa baru dari template (atau analisa kosong bila `template` null). */
export function createAnalysis(template, { catalog = hsdCatalog(), overhead = DEFAULT_OVERHEAD } = {}) {
  return normalizeAnalysis({
    v: 1,
    tpl: template?.id || '',
    src: template?.source || 'custom',
    overhead,
    comps: (template?.components || []).map(([ref, koef, note], index) => {
      const component = { id: `c${index + 1}`, ...resolveComponent(ref, koef, catalog) };
      if (note) component.note = note;
      return component;
    }),
  });
}

/* ------------------------------------------------------------------ Kesesuaian dengan pustaka */

/** Kunci pencocokan komponen antar-versi: kode HSD (+ faktor konversi), atau uraian untuk sumber daya tanpa kode. */
const componentKey = (component) =>
  component.code ? `${component.code}#${component.factor || 1}` : `~${component.uraian.trim().toLowerCase()}`;

function coefficientMap(analysis) {
  const map = new Map();
  for (const component of analysis.comps) {
    if (component.koef <= 0) continue;
    const key = componentKey(component);
    map.set(key, round((map.get(key) || 0) + component.koef, 6));
  }
  return map;
}

function sameCoefficients(a, b) {
  const left = coefficientMap(a);
  const right = coefficientMap(b);
  if (left.size !== right.size) return false;
  for (const [key, koef] of left) if (right.get(key) !== koef) return false;
  return true;
}

export const LIBRARY_STATUS = Object.freeze({
  official: { label: 'Sesuai tabel resmi', tone: 'ok' },
  previous: { label: 'Koefisien pustaka lama', tone: 'warn' },
  legacy: { label: 'Tabel lama — sudah digantikan', tone: 'warn' },
  edited: { label: 'Koefisien disunting', tone: 'info' },
  estimate: { label: 'Koefisien estimasi', tone: 'info' },
  custom: { label: 'Analisa kustom', tone: 'info' },
});

/**
 * Kesesuaian koefisien analisa dengan pustaka (harga & biaya umum tidak ikut dibandingkan):
 *   official  sama dengan tabel resmi template-nya
 *   estimate  sama dengan template estimasi
 *   legacy    template tabel lama yang sudah digantikan (seri K SNI 2008)
 *   previous  persis koefisien pustaka SR Studio ≤4.22 yang kini diganti tabel resmi — aman diperbarui
 *   edited    koefisien sudah disunting pengguna
 *   custom    analisa tanpa template
 * @returns {{ status: string, template: object|null, ref: object|null } | null}
 */
export function analysisLibraryStatus(analysis) {
  const clean = normalizeAnalysis(analysis);
  if (!clean) return null;
  const template = clean.tpl ? findTemplate(clean.tpl) : null;
  if (!template) return { status: 'custom', template: null, ref: null };
  const ref = templateReference(template);
  if (template.legacy) return { status: 'legacy', template, ref };
  if (sameCoefficients(clean, createAnalysis(template))) return { status: template.source === 'estimasi' ? 'estimate' : 'official', template, ref };
  const previous = AHSP_PREVIOUS[template.id];
  if (previous && sameCoefficients(clean, createAnalysis({ ...template, components: previous }))) return { status: 'previous', template, ref };
  return { status: 'edited', template, ref };
}

/**
 * Analisa dengan koefisien template terkini. Komponen yang sama (kode/uraian) mempertahankan id, uraian & harganya
 * (harga dari daftar harga proyek tidak berubah); komponen baru diambil dari `catalog`; biaya umum tetap.
 * @returns {object|null} null bila analisa tidak berasal dari template
 */
export function upgradeAnalysis(analysis, catalog = hsdCatalog()) {
  const clean = normalizeAnalysis(analysis);
  const template = clean?.tpl ? findTemplate(clean.tpl) : null;
  if (!template) return null;
  const fresh = createAnalysis(template, { catalog, overhead: clean.overhead });
  const oldByKey = new Map();
  for (const component of clean.comps) if (!oldByKey.has(componentKey(component))) oldByKey.set(componentKey(component), component);
  const comps = fresh.comps.map((component) => {
    const old = oldByKey.get(componentKey(component));
    if (!old) return { ...component, id: newComponentId() };
    oldByKey.delete(componentKey(component));
    const next = { ...old, koef: component.koef };
    if (component.note) next.note = component.note;
    return next;
  });
  return normalizeAnalysis({ ...clean, src: template.source, comps });
}

/** Komponen dari entri katalog (untuk "tambah komponen"). */
export function componentFromCatalog(entry, koef = 0) {
  return {
    id: newComponentId(),
    kind: entry.kind || kindOfCode(entry.code),
    code: text(entry.code),
    uraian: text(entry.uraian),
    satuan: text(entry.satuan),
    koef: round(koef, 6),
    harga: round(entry.harga, 2),
  };
}

/* ------------------------------------------------------------------ Normalisasi & penyimpanan */

function normalizeComponent(raw, index) {
  if (!raw || typeof raw !== 'object') return null;
  const component = {
    id: text(raw.id) || `c${index + 1}`,
    kind: AHSP_KINDS.includes(raw.kind) ? raw.kind : kindOfCode(raw.code),
    code: text(raw.code),
    uraian: text(raw.uraian).trim() || 'Komponen',
    satuan: text(raw.satuan),
    koef: Math.max(0, round(finite(raw.koef), 6)),
    harga: Math.max(0, round(finite(raw.harga), 2)),
  };
  const factor = finite(raw.factor, 1);
  if (factor > 0 && factor !== 1) component.factor = factor;
  if (raw.note) component.note = text(raw.note);
  if (raw.est) component.est = true;
  return component;
}

/**
 * Analisa yang valid dari objek atau string JSON; `null` bila tidak ada / rusak.
 * Komponen dengan id ganda diberi id baru agar daftar tetap bisa disunting.
 */
export function normalizeAnalysis(raw) {
  let value = raw;
  if (typeof value === 'string') {
    if (!value.trim()) return null;
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object' || !Array.isArray(value.comps)) return null;
  const seen = new Set();
  const comps = [];
  value.comps.forEach((raw, index) => {
    const component = normalizeComponent(raw, index);
    if (!component) return;
    if (seen.has(component.id)) component.id = `${component.id}_${index}`;
    seen.add(component.id);
    comps.push(component);
  });
  return {
    v: 1,
    tpl: text(value.tpl),
    src: ['sni', 'estimasi', 'custom'].includes(value.src) ? value.src : 'custom',
    overhead: Math.min(100, Math.max(0, round(finite(value.overhead, DEFAULT_OVERHEAD), 2))),
    comps,
  };
}

/** String JSON kanonik (urutan kunci tetap) untuk dokumen cloud; '' bila tidak ada analisa. */
export function encodeAnalysis(analysis) {
  const clean = normalizeAnalysis(analysis);
  if (!clean) return '';
  return JSON.stringify({
    v: 1,
    tpl: clean.tpl,
    src: clean.src,
    overhead: clean.overhead,
    comps: clean.comps.map((c) => {
      const out = { id: c.id, kind: c.kind, code: c.code, uraian: c.uraian, satuan: c.satuan, koef: c.koef, harga: c.harga };
      if (c.factor) out.factor = c.factor;
      if (c.note) out.note = c.note;
      if (c.est) out.est = true;
      return out;
    }),
  });
}

export const decodeAnalysis = normalizeAnalysis;

/**
 * Di dokumen cloud analisa disimpan pada field `source` item dengan awalan "AHSP:". Alasannya
 * kompatibilitas: perangkat versi ≤4.3 membuang field yang tidak dikenalnya saat menyinkronkan, tetapi
 * selalu mempertahankan `source` apa adanya (dan tidak menampilkannya), sehingga analisa tidak hilang
 * walau masih ada tab versi lama yang terbuka.
 */
export const AHSP_SOURCE_PREFIX = 'AHSP:';
export const AHSP_SOURCE_LABEL = 'Analisa AHSP';

export const isAnalysisSource = (value) => typeof value === 'string' && value.startsWith(AHSP_SOURCE_PREFIX);

/** Nilai `source` untuk dokumen cloud ('' bila analisa kosong/rusak). */
export function analysisSource(analysis) {
  const encoded = encodeAnalysis(analysis);
  return encoded ? AHSP_SOURCE_PREFIX + encoded : '';
}

/** Analisa dari nilai `source` dokumen cloud, atau null bila bukan analisa. */
export function analysisFromSource(value) {
  return isAnalysisSource(value) ? normalizeAnalysis(value.slice(AHSP_SOURCE_PREFIX.length)) : null;
}

/* ------------------------------------------------------------------ Perhitungan */

/**
 * @returns {{ groups: Record<string, { items: Array, total: number }>, subtotal: number,
 *   overheadPct: number, overheadAmount: number, total: number, unitPrice: number }}
 */
export function computeAnalysis(analysis) {
  const clean = normalizeAnalysis(analysis) || { overhead: DEFAULT_OVERHEAD, comps: [] };
  const groups = { upah: { items: [], total: 0 }, bahan: { items: [], total: 0 }, alat: { items: [], total: 0 } };
  for (const component of clean.comps) {
    const jumlah = round(component.koef * component.harga, 2);
    const group = groups[component.kind] || groups.bahan;
    group.items.push({ ...component, jumlah });
    group.total = round(group.total + jumlah, 2);
  }
  const subtotal = round(groups.upah.total + groups.bahan.total + groups.alat.total, 2);
  const overheadAmount = round((subtotal * clean.overhead) / 100, 2);
  const total = round(subtotal + overheadAmount, 2);
  return { groups, subtotal, overheadPct: clean.overhead, overheadAmount, total, unitPrice: Math.round(total) };
}

/**
 * Memperbarui harga komponen dari katalog (kode yang sama; memperhitungkan konversi satuan).
 * @returns {{ analysis: object, changed: Array<{ uraian: string, from: number, to: number }> }}
 */
export function refreshAnalysisPrices(analysis, catalog = hsdCatalog()) {
  const clean = normalizeAnalysis(analysis);
  if (!clean) return { analysis: null, changed: [] };
  const changed = [];
  const comps = clean.comps.map((component) => {
    const base = component.code ? catalog.byCode.get(component.code) : null;
    if (!base) return component;
    const harga = round(base.harga * (component.factor || 1), 2);
    if (harga === component.harga) return component;
    changed.push({ uraian: component.uraian, from: component.harga, to: harga });
    return { ...component, harga };
  });
  return { analysis: { ...clean, comps }, changed };
}

/** Kebutuhan sumber daya untuk sejumlah volume pekerjaan (untuk rekap bahan & upah). */
export function analysisResources(analysis, volume) {
  const clean = normalizeAnalysis(analysis);
  const vol = finite(volume);
  if (!clean || vol <= 0) return [];
  return clean.comps
    .filter((component) => component.koef > 0)
    .map((component) => ({ ...component, quantity: component.koef * vol, cost: component.koef * vol * component.harga }));
}

/* ------------------------------------------------------------------ Deskripsi perubahan */

/** Angka koefisien tanpa nol berlebih: 0,0250 → "0,025"; 70 → "70". */
export const koefText = (value) => {
  const out = formatNumber(value, 4);
  return out.includes(',') ? out.replace(/0+$/, '').replace(/,$/, '') : out;
};

/** Rupiah dengan desimal bila perlu (harga dasar per kg semen, dsb.). */
export const formatMoney = (value) =>
  `Rp ${(Number(value) || 0).toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/**
 * Daftar kalimat yang menjelaskan beda dua analisa (untuk riwayat perubahan).
 * @param {string|object} from analisa lama (string JSON / objek / kosong)
 * @param {string|object} to analisa baru
 */
export function describeAnalysisChange(from, to) {
  const before = normalizeAnalysis(from);
  const after = normalizeAnalysis(to);
  if (!before && !after) return [];
  if (!before) return [`Analisa dibuat (${after.comps.length} komponen)`];
  if (!after) return ['Analisa dilepas (harga satuan tetap)'];
  const lines = [];
  if (before.overhead !== after.overhead) lines.push(`Biaya umum & keuntungan ${koefText(before.overhead)}% → ${koefText(after.overhead)}%`);
  const oldById = new Map(before.comps.map((component) => [component.id, component]));
  const newIds = new Set(after.comps.map((component) => component.id));
  for (const component of after.comps) {
    const prev = oldById.get(component.id);
    if (!prev) {
      lines.push(`+ ${component.uraian} (koef. ${koefText(component.koef)} ${component.satuan})`);
      continue;
    }
    if (prev.uraian !== component.uraian) lines.push(`Uraian: ${prev.uraian} → ${component.uraian}`);
    if (prev.koef !== component.koef) lines.push(`Koef. ${component.uraian}: ${koefText(prev.koef)} → ${koefText(component.koef)}`);
    if (prev.harga !== component.harga) lines.push(`Harga ${component.uraian}: ${formatMoney(prev.harga)} → ${formatMoney(component.harga)}`);
    if (prev.kind !== component.kind) lines.push(`${component.uraian}: ${KIND_LABELS[prev.kind]} → ${KIND_LABELS[component.kind]}`);
  }
  for (const component of before.comps) if (!newIds.has(component.id)) lines.push(`− ${component.uraian}`);
  return lines.length ? lines : ['Analisa disimpan ulang tanpa perubahan nilai'];
}
