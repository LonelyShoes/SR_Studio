/**
 * Pemeriksa RAB (murni): memindai state RAB dan menghasilkan temuan berperingkat — galat, peringatan, info — beserta
 * dampak rupiah dan perbaikan yang bisa diterapkan. Tidak mengubah state: perbaikan dijalankan lewat aksi RAB biasa
 * (boqActions), sehingga undo/redo dan riwayat item tetap mencatatnya.
 *
 * Hanya item bervolume > 0 yang diperiksa untuk harga/satuan/ganda (item standar bervolume 0 tidak memengaruhi total).
 */
import {
  MAX_RECOMMENDED_OVERHEAD,
  analysisLibraryStatus,
  computeAnalysis,
  describeAnalysisChange,
  findTemplate,
  refreshAnalysisPrices,
  templateReference,
  upgradeAnalysis,
} from './ahsp.js';
import { formatNumber, formatRp } from './formatters.js';
import { canonicalUnit } from './materialTakeoff.js';
import { planPriceListApply } from './priceList.js';

export const SEVERITY_ORDER = ['error', 'warning', 'info'];
export const SEVERITY_LABELS = Object.freeze({ error: 'Galat', warning: 'Peringatan', info: 'Info' });

/** Selisih harga manual terhadap daftar harga yang dianggap perlu ditinjau. */
export const PRICE_DEVIATION_LIMIT = 0.25;
/** Volume m² melebihi kelipatan ini terhadap total luas bangunan dianggap janggal. */
export const AREA_RATIO_LIMIT = 10;

