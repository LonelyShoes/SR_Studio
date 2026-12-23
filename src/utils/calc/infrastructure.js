/**
 * Kalkulator infrastruktur kawasan (murni): jalan paving & kanstin, saluran U-ditch, pagar keliling, pos jaga & gerbang —
 * besaran teknis, perkiraan biaya, dan item yang dikirim ke RAB. Dipindahkan apa adanya dari InfrastructureCalculator.
 */
import { parseNum } from '../formatters.js';
import { ceilQty } from './rounding.js';

/** Besaran teknis seluruh pekerjaan kawasan. */
export function infrastructureQuantities({ pavingPanjang, pavingLebar, pavingAreaTambahan, pavingType, hitungKanstin, sisiKanstin, panjangSaluran, tipeSaluran, pakaiTutupUditch, panjangPagar, tinggiPagar, tipePagar, tebalAbuBatu, tebalSirtu }) {
  // 1. Jalan & Paving
  const pJalan = parseNum(pavingPanjang);
  const lJalan = parseNum(pavingLebar);
  const areaTambahan = parseNum(pavingAreaTambahan);
  const luasJalanUtama = pJalan * lJalan;
  const totalLuasPaving = luasJalanUtama + areaTambahan;

  let koefPcsPerM2 = 44; // bata standar 10x20cm
  let namaPaving = 'Paving Block Bata Tebal 6 cm (K-250)';
  if (pavingType === 'bata_8') {
    koefPcsPerM2 = 44;
    namaPaving = 'Paving Block Bata Tebal 8 cm Heavy Duty (K-300)';
  } else if (pavingType === 'segi_enam') {
    koefPcsPerM2 = 29;
    namaPaving = 'Paving Block Hexagon / Segi Enam 6 cm';
  } else if (pavingType === 'grass_block') {
    koefPcsPerM2 = 8.3;
    namaPaving = 'Grass Block Lubang Rumput 8 cm';
  }

  const totalPcsPaving = ceilQty(totalLuasPaving * koefPcsPerM2 * 1.03); // waste 3%
  const volAbuBatu = +(totalLuasPaving * (parseNum(tebalAbuBatu) || 0.05) * 1.2).toFixed(2); // faktor padat 1.2
  const volSirtu = +(totalLuasPaving * (parseNum(tebalSirtu) || 0.15) * 1.25).toFixed(2); // faktor padat 1.25

  // Kanstin: panjang = pJalan * sisi (misal 2 sisi kiri & kanan)
  const panjangKanstinMeter = hitungKanstin ? pJalan * (parseNum(sisiKanstin) || 2) : 0;
  const pcsKanstin = panjangKanstinMeter > 0 ? ceilQty(panjangKanstinMeter / 0.4) : 0; // panjang modul 40cm

  // 2. Saluran Drainase
  const pSaluran = parseNum(panjangSaluran);
  // Dimensi galian perkiraan
  let lebarGalian = 0.5;
  let dalamGalian = 0.5;
  let namaUditch = 'U-Ditch Precast 30×30 cm (Panjang 1.20m)';
  if (tipeSaluran === 'uditch_40') {
    lebarGalian = 0.6;
    dalamGalian = 0.6;
    namaUditch = 'U-Ditch Precast 40×40 cm (Panjang 1.20m)';
  } else if (tipeSaluran === 'uditch_50') {
    lebarGalian = 0.7;
    dalamGalian = 0.7;
    namaUditch = 'U-Ditch Precast 50×50 cm (Panjang 1.20m)';
  } else if (tipeSaluran === 'batu_kali') {
    lebarGalian = 0.5;
    dalamGalian = 0.5;
    namaUditch = 'Saluran Pasangan Batu Kali';
  }

  const batangUditch = ceilQty(pSaluran / 1.2); // modul 1.2 meter
  const tutupUditch = pakaiTutupUditch ? ceilQty(pSaluran / 0.6) : 0; // tutup biasanya modul 60 cm
  const volGalianSaluran = +(pSaluran * lebarGalian * dalamGalian).toFixed(2);
  const volPasirUrugSaluran = +(pSaluran * lebarGalian * 0.05).toFixed(2); // 5cm pasir urug dasar

  // 3. Pagar Keliling & Gerbang
  const pPagar = parseNum(panjangPagar);
  const tPagar = parseNum(tinggiPagar) || 2.0;
  const luasPagarM2 = pPagar * tPagar;

  let panelPcs = 0;
  let tiangKolomPcs = 0;
  if (tipePagar === 'panel_beton') {
    // Panel 240 x 40 x 5 cm
    const jumlahLembarPerTumpuk = ceilQty(tPagar / 0.4);
    const jumlahBentang = ceilQty(pPagar / 2.4);
    panelPcs = jumlahBentang * jumlahLembarPerTumpuk;
    tiangKolomPcs = jumlahBentang + 1;
  }

  return {
    totalLuasPaving,
    namaPaving,
    totalPcsPaving,
    volAbuBatu,
    volSirtu,
    panjangKanstinMeter,
    pcsKanstin,
    namaUditch,
    batangUditch,
    tutupUditch,
    volGalianSaluran,
    volPasirUrugSaluran,
    pPagar,
    tPagar,
    luasPagarM2,
    panelPcs,
    tiangKolomPcs
  };
}

