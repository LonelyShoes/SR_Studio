/**
 * Kalkulator cor beton (murni): volume & bekisting per elemen (sloof, balok, kolom, pelat, tangga, volume langsung),
 * total cluster/dinding bersama, kebutuhan bahan per mutu, dan item yang dikirim ke RAB.
 * Dipindahkan apa adanya dari ConcreteCalculator (validasi dikembalikan sebagai { error }).
 */
import { CONCRETE_MIX, DENSITIES } from '../../data/calculatorConstants.js';
import { formatNumber, parseNum } from '../formatters.js';
import { ceilQty } from './rounding.js';

/** Satu elemen beton dari isian form; `{ error }` bila isian tidak sah. */
export function concreteElement({ currentType, inPanjang, inLebar, inTinggi, inJumlah, inKolomLebar, inKolomTebal, inKolomTinggi, inKolomJumlah, inPelatPanjang, inPelatLebar, inPelatTebal, inPelatMetode, inPelatJumlah, inPelatLuas, inTanggaTinggi, inTanggaLebar, inTanggaTebalPelat, inTanggaBordesArea, inTanggaJumlah, inTanggaAntrede, inDirectVol, inDirectJumlah }) {
  let volume = 0;
  let dimText = '';
  let qty = 1;
  let label = '';
  let bondek = 0;
  let wiremesh = 0;
  let bekisting = 0;

  if (currentType === 'sloof' || currentType === 'balok') {
    const p = parseNum(inPanjang);
    const l = parseNum(inLebar);
    const t = parseNum(inTinggi);
    qty = parseInt(inJumlah, 10) || 1;

    if (p <= 0 || l <= 0 || t <= 0) {
      return { error: 'Isi panjang, lebar, dan tinggi penampang dengan angka > 0.' };
    }
    volume = p * (l / 100) * (t / 100) * qty;
    dimText = `${p} m × ${l}/${t} cm`;
    label = currentType === 'sloof' ? 'Sloof' : 'Balok';
    bekisting = (2 * (t / 100) * p) * qty; // 2 sisi bekisting
  } else if (currentType === 'kolom') {
    const l = parseNum(inKolomLebar);
    const tb = parseNum(inKolomTebal);
    const h = parseNum(inKolomTinggi);
    qty = parseInt(inKolomJumlah, 10) || 1;

    if (l <= 0 || tb <= 0 || h <= 0) {
      return { error: 'Isi lebar, tebal, dan tinggi kolom dengan angka > 0.' };
    }
    volume = (l / 100) * (tb / 100) * h * qty;
    dimText = `${l}/${tb} cm × ${h} m`;
    label = 'Kolom';
    bekisting = (2 * (l + tb) / 100 * h) * qty; // 4 sisi bekisting
  } else if (currentType === 'pelat') {
    const p = parseNum(inPelatPanjang);
    const l = parseNum(inPelatLebar);
    const t = parseNum(inPelatTebal) || 12;
    qty = parseInt(inPelatJumlah, 10) || 1;
    // Luas dari denah menggantikan panjang × lebar.
    const luas = parseNum(inPelatLuas);

    if (luas <= 0 && (p <= 0 || l <= 0 || t <= 0)) {
      return { error: 'Isi panjang, lebar, dan tebal pelat lantai dengan angka > 0.' };
    }

    if (luas > 0) qty = 1;
    const area = luas > 0 ? luas : p * l * qty;
    volume = area * (t / 100);
    dimText = `${luas > 0 ? `${formatNumber(luas, 2)} m²` : `${p}m × ${l}m`} × ${t}cm (${inPelatMetode.toUpperCase()})`;
    label = 'Pelat Lantai Bertingkat';

    if (inPelatMetode === 'bondek') {
      bondek = area;
      wiremesh = ceilQty(area / 10); // 1 lembar wiremesh 2.1x5.4m ~10m2 efektif
    } else {
      bekisting = area;
    }
  } else if (currentType === 'tangga') {
    const h = parseNum(inTanggaTinggi) || 3.6;
    const w = parseNum(inTanggaLebar) || 1.0;
    const t = parseNum(inTanggaTebalPelat) || 12;
    // Dari denah: antrede terukur, dan tangga lurus memang tanpa bordes.
    const terukur = parseNum(inTanggaAntrede);
    const bordes = parseNum(inTanggaBordesArea) || (terukur > 0 ? 0 : 1.0);
    qty = parseInt(inTanggaJumlah, 10) || 1;

    if (h <= 0 || w <= 0) {
      return { error: 'Isi tinggi antar lantai dan lebar tangga dengan angka > 0.' };
    }

    // Standar arsitektur: optrede ~18cm, antrede ~30cm
    const optrede = 0.18;
    const antrede = terukur > 0 ? terukur : 0.30;
    const numSteps = Math.max(1, Math.round(h / optrede));
    const actualOptrede = h / numSteps;
    const slopedLength = Math.sqrt(Math.pow(numSteps * antrede, 2) + Math.pow(h, 2));

    // 1. Volume Pelat Miring
    const volPelat = slopedLength * w * (t / 100);
    // 2. Volume Prisma Segitiga Anak Tangga
    const volSteps = numSteps * (0.5 * actualOptrede * antrede * w);
    // 3. Volume Bordes Datar
    const volBordes = bordes * (t / 100);

    volume = (volPelat + volSteps + volBordes) * qty;
    dimText = `T. ${h}m, L. ${w}m (${numSteps} Trap${bordes > 0 ? ' + Bordes' : ''})`;
    label = 'Tangga Beton Bertingkat';
    bekisting = (slopedLength * w + bordes + (numSteps * actualOptrede * w)) * qty;
  } else if (currentType === 'volume') {
    const v = parseNum(inDirectVol);
    qty = parseInt(inDirectJumlah, 10) || 1;

    if (v <= 0) {
      return { error: 'Isi volume beton dengan angka > 0.' };
    }
    volume = v * qty;
    dimText = `${formatNumber(v, 2)} m³ langsung`;
    label = 'Volume Langsung';
  }

  return { volume, dimText, qty, label, bondek, wiremesh, bekisting };
}

