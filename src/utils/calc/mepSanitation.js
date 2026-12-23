/**
 * Kalkulator MEP (elektrikal) & sanitasi/plumbing (murni): panjang kabel per sirkuit, rekap bahan & biaya elektrikal,
 * rekap pipa, fitting & saniter, serta item yang dikirim ke RAB untuk keduanya (cluster).
 * Dipindahkan apa adanya dari MepSanitationCalculator (validasi sirkuit dikembalikan sebagai { error }).
 */
import { parseNum } from '../formatters.js';
import { ceilQty } from './rounding.js';

/** Satu sirkuit dari isian form (panjang kabel = (feeder + bentang + jatuhan) × 1,10); `{ error }` bila tanpa titik. */
export function mepCircuit({ daftarSirkuit, cNama, cJenisKabel, cMcbAmp, cFeederDist, cSpanDist, cTitikLampu, cTitikSaklarTunggal, cTitikSaklarGanda, cTitikSaklarTriple, cTitikStopKontak, cTitikStopKontakAC, cDropSaklar, cDropSK }) {
  const feeder = parseNum(cFeederDist) || 0;
  const span = parseNum(cSpanDist) || 0;
  const tLampu = parseInt(cTitikLampu, 10) || 0;
  const tSaklar1 = parseInt(cTitikSaklarTunggal, 10) || 0;
  const tSaklar2 = parseInt(cTitikSaklarGanda, 10) || 0;
  const tSaklar3 = parseInt(cTitikSaklarTriple, 10) || 0;
  const tSK = parseInt(cTitikStopKontak, 10) || 0;
  const tSKAC = parseInt(cTitikStopKontakAC, 10) || 0;

  const totalNodes = tLampu + tSaklar1 + tSaklar2 + tSaklar3 + tSK + tSKAC;
  if (totalNodes === 0) {
    return { error: "Masukkan minimal satu titik beban (lampu, saklar, atau stop kontak) pada sirkuit ini." };
  }

  const dropSaklar = parseNum(cDropSaklar) || 1.5;
  const dropSK = parseNum(cDropSK) || 2.5;

  const totalSaklar = tSaklar1 + tSaklar2 + tSaklar3;
  const totalTitikBeban = tLampu + tSK + tSKAC;
  const spanCount = Math.max(0, (totalTitikBeban + totalSaklar) - 1);
  const horizontalRun = feeder + (spanCount * span);
  const verticalDroppers = (totalSaklar * dropSaklar) + ((tSK + tSKAC) * dropSK);
  const panjangKabelRaw = (horizontalRun + verticalDroppers) * 1.10;

  const newCircuit = {
    id: Date.now(),
    nama: cNama.trim() || `Grup ${daftarSirkuit.length + 1}`,
    jenisKabel: cJenisKabel,
    mcbAmp: cMcbAmp,
    feederDist: feeder,
    spanDist: span,
    titikLampu: tLampu,
    titikSaklarTunggal: tSaklar1,
    titikSaklarGanda: tSaklar2,
    titikSaklarTriple: tSaklar3,
    titikStopKontak: tSK,
    titikStopKontakAC: tSKAC,
    dropSaklar,
    dropSK,
    panjangKabelRaw
  };

  return newCircuit;
}