/** Perkiraan anggaran bahan/pekerjaan yang dicentang (`calc` = infrastructureQuantities). */
export function infrastructureCost({ hargaPaving, hargaAbuBatu, hargaSirtu, hargaKanstin, hargaUditch, hargaTutupUditch, hargaGalian, includePosSatpam, includeGerbang, lebarGerbang, hargaPagar, hargaPosSatpam, hargaGerbang, sendPaving, sendAbuBatu, sendSirtu, sendKanstin, sendUditch, sendTutupUditch, sendGalianSaluran, sendPagarKawasan, sendPosSatpam, sendGerbangKawasan, calc }) {
  let cost = 0;
  if (sendPaving) cost += calc.totalLuasPaving * parseNum(hargaPaving);
  if (sendAbuBatu) cost += calc.volAbuBatu * parseNum(hargaAbuBatu);
  if (sendSirtu) cost += calc.volSirtu * parseNum(hargaSirtu);
  if (sendKanstin && calc.pcsKanstin > 0) cost += calc.pcsKanstin * parseNum(hargaKanstin);
  if (sendUditch && calc.batangUditch > 0) cost += calc.batangUditch * parseNum(hargaUditch);
  if (sendTutupUditch && calc.tutupUditch > 0) cost += calc.tutupUditch * parseNum(hargaTutupUditch);
  if (sendGalianSaluran && calc.volGalianSaluran > 0) cost += calc.volGalianSaluran * parseNum(hargaGalian);
  if (sendPagarKawasan && calc.pPagar > 0) cost += calc.pPagar * parseNum(hargaPagar);
  if (includePosSatpam && sendPosSatpam) cost += parseNum(hargaPosSatpam);
  if (includeGerbang && sendGerbangKawasan) cost += parseNum(lebarGerbang) * parseNum(hargaGerbang);
  return cost;
}