/** Total semua elemen (cluster & dinding bersama) dan kebutuhan bahan untuk mutu terpilih. */
export function concreteTotals({ currentMutu, elements, clusterApplyMode, clusterUnits, clusterTypology, clusterRowUnits }) {
  const baseBondek = (() => {
    return elements.reduce((acc, el) => acc + (el.bondek || 0), 0);
  })();

  const baseWiremesh = (() => {
    return elements.reduce((acc, el) => acc + (el.wiremesh || 0), 0);
  })();

  // Effective Multiplier Factor & Shared Wall Calculation
  const effectiveMultiplier = clusterApplyMode === 'multiplied' ? Math.max(1, clusterUnits || 1) : 1;
  const rowN = Math.max(2, clusterRowUnits || 4);
  const sharedRatio = (rowN + 1) / (2 * rowN); // e.g. row 4 -> 0.625

  // Multiplied Calculations with per-element shared boundary scaling
  const totalVolume = (() => {
    return elements.reduce((acc, el) => {
      const mult = (clusterApplyMode === 'multiplied' && clusterTypology === 'shared' && el.isSharedBoundary)
        ? effectiveMultiplier * sharedRatio
        : effectiveMultiplier;
      return acc + (el.volume * mult);
    }, 0);
  })();

  const volumeHematShared = (() => {
    if (clusterTypology !== 'shared' || clusterApplyMode !== 'multiplied' || effectiveMultiplier <= 1) return 0;
    const doubleVol = elements.reduce((acc, el) => acc + (el.volume * effectiveMultiplier), 0);
    return Math.max(0, doubleVol - totalVolume);
  })();

  const totalBondek = baseBondek * effectiveMultiplier;
  const totalWiremesh = baseWiremesh * effectiveMultiplier;

  const totalBekisting = (() => {
    return elements.reduce((acc, el) => {
      const mult = (clusterApplyMode === 'multiplied' && clusterTypology === 'shared' && el.isSharedBoundary)
        ? effectiveMultiplier * sharedRatio
        : effectiveMultiplier;
      return acc + ((el.bekisting || 0) * mult);
    }, 0);
  })();

  const mix = CONCRETE_MIX[currentMutu];
  const semenKg = totalVolume * mix.semen;
  const semenZak = ceilQty(semenKg / DENSITIES.ZAK_SEMEN);

  const pasirKg = totalVolume * mix.pasir;
  const pasirM3 = pasirKg / DENSITIES.PASIR;

  const kerikilKg = totalVolume * mix.kerikil;
  const kerikilM3 = kerikilKg / DENSITIES.KERIKIL;

  const airL = totalVolume * mix.air;

  // Composition % by weight
  const totalWeight = semenKg + pasirKg + kerikilKg;
  const pctSemen = totalWeight > 0 ? (semenKg / totalWeight) * 100 : 0;
  const pctPasir = totalWeight > 0 ? (pasirKg / totalWeight) * 100 : 0;
  const pctKerikil = totalWeight > 0 ? (kerikilKg / totalWeight) * 100 : 0;

  return { baseBondek, baseWiremesh, effectiveMultiplier, rowN, sharedRatio, totalVolume, volumeHematShared, totalBondek, totalWiremesh, totalBekisting, mix, semenKg, semenZak, pasirKg, pasirM3, kerikilKg, kerikilM3, airL, totalWeight, pctSemen, pctPasir, pctKerikil };
}