/** Rekap kabel, pipa konduit, saklar, stop kontak, lampu, MCB, dan perkiraan biaya semua sirkuit. */
export function mepTotals({ daftarSirkuit, hargaKabel2x15, hargaKabel3x15, hargaKabel3x25, hargaKabel3x4, hargaPipaKonduit, hargaSaklarTunggal, hargaSaklarGanda, hargaSaklarTriple, hargaStopKontak, hargaStopKontakAC, hargaFittingLampu, hargaLampuLED, hargaMcbBox, hargaMcbUnit, hargaInbowDus, hargaTDus }) {
  let totalKabel2x15 = 0;
  let totalKabel3x15 = 0;
  let totalKabel3x25 = 0;
  let totalKabel3x4 = 0;

  let totalTitikLampu = 0;
  let totalSaklarTunggal = 0;
  let totalSaklarGanda = 0;
  let totalSaklarTriple = 0;
  let totalStopKontak = 0;
  let totalStopKontakAC = 0;

  daftarSirkuit.forEach(c => {
    if (c.jenisKabel === 'nym_2x1.5') totalKabel2x15 += c.panjangKabelRaw;
    else if (c.jenisKabel === 'nym_3x1.5') totalKabel3x15 += c.panjangKabelRaw;
    else if (c.jenisKabel === 'nym_3x2.5') totalKabel3x25 += c.panjangKabelRaw;
    else if (c.jenisKabel === 'nym_3x4') totalKabel3x4 += c.panjangKabelRaw;

    totalTitikLampu += c.titikLampu;
    totalSaklarTunggal += c.titikSaklarTunggal;
    totalSaklarGanda += c.titikSaklarGanda;
    totalSaklarTriple += c.titikSaklarTriple;
    totalStopKontak += c.titikStopKontak;
    totalStopKontakAC += c.titikStopKontakAC;
  });

  const totalKabelAll = totalKabel2x15 + totalKabel3x15 + totalKabel3x25 + totalKabel3x4;
  const totalBatangKonduit = ceilQty(totalKabelAll / 3.0);
  const totalInbowDus = totalSaklarTunggal + totalSaklarGanda + totalSaklarTriple + totalStopKontak + totalStopKontakAC;
  const totalTDus = daftarSirkuit.length > 0 ? ceilQty(totalTitikLampu + (daftarSirkuit.length * 2)) : 0;
  const totalMcbGrup = daftarSirkuit.length;
  const totalMcbAll = totalMcbGrup > 0 ? totalMcbGrup + 1 : 0;

  const pK215 = parseNum(hargaKabel2x15);
  const pK315 = parseNum(hargaKabel3x15);
  const pK325 = parseNum(hargaKabel3x25);
  const pK34 = parseNum(hargaKabel3x4);
  const pKonduit = parseNum(hargaPipaKonduit);
  const pSak1 = parseNum(hargaSaklarTunggal);
  const pSak2 = parseNum(hargaSaklarGanda);
  const pSak3 = parseNum(hargaSaklarTriple);
  const pSK = parseNum(hargaStopKontak);
  const pSKAC = parseNum(hargaStopKontakAC);
  const pFitting = parseNum(hargaFittingLampu);
  const pLED = parseNum(hargaLampuLED);
  const pMcbBox = parseNum(hargaMcbBox);
  const pMcbUnit = parseNum(hargaMcbUnit);
  const pInbow = parseNum(hargaInbowDus);
  const pTDus = parseNum(hargaTDus);

  const costKabel = (totalKabel2x15 * pK215) + (totalKabel3x15 * pK315) + (totalKabel3x25 * pK325) + (totalKabel3x4 * pK34);
  const costKonduit = totalBatangKonduit * pKonduit;
  const costSaklarSK = (totalSaklarTunggal * pSak1) + (totalSaklarGanda * pSak2) + (totalSaklarTriple * pSak3) + (totalStopKontak * pSK) + (totalStopKontakAC * pSKAC);
  const costLampu = (totalTitikLampu * pFitting) + (totalTitikLampu * pLED);
  const costMcbPanel = totalMcbAll > 0 ? pMcbBox + (totalMcbAll * pMcbUnit) : 0;
  const costDus = (totalInbowDus * pInbow) + (totalTDus * pTDus);

  const totalEstimasiMep = costKabel + costKonduit + costSaklarSK + costLampu + costMcbPanel + costDus;

  return {
    totalKabel2x15,
    totalKabel3x15,
    totalKabel3x25,
    totalKabel3x4,
    totalKabelAll,
    totalBatangKonduit,
    totalTitikLampu,
    totalSaklarTunggal,
    totalSaklarGanda,
    totalSaklarTriple,
    totalStopKontak,
    totalStopKontakAC,
    totalInbowDus,
    totalTDus,
    totalMcbGrup,
    totalMcbAll,
    totalEstimasiMep
  };
}

/**
 * Rekap titik air, pipa (batang), fitting, saniter, dan perkiraan biaya sanitasi.
 * `measured` { utama, cabang, kotor, bekas, fitting }: panjang bersih (m) dari denah, menggantikan isian jarak.
 */