const normText = (value) => String(value ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const unitKey = (value) => canonicalUnit(normText(value)).toLowerCase();
const pct = (value) => `${value > 0 ? '+' : ''}${formatNumber(value * 100, 0)}%`;
const qty = (value, unit) => `${formatNumber(value, Number.isInteger(value) ? 0 : 2)} ${unit || ''}`.trim();

/**
 * `impact`   = perubahan total RAB bila perbaikan diterapkan (+ naik / − turun).
 * `exposure` = nilai yang dipertaruhkan tanpa mengubah total saat diperbaiki (mis. item yang mungkin terhitung ganda).
 */
function finding(rule, severity, { cat, item, title, detail = '', fix = null, impact = 0, exposure = 0 }) {
  return {
    id: `${rule}:${cat?.id ?? '-'}:${item?.key ?? '-'}`,
    rule,
    severity,
    catId: cat?.id ?? null,
    catName: cat?.name ?? '',
    itemKey: item?.key ?? null,
    uraian: item?.uraian ?? '',
    title,
    detail,
    fix,
    impact,
    exposure,
  };
}

/**
 * @param {object} state  state RAB (categories, pendingQueue, project)
 * @param {{ list?: object, catalog?: object }} context  daftar harga aktif & katalog harga dasarnya (opsional)
 * @returns {{ findings: Array, counts: { error: number, warning: number, info: number }, checkedItems: number }}
 */
export function auditBoq(state, { list = null, catalog = null } = {}) {
  const findings = [];
  const categories = Array.isArray(state?.categories) ? state.categories : [];
  const active = [];
  for (const cat of categories) {
    for (const item of cat.items || []) {
      const volume = Number(item.volume);
      const harga = Number(item.harga);
      if (!Number.isFinite(volume) || !Number.isFinite(harga) || volume < 0 || harga < 0) {
        findings.push(finding('invalid-number', 'error', { cat, item, title: 'Volume atau harga tidak valid', detail: `Volume ${item.volume}, harga ${item.harga} — angka negatif/rusak tidak bisa dihitung.` }));
        continue;
      }
      if (volume > 0) active.push({ cat, item, volume, harga });
      else if (item.custom && !item.ahsp && !item.uraian?.trim()) {
        findings.push(finding('custom-empty', 'info', { cat, item, title: 'Item kustom kosong', detail: 'Tanpa uraian dan volume.', fix: { type: 'delete', label: 'Hapus item' } }));
      } else if (item.custom && !item.trace) {
        findings.push(finding('custom-zero', 'info', { cat, item, title: 'Item kustom tanpa volume', detail: 'Tidak memengaruhi total; hapus bila tidak dipakai.', fix: { type: 'delete', label: 'Hapus item' } }));
      }
    }
  }

  /* -------------------------------------------------------------- harga & satuan per item */
  for (const { cat, item, volume, harga } of active) {
    if (harga <= 0) {
      findings.push(finding('price-zero', 'error', { cat, item, title: 'Bervolume tapi harga Rp 0', detail: `${qty(volume, item.satuan)} tidak ikut terhitung di total RAB.` }));
    }
    if (!String(item.satuan || '').trim()) {
      findings.push(finding('unit-empty', 'warning', { cat, item, title: 'Satuan kosong', detail: `Volume ${formatNumber(volume, 2)} tanpa satuan sulit diperiksa.` }));
    }
    if (item.ahsp) auditAnalysis(findings, cat, item, { volume, harga, catalog });
  }

  /* -------------------------------------------------------------- terhitung ganda */
  const groups = new Map();
  for (const entry of active) {
    const key = `${normText(entry.item.uraian)}|${unitKey(entry.item.satuan)}`;
    if (!normText(entry.item.uraian)) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const [first, ...rest] = group;
    for (const dup of rest) {
      const samePrice = Math.round(dup.harga) === Math.round(first.harga);
      const unitNote = dup.item.satuan !== first.item.satuan ? ` (satuan ditulis "${dup.item.satuan}" vs "${first.item.satuan}")` : '';
      findings.push(
        finding('duplicate', 'warning', {
          cat: dup.cat,
          item: dup.item,
          title: 'Kemungkinan terhitung ganda',
          detail: `Sama dengan "${first.item.uraian}" di ${first.cat.name}${unitNote}.${samePrice ? '' : ' Harga keduanya berbeda — periksa mana yang benar.'}`,
          exposure: dup.volume * dup.harga,
          fix: samePrice ? { type: 'merge', label: `Gabungkan ke ${first.cat.name}`, intoCatId: first.cat.id, intoKey: first.item.key } : null,
        })
      );
    }
  }

  /* -------------------------------------------------------------- daftar harga aktif */
  if (list) {
    const plan = planPriceListApply(state, list, { overwriteEdited: true });
    const byItem = new Map(active.map((entry) => [`${entry.cat.id}::${entry.item.key}`, entry]));
    for (const change of plan.changes) {
      const entry = byItem.get(`${change.catId}::${change.itemKey}`);
      if (!entry || change.to <= 0) continue;
      const { cat, item, harga, volume } = entry;
      const edited = Math.round(harga * 100) !== Math.round((Number(item.hargaDefault) || 0) * 100);
      if (!edited && Math.round(harga) !== Math.round(change.to)) {
        findings.push(
          finding('price-outdated', 'warning', {
            cat,
            item,
            title: 'Harga belum mengikuti daftar harga aktif',
            detail: `${formatRp(harga)} → ${formatRp(change.to)} (${list.name || 'daftar harga proyek'}).`,
            impact: (change.to - harga) * volume,
            fix: { type: 'price', label: 'Pakai harga daftar', harga: change.to },
          })
        );
      } else if (edited) {
        const deviation = (harga - change.to) / change.to;
        if (Math.abs(deviation) >= PRICE_DEVIATION_LIMIT) {
          findings.push(
            finding('price-deviation', 'info', {
              cat,
              item,
              title: `Harga manual ${pct(deviation)} dari daftar harga`,
              detail: `${formatRp(harga)} vs ${formatRp(change.to)} di ${list.name || 'daftar harga proyek'} — pastikan disengaja.`,
              impact: (change.to - harga) * volume,
              fix: { type: 'price', label: 'Kembalikan ke harga daftar', harga: change.to },
            })
          );
        }
      }
    }
  }

  /* -------------------------------------------------------------- kewajaran volume */
  const area = Number(state?.project?.buildingAreaPerUnit) || 0;
  const units = Math.max(1, Number(state?.project?.clusterUnits) || 1);
  if (area > 0) {
    const limit = area * units * AREA_RATIO_LIMIT;
    for (const { cat, item, volume } of active) {
      if (unitKey(item.satuan) === 'm²' && volume > limit) {
        findings.push(finding('area-outlier', 'warning', { cat, item, title: 'Volume m² sangat besar', detail: `${qty(volume, 'm²')} > ${AREA_RATIO_LIMIT}× luas bangunan (${formatNumber(area * units, 0)} m²). Periksa salah ketik.` }));
      }
    }
  }

  /* -------------------------------------------------------------- jejak kalkulator */
  for (const { cat, item, volume } of active) {
    if (!item.trace || typeof item.trace !== 'object') continue;
    const fromCalc = Object.values(item.trace).reduce((sum, value) => sum + (Number(value) || 0), 0);
    if (fromCalc > 0 && Math.abs(fromCalc - volume) > Math.max(1e-6, fromCalc * 1e-6)) {
      findings.push(
        finding('trace-modified', 'info', {
          cat,
          item,
          title: 'Volume diubah setelah dikirim dari kalkulator',
          detail: `Kalkulator: ${qty(fromCalc, item.satuan)}; sekarang ${qty(volume, item.satuan)}.`,
        })
      );
    }
  }

  /* -------------------------------------------------------------- lain-lain */
  for (const cat of categories) {
    if (cat.custom && (!cat.items || cat.items.length === 0)) {
      findings.push(finding('category-empty', 'info', { cat, title: 'Kategori kustom kosong', detail: `"${cat.name}" tidak berisi item.`, fix: { type: 'delete-category', label: 'Hapus kategori' } }));
    }
  }
  const queued = (state?.pendingQueue || []).length;
  if (queued > 0) {
    findings.push(finding('queue-pending', 'info', { title: `${queued} usulan kalkulator belum diterapkan`, detail: 'Material dari kalkulator masih di antrean dan belum masuk RAB.' }));
  }

  const weight = (f) => Math.max(Math.abs(f.impact), Math.abs(f.exposure));
  findings.sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) || weight(b) - weight(a));
  const counts = { error: 0, warning: 0, info: 0 };
  for (const item of findings) counts[item.severity] += 1;
  return { findings, counts, checkedItems: active.length };
}

