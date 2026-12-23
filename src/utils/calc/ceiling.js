/**
 * Kalkulator plafond (murni): besaran per ruangan (lembar, rangka, penggantung, sekrup, fischer, compound, lis),
 * ringkasan semua ruangan + kemasan & biaya, dan item yang dikirim ke RAB. Dipindahkan apa adanya dari CeilingCalculator.
 */
import { parseNum } from '../formatters.js';
import { ceilQty } from './rounding.js';

/** Luas total segmen aktif & keliling (multi-segmen: jumlah keliling × 0,75 untuk sisi dalam bersama). */
export function ceilingSegmentTotals(segments) {
  const luas = segments.reduce((acc, s) => acc + s.luas, 0);
  if (segments.length === 0) return { luas, keliling: 0 };
  if (segments.length === 1) return { luas, keliling: segments[0].keliling };
  return { luas, keliling: segments.reduce((acc, s) => acc + s.keliling, 0) * 0.75 };
}

/** Besaran satu ruangan dari luas & keliling (segmen) dan pengaturan rangka/penutup/penggantung/lis. */
export function ceilingRoomQuantities({ dropTinggi, jenisPenutup, luasLembar, wasteLembar, skrupPerLembar, jarakUtama, jarakPembagi, panjangBatangHollow, skrupPerTitikRangka, tipePenggantung, jarakGantung, allowanceKawat, hitungCompound, koefCompound, koefTape, hitungLis, panjangBatangLis, lisCustomMode, lisCustomMeter, luas, keliling }) {
  const jUtama = (parseNum(jarakUtama) || 120) / 100;
  const jPembagi = (parseNum(jarakPembagi) || 60) / 100;
  const pBatang = parseNum(panjangBatangHollow) || 4;
  const sTitikRangka = parseNum(skrupPerTitikRangka) || 2;

  const jGantung = (parseNum(jarakGantung) || 120) / 100;
  const dHollow = parseNum(dropTinggi) || 0.3;
  const allowKawat = parseNum(allowanceKawat) || 0.3;

  const lLembar = parseNum(luasLembar) || 2.88;
  const wLembar = parseNum(wasteLembar) || 10;
  const sLembar = parseNum(skrupPerLembar) || 30;

  const useCompound = hitungCompound && jenisPenutup === 'gypsum';
  const kCompound = parseNum(koefCompound) || 0.35;
  const kTape = parseNum(koefTape) || 1.1;

  // Mathematical calculations
  const jumlahLembar = ceilQty((luas * (1 + wLembar / 100)) / lLembar);
  const panjangUtama = jUtama > 0 ? luas * (1 / jUtama) : 0;
  const panjangPembagi = jPembagi > 0 ? luas * (1 / jPembagi) : 0;
  const batangUtama = pBatang > 0 ? ceilQty(panjangUtama / pBatang) : 0;
  const batangPembagi = pBatang > 0 ? ceilQty(panjangPembagi / pBatang) : 0;
  const totalBatangRangka = batangUtama + batangPembagi;

  const titikSilang = (jUtama > 0 && jPembagi > 0) ? luas * (1 / jUtama) * (1 / jPembagi) : 0;
  const skrupRangkaTotal = ceilQty(titikSilang * sTitikRangka);
  const skrupPenutupTotal = jumlahLembar * sLembar;

  const titikGantung = (jUtama > 0 && jGantung > 0) ? ceilQty(luas * (1 / jUtama) * (1 / jGantung)) : 0;

  // Penggantung calculation: Kawat vs Hollow
  let panjangKawat = 0;
  let batangHollowPenggantung = 0;
  let panjangHollowPenggantung = 0;

  if (tipePenggantung === 'kawat') {
    panjangKawat = titikGantung * (dHollow + allowKawat);
  } else {
    // Lis Hollow Baja Ringan Penggantung (batang vertikal drop + sambungan)
    const pPerTitik = dHollow + 0.1; // 10cm allowance sambungan sekrup
    panjangHollowPenggantung = titikGantung * pPerTitik;
    batangHollowPenggantung = pBatang > 0 ? ceilQty(panjangHollowPenggantung / pBatang) : 0;
  }

  const fischerTotal = titikGantung; // 1 fischer/dynabolt per titik gantung ke dak

  const compoundKg = useCompound ? luas * kCompound : 0;
  const tapeM = useCompound ? luas * kTape : 0;

  const pLisBatang = parseNum(panjangBatangLis) || 4;
  const panjangLisEfektif = (lisCustomMode === 'custom' && parseNum(lisCustomMeter) > 0)
    ? parseNum(lisCustomMeter)
    : keliling;
  const batangLis = hitungLis ? ceilQty(panjangLisEfektif / pLisBatang) : 0;

  return { jUtama, jPembagi, pBatang, sTitikRangka, jGantung, dHollow, allowKawat, lLembar, wLembar, sLembar, useCompound, kCompound, kTape, jumlahLembar, panjangUtama, panjangPembagi, batangUtama, batangPembagi, totalBatangRangka, titikSilang, skrupRangkaTotal, skrupPenutupTotal, titikGantung, panjangKawat, batangHollowPenggantung, panjangHollowPenggantung, fischerTotal, compoundKg, tapeM, pLisBatang, panjangLisEfektif, batangLis };
}

