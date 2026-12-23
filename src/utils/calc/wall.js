/**
 * Kalkulator dinding (murni): luas efektif cluster, kebutuhan bahan per jenis bata, dan item yang dikirim ke RAB.
 * Dipindahkan apa adanya dari WallCalculator agar teruji tanpa React.
 */
import { parseNum } from '../formatters.js';
import { ceilQty } from './rounding.js';

/**
 * Luas efektif: dikalikan jumlah unit cluster (mode "multiplied"); pada tipologi dinding bersama, dinding pembatas
 * (party wall) dihitung sekali per pasangan unit dalam satu deret.
 */
export function wallEffectiveArea({ luas, luasPartyWall, clusterUnits, clusterApplyMode, clusterTypology, clusterRowUnits }) {
  const effectiveMultiplier = clusterApplyMode === 'multiplied' ? Math.max(1, clusterUnits || 1) : 1;
  const baseLuas = parseNum(luas);
  const partyWallVal = parseNum(luasPartyWall);
  const rowN = Math.max(2, clusterRowUnits || 4);
  const sharedWallRatio = (rowN + 1) / (2 * rowN); // e.g. row 4 -> 5/8 = 0.625

  let luasVal = baseLuas * effectiveMultiplier;
  let luasHematBata = 0;

  if (clusterTypology === 'shared' && effectiveMultiplier > 1 && partyWallVal > 0) {
    const internalLuasUnit = Math.max(0, baseLuas - partyWallVal);
    const partyWallTotalShared = partyWallVal * effectiveMultiplier * sharedWallRatio;
    const internalTotal = internalLuasUnit * effectiveMultiplier;
    luasVal = internalTotal + partyWallTotalShared;
    luasHematBata = (partyWallVal * effectiveMultiplier) - partyWallTotalShared;
  }

  return { effectiveMultiplier, baseLuas, partyWallVal, rowN, sharedWallRatio, luasVal, luasHematBata };
}

/**
 * Luas satu unit dari ukuran ruas (panjang × tinggi × jumlah) dikurangi bukaan. `openings` = daftar kalkulator Kusen per
 * unit; bukaan khusus unit hook dilewati bila dihitung untuk banyak unit, karena tidak ada di setiap unit.
 */
export function wallRuasArea({ ruas = [], openings = null, bukaanLain = 0, clusterUnits = 1 }) {
  const kotor = ruas.reduce((sum, row) => sum + Math.max(0, parseNum(row.p)) * Math.max(0, parseNum(row.t)) * Math.max(0, parseInt(row.n, 10) || 0), 0);
  let kusen = 0;
  let jumlahBukaan = 0;
  let hookDilewati = 0;
  for (const item of openings || []) {
    const qty = Math.max(0, parseInt(item.qty, 10) || 0);
    if (item.isHookOnly && clusterUnits > 1) {
      hookDilewati += qty;
      continue;
    }
    kusen += (parseFloat(item.width) || 0) * (parseFloat(item.height) || 0) * qty;
    jumlahBukaan += qty;
  }
  const bukaan = kusen + Math.max(0, parseNum(bukaanLain));
  return { kotor, kusen, bukaan, jumlahBukaan, hookDilewati, bersih: Math.max(0, +(kotor - bukaan).toFixed(4)) };
}

/** Kebutuhan bahan untuk luas efektif `luasVal` (m²). */
export function wallMaterials(luasVal, jenisBata, koef) {
  const l = luasVal;
  let r = {};

  if (jenisBata === 'merah') {
    r.bataMerahJumlah = l * koef.bataMerahJumlah;
    r.semenSpesi = l * koef.bataMerahSemenSpesi;
    r.pasirSpesi = l * koef.bataMerahPasirSpesi;
    r.bataRinganVolume = 0;
    r.bataRinganJumlah = 0;
    r.mortarInstan = 0;
    r.bataVolume = r.bataMerahJumlah * 0.05 * 0.11 * 0.22;
  } else {
    r.bataRinganVolume = l * koef.bataRinganVolume;
    r.bataRinganJumlah = l * koef.bataRinganJumlah;
    r.mortarInstan = l * koef.bataRinganMortar;
    r.semenSpesi = 0;
    r.pasirSpesi = 0;
    r.bataMerahJumlah = 0;
    r.bataVolume = r.bataRinganVolume;
  }

  r.semenPlester1 = l * koef.plesterSemen;
  r.semenPlester2 = r.semenPlester1 * 2;
  r.pasirPlester1 = l * koef.plesterPasir;
  r.pasirPlester2 = r.pasirPlester1 * 2;

  r.semenAcian1 = l * koef.acianSemen;
  r.semenAcian2 = r.semenAcian1 * 2;

  const catPerSisiL = (l * koef.catLapis) / koef.catDayaSebar;
  r.catLiter1 = catPerSisiL;
  r.catLiter2 = catPerSisiL * 2;
  r.catKg1 = r.catLiter1 * koef.catKgPerLiter;
  r.catKg2 = r.catLiter2 * koef.catKgPerLiter;

  r.totalSemen1 = r.semenSpesi + r.semenPlester1 + r.semenAcian1;
  r.totalSemen2 = r.semenSpesi + r.semenPlester2 + r.semenAcian2;
  r.totalPasir1 = r.pasirSpesi + r.pasirPlester1;
  r.totalPasir2 = r.pasirSpesi + r.pasirPlester2;

  return r;
}