function auditAnalysis(findings, cat, item, { volume, harga, catalog }) {
  const analysis = item.ahsp;
  const { unitPrice } = computeAnalysis(analysis);
  if (catalog) {
    const { analysis: refreshed, changed } = refreshAnalysisPrices(analysis, catalog);
    if (refreshed && changed.length > 0) {
      const next = computeAnalysis(refreshed).unitPrice;
      findings.push(
        finding('ahsp-outdated', 'warning', {
          cat,
          item,
          title: `${changed.length} harga dasar analisa berbeda dari daftar harga`,
          detail: `${changed.slice(0, 3).map((c) => `${c.uraian} ${formatRp(c.from)} → ${formatRp(c.to)}`).join('; ')}${changed.length > 3 ? '; …' : ''}. Harga satuan menjadi ${formatRp(next)}.`,
          impact: (next - harga) * volume,
          fix: { type: 'analysis', label: 'Perbarui harga dasar', analysis: refreshed },
        })
      );
    }
  }
  if (Math.abs(harga - unitPrice) > 1) {
    findings.push(
      finding('ahsp-override', 'info', {
        cat,
        item,
        title: 'Harga satuan berbeda dari hasil analisa',
        detail: `Tertulis ${formatRp(harga)}; hasil analisa ${formatRp(unitPrice)}.`,
        impact: (unitPrice - harga) * volume,
        fix: { type: 'analysis', label: 'Pakai harga analisa', analysis },
      })
    );
  }
  if (analysis.overhead > MAX_RECOMMENDED_OVERHEAD) {
    findings.push(
      finding('ahsp-overhead', 'warning', {
        cat,
        item,
        title: `Biaya umum & keuntungan ${formatNumber(analysis.overhead, 0)}%`,
        detail: `Melebihi batas ${MAX_RECOMMENDED_OVERHEAD}% yang dianjurkan pedoman AHSP PUPR.`,
        fix: { type: 'analysis', label: `Turunkan ke ${MAX_RECOMMENDED_OVERHEAD}%`, analysis: { ...analysis, overhead: MAX_RECOMMENDED_OVERHEAD } },
      })
    );
  }
  const library = analysisLibraryStatus(analysis);
  if (library?.status === 'previous') {
    const upgraded = upgradeAnalysis(analysis, catalog || undefined);
    const next = computeAnalysis(upgraded).unitPrice;
    const changes = describeAnalysisChange(analysis, upgraded);
    findings.push(
      finding('ahsp-library', 'warning', {
        cat,
        item,
        title: `Koefisien analisa dari pustaka lama — tabel resmi: ${library.ref?.label || 'terbaru'}`,
        detail: `${changes.slice(0, 3).join('; ')}${changes.length > 3 ? `; +${changes.length - 3} perubahan lain` : ''}. Harga dasar tetap; harga satuan menjadi ${formatRp(next)}.`,
        impact: (next - harga) * volume,
        fix: { type: 'analysis', label: 'Perbarui ke koefisien resmi', analysis: upgraded },
      })
    );
  } else if (library?.status === 'legacy') {
    const successor = library.template.successor ? findTemplate(library.template.successor) : null;
    findings.push(
      finding('ahsp-legacy', 'info', {
        cat,
        item,
        title: `Koefisien ${library.ref?.short || 'tabel lama'} sudah digantikan`,
        detail: successor
          ? `Padanan resmi terdekat: ${successor.uraian} (${templateReference(successor)?.label}). Pakai lewat "Tambah dari AHSP" bila spesifikasi mutunya mengikuti f'c.`
          : 'Tidak ada padanan langsung di tabel resmi terbaru — tinjau dengan analisa resmi daerah/instansi.',
      })
    );
  }
  const template = library?.template || null;
  if (template && unitKey(template.satuan) !== unitKey(item.satuan)) {
    findings.push(finding('ahsp-unit', 'warning', { cat, item, title: 'Satuan item berbeda dari satuan analisa', detail: `Item "${item.satuan}", analisa per "${template.satuan}" — koefisien bisa tidak berlaku.` }));
  }
  if (analysis.src === 'estimasi' && library?.status !== 'previous') {
    findings.push(finding('ahsp-estimate', 'info', { cat, item, title: 'Koefisien analisa masih estimasi', detail: 'Bukan dari tabel AHSP resmi — cocokkan dengan analisa resmi daerah/instansi.' }));
  }
  const estimated = analysis.comps.filter((component) => component.est && component.koef > 0);
  if (estimated.length) {
    findings.push(finding('ahsp-estimated-price', 'info', { cat, item, title: `${estimated.length} harga komponen masih perkiraan`, detail: `${estimated.map((c) => c.uraian).join(', ')} — tidak ada di daftar harga.` }));
  }
}

/** Ringkasan satu baris untuk lencana tombol. */
export function auditSummary(counts) {
  if (counts.error) return { tone: 'error', text: `${counts.error} galat` };
  if (counts.warning) return { tone: 'warning', text: `${counts.warning} peringatan` };
  return { tone: 'ok', text: 'Tidak ada masalah' };
}