/** Ringkasan semua ruangan (jumlah, kemasan beli, perkiraan biaya). */
export function ceilingSummary({ daftarRuangan, dusSkrupPcs, boxFischerPcs, beratKawatPerM, sakCompoundKg, rollTapeM, hargaPenutup, hargaRangka, hargaPenggantungKawat, hargaPenggantungHollow, hargaSkrupDus, hargaFischerBox, hargaCompoundSak, hargaTapeRoll, hargaLisBatang }) {
  let totalLuas = 0;
  let totalKeliling = 0;
  let totalLembar = 0;
  let totalBatangUtama = 0;
  let totalBatangPembagi = 0;
  let totalBatangRangka = 0;
  let totalSkrupRangka = 0;
  let totalSkrupPenutup = 0;
  let totalTitikGantung = 0;
  let totalPanjangKawat = 0;
  let totalBatangHollowGantung = 0;
  let totalPanjangHollowGantung = 0;
  let totalFischer = 0;
  let totalCompound = 0;
  let totalTape = 0;
  let totalBatangLis = 0;
  let hasCompound = false;

  daftarRuangan.forEach(r => {
    totalLuas += r.luas;
    totalKeliling += r.keliling;
    totalLembar += r.jumlahLembar;
    totalBatangUtama += r.batangUtama;
    totalBatangPembagi += r.batangPembagi;
    totalBatangRangka += r.totalBatangRangka;
    totalSkrupRangka += r.skrupRangkaTotal;
    totalSkrupPenutup += r.skrupPenutupTotal;
    totalTitikGantung += r.titikGantung;
    totalPanjangKawat += r.panjangKawat;
    totalBatangHollowGantung += r.batangHollowPenggantung;
    totalPanjangHollowGantung += r.panjangHollowPenggantung;
    totalFischer += r.fischerTotal;
    if (r.useCompound) {
      totalCompound += r.compoundKg;
      totalTape += r.tapeM;
      hasCompound = true;
    }
    totalBatangLis += r.batangLis;
  });

  const totalSkrupAll = totalSkrupRangka + totalSkrupPenutup;

  // Packaging conversions
  const dSkrup = parseNum(dusSkrupPcs) || 1000;
  const bFischer = parseNum(boxFischerPcs) || 100;
  const bKawatM = parseNum(beratKawatPerM) || 0.02;
  const sCompound = parseNum(sakCompoundKg) || 25;
  const rTape = parseNum(rollTapeM) || 75;

  const totalKawatKg = totalPanjangKawat * bKawatM;
  const totalDusSkrup = ceilQty(totalSkrupAll / dSkrup);
  const totalBoxFischer = ceilQty(totalFischer / bFischer);
  const totalSakCompound = ceilQty(totalCompound / sCompound);
  const totalRollTape = ceilQty(totalTape / rTape);

  // Cost calculations
  const pPenutup = parseNum(hargaPenutup);
  const pRangka = parseNum(hargaRangka);
  const pKawatKg = parseNum(hargaPenggantungKawat);
  const pHollowGantung = parseNum(hargaPenggantungHollow);
  const pSkrupDus = parseNum(hargaSkrupDus);
  const pFischerBox = parseNum(hargaFischerBox);
  const pCompoundSak = parseNum(hargaCompoundSak);
  const pTapeRoll = parseNum(hargaTapeRoll);
  const pLisBtg = parseNum(hargaLisBatang);

  const costPenutup = totalLembar * pPenutup;
  const costRangka = totalBatangRangka * pRangka;
  const costKawat = totalKawatKg * pKawatKg;
  const costHollowGantung = totalBatangHollowGantung * pHollowGantung;
  const costSkrup = totalDusSkrup * pSkrupDus;
  const costFischer = totalBoxFischer * pFischerBox;
  const costCompound = totalSakCompound * pCompoundSak;
  const costTape = totalRollTape * pTapeRoll;
  const costLis = totalBatangLis * pLisBtg;

  const totalEstimasiBiaya = costPenutup + costRangka + costKawat + costHollowGantung + 
    costSkrup + costFischer + costCompound + costTape + costLis;

  return {
    totalLuas,
    totalKeliling,
    totalLembar,
    totalBatangUtama,
    totalBatangPembagi,
    totalBatangRangka,
    totalSkrupRangka,
    totalSkrupPenutup,
    totalSkrupAll,
    totalDusSkrup,
    totalTitikGantung,
    totalPanjangKawat,
    totalKawatKg,
    totalBatangHollowGantung,
    totalPanjangHollowGantung,
    totalFischer,
    totalBoxFischer,
    totalCompound,
    totalSakCompound,
    totalTape,
    totalRollTape,
    hasCompound,
    totalBatangLis,
    totalEstimasiBiaya
  };
}