/** Jumlah sak (dibulatkan ke atas). */
export function wallSacks(kg, sakKg) {
  if (!isFinite(kg) || kg <= 0) return 0;
  return ceilQty(kg / sakKg);
}

/**
 * Item RAB yang dikirim sesuai centangan bahan.
 * @param {{ calc: object, jenisBata: string, koef: object, effectiveMultiplier: number, clusterTypology: string,
 *   prices: Record<string, string|number>, send: Record<string, boolean> }} input
 */
export function wallBoqItems({ calc, jenisBata, koef, effectiveMultiplier, clusterTypology, prices = {}, send = {} }) {
  const { hargaBata, hargaMortarSak, hargaSemenSak, hargaPasirM3, hargaCatLiter } = prices;
  const { sendBataPcs, sendBataVol, sendMortarBata, sendMortarBataSak, sendSemen1Kg, sendSemen1Sak, sendSemen2Kg, sendSemen2Sak, sendPasir1, sendPasir2, sendCat1Liter, sendCat1Kg, sendCat2Liter, sendCat2Kg, sendCatPail, sendCatGalon } = send;
  const sak = (kg) => wallSacks(kg, koef.sakKg);

  const pMortarSak = parseNum(hargaMortarSak);
  const pSemenSak = parseNum(hargaSemenSak);
  const pPasirM3 = parseNum(hargaPasirM3);
  const pCatLiter = parseNum(hargaCatLiter);
  const clusterSuffix = effectiveMultiplier > 1
    ? (clusterTypology === 'shared'
        ? ` [Total ${effectiveMultiplier} Unit Cluster · Dinding Bersama]`
        : ` [Total ${effectiveMultiplier} Unit Cluster · Dinding Ganda]`)
    : '';

  const itemsToSend = [];

  // Bata Pcs & Volume
  if (sendBataPcs) {
    if (jenisBata === 'merah') {
      const pcs = ceilQty(calc.bataMerahJumlah);
      itemsToSend.push({
        category: 'dinding',
        label: `Bata Merah Standar${clusterSuffix}`,
        satuan: 'Buah',
        jumlah: pcs,
        harga: parseNum(hargaBata) || 950,
        source: 'Kalkulator Dinding'
      });
    } else {
      const pcs = ceilQty(calc.bataRinganJumlah);
      itemsToSend.push({
        category: 'dinding',
        label: `Bata Ringan Hebel (~10cm)${clusterSuffix}`,
        satuan: 'Buah',
        jumlah: pcs,
        harga: parseNum(hargaBata) || 10500,
        source: 'Kalkulator Dinding'
      });
    }
  }

  if (sendBataVol && calc.bataVolume > 0) {
    itemsToSend.push({
      category: 'dinding',
      label: `${jenisBata === 'merah' ? 'Bata Merah (Volume)' : 'Bata Ringan Hebel (Volume)'}${clusterSuffix}`,
      satuan: 'm³',
      jumlah: +calc.bataVolume.toFixed(3),
      harga: parseNum(hargaBata) || (jenisBata === 'merah' ? 650000 : 750000),
      source: 'Kalkulator Dinding'
    });
  }

  // Mortar Perekat Bata Ringan
  if (jenisBata === 'ringan') {
    if (sendMortarBata && calc.mortarInstan > 0) {
      itemsToSend.push({
        category: 'dinding',
        label: `Mortar Perekat Bata Ringan${clusterSuffix}`,
        satuan: 'Kg',
        jumlah: Math.round(calc.mortarInstan),
        harga: pMortarSak > 0 ? Math.round(pMortarSak / 40) : 0,
        source: 'Kalkulator Dinding'
      });
    }
    if (sendMortarBataSak && calc.mortarInstan > 0) {
      itemsToSend.push({
        category: 'dinding',
        label: `Mortar Perekat Bata Ringan${clusterSuffix}`,
        satuan: 'Sak',
        jumlah: sak(calc.mortarInstan),
        harga: pMortarSak,
        source: 'Kalkulator Dinding'
      });
    }
  }

  // Semen 1 Sisi vs 2 Sisi
  if (sendSemen1Kg && calc.totalSemen1 > 0) {
    itemsToSend.push({
      category: 'dinding',
      label: `Semen Portland (plester+acian, 1 sisi)${clusterSuffix}`,
      satuan: 'Kg',
      jumlah: Math.round(calc.totalSemen1),
      harga: pSemenSak > 0 ? Math.round(pSemenSak / 40) : 0,
      source: 'Kalkulator Dinding'
    });
  }
  if (sendSemen1Sak && calc.totalSemen1 > 0) {
    itemsToSend.push({
      category: 'dinding',
      label: `Semen Portland (plester+acian, 1 sisi)${clusterSuffix}`,
      satuan: 'Sak',
      jumlah: sak(calc.totalSemen1),
      harga: pSemenSak,
      source: 'Kalkulator Dinding'
    });
  }
  if (sendSemen2Kg && calc.totalSemen2 > 0) {
    itemsToSend.push({
      category: 'dinding',
      label: `Semen Portland (plester+acian, 2 sisi)${clusterSuffix}`,
      satuan: 'Kg',
      jumlah: Math.round(calc.totalSemen2),
      harga: pSemenSak > 0 ? Math.round(pSemenSak / 40) : 0,
      source: 'Kalkulator Dinding'
    });
  }
  if (sendSemen2Sak && calc.totalSemen2 > 0) {
    itemsToSend.push({
      category: 'dinding',
      label: `Semen Portland (plester+acian, 2 sisi)${clusterSuffix}`,
      satuan: 'Sak',
      jumlah: sak(calc.totalSemen2),
      harga: pSemenSak,
      source: 'Kalkulator Dinding'
    });
  }

  // Pasir 1 Sisi vs 2 Sisi
  if (sendPasir1 && calc.totalPasir1 > 0) {
    itemsToSend.push({
      category: 'dinding',
      label: `Pasir Pasang (plester, 1 sisi)${clusterSuffix}`,
      satuan: 'm³',
      jumlah: +calc.totalPasir1.toFixed(3),
      harga: pPasirM3,
      source: 'Kalkulator Dinding'
    });
  }
  if (sendPasir2 && calc.totalPasir2 > 0) {
    itemsToSend.push({
      category: 'dinding',
      label: `Pasir Pasang (plester, 2 sisi)${clusterSuffix}`,
      satuan: 'm³',
      jumlah: +calc.totalPasir2.toFixed(3),
      harga: pPasirM3,
      source: 'Kalkulator Dinding'
    });
  }

  // Cat 1 Sisi vs 2 Sisi
  if (sendCat1Liter && calc.catLiter1 > 0) {
    itemsToSend.push({
      category: 'finishing',
      label: `Cat Tembok (1 sisi)${clusterSuffix}`,
      satuan: 'Liter',
      jumlah: Math.round(calc.catLiter1),
      harga: pCatLiter,
      source: 'Kalkulator Dinding'
    });
  }
  if (sendCat1Kg && calc.catKg1 > 0) {
    itemsToSend.push({
      category: 'finishing',
      label: `Cat Tembok (1 sisi)${clusterSuffix}`,
      satuan: 'Kg',
      jumlah: Math.round(calc.catKg1),
      harga: pCatLiter > 0 ? Math.round(pCatLiter / 1.3) : 0,
      source: 'Kalkulator Dinding'
    });
  }
  if (sendCat2Liter && calc.catLiter2 > 0) {
    itemsToSend.push({
      category: 'finishing',
      label: `Cat Tembok (2 sisi)${clusterSuffix}`,
      satuan: 'Liter',
      jumlah: Math.round(calc.catLiter2),
      harga: pCatLiter,
      source: 'Kalkulator Dinding'
    });
  }
  if (sendCat2Kg && calc.catKg2 > 0) {
    itemsToSend.push({
      category: 'finishing',
      label: `Cat Tembok (2 sisi)${clusterSuffix}`,
      satuan: 'Kg',
      jumlah: Math.round(calc.catKg2),
      harga: pCatLiter > 0 ? Math.round(pCatLiter / 1.3) : 0,
      source: 'Kalkulator Dinding'
    });
  }

  // Cat Kemasan Toko (Pail @20kg & Galon @5kg)
  if (sendCatPail && calc.catKg2 > 0) {
    const pailCount = ceilQty(calc.catKg2 / 20);
    itemsToSend.push({
      category: 'finishing',
      label: `Cat Tembok Dinding 2 Sisi (Pail @20kg)${clusterSuffix}`,
      satuan: 'Pail',
      jumlah: pailCount,
      harga: parseNum(hargaCatLiter) || 650000,
      source: 'Kalkulator Dinding (Kemasan Pail 20kg)'
    });
  }

  if (sendCatGalon && calc.catKg2 > 0) {
    const galonCount = ceilQty(calc.catKg2 / 5);
    itemsToSend.push({
      category: 'finishing',
      label: `Cat Tembok Dinding 2 Sisi (Galon @5kg)${clusterSuffix}`,
      satuan: 'Galon',
      jumlah: galonCount,
      harga: parseNum(hargaCatLiter) || 175000,
      source: 'Kalkulator Dinding (Kemasan Galon 5kg)'
    });
  }

  return itemsToSend;
}