/** Item RAB sesuai centangan. */
export function infrastructureBoqItems({ hargaPaving, hargaAbuBatu, hargaSirtu, hargaKanstin, panjangSaluran, tipeTutup, hargaUditch, hargaTutupUditch, hargaGalian, tipePagar, includePosSatpam, tipePos, includeGerbang, lebarGerbang, hargaPagar, hargaPosSatpam, hargaGerbang, sendPaving, sendAbuBatu, sendSirtu, sendKanstin, sendUditch, sendTutupUditch, sendGalianSaluran, sendPagarKawasan, sendPosSatpam, sendGerbangKawasan, calc }) {
  const itemsToSend = [];

  // Paving Block
  if (sendPaving && calc.totalLuasPaving > 0) {
    itemsToSend.push({
      category: 'lain_lain',
      label: `${calc.namaPaving} (Luas ${calc.totalLuasPaving.toFixed(1)} m²)`,
      satuan: 'm²',
      jumlah: +calc.totalLuasPaving.toFixed(2),
      harga: parseNum(hargaPaving) || 85000,
      source: 'Kalkulator Infrastruktur Kawasan'
    });
  }

  // Abu Batu
  if (sendAbuBatu && calc.volAbuBatu > 0) {
    itemsToSend.push({
      category: 'tanah_pondasi',
      label: `Abu Batu / Pasir Alas Paving Jalan Lingkungan t=5cm`,
      satuan: 'm³',
      jumlah: calc.volAbuBatu,
      harga: parseNum(hargaAbuBatu) || 320000,
      source: 'Kalkulator Infrastruktur Kawasan'
    });
  }

  // Sirtu
  if (sendSirtu && calc.volSirtu > 0) {
    itemsToSend.push({
      category: 'tanah_pondasi',
      label: `Lapisan Pondasi Bawah Sirtu / Agregat Jalan Lingkungan t=15cm`,
      satuan: 'm³',
      jumlah: calc.volSirtu,
      harga: parseNum(hargaSirtu) || 215000,
      source: 'Kalkulator Infrastruktur Kawasan'
    });
  }

  // Kanstin
  if (sendKanstin && calc.pcsKanstin > 0) {
    itemsToSend.push({
      category: 'lain_lain',
      label: `Kanstin / Kerb Beton Pengunci Tepi Jalan (${calc.panjangKanstinMeter} m')`,
      satuan: 'Buah',
      jumlah: calc.pcsKanstin,
      harga: parseNum(hargaKanstin) || 42000,
      source: 'Kalkulator Infrastruktur Kawasan'
    });
  }

  // U-Ditch
  if (sendUditch && calc.batangUditch > 0) {
    itemsToSend.push({
      category: 'lain_lain',
      label: `${calc.namaUditch} Saluran Drainase Depan Kavling (${parseNum(panjangSaluran)} m')`,
      satuan: 'Batang',
      jumlah: calc.batangUditch,
      harga: parseNum(hargaUditch) || 195000,
      source: 'Kalkulator Infrastruktur Kawasan'
    });
  }

  // Tutup U-Ditch
  if (sendTutupUditch && calc.tutupUditch > 0) {
    const coverLabel = tipeTutup === 'heavy' ? 'Cover U-Ditch Heavy Duty (Beban Mobil)' : 'Cover U-Ditch Light Duty (Pedestrian)';
    itemsToSend.push({
      category: 'lain_lain',
      label: `${coverLabel} Modul 60cm`,
      satuan: 'Buah',
      jumlah: calc.tutupUditch,
      harga: parseNum(hargaTutupUditch) || 95000,
      source: 'Kalkulator Infrastruktur Kawasan'
    });
  }

  // Galian Saluran
  if (sendGalianSaluran && calc.volGalianSaluran > 0) {
    itemsToSend.push({
      category: 'tanah_pondasi',
      label: `Galian Tanah Saluran Drainase U-Ditch`,
      satuan: 'm³',
      jumlah: calc.volGalianSaluran,
      harga: parseNum(hargaGalian) || 85000,
      source: 'Kalkulator Infrastruktur Kawasan'
    });
  }

  // Pagar Keliling
  if (sendPagarKawasan && calc.pPagar > 0) {
    const pagarLabel = tipePagar === 'panel_beton'
      ? `Pagar Panel Beton Precast T.${calc.tPagar}m (${calc.pPagar} m')`
      : tipePagar === 'bata_plester'
      ? `Pagar Pasangan Bata Ringan / Hebel T.${calc.tPagar}m Diplester Aci`
      : `Pagar BRC Galvanis T.${calc.tPagar}m + Tiang`;

    itemsToSend.push({
      category: 'lain_lain',
      label: pagarLabel,
      satuan: 'm\'',
      jumlah: calc.pPagar,
      harga: parseNum(hargaPagar) || 385000,
      source: 'Kalkulator Infrastruktur Kawasan'
    });
  }

  // Pos Satpam
  if (includePosSatpam && sendPosSatpam) {
    itemsToSend.push({
      category: 'lain_lain',
      label: `Pos Satpam / Pos Security Cluster (Tipe ${tipePos === 'standar' ? '2×2m Standar' : '2×3m + Toilet'})`,
      satuan: 'Unit',
      jumlah: 1,
      harga: parseNum(hargaPosSatpam) || 18500000,
      source: 'Kalkulator Infrastruktur Kawasan'
    });
  }

  // Gerbang Utama
  if (includeGerbang && sendGerbangKawasan) {
    const lGerbang = parseNum(lebarGerbang) || 6.0;
    itemsToSend.push({
      category: 'lain_lain',
      label: `Main Gate Pintu Gerbang Cluster Besi Hollow Galvanis (Lebar ${lGerbang}m)`,
      satuan: 'm\'',
      jumlah: lGerbang,
      harga: parseNum(hargaGerbang) || 1200000,
      source: 'Kalkulator Infrastruktur Kawasan'
    });
  }

  return itemsToSend;
}
