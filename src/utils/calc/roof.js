/**
 * Kalkulator atap & baja ringan (mode standar, murni): geometri atap (luas miring, nok, lisplang per sisi), kebutuhan
 * rangka C75 & reng, penutup, nok, lisplang, sekrup (cluster), perkiraan biaya, dan item yang dikirim ke RAB.
 * Dipindahkan apa adanya dari RoofCalculator. `lVal`, `wVal`, `oVal`, `pVal` = panjang, lebar, tritisan (m) dan
 * kemiringan (°) yang sudah diurai angka.
 */
import { parseNum } from '../formatters.js';
import { ceilQty } from './rounding.js';

/** Geometri & kebutuhan bahan atap. */
export function roofQuantities({ clusterApplyMode, roofType, coveringType, lisplangMode, lisplangSisiDepan, lisplangSisiBelakang, lisplangSisiKiri, lisplangSisiKanan, lisplangManualMeter, nokMode, nokManualMeter, talangManualMeter, lVal, wVal, oVal, pVal, clusterUnits, notch = 0 }) {
  if (lVal <= 0 || wVal <= 0) {
    return {
      lEff: 0,
      wEff: 0,
      flatArea: 0,
      pitchFactor: 1,
      slopedArea: 0,
      ridgeLength: 0,
      autoRidgeLength: 0,
      perimeterLisplang: 0,
      autoPerimeterLisplang: 0,
      sisiDepanM: 0,
      sisiBelakangM: 0,
      sisiKiriM: 0,
      sisiKananM: 0,
      talangMeter: 0,
      trussBatang: 0,
      trussMeter: 0,
      rengBatang: 0,
      rengMeter: 0,
      coveringQty: 0,
      coveringUnit: 'm2',
      coveringDesc: '',
      nokQty: 0,
      lisplangQty: 0,
      sekrupQty: 0
    };
  }

  const lEff = lVal + 2 * oVal;
  const wEff = wVal + 2 * oVal;
  const flatArea = lEff * wEff - notch; // notch: bagian persegi terluar yang tidak berbangunan (denah bentuk L)

  // Sudut radian & faktor kemiringan
  const rad = (pVal * Math.PI) / 180;
  const cosPitch = Math.max(0.2, Math.cos(rad));
  const pitchFactor = 1 / cosPitch;
  const slopedArea = flatArea * pitchFactor;

  // Panjang Nok Otomatis (Ridge)
  let autoRidgeLength = 0;
  if (roofType === 'pelana') {
    autoRidgeLength = lEff;
  } else if (roofType === 'limasan') {
    const mainRidge = Math.max(1, lEff - wEff);
    const hipDiagonal = Math.sqrt(Math.pow(wEff / 2, 2) + Math.pow(wEff / 2, 2) + Math.pow((wEff / 2) * Math.tan(rad), 2));
    autoRidgeLength = mainRidge + (4 * hipDiagonal);
  } else if (roofType === 'miring') {
    autoRidgeLength = lEff;
  } else {
    autoRidgeLength = 0; // datar
  }

  const ridgeLength = (nokMode === 'manual' && parseNum(nokManualMeter) > 0)
    ? parseNum(nokManualMeter)
    : autoRidgeLength;

  // Panjang Sisi-Sisi Lisplang
  const sisiDepanM = lEff;
  const sisiBelakangM = lEff;
  const sisiKiriM = roofType === 'pelana' ? (2 * (wEff / (2 * cosPitch))) : wEff;
  const sisiKananM = roofType === 'pelana' ? (2 * (wEff / (2 * cosPitch))) : wEff;

  let autoPerimeterLisplang = 0;
  if (roofType === 'pelana') {
    autoPerimeterLisplang = (2 * lEff) + (4 * (wEff / (2 * cosPitch)));
  } else {
    autoPerimeterLisplang = 2 * (lEff + wEff);
  }

  let perimeterLisplang = 0;
  if (lisplangMode === 'auto') {
    perimeterLisplang = autoPerimeterLisplang;
  } else if (lisplangMode === 'sides') {
    let sum = 0;
    if (lisplangSisiDepan) sum += sisiDepanM;
    if (lisplangSisiBelakang) sum += sisiBelakangM;
    if (lisplangSisiKiri) sum += sisiKiriM;
    if (lisplangSisiKanan) sum += sisiKananM;
    perimeterLisplang = sum;
  } else if (lisplangMode === 'manual') {
    perimeterLisplang = parseNum(lisplangManualMeter);
  }

  const talangMeter = parseNum(talangManualMeter);

  // Material Takeoff
  // 1. Truss C75.75: ~4.2 m' per m2 luas miring atap (standar SNI)
  const trussMeter = slopedArea * 4.2 * 1.05;
  const trussBatang = ceilQty(trussMeter / 6);

  // 2. Reng R.32 (0.45mm): ~3.2 m' per m2 luas miring atap
  const rengMeter = slopedArea * 3.2 * 1.05;
  const rengBatang = ceilQty(rengMeter / 6);

  // 3. Penutup Atap
  let coveringQty = 0;
  let coveringUnit = 'm²';
  let coveringDesc = '';

  if (coveringType === 'metal_pasir') {
    coveringQty = ceilQty(slopedArea * 1.35 * 1.05); // 1.35 lembar/m2
    coveringUnit = 'Lembar';
    coveringDesc = 'Genteng Metal Berpasir 2×4 Daun';
  } else if (coveringType === 'spandek') {
    coveringQty = Math.round(slopedArea * 1.05 * 100) / 100;
    coveringUnit = 'm²';
    coveringDesc = 'Atap Spandek / Galvalum 0.35mm Menerus';
  } else if (coveringType === 'genteng_beton') {
    coveringQty = ceilQty(slopedArea * 9.8 * 1.05); // 9.8 bh/m2
    coveringUnit = 'Buah';
    coveringDesc = 'Genteng Beton Gelombang';
  } else {
    coveringQty = ceilQty(slopedArea * 18 * 1.05); // 18 bh/m2
    coveringUnit = 'Buah';
    coveringDesc = 'Genteng Morando / Palentong Besar';
  }

  // 4. Nok / Bubungan: efektif 0.9m per nok
  const nokQty = ridgeLength > 0 ? ceilQty(ridgeLength / 0.9) : 0;

  // 5. Lisplang GRC: papan panjang 2.40m
  const lisplangQty = ceilQty(perimeterLisplang / 2.4);

  // 6. Sekrup / Baut Roofing: ~20 pcs per m2
  const sekrupQty = ceilQty(slopedArea * 20);

  // Multiplier Factor
  const mult = clusterApplyMode === 'multiplied' ? Math.max(1, clusterUnits || 1) : 1;

  return {
    lEff,
    wEff,
    flatArea: Math.round(flatArea * mult * 100) / 100,
    pitchFactor,
    slopedArea: Math.round(slopedArea * mult * 100) / 100,
    ridgeLength: Math.round(ridgeLength * mult * 100) / 100,
    autoRidgeLength: Math.round(autoRidgeLength * mult * 100) / 100,
    perimeterLisplang: Math.round(perimeterLisplang * mult * 100) / 100,
    autoPerimeterLisplang: Math.round(autoPerimeterLisplang * mult * 100) / 100,
    sisiDepanM,
    sisiBelakangM,
    sisiKiriM,
    sisiKananM,
    talangMeter: Math.round(talangMeter * mult * 100) / 100,
    trussBatang: trussBatang * mult,
    trussMeter: Math.round(trussMeter * mult * 100) / 100,
    rengBatang: rengBatang * mult,
    rengMeter: Math.round(rengMeter * mult * 100) / 100,
    coveringQty: coveringQty * mult,
    coveringUnit,
    coveringDesc,
    nokQty: nokQty * mult,
    lisplangQty: lisplangQty * mult,
    sekrupQty: sekrupQty * mult
  };
}