/** Item RAB sesuai centangan (`summary` = hasil ceilingSummary). */
export function ceilingBoqItems({ clusterApplyMode, jenisPenutup, hargaPenutup, hargaRangka, hargaPenggantungKawat, hargaPenggantungHollow, hargaSkrupDus, hargaFischerBox, hargaCompoundSak, hargaTapeRoll, hargaLisBatang, sendPenutup, sendRangka, sendPenggantung, sendSkrup, sendFischer, sendCompound, sendTape, sendLis, summary, clusterUnits }) {
  const mult = clusterApplyMode === 'multiplied' ? Math.max(1, clusterUnits || 1) : 1;
  const clusterSuffix = mult > 1 ? ` [x${mult} Unit Cluster]` : '';

  const itemsToSend = [];
  const pPenutup = parseNum(hargaPenutup);
  const pRangka = parseNum(hargaRangka);
  const pKawatKg = parseNum(hargaPenggantungKawat);
  const pHollowGantung = parseNum(hargaPenggantungHollow);
  const pSkrupDus = parseNum(hargaSkrupDus);
  const pFischerBox = parseNum(hargaFischerBox);
  const pCompoundSak = parseNum(hargaCompoundSak);
  const pTapeRoll = parseNum(hargaTapeRoll);
  const pLisBtg = parseNum(hargaLisBatang);

  // 1. Lembar Penutup Plafond
  if (sendPenutup && summary.totalLembar > 0) {
    itemsToSend.push({
      category: 'plafond',
      label: `Penutup Plafond ${jenisPenutup.toUpperCase()} (120×240 cm)${clusterSuffix}`,
      satuan: 'Lembar',
      jumlah: summary.totalLembar * mult,
      harga: pPenutup,
      source: 'Kalkulator Plafond'
    });
  }

  // 2. Rangka Hollow Plafond
  if (sendRangka && summary.totalBatangRangka > 0) {
    itemsToSend.push({
      category: 'plafond',
      label: `Rangka Plafond Hollow Baja Ringan / Galvalum (4m)${clusterSuffix}`,
      satuan: 'Batang',
      jumlah: summary.totalBatangRangka * mult,
      harga: pRangka,
      source: 'Kalkulator Plafond'
    });
  }

  // 3. Penggantung Plafond (Kawat vs Lis Hollow)
  if (sendPenggantung) {
    if (summary.totalKawatKg > 0) {
      itemsToSend.push({
        category: 'plafond',
        label: `Kawat Penggantung Plafond Galvanis Ø2mm${clusterSuffix}`,
        satuan: 'Kg',
        jumlah: +(summary.totalKawatKg * mult).toFixed(2),
        harga: pKawatKg,
        source: 'Kalkulator Plafond'
      });
    }
    if (summary.totalBatangHollowGantung > 0) {
      itemsToSend.push({
        category: 'plafond',
        label: `Penggantung Rangka Plafond Hollow Baja Ringan (4m)${clusterSuffix}`,
        satuan: 'Batang',
        jumlah: summary.totalBatangHollowGantung * mult,
        harga: pHollowGantung,
        source: 'Kalkulator Plafond'
      });
    }
  }

  // 4. Skrup Plafond
  if (sendSkrup && summary.totalDusSkrup > 0) {
    itemsToSend.push({
      category: 'plafond',
      label: `Skrup Plafond & Rangka Hollow${clusterSuffix}`,
      satuan: 'Dus',
      jumlah: summary.totalDusSkrup * mult,
      harga: pSkrupDus,
      source: 'Kalkulator Plafond'
    });
  }

  // 5. Fischer / Dynabolt
  if (sendFischer && summary.totalBoxFischer > 0) {
    itemsToSend.push({
      category: 'plafond',
      label: `Fischer / Dynabolt Penggantung Dak${clusterSuffix}`,
      satuan: 'Box',
      jumlah: summary.totalBoxFischer * mult,
      harga: pFischerBox,
      source: 'Kalkulator Plafond'
    });
  }

  // 6. Compound Gypsum
  if (sendCompound && summary.totalSakCompound > 0) {
    itemsToSend.push({
      category: 'plafond',
      label: `Compound Gypsum Sambungan Plafond${clusterSuffix}`,
      satuan: 'Sak',
      jumlah: summary.totalSakCompound * mult,
      harga: pCompoundSak,
      source: 'Kalkulator Plafond'
    });
  }

  // 7. Tape Sambungan
  if (sendTape && summary.totalRollTape > 0) {
    itemsToSend.push({
      category: 'plafond',
      label: `Tape Sambungan Plafond Gypsum (Paper Tape / Kasa)${clusterSuffix}`,
      satuan: 'Roll',
      jumlah: summary.totalRollTape * mult,
      harga: pTapeRoll,
      source: 'Kalkulator Plafond'
    });
  }

  // 8. Lis Profil Plafond
  if (sendLis && summary.totalBatangLis > 0) {
    itemsToSend.push({
      category: 'plafond',
      label: `Lis Profil Plafond Tepi Dinding (4m)${clusterSuffix}`,
      satuan: 'Batang',
      jumlah: summary.totalBatangLis * mult,
      harga: pLisBtg,
      source: 'Kalkulator Plafond'
    });
  }

  return itemsToSend;
}
