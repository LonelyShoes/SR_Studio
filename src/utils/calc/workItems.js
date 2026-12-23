/**
 * Kalkulator → item pekerjaan (murni). Tiap kalkulator menyusun `spec` pekerjaan (template AHSP + volume); harga satuan
 * dihitung dari analisa AHSP memakai katalog daftar harga proyek. Yang tidak punya tabel AHSP tetap dikirim sebagai bahan.
 *
 * spec: { template: string, category: string, label: string, jumlah: number, source: string }
 */
import { computeAnalysis, createAnalysis, findTemplate } from '../ahsp.js';
import { parseNum } from '../formatters.js';

const DISPLAY_UNIT = { m2: 'm²', m3: 'm³' };
const round = (value, digits = 3) => +(Number(value) || 0).toFixed(digits);

/** Mutu beton kalkulator → tabel AHSP. K-275 tidak punya tabel sendiri: memakai tabel K-300 (sedikit lebih kaya semen). */
export const CONCRETE_TEMPLATES = Object.freeze({ K225: 'beton.fc20', K250: 'beton.fc21', K275: 'beton.k300', K300: 'beton.k300' });
const CONCRETE_NAMES = { K225: "K-225, f'c 20 MPa", K250: "K-250, f'c 21 MPa", K275: 'K-275, koefisien tabel K-300', K300: 'K-300' };

/** Kunci centangan: tetap sama walau volume, mutu, atau jumlah unit berubah. */
export const workKey = (entry) => `${entry.template || 'bahan'}|${entry.label.replace(/\s*[[(][^\])]*[\])]/g, '').trim()}|${entry.satuan || ''}`;

export const clusterNote = (multiplier) => (multiplier > 1 ? ` [Total ${multiplier} Unit Cluster]` : '');

/** Koefisien terukur (mis. kabel per titik dari denah) menggantikan koefisien tabel, dengan catatan pada komponennya. */
function withCoefficients(template, coef) {
  if (!coef) return template;
  return { ...template, components: template.components.map(([ref, koef, note]) => (coef[ref] > 0 ? [ref, coef[ref], `Terukur dari denah (tabel: ${koef})`] : [ref, koef, note])) };
}

/** Spec → item antrean (volume × harga satuan analisa). Spec tanpa template/volume dibuang. */
export function resolveWorkItems(specs, catalog) {
  return specs.flatMap((spec) => {
    const template = findTemplate(spec.template);
    const jumlah = round(spec.jumlah, template?.satuan === 'kg' ? 2 : 3);
    if (!template || jumlah <= 0) return [];
    const ahsp = createAnalysis(withCoefficients(template, spec.coef), { catalog });
    return [{ ...spec, jumlah, satuan: DISPLAY_UNIT[template.satuan] || template.satuan, harga: computeAnalysis(ahsp).unitPrice, ahsp }];
  });
}

/** Dinding: pasangan, plesteran, acian, dan cat (1 atau 2 sisi). */
export function wallWork({ luasVal, jenisBata, sisi, note = '' }) {
  const sides = Number(sisi) === 1 ? 1 : 2;
  const area = luasVal * sides;
  const source = 'Kalkulator Dinding';
  return [
    jenisBata === 'merah'
      ? { template: 'dinding.bata-1-5', category: 'dinding', label: `Pasangan Dinding Bata Merah ½ Batu (1PC : 5PP)${note}`, jumlah: luasVal, source }
      : { template: 'dinding.bata-ringan-10', category: 'dinding', label: `Pasangan Dinding Bata Ringan 10 cm${note}`, jumlah: luasVal, source },
    { template: 'plester.1-4', category: 'dinding', label: `Plesteran Dinding (1PC : 4PP, tebal 15 mm, ${sides} sisi)${note}`, jumlah: area, source },
    { template: 'plester.acian', category: 'dinding', label: `Acian Dinding (${sides} sisi)${note}`, jumlah: area, source },
    { template: 'cat.tembok-baru', category: 'finishing', label: `Pengecatan Dinding Tembok Baru (${sides} sisi)${note}`, jumlah: area, source },
  ];
}

const FLOOR_TEMPLATES = { 'interior|30x30': 'lantai.keramik-30', 'interior|40x40': 'lantai.keramik-40', 'dinding|20x20': 'lantai.keramik-dinding-20' };

