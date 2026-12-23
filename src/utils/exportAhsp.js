/**
 * Lembar Excel "Analisa Harga Satuan" — rincian koefisien setiap item RAB beranalisa (AHSP)
 * dengan rumus hidup (jumlah = koefisien × harga, subtotal, biaya umum & keuntungan, pembulatan).
 */

import { AHSP_KINDS, KIND_LABELS, KIND_LETTERS, LIBRARY_STATUS, SOURCE_LABELS, analysisLibraryStatus, computeAnalysis, normalizeAnalysis } from './ahsp.js';

/** "Sumber: …" untuk satu analisa: label asal, rujukan tabel resmi, dan status kesesuaiannya. */
export function analysisSourceText(analysis) {
  const library = analysisLibraryStatus(analysis);
  const base = SOURCE_LABELS[analysis.src] || SOURCE_LABELS.custom;
  if (!library || library.status === 'custom' || !library.ref) return base;
  return `${base} · ${library.ref.label} (${LIBRARY_STATUS[library.status].label.toLowerCase()})`;
}

const money = (value) => ({ t: 'n', v: Number(value) || 0, z: '#,##0.00' });

/** Item RAB yang memiliki analisa, berurutan sesuai kategori. */
export function analyzedItems(state) {
  const out = [];
  for (const cat of state?.categories || []) {
    for (const item of cat.items || []) {
      const analysis = item.ahsp ? normalizeAnalysis(item.ahsp) : null;
      if (analysis) out.push({ cat, item, analysis });
    }
  }
  return out;
}

/** @returns {object|null} worksheet, atau null bila tidak ada item beranalisa */
export function buildAhspSheet(XLSX, state, projectName = '') {
  const entries = analyzedItems(state);
  if (entries.length === 0) return null;

  const rows = [
    ['ANALISA HARGA SATUAN PEKERJAAN (AHSP)'],
    [projectName ? `Proyek: ${projectName}` : ''],
    ['Jumlah = Koefisien × Harga Satuan. Harga satuan pekerjaan dibulatkan ke rupiah terdekat.'],
    [],
  ];
  const at = () => rows.length + 1; // nomor baris Excel untuk baris yang akan ditambahkan

  entries.forEach(({ cat, item, analysis }, index) => {
    const result = computeAnalysis(analysis);
    rows.push([`${index + 1}.`, `${item.uraian}  (per 1 ${item.satuan})`, '', '', '', '', '']);
    rows.push(['', `Kategori: ${cat.name} · Sumber: ${analysisSourceText(analysis)}`]);
    rows.push(['No', 'Uraian', 'Kode', 'Satuan', 'Koefisien', 'Harga Satuan (Rp)', 'Jumlah (Rp)']);

    const groupTotals = [];
    for (const kind of AHSP_KINDS) {
      const group = result.groups[kind];
      rows.push([KIND_LETTERS[kind], KIND_LABELS[kind]]);
      const first = at();
      group.items.forEach((component, i) => {
        const row = at();
        rows.push([
          `${KIND_LETTERS[kind]}.${i + 1}`,
          component.note ? `${component.uraian} (${component.note})` : component.uraian,
          component.code,
          component.satuan,
          { t: 'n', v: component.koef, z: '0.0000' },
          money(component.harga),
          { t: 'n', f: `E${row}*F${row}`, v: component.jumlah, z: '#,##0.00' },
        ]);
      });
      const last = at() - 1;
      const totalRow = at();
      rows.push([
        '',
        `Jumlah ${KIND_LABELS[kind].toLowerCase()}`,
        '',
        '',
        '',
        '',
        group.items.length ? { t: 'n', f: `SUM(G${first}:G${last})`, v: group.total, z: '#,##0.00' } : money(0),
      ]);
      groupTotals.push(totalRow);
    }

    const dRow = at();
    rows.push(['D', 'Jumlah (A + B + C)', '', '', '', '', { t: 'n', f: groupTotals.map((r) => `G${r}`).join('+'), v: result.subtotal, z: '#,##0.00' }]);
    const eRow = at();
    rows.push([
      'E',
      `Biaya umum & keuntungan ${result.overheadPct}%`,
      '',
      '',
      { t: 'n', v: result.overheadPct / 100, z: '0.00%' },
      '',
      { t: 'n', f: `G${dRow}*E${eRow}`, v: result.overheadAmount, z: '#,##0.00' },
    ]);
    rows.push(['F', 'Harga satuan pekerjaan (D + E)', '', item.satuan, '', '', { t: 'n', f: `ROUND(G${dRow}+G${eRow},0)`, v: result.unitPrice, z: '#,##0' }]);
    rows.push([]);
  });

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 6 }, { wch: 48 }, { wch: 10 }, { wch: 9 }, { wch: 11 }, { wch: 18 }, { wch: 18 }];
  return ws;
}