export function sanitationTotals({ pdamTorenDist, pipaUtamaDia, cabangDistPerTitik, qtyKranDinding, qtyShower, qtyWastafel, qtyClosetDuduk, qtyClosetJongkok, qtySinkDapur, qtyMesinCuci, distSepticTank, distGreyWater, qtyBakKontrol, hargaPipaAW12, hargaPipaAW34, hargaPipaAW1, hargaPipaD2, hargaPipaD3, hargaPipaD4, hargaKranAir, hargaShower, hargaWastafelUnit, hargaClosetDudukUnit, hargaClosetJongkokUnit, hargaFloorDrainUnit, hargaBiotankUnit, hargaBakKontrolUnit, diaPipaKotor, diaPipaBekas, qtyFloorDrain, distPipaVent, measured = null }) {
  const kran = parseInt(qtyKranDinding, 10) || 0;
  const shower = parseInt(qtyShower, 10) || 0;
  const wastafel = parseInt(qtyWastafel, 10) || 0;
  const closetD = parseInt(qtyClosetDuduk, 10) || 0;
  const closetJ = parseInt(qtyClosetJongkok, 10) || 0;
  const sink = parseInt(qtySinkDapur, 10) || 0;
  const cuci = parseInt(qtyMesinCuci, 10) || 0;

  const totalTitikAirBersih = kran + shower + wastafel + closetD + closetJ + sink + cuci;
  const totalCloset = closetD + closetJ;
  const totalFloorDrain = parseInt(qtyFloorDrain, 10) || 0;
  const totalBakKontrol = parseInt(qtyBakKontrol, 10) || 0;

  const pMainDist = parseNum(pdamTorenDist) || 0;
  const pBranchDistPerTitik = parseNum(cabangDistPerTitik) || (totalTitikAirBersih > 0 ? 2.5 : 0);

  const totalMeterPipaUtama = (measured ? measured.utama : Math.max(0, pMainDist)) * 1.10;
  const totalMeterPipaCabang = (measured ? measured.cabang : totalTitikAirBersih * pBranchDistPerTitik) * 1.10;

  const btgPipaUtama = totalMeterPipaUtama > 0 ? ceilQty(totalMeterPipaUtama / 4.0) : 0;
  const btgPipaCabang12 = totalMeterPipaCabang > 0 ? ceilQty(totalMeterPipaCabang / 4.0) : 0;

  const distBlack = measured ? measured.kotor : parseNum(distSepticTank) || 0;
  const totalMeterPipaKotor = distBlack > 0 ? distBlack * 1.10 : 0;
  const btgPipaKotor = totalMeterPipaKotor > 0 ? ceilQty(totalMeterPipaKotor / 4.0) : 0;

  const distGrey = measured ? measured.bekas : parseNum(distGreyWater) || 0;
  const totalMeterPipaBekas = distGrey > 0 ? distGrey * 1.10 : 0;
  const btgPipaBekas = totalMeterPipaBekas > 0 ? ceilQty(totalMeterPipaBekas / 4.0) : 0;

  const distVent = parseNum(distPipaVent) || 0;
  const btgPipaVent = distVent > 0 ? ceilQty(distVent / 4.0) : 0;

  const totalKddKuningan = totalTitikAirBersih;
  const totalFittingTeeElbow = measured ? measured.fitting : totalTitikAirBersih > 0 ? ceilQty(totalTitikAirBersih * 2.5) : 0;

  const pPipa12 = parseNum(hargaPipaAW12);
  const pPipa34 = parseNum(hargaPipaAW34);
  const pPipa1 = parseNum(hargaPipaAW1);
  const pPipaD2 = parseNum(hargaPipaD2);
  const pPipaD3 = parseNum(hargaPipaD3);
  const pPipaD4 = parseNum(hargaPipaD4);
  const pKran = parseNum(hargaKranAir);
  const pShower = parseNum(hargaShower);
  const pWastafel = parseNum(hargaWastafelUnit);
  const pClosetD = parseNum(hargaClosetDudukUnit);
  const pClosetJ = parseNum(hargaClosetJongkokUnit);
  const pFD = parseNum(hargaFloorDrainUnit);
  const pBio = parseNum(hargaBiotankUnit);
  const pBK = parseNum(hargaBakKontrolUnit);

  const pricePipaUtama = pipaUtamaDia === '1' ? pPipa1 : pPipa34;
  const pricePipaKotor = diaPipaKotor === '3' ? pPipaD3 : pPipaD4;
  const pricePipaBekas = diaPipaBekas === '3' ? pPipaD3 : pPipaD2;

  const costPipaBersih = (btgPipaUtama * pricePipaUtama) + (btgPipaCabang12 * pPipa12);
  const costPipaKotor = (btgPipaKotor * pricePipaKotor) + (btgPipaVent * pPipaD2);
  const costPipaBekas = btgPipaBekas * pricePipaBekas;
  const costSaniter = (kran * pKran) + (shower * pShower) + (wastafel * pWastafel) + (closetD * pClosetD) + (closetJ * pClosetJ) + (totalFloorDrain * pFD);
  const costSepticBak = (totalCloset > 0 || distBlack > 0 ? pBio : 0) + (totalBakKontrol * pBK);

  const totalEstimasiSanitasi = costPipaBersih + costPipaKotor + costPipaBekas + costSaniter + costSepticBak;

  return {
    totalTitikAirBersih,
    totalCloset,
    totalFloorDrain,
    totalBakKontrol,
    totalMeterPipaUtama,
    totalMeterPipaCabang,
    btgPipaUtama,
    btgPipaCabang12,
    totalMeterPipaKotor,
    btgPipaKotor,
    totalMeterPipaBekas,
    btgPipaBekas,
    btgPipaVent,
    totalKddKuningan,
    totalFittingTeeElbow,
    totalEstimasiSanitasi
  };
}