/** Lantai: hanya ukuran keramik yang punya tabel AHSP. */
export function floorWork({ luas, kategori, ukuran, note = '' }) {
  const template = FLOOR_TEMPLATES[`${kategori}|${ukuran}`];
  if (!template) return [];
  const label = `Pasangan Keramik ${kategori === 'dinding' ? 'Dinding' : 'Lantai'} ${ukuran.replace('x', ' × ')} cm${note}`;
  return [{ template, category: 'lantai', label, jumlah: luas, source: 'Kalkulator Lantai Keramik' }];
}

/** Plafon: ruangan berpenutup gypsum (papan + rangka hollow). */
export function ceilingWork({ rooms, multiplier = 1, note = '' }) {
  const luas = rooms.filter((room) => room.jenisPenutup === 'gypsum').reduce((sum, room) => sum + (room.luas || 0), 0);
  return [{ template: 'plafon.gypsum-hollow', category: 'plafond', label: `Plafon Gypsum 9 mm + Rangka Hollow${note}`, jumlah: luas * multiplier, source: 'Kalkulator Plafond' }];
}

const CONCRETE_ELEMENTS = {
  Sloof: { name: 'Sloof', form: 'bekisting.sloof' },
  Balok: { name: 'Balok', form: 'bekisting.balok' },
  Kolom: { name: 'Kolom', form: 'bekisting.kolom' },
  'Pelat Lantai Bertingkat': { name: 'Pelat Lantai', form: 'bekisting.plat' },
  'Tangga Beton Bertingkat': { name: 'Tangga', form: 'bekisting.plat' },
};

/** Cor beton per jenis elemen + bekistingnya. `totalsFor(elements)` = { totalVolume, totalBekisting } (cluster ikut dihitung). */
export function concreteWork({ elements, mutu, totalsFor, note = '' }) {
  const template = CONCRETE_TEMPLATES[mutu];
  if (!template) return [];
  const source = 'Kalkulator Cor Beton';
  return [...new Set(elements.map((element) => element.type))].flatMap((type) => {
    const meta = CONCRETE_ELEMENTS[type];
    const { totalVolume, totalBekisting } = totalsFor(elements.filter((element) => element.type === type));
    const specs = [{ template, category: 'struktur', label: `Cor Beton ${meta?.name || 'Struktur'} (${CONCRETE_NAMES[mutu]})${note}`, jumlah: totalVolume, source }];
    if (meta && totalBekisting > 0) specs.push({ template: meta.form, category: 'struktur', label: `Bekisting ${meta.name} (3 kali pakai)${note}`, jumlah: totalBekisting, source });
    return specs;
  });
}

/** Pembesian per jenis & diameter, berat bersih (sisa potongan 5% & kawat bendrat sudah ada di koefisien AHSP). */
export function rebarWork({ groups, note = '' }) {
  const byBar = new Map();
  for (const group of groups) {
    const key = `${group.type}|${group.diameter}`;
    byBar.set(key, { ...group, totalBerat: (byBar.get(key)?.totalBerat || 0) + group.totalBerat });
  }
  return [...byBar.values()].map(({ type, diameter, totalBerat }) => ({
    template: type === 'ulir' ? 'besi.ulir' : 'besi.polos',
    category: 'struktur',
    label: `Pembesian ${type === 'ulir' ? `Ulir D${diameter}` : `Polos Ø${diameter}`}${note}`,
    jumlah: totalBerat,
    source: 'Kalkulator Tulangan Besi',
  }));
}

const excavation = (depth) => (parseNum(depth) > 1 ? 'tanah.galian-2m' : 'tanah.galian-1m');
const soil = (template, label, jumlah, source) => ({ template, category: 'tanah_pondasi', label, jumlah: jumlah || 0, source });

/** Pondasi batu kali: galian, urugan pasir, aanstamping, pasangan, urugan kembali. */
export function stoneFoundationWork({ calc, rasio, galianDalam, note = '' }) {
  if (!calc?.has) return [];
  const source = 'Kalkulator Pondasi (Batu Kali)';
  const mix = Number(rasio) === 5 ? '5' : Number(rasio) === 4 ? '4' : null;
  return [
    soil(excavation(galianDalam), `Galian Tanah Pondasi Batu Kali${note}`, calc.volGalian, source),
    soil('tanah.urugan-pasir', `Urugan Pasir Bawah Pondasi Batu Kali${note}`, calc.volUrug, source),
    soil('pondasi.aanstamping', `Pasangan Batu Kosong (Aanstamping)${note}`, calc.volAan, source),
    ...(mix ? [soil(`pondasi.batu-belah-1-${mix}`, `Pasangan Pondasi Batu Kali (1PC : ${mix}PP)${note}`, calc.volPasangan, source)] : []),
    soil('tanah.urugan-kembali', `Urugan Tanah Kembali Pondasi Batu Kali${note}`, calc.volUrugKembali, source),
  ];
}