/** Perkiraan biaya bahan yang dicentang (`calc` = roofQuantities). */
export function roofCost({ hargaTrussC75, hargaRengR32, hargaPenutup, hargaNok, hargaLisplang, hargaSekrup, hargaTalang, sendTruss, sendReng, sendCovering, sendNok, sendLisplang, sendSekrup, sekrupDispatchUnit, sendTalang, calc }) {
  let cost = 0;
  if (sendTruss) cost += calc.trussBatang * parseNum(hargaTrussC75);
  if (sendReng) cost += calc.rengBatang * parseNum(hargaRengR32);
  if (sendCovering) cost += calc.coveringQty * parseNum(hargaPenutup);
  if (sendNok) cost += calc.nokQty * parseNum(hargaNok);
  if (sendLisplang) cost += calc.lisplangQty * parseNum(hargaLisplang);
  if (sendTalang) cost += (calc.talangMeter || 0) * parseNum(hargaTalang);
  if (sendSekrup) cost += (sekrupDispatchUnit === 'dus' ? ceilQty(calc.sekrupQty / 500) : calc.sekrupQty) * parseNum(hargaSekrup);
  return cost;
}

/** Item RAB sesuai centangan. */
export function roofBoqItems({ hargaTrussC75, hargaRengR32, hargaPenutup, hargaNok, hargaLisplang, hargaSekrup, hargaTalang, sendTruss, sendReng, sendCovering, sendNok, sendLisplang, sendSekrup, sekrupDispatchUnit, sendTalang, pVal, calc }) {
  const itemsToSend = [];

  if (sendTruss && calc.trussBatang > 0) {
    itemsToSend.push({
      category: 'atap',
      label: `Baja Ringan Canai Dingin C75 (Kuda-kuda Atap ${calc.slopedArea.toFixed(1)} m²)`,
      satuan: 'Batang',
      jumlah: calc.trussBatang,
      harga: parseNum(hargaTrussC75) || 99700,
      source: 'Kalkulator Atap & Baja Ringan'
    });
  }

  if (sendReng && calc.rengBatang > 0) {
    itemsToSend.push({
      category: 'atap',
      label: `Reng Baja Ringan R.32 Tebal 0.45mm`,
      satuan: 'Batang',
      jumlah: calc.rengBatang,
      harga: parseNum(hargaRengR32) || 99700,
      source: 'Kalkulator Atap & Baja Ringan'
    });
  }

  if (sendCovering && calc.coveringQty > 0) {
    itemsToSend.push({
      category: 'atap',
      label: `${calc.coveringDesc} (Kemiringan ${pVal}°)`,
      satuan: calc.coveringUnit,
      jumlah: calc.coveringQty,
      harga: parseNum(hargaPenutup) || 30500,
      source: 'Kalkulator Atap & Baja Ringan'
    });
  }

  if (sendNok && calc.nokQty > 0) {
    itemsToSend.push({
      category: 'atap',
      label: `Nok / Bubungan Atap (${calc.ridgeLength.toFixed(1)} m')`,
      satuan: 'Keping',
      jumlah: calc.nokQty,
      harga: parseNum(hargaNok) || 25700,
      source: 'Kalkulator Atap & Baja Ringan'
    });
  }

  if (sendLisplang && calc.lisplangQty > 0) {
    itemsToSend.push({
      category: 'atap',
      label: `Lisplang GRC / Kayu (${calc.perimeterLisplang.toFixed(1)} m')`,
      satuan: 'Lembar',
      jumlah: calc.lisplangQty,
      harga: parseNum(hargaLisplang) || 65000,
      source: 'Kalkulator Atap & Baja Ringan'
    });
  }

  if (sendTalang && calc.talangMeter > 0) {
    const btgTalang = ceilQty((calc.talangMeter * 1.05) / 4.0);
    itemsToSend.push({
      category: 'atap',
      label: `Talang Air Hujan PVC Kotak (Batang @4m) (${calc.talangMeter.toFixed(1)} m')`,
      satuan: 'Batang',
      jumlah: btgTalang,
      harga: parseNum(hargaTalang) || 85000,
      source: 'Kalkulator Atap (Kemasan Batang Toko 4m)'
    });
  }

  if (sendSekrup && calc.sekrupQty > 0) {
    if (sekrupDispatchUnit === 'dus') {
      const dusCount = ceilQty(calc.sekrupQty / 500);
      itemsToSend.push({
        category: 'atap',
        label: `Sekrup / Roofing Screw Baja Ringan (Dus @500 pcs)`,
        satuan: 'Dus',
        jumlah: dusCount,
        harga: parseNum(hargaSekrup) || 125000,
        source: 'Kalkulator Atap (Kemasan Dus Toko)'
      });
    } else {
      itemsToSend.push({
        category: 'atap',
        label: `Sekrup / Roofing Screw Baja Ringan`,
        satuan: 'Buah',
        jumlah: calc.sekrupQty,
        harga: parseNum(hargaSekrup) || 450,
        source: 'Kalkulator Atap & Baja Ringan'
      });
    }
  }

  return itemsToSend;
}