/** Item RAB elektrikal sesuai centangan (`mepSummary` = hasil mepTotals). */
export function mepBoqItems({ clusterApplyMode, hargaKabel2x15, hargaKabel3x15, hargaKabel3x25, hargaKabel3x4, hargaPipaKonduit, hargaSaklarTunggal, hargaSaklarGanda, hargaSaklarTriple, hargaStopKontak, hargaStopKontakAC, hargaFittingLampu, hargaLampuLED, hargaMcbBox, hargaMcbUnit, hargaInbowDus, hargaTDus, sendKabel, sendKonduit, sendSaklarSK, sendLampu, sendMcbPanel, sendDusAksesoris, kabelSatuanMode, inSdpLt2, inKwhCluster, hargaSdp, hargaKwh, mepSummary, clusterUnits }) {
  const mult = clusterApplyMode === 'multiplied' ? Math.max(1, clusterUnits || 1) : 1;
  const clusterSuffix = mult > 1 ? ` [x${mult} Unit Cluster]` : '';

  const itemsToSend = [];
  const pK215 = parseNum(hargaKabel2x15);
  const pK315 = parseNum(hargaKabel3x15);
  const pK325 = parseNum(hargaKabel3x25);
  const pK34 = parseNum(hargaKabel3x4);
  const pKonduit = parseNum(hargaPipaKonduit);
  const pSak1 = parseNum(hargaSaklarTunggal);
  const pSak2 = parseNum(hargaSaklarGanda);
  const pSak3 = parseNum(hargaSaklarTriple);
  const pSK = parseNum(hargaStopKontak);
  const pSKAC = parseNum(hargaStopKontakAC);
  const pFitting = parseNum(hargaFittingLampu);
  const pLED = parseNum(hargaLampuLED);
  const pMcbBox = parseNum(hargaMcbBox);
  const pInbow = parseNum(hargaInbowDus);
  const pTDus = parseNum(hargaTDus);

  // 1. Kabel Listrik
  if (sendKabel) {
    const getKabelConfig = (totalM, basePrice, labelText) => {
      if (kabelSatuanMode === 'roll50') {
        const rolls = ceilQty(totalM / 50);
        return {
          label: `${labelText} (Roll 50m)${clusterSuffix}`,
          satuan: 'Roll',
          jumlah: rolls,
          harga: basePrice > 0 ? basePrice * 50 : 0
        };
      } else if (kabelSatuanMode === 'roll100') {
        const rolls = ceilQty(totalM / 100);
        return {
          label: `${labelText} (Roll 100m)${clusterSuffix}`,
          satuan: 'Roll',
          jumlah: rolls,
          harga: basePrice > 0 ? basePrice * 100 : 0
        };
      }
      return {
        label: `${labelText}${clusterSuffix}`,
        satuan: 'm\'',
        jumlah: Math.round(totalM),
        harga: basePrice
      };
    };

    if (mepSummary.totalKabel2x15 > 0) {
      const conf = getKabelConfig(mepSummary.totalKabel2x15 * mult, pK215, 'Kabel NYM 2x1.5mm² (Instalasi Penerangan)');
      itemsToSend.push({ category: 'mep', ...conf, source: 'Kalkulator MEP' });
    }
    if (mepSummary.totalKabel3x15 > 0) {
      const conf = getKabelConfig(mepSummary.totalKabel3x15 * mult, pK315, 'Kabel NYM 3x1.5mm² (Instalasi Lampu Grounding)');
      itemsToSend.push({ category: 'mep', ...conf, source: 'Kalkulator MEP' });
    }
    if (mepSummary.totalKabel3x25 > 0) {
      const conf = getKabelConfig(mepSummary.totalKabel3x25 * mult, pK325, 'Kabel NYM 3x2.5mm² (Instalasi Stop Kontak Daya)');
      itemsToSend.push({ category: 'mep', ...conf, source: 'Kalkulator MEP' });
    }
    if (mepSummary.totalKabel3x4 > 0) {
      const conf = getKabelConfig(mepSummary.totalKabel3x4 * mult, pK34, 'Kabel NYM 3x4mm² (Instalasi Khusus / AC / Feeder)');
      itemsToSend.push({ category: 'mep', ...conf, source: 'Kalkulator MEP' });
    }
  }

  // 2. Pipa Konduit
  if (sendKonduit && mepSummary.totalBatangKonduit > 0) {
    itemsToSend.push({
      category: 'mep',
      label: `Pipa Konduit Listrik PVC 20mm (3m)${clusterSuffix}`,
      satuan: 'Batang',
      jumlah: mepSummary.totalBatangKonduit * mult,
      harga: pKonduit,
      source: 'Kalkulator MEP'
    });
  }

  // 3. Saklar & Stop Kontak
  if (sendSaklarSK) {
    if (mepSummary.totalSaklarTunggal > 0) {
      itemsToSend.push({
        category: 'mep',
        label: `Saklar Tunggal${clusterSuffix}`,
        satuan: 'Buah',
        jumlah: mepSummary.totalSaklarTunggal * mult,
        harga: pSak1,
        source: 'Kalkulator MEP'
      });
    }
    if (mepSummary.totalSaklarGanda > 0) {
      itemsToSend.push({
        category: 'mep',
        label: `Saklar Ganda (Seri)${clusterSuffix}`,
        satuan: 'Buah',
        jumlah: mepSummary.totalSaklarGanda * mult,
        harga: pSak2,
        source: 'Kalkulator MEP'
      });
    }
    if (mepSummary.totalSaklarTriple > 0) {
      itemsToSend.push({
        category: 'mep',
        label: `Saklar Triple${clusterSuffix}`,
        satuan: 'Buah',
        jumlah: mepSummary.totalSaklarTriple * mult,
        harga: pSak3,
        source: 'Kalkulator MEP'
      });
    }
    if (mepSummary.totalStopKontak > 0) {
      itemsToSend.push({
        category: 'mep',
        label: `Stop Kontak 1P 10A (Standar)${clusterSuffix}`,
        satuan: 'Buah',
        jumlah: mepSummary.totalStopKontak * mult,
        harga: pSK,
        source: 'Kalkulator MEP'
      });
    }
    if (mepSummary.totalStopKontakAC > 0) {
      itemsToSend.push({
        category: 'mep',
        label: `Stop Kontak AC / Daya Khusus${clusterSuffix}`,
        satuan: 'Buah',
        jumlah: mepSummary.totalStopKontakAC * mult,
        harga: pSKAC,
        source: 'Kalkulator MEP'
      });
    }
  }

  // 4. Lampu & Fitting
  if (sendLampu && mepSummary.totalTitikLampu > 0) {
    itemsToSend.push({
      category: 'mep',
      label: `Fitting E27 / Downlight Plafond${clusterSuffix}`,
      satuan: 'Buah',
      jumlah: mepSummary.totalTitikLampu * mult,
      harga: pFitting,
      source: 'Kalkulator MEP'
    });
    itemsToSend.push({
      category: 'mep',
      label: `Lampu LED E27 10 Watt${clusterSuffix}`,
      satuan: 'Buah',
      jumlah: mepSummary.totalTitikLampu * mult,
      harga: pLED,
      source: 'Kalkulator MEP'
    });
  }

  // 5. MCB & Panel Box
  if (sendMcbPanel && mepSummary.totalMcbAll > 0) {
    itemsToSend.push({
      category: 'mep',
      label: `MCB Box + MCB Unit (${mepSummary.totalMcbAll} Group)${clusterSuffix}`,
      satuan: 'Unit',
      jumlah: 1 * mult,
      harga: pMcbBox + (mepSummary.totalMcbAll * parseNum(hargaMcbUnit)),
      source: 'Kalkulator MEP'
    });
  }

  // 6. Inbow & T-Dus
  if (sendDusAksesoris) {
    if (mepSummary.totalInbowDus > 0) {
      itemsToSend.push({
        category: 'mep',
        label: `Inbow Dus Mangkok Saklar / Stop Kontak${clusterSuffix}`,
        satuan: 'Buah',
        jumlah: mepSummary.totalInbowDus * mult,
        harga: pInbow,
        source: 'Kalkulator MEP'
      });
    }
    if (mepSummary.totalTDus > 0) {
      itemsToSend.push({
        category: 'mep',
        label: `T-Dus / Junction Box Percabangan Listrik${clusterSuffix}`,
        satuan: 'Buah',
        jumlah: mepSummary.totalTDus * mult,
        harga: pTDus,
        source: 'Kalkulator MEP'
      });
    }
  }

  // 7. Tambahan Bertingkat: Sub-Distribution Panel (SDP Lt. 2)
  if (inSdpLt2) {
    itemsToSend.push({
      category: 'mep',
      label: `Sub-Distribution Panel (SDP) Box MCB Lantai 2${clusterSuffix}`,
      satuan: 'Unit',
      jumlah: 1 * mult,
      harga: parseNum(hargaSdp) || 450000,
      source: 'Kalkulator MEP (Bertingkat)'
    });
    itemsToSend.push({
      category: 'mep',
      label: `Kabel Feeder NYM 3x4mm² (MDP ke SDP Lt. 2)${clusterSuffix}`,
      satuan: 'm\'',
      jumlah: 15 * mult,
      harga: parseNum(hargaKabel3x4) || 28500,
      source: 'Kalkulator MEP (Bertingkat)'
    });
  }

  // 8. Tambahan Cluster: KWH Meter PLN
  if (inKwhCluster) {
    itemsToSend.push({
      category: 'mep',
      label: `KWH Meter Prabayar PLN + MCB Pembatas${clusterSuffix}`,
      satuan: 'Unit',
      jumlah: 1 * mult,
      harga: parseNum(hargaKwh) || 1250000,
      source: 'Kalkulator MEP (Cluster)'
    });
  }

  return itemsToSend;
}