/** Item RAB sesuai centangan. */
export function concreteBoqItems({ currentMutu, sendSemen, sendPasir, sendKerikil, sendBondek, sendWiremesh, sendBekisting, agregatDispatchUnit, hargaSemen, hargaPasir, hargaKerikil, hargaBondek, hargaWiremesh, hargaBekisting, effectiveMultiplier, totalBondek, totalWiremesh, totalBekisting, semenZak, pasirM3, kerikilM3, clusterTypology }) {
  const pSemen = parseNum(hargaSemen);
  const pBondek = parseNum(hargaBondek) || 125000;
  const pWiremesh = parseNum(hargaWiremesh) || 550000;
  const pBekisting = parseNum(hargaBekisting) || 165000;

  const clusterSuffix = effectiveMultiplier > 1
    ? (clusterTypology === 'shared'
        ? ` [Total ${effectiveMultiplier} Unit Cluster · Dinding Bersama]`
        : ` [Total ${effectiveMultiplier} Unit Cluster · Dinding Ganda]`)
    : '';
  const itemsToSend = [];

  if (sendSemen && semenZak > 0) {
    itemsToSend.push({
      category: 'struktur',
      label: `Semen Portland (${currentMutu})${clusterSuffix}`,
      satuan: 'Sak',
      jumlah: semenZak,
      harga: pSemen,
      source: `Kalkulator Cor Beton (${currentMutu})`
    });
  }

  if (sendPasir && pasirM3 > 0) {
    if (agregatDispatchUnit === 'rit') {
      const ritPasir = +(pasirM3 / 6).toFixed(1);
      itemsToSend.push({
        category: 'struktur',
        label: `Pasir Beton (${currentMutu}) — Rit Dump Truck (~6m³)${clusterSuffix}`,
        satuan: 'Rit',
        jumlah: ritPasir,
        harga: parseNum(hargaPasir) || 1650000,
        source: `Kalkulator Cor Beton (${currentMutu})`
      });
    } else {
      itemsToSend.push({
        category: 'struktur',
        label: `Pasir Beton (${currentMutu})${clusterSuffix}`,
        satuan: 'm³',
        jumlah: +pasirM3.toFixed(2),
        harga: parseNum(hargaPasir) || 380000,
        source: `Kalkulator Cor Beton (${currentMutu})`
      });
    }
  }

  if (sendKerikil && kerikilM3 > 0) {
    if (agregatDispatchUnit === 'rit') {
      const ritKerikil = +(kerikilM3 / 6).toFixed(1);
      itemsToSend.push({
        category: 'struktur',
        label: `Agregat Kasar / Kerikil Split (${currentMutu}) — Rit Dump Truck (~6m³)${clusterSuffix}`,
        satuan: 'Rit',
        jumlah: ritKerikil,
        harga: parseNum(hargaKerikil) || 1750000,
        source: `Kalkulator Cor Beton (${currentMutu})`
      });
    } else {
      itemsToSend.push({
        category: 'struktur',
        label: `Agregat Kasar / Kerikil Split (${currentMutu})${clusterSuffix}`,
        satuan: 'm³',
        jumlah: +kerikilM3.toFixed(2),
        harga: parseNum(hargaKerikil) || 380000,
        source: `Kalkulator Cor Beton (${currentMutu})`
      });
    }
  }

  if (sendBondek && totalBondek > 0) {
    itemsToSend.push({
      category: 'struktur',
      label: `Steel Floor Decking / Bondek 0.75mm (Pelat Lantai)${clusterSuffix}`,
      satuan: 'm²',
      jumlah: +totalBondek.toFixed(2),
      harga: pBondek,
      source: `Kalkulator Cor Beton (Pelat Bertingkat)`
    });
  }

  if (sendWiremesh && totalWiremesh > 0) {
    itemsToSend.push({
      category: 'struktur',
      label: `Wiremesh M8 / M10 Lembar (2.1×5.4m)${clusterSuffix}`,
      satuan: 'Lembar',
      jumlah: totalWiremesh,
      harga: pWiremesh,
      source: `Kalkulator Cor Beton (Pelat Bertingkat)`
    });
  }

  if (sendBekisting && totalBekisting > 0) {
    itemsToSend.push({
      category: 'struktur',
      label: `Bekisting Balok / Pelat / Tangga${clusterSuffix}`,
      satuan: 'm²',
      jumlah: +totalBekisting.toFixed(2),
      harga: pBekisting,
      source: `Kalkulator Cor Beton`
    });
  }

  return itemsToSend;
}