const concreteByMutu = (list, name, volumeFor, source, note) =>
  [...new Set(list.map((item) => item.mutu))]
    .filter((mutu) => CONCRETE_TEMPLATES[mutu])
    .map((mutu) => soil(CONCRETE_TEMPLATES[mutu], `Cor Beton ${name} (${CONCRETE_NAMES[mutu]})${note}`, volumeFor(list.filter((item) => item.mutu === mutu)), source));

/** Footplat: galian, urugan, lantai kerja, beton per mutu, pembesian. `totalsFor(list)` = calcFootplatTotals daftar itu. */
export function footplatWork({ list, totalsFor, ulir, galianDalam, note = '' }) {
  if (!list.length) return [];
  const source = 'Kalkulator Pondasi (Footplat)';
  const all = totalsFor(list);
  return [
    soil(excavation(galianDalam), `Galian Tanah Footplat${note}`, all.volGalian, source),
    soil('tanah.urugan-pasir', `Urugan Pasir Bawah Footplat${note}`, all.volUrug, source),
    soil('beton.fc7_5', `Lantai Kerja Footplat (f'c 7,5 MPa)${note}`, all.volLK, source),
    ...concreteByMutu(list, 'Footplat', (part) => totalsFor(part).totalVol, source, note),
    soil(ulir ? 'besi.ulir' : 'besi.polos', `Pembesian Footplat${note}`, all.totalBesi, source),
  ];
}

/** Borepile: beton per mutu & pembesian. */
export function borepileWork({ list, multiplier = 1, note = '' }) {
  const source = 'Kalkulator Pondasi (Borepile)';
  const sum = (part, field) => part.reduce((total, item) => total + (item[field] || 0), 0) * multiplier;
  if (!list.length) return [];
  return [...concreteByMutu(list, 'Borepile', (part) => sum(part, 'volTotal'), source, note), soil('besi.ulir', `Pembesian Borepile${note}`, sum(list, 'besiTotal'), source)];
}

/** Listrik: titik lampu & stop kontak (kabel, conduit, inbow sudah di dalam analisa). */
export function electricalWork({ summary, multiplier = 1, note = '', perPoint = null }) {
  const cable = (length) => (length > 0 ? { coef: { 'M.788': length, CONDUIT_M: length } } : {});
  const source = 'Kalkulator MEP';
  return [
    { template: 'listrik.titik-lampu', category: 'mep', label: `Instalasi Titik Lampu${note}`, jumlah: (summary.totalTitikLampu || 0) * multiplier, source, ...cable(perPoint?.lampu) },
    { template: 'listrik.titik-stop-kontak', category: 'mep', label: `Instalasi Titik Stop Kontak${note}`, jumlah: ((summary.totalStopKontak || 0) + (summary.totalStopKontakAC || 0)) * multiplier, source, ...cable(perPoint?.sk) },
  ];
}

/** Atap: pemasangan genteng beton (rangka & penutup lain belum punya tabel). */
export function roofWork({ coveringType, luas, note = '' }) {
  if (coveringType !== 'genteng_beton') return [];
  return [{ template: 'atap.genteng-beton', category: 'atap', label: `Pasangan Penutup Atap Genteng Beton${note}`, jumlah: luas, source: 'Kalkulator Atap & Baja Ringan' }];
}

/** Kawasan: paving bata 6 cm & galian saluran. */
export function infrastructureWork({ calc, pavingType }) {
  const source = 'Kalkulator Infrastruktur Kawasan';
  return [
    ...(pavingType === 'bata_6' ? [{ template: 'lain.paving-6', category: 'lain_lain', label: 'Pasangan Paving Block Tebal 6 cm', jumlah: calc.totalLuasPaving, source }] : []),
    { template: 'tanah.galian-1m', category: 'lain_lain', label: 'Galian Tanah Saluran', jumlah: calc.volGalianSaluran, source },
  ];
}