/** Item RAB sanitasi sesuai centangan (`sanitasiSummary` = hasil sanitationTotals). */
export function sanitationBoqItems({ clusterApplyMode, pipaSatuanMode, pipaUtamaDia, qtyKranDinding, qtyShower, qtyWastafel, qtyClosetDuduk, qtyClosetJongkok, distSepticTank, hargaPipaAW12, hargaPipaAW34, hargaPipaAW1, hargaPipaD2, hargaPipaD3, hargaPipaD4, hargaKranAir, hargaShower, hargaWastafelUnit, hargaClosetDudukUnit, hargaClosetJongkokUnit, hargaFloorDrainUnit, hargaBiotankUnit, hargaBakKontrolUnit, sendPipaAirBersih, sendPipaAirKotor, sendPipaAirBekas, sendSaniterKran, sendSaniterKloset, sendSepticTank, inRiserTinggi, inRiserShafts, enableRiser, inRoofTank, inBoosterPump, inRadar, inBiofilType, hargaRoofTank, hargaBoosterPump, hargaRadar, diaPipaKotor, diaPipaBekas, qtyFloorDrain, sanitasiSummary, clusterUnits }) {
  const mult = clusterApplyMode === 'multiplied' ? Math.max(1, clusterUnits || 1) : 1;
  const clusterSuffix = mult > 1 ? ` [x${mult} Unit Cluster]` : '';

  const itemsToSend = [];
  const pPipa12 = parseNum(hargaPipaAW12);
  const pPipa34 = parseNum(hargaPipaAW34);
  const pPipa1 = parseNum(hargaPipaAW1);
  const pPipaD2 = parseNum(hargaPipaD2);
  const pPipaD3 = parseNum(hargaPipaD3);
  const pPipaD4 = parseNum(hargaPipaD4);
  const pKran = parseNum(hargaKranAir);
  const pShower = parseNum(hargaShower);
  const pWastafel = parseNum(hargaWastafelUnit);
  const pClosetD = parseNum(hargaClosetDudukUnit);
  const pClosetJ = parseNum(hargaClosetJongkokUnit);
  const pFD = parseNum(hargaFloorDrainUnit);
  const pBio = parseNum(hargaBiotankUnit);
  const pBK = parseNum(hargaBakKontrolUnit);

  // 1. Pipa Air Bersih
  if (sendPipaAirBersih) {
    if (sanitasiSummary.btgPipaCabang12 > 0) {
      if (pipaSatuanMode === 'batang') {
        itemsToSend.push({
          category: 'sanitasi',
          label: `Pipa PVC AW Dia. 1/2 Inch (15mm) (Batang 4m)${clusterSuffix}`,
          satuan: 'Batang',
          jumlah: sanitasiSummary.btgPipaCabang12 * mult,
          harga: pPipa12,
          source: 'Kalkulator Sanitasi'
        });
      } else {
        itemsToSend.push({
          category: 'sanitasi',
          label: `Pipa PVC AW Dia. 1/2 Inch (15mm) — Cabang Saniter${clusterSuffix}`,
          satuan: 'm\'',
          jumlah: Math.round(sanitasiSummary.totalMeterPipaCabang * mult),
          harga: Math.round(pPipa12 / 4),
          source: 'Kalkulator Sanitasi'
        });
      }
    }
    if (sanitasiSummary.btgPipaUtama > 0) {
      const diaLabel = pipaUtamaDia === '1' ? '1 Inch (25mm)' : '3/4 Inch (20mm)';
      const fullP = pipaUtamaDia === '1' ? pPipa1 : pPipa34;
      if (pipaSatuanMode === 'batang') {
        itemsToSend.push({
          category: 'sanitasi',
          label: `Pipa PVC AW Dia. ${diaLabel} (Batang 4m)${clusterSuffix}`,
          satuan: 'Batang',
          jumlah: sanitasiSummary.btgPipaUtama * mult,
          harga: fullP,
          source: 'Kalkulator Sanitasi'
        });
      } else {
        itemsToSend.push({
          category: 'sanitasi',
          label: `Pipa PVC AW Dia. ${diaLabel} — Distribusi Utama${clusterSuffix}`,
          satuan: 'm\'',
          jumlah: Math.round(sanitasiSummary.totalMeterPipaUtama * mult),
          harga: Math.round(fullP / 4),
          source: 'Kalkulator Sanitasi'
        });
      }
    }
  }

  // 2. Pipa Air Kotor
  if (sendPipaAirKotor && sanitasiSummary.btgPipaKotor > 0) {
    const diaKotorLabel = diaPipaKotor === '3' ? '3 Inch (75mm)' : '4 Inch (100mm)';
    const fullPKotor = diaPipaKotor === '3' ? pPipaD3 : pPipaD4;
    if (pipaSatuanMode === 'batang') {
      itemsToSend.push({
        category: 'sanitasi',
        label: `Pipa PVC AW/D Dia. ${diaKotorLabel} (Batang 4m)${clusterSuffix}`,
        satuan: 'Batang',
        jumlah: sanitasiSummary.btgPipaKotor * mult,
        harga: fullPKotor,
        source: 'Kalkulator Sanitasi'
      });
    } else {
      itemsToSend.push({
        category: 'sanitasi',
        label: `Pipa PVC AW/D Dia. ${diaKotorLabel} — Pembuangan Kloset${clusterSuffix}`,
        satuan: 'm\'',
        jumlah: Math.round(sanitasiSummary.totalMeterPipaKotor * mult),
        harga: Math.round(fullPKotor / 4),
        source: 'Kalkulator Sanitasi'
      });
    }
  }

  // 3. Pipa Air Bekas
  if (sendPipaAirBekas && sanitasiSummary.btgPipaBekas > 0) {
    const diaBekasLabel = diaPipaBekas === '3' ? '3 Inch (75mm)' : '2 Inch (50mm)';
    const fullPBekas = diaPipaBekas === '3' ? pPipaD3 : pPipaD2;
    if (pipaSatuanMode === 'batang') {
      itemsToSend.push({
        category: 'sanitasi',
        label: `Pipa PVC D Dia. ${diaBekasLabel} (Batang 4m)${clusterSuffix}`,
        satuan: 'Batang',
        jumlah: sanitasiSummary.btgPipaBekas * mult,
        harga: fullPBekas,
        source: 'Kalkulator Sanitasi'
      });
    } else {
      itemsToSend.push({
        category: 'sanitasi',
        label: `Pipa PVC D Dia. ${diaBekasLabel} — Saluran Air Bekas${clusterSuffix}`,
        satuan: 'm\'',
        jumlah: Math.round(sanitasiSummary.totalMeterPipaBekas * mult),
        harga: Math.round(fullPBekas / 4),
        source: 'Kalkulator Sanitasi'
      });
    }
  }

  // 4. Kran & Shower
  if (sendSaniterKran) {
    const kran = parseInt(qtyKranDinding, 10) || 0;
    const shower = parseInt(qtyShower, 10) || 0;
    const fd = parseInt(qtyFloorDrain, 10) || 0;
    if (kran > 0) {
      itemsToSend.push({
        category: 'sanitasi',
        label: `Kran Air Standar${clusterSuffix}`,
        satuan: 'Buah',
        jumlah: kran * mult,
        harga: pKran,
        source: 'Kalkulator Sanitasi'
      });
    }
    if (shower > 0) {
      itemsToSend.push({
        category: 'sanitasi',
        label: `Shower Mandi + Stop Kran Set${clusterSuffix}`,
        satuan: 'Set',
        jumlah: shower * mult,
        harga: pShower,
        source: 'Kalkulator Sanitasi'
      });
    }
    if (fd > 0) {
      itemsToSend.push({
        category: 'sanitasi',
        label: `Floor Drain${clusterSuffix}`,
        satuan: 'Buah',
        jumlah: fd * mult,
        harga: pFD,
        source: 'Kalkulator Sanitasi'
      });
    }
  }

  // 5. Kloset & Wastafel
  if (sendSaniterKloset) {
    const closetD = parseInt(qtyClosetDuduk, 10) || 0;
    const closetJ = parseInt(qtyClosetJongkok, 10) || 0;
    const wastafel = parseInt(qtyWastafel, 10) || 0;
    if (closetD > 0) {
      itemsToSend.push({
        category: 'sanitasi',
        label: `Closet Duduk (Standar)${clusterSuffix}`,
        satuan: 'Unit',
        jumlah: closetD * mult,
        harga: pClosetD,
        source: 'Kalkulator Sanitasi'
      });
    }
    if (closetJ > 0) {
      itemsToSend.push({
        category: 'sanitasi',
        label: `Closet Jongkok${clusterSuffix}`,
        satuan: 'Unit',
        jumlah: closetJ * mult,
        harga: pClosetJ,
        source: 'Kalkulator Sanitasi'
      });
    }
    if (wastafel > 0) {
      itemsToSend.push({
        category: 'sanitasi',
        label: `Wastafel + Aksesoris${clusterSuffix}`,
        satuan: 'Unit',
        jumlah: wastafel * mult,
        harga: pWastafel,
        source: 'Kalkulator Sanitasi'
      });
    }
  }

  // 6. Septic Tank & Bak Kontrol
  if (sendSepticTank) {
    const closetD = parseInt(qtyClosetDuduk, 10) || 0;
    const closetJ = parseInt(qtyClosetJongkok, 10) || 0;
    const distBlack = parseNum(distSepticTank) || 0;
    if (closetD > 0 || closetJ > 0 || distBlack > 0) {
      if (inBiofilType === 'komunal') {
        itemsToSend.push({
          category: 'sanitasi',
          label: `Septictank Biofil Komunal (Kapasitas 3.000–5.000 Liter)`,
          satuan: 'Unit',
          jumlah: 1,
          harga: parseNum(hargaBiotankUnit) ? parseNum(hargaBiotankUnit) * 3 : 7500000,
          source: 'Kalkulator Sanitasi (Biofil Komunal)'
        });
      } else {
        itemsToSend.push({
          category: 'sanitasi',
          label: `Septictank Biofil (Kapasitas Individual 500-800L)${clusterSuffix}`,
          satuan: 'Unit',
          jumlah: 1 * mult,
          harga: pBio || 2500000,
          source: 'Kalkulator Sanitasi'
        });
      }
    }
    if (sanitasiSummary.totalBakKontrol > 0) {
      itemsToSend.push({
        category: 'sanitasi',
        label: `Bak Kontrol Air Kotor (Pas. Bata 40x40cm)${clusterSuffix}`,
        satuan: 'Unit',
        jumlah: sanitasiSummary.totalBakKontrol * mult,
        harga: pBK,
        source: 'Kalkulator Sanitasi'
      });
    }
  }

  // 7. Pipa Riser Vertikal (Antar Lantai Bertingkat)
  if (enableRiser) {
    const riserH = parseNum(inRiserTinggi) || 3.6;
    const shafts = parseInt(inRiserShafts, 10) || 1;
    const riserM = riserH * shafts * mult;

    if (pipaSatuanMode === 'batang') {
      itemsToSend.push({
        category: 'sanitasi',
        label: `Pipa Riser Vertikal PVC AW/D 4" (Shaft Tinja) — Batang 4m${clusterSuffix}`,
        satuan: 'Batang',
        jumlah: ceilQty(riserM / 4),
        harga: pPipaD4 || 220000,
        source: 'Kalkulator Sanitasi (Riser Bertingkat)'
      });
      itemsToSend.push({
        category: 'sanitasi',
        label: `Pipa Riser Vertikal PVC AW/D 3" (Shaft Bekas) — Batang 4m${clusterSuffix}`,
        satuan: 'Batang',
        jumlah: ceilQty(riserM / 4),
        harga: pPipaD3 || 152000,
        source: 'Kalkulator Sanitasi (Riser Bertingkat)'
      });
      itemsToSend.push({
        category: 'sanitasi',
        label: `Pipa Riser Vertikal PVC AW 3/4" (Air Bersih) — Batang 4m${clusterSuffix}`,
        satuan: 'Batang',
        jumlah: ceilQty(riserM / 4),
        harga: pPipa34 || 72000,
        source: 'Kalkulator Sanitasi (Riser Bertingkat)'
      });
      itemsToSend.push({
        category: 'sanitasi',
        label: `Pipa Vent Udara PVC 1.5" — Batang 4m${clusterSuffix}`,
        satuan: 'Batang',
        jumlah: ceilQty(((riserH + 1.0) * shafts * mult) / 4),
        harga: pPipa12 || 56000,
        source: 'Kalkulator Sanitasi (Riser Bertingkat)'
      });
    } else {
      itemsToSend.push({
        category: 'sanitasi',
        label: `Pipa Riser Vertikal PVC AW/D 4" (Shaft Air Kotor Tinja)${clusterSuffix}`,
        satuan: 'm\'',
        jumlah: Math.round(riserM),
        harga: Math.round(pPipaD4 / 4) || 55000,
        source: 'Kalkulator Sanitasi (Riser Bertingkat)'
      });
      itemsToSend.push({
        category: 'sanitasi',
        label: `Pipa Riser Vertikal PVC AW/D 3" (Shaft Air Bekas Mandi)${clusterSuffix}`,
        satuan: 'm\'',
        jumlah: Math.round(riserM),
        harga: Math.round(pPipaD3 / 4) || 38000,
        source: 'Kalkulator Sanitasi (Riser Bertingkat)'
      });
      itemsToSend.push({
        category: 'sanitasi',
        label: `Pipa Riser Vertikal PVC AW 3/4" (Distribusi Air Bersih Toren)${clusterSuffix}`,
        satuan: 'm\'',
        jumlah: Math.round(riserM),
        harga: Math.round(pPipa34 / 4) || 18000,
        source: 'Kalkulator Sanitasi (Riser Bertingkat)'
      });
      itemsToSend.push({
        category: 'sanitasi',
        label: `Pipa Vent Udara PVC 1.5" (Pelepas Tekanan Udara)${clusterSuffix}`,
        satuan: 'm\'',
        jumlah: Math.round((riserH + 1.0) * shafts * mult),
        harga: Math.round(pPipa12 / 4) || 14000,
        source: 'Kalkulator Sanitasi (Riser Bertingkat)'
      });
    }
  }

  // 8. Toren Air Atas & Pompa Booster
  if (inRoofTank !== 'none') {
    const torenPrice = inRoofTank === '500' ? 950000 : inRoofTank === '1000' ? 1650000 : 2450000;
    const torenQty = inBiofilType === 'komunal' ? 1 : 1 * mult;
    itemsToSend.push({
      category: 'sanitasi',
      label: `Tangki Air Atas / Toren Polyethylene ${inRoofTank} Liter${clusterSuffix}`,
      satuan: 'Unit',
      jumlah: torenQty,
      harga: parseNum(hargaRoofTank) || torenPrice,
      source: 'Kalkulator Sanitasi (Toren Atas)'
    });
  }

  if (inBoosterPump) {
    const boosterQty = inBiofilType === 'komunal' ? 1 : 1 * mult;
    itemsToSend.push({
      category: 'sanitasi',
      label: `Pompa Pendorong Air Otomatis (Booster Pump 125-200W)${clusterSuffix}`,
      satuan: 'Unit',
      jumlah: boosterQty,
      harga: parseNum(hargaBoosterPump) || 750000,
      source: 'Kalkulator Sanitasi (Booster Pump)'
    });
  }

  if (inRadar) {
    const radarQty = inBiofilType === 'komunal' ? 1 : 1 * mult;
    itemsToSend.push({
      category: 'sanitasi',
      label: `Pelampung Otomatis Radar Tangki Air (Water Level Switch)${clusterSuffix}`,
      satuan: 'Unit',
      jumlah: radarQty,
      harga: parseNum(hargaRadar) || 85000,
      source: 'Kalkulator Sanitasi'
    });
  }

  return itemsToSend;
}
