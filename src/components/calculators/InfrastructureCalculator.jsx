import React, { useMemo } from 'react';
import { useBoQ } from '../../context/BoQContext';
import { formatNumber, parseNum, formatRp } from '../../utils/formatters';
import { infrastructureBoqItems, infrastructureCost, infrastructureQuantities } from '../../utils/calc/infrastructure';
import {
  ArrowLeft,
  Send,
  Route,
  Trees,
  ShieldCheck,
  Droplets,
} from 'lucide-react';
import { usePersistentState } from '../../hooks/usePersistentCalculatorState';
import { CalcResultBar } from '../common/CalcResultBar';

export function InfrastructureCalculator() {
  const { setActiveTab, queueCalculatedItems, showToast } = useBoQ();

  // ==================== 1. JALAN PAVING & KANSTIN ====================
  const [pavingPanjang, setPavingPanjang] = usePersistentState('sr_calc_inf_paving_p', '50'); // meter
  const [pavingLebar, setPavingLebar] = usePersistentState('sr_calc_inf_paving_l', '5.0'); // meter
  const [pavingAreaTambahan, setPavingAreaTambahan] = usePersistentState('sr_calc_inf_paving_add', ''); // misal carport/tikungan m²
  const [pavingType, setPavingType] = usePersistentState('sr_calc_inf_paving_type', 'bata_6'); // 'bata_6' | 'bata_8' | 'segi_enam' | 'grass_block'
  
  // Ketebalan lapisan
  const [tebalAbuBatu] = usePersistentState('sr_calc_inf_abu_batu_t', '0.05'); // meter (5cm)
  const [tebalSirtu] = usePersistentState('sr_calc_inf_sirtu_t', '0.15'); // meter (15cm)
  
  // Kanstin
  const [hitungKanstin, setHitungKanstin] = usePersistentState('sr_calc_inf_hitung_kanstin', true);
  const [sisiKanstin, setSisiKanstin] = usePersistentState('sr_calc_inf_sisi_kanstin', '2'); // '2' sisi kiri & kanan, atau '1' satu sisi

  // Harga Satuan Default (Perwali Semarang TA 2026 / Analisa Pasar)
  const [hargaPaving, setHargaPaving] = usePersistentState('sr_calc_inf_h_paving', '85000'); // Rp/m² terpasang atau per pcs
  const [hargaAbuBatu, setHargaAbuBatu] = usePersistentState('sr_calc_inf_h_abu_batu', '320000'); // Rp/m³
  const [hargaSirtu, setHargaSirtu] = usePersistentState('sr_calc_inf_h_sirtu', '215000'); // Rp/m³ (Perwali M.135)
  const [hargaKanstin, setHargaKanstin] = usePersistentState('sr_calc_inf_h_kanstin', '42000'); // Rp/buah (40x20x10cm)

  // ==================== 2. SALURAN DRAINASE U-DITCH ====================
  const [panjangSaluran, setPanjangSaluran] = usePersistentState('sr_calc_inf_saluran_p', '100'); // meter
  const [tipeSaluran, setTipeSaluran] = usePersistentState('sr_calc_inf_saluran_type', 'uditch_30'); // 'uditch_30' | 'uditch_40' | 'uditch_50' | 'batu_kali'
  const [pakaiTutupUditch, setPakaiTutupUditch] = usePersistentState('sr_calc_inf_pakai_tutup', true);
  const [tipeTutup, setTipeTutup] = usePersistentState('sr_calc_inf_tutup_type', 'heavy'); // 'heavy' (bisa dilewati mobil) | 'light' (pejalan kaki)

  const [hargaUditch, setHargaUditch] = usePersistentState('sr_calc_inf_h_uditch', '195000'); // Rp/btg modul 1.2m
  const [hargaTutupUditch, setHargaTutupUditch] = usePersistentState('sr_calc_inf_h_tutup', '95000'); // Rp/buah modul 0.6m
  const [hargaGalian, setHargaGalian] = usePersistentState('sr_calc_inf_h_galian', '85000'); // Rp/m³

  // ==================== 3. PAGAR KELILING KAWASAN ====================
  const [panjangPagar, setPanjangPagar] = usePersistentState('sr_calc_inf_pagar_p', '60'); // meter
  const [tinggiPagar, setTinggiPagar] = usePersistentState('sr_calc_inf_pagar_t', '2.0'); // meter
  const [tipePagar, setTipePagar] = usePersistentState('sr_calc_inf_pagar_type', 'panel_beton'); // 'panel_beton' | 'bata_plester' | 'brc'
  
  // Pos Jaga / Security & Gerbang
  const [includePosSatpam, setIncludePosSatpam] = usePersistentState('sr_calc_inf_include_pos', true);
  const [tipePos, setTipePos] = usePersistentState('sr_calc_inf_pos_type', 'standar'); // 'standar' (2x2m) | 'lengkap' (2x3m + toilet)
  const [includeGerbang, setIncludeGerbang] = usePersistentState('sr_calc_inf_include_gerbang', true);
  const [lebarGerbang, setLebarGerbang] = usePersistentState('sr_calc_inf_gerbang_l', '6.0'); // meter

  const [hargaPagar, setHargaPagar] = usePersistentState('sr_calc_inf_h_pagar', '385000'); // Rp/m' terpasang
  const [hargaPosSatpam, setHargaPosSatpam] = usePersistentState('sr_calc_inf_h_pos', '18500000'); // Rp/unit
  const [hargaGerbang, setHargaGerbang] = usePersistentState('sr_calc_inf_h_gerbang', '1200000'); // Rp/m'

  // ==================== CHECKBOX KIRIM BOQ ====================
  const [sendPaving, setSendPaving] = usePersistentState('sr_calc_inf_send_paving', true);
  const [sendAbuBatu, setSendAbuBatu] = usePersistentState('sr_calc_inf_send_abu_batu', true);
  const [sendSirtu, setSendSirtu] = usePersistentState('sr_calc_inf_send_sirtu', true);
  const [sendKanstin, setSendKanstin] = usePersistentState('sr_calc_inf_send_kanstin', true);
  const [sendUditch, setSendUditch] = usePersistentState('sr_calc_inf_send_uditch', true);
  const [sendTutupUditch, setSendTutupUditch] = usePersistentState('sr_calc_inf_send_tutup', true);
  const [sendGalianSaluran, setSendGalianSaluran] = usePersistentState('sr_calc_inf_send_galian', true);
  const [sendPagarKawasan, setSendPagarKawasan] = usePersistentState('sr_calc_inf_send_pagar', true);
  const [sendPosSatpam, setSendPosSatpam] = usePersistentState('sr_calc_inf_send_pos', true);
  const [sendGerbangKawasan, setSendGerbangKawasan] = usePersistentState('sr_calc_inf_send_gerbang', true);

  // ==================== KALKULASI TEKNIS ====================
  const calc = useMemo(() => {
    return infrastructureQuantities({ pavingPanjang, pavingLebar, pavingAreaTambahan, pavingType, hitungKanstin, sisiKanstin, panjangSaluran, tipeSaluran, pakaiTutupUditch, panjangPagar, tinggiPagar, tipePagar, tebalAbuBatu, tebalSirtu });
  }, [
    pavingPanjang, pavingLebar, pavingAreaTambahan, pavingType, tebalAbuBatu, tebalSirtu, hitungKanstin, sisiKanstin,
    panjangSaluran, tipeSaluran, pakaiTutupUditch,
    panjangPagar, tinggiPagar, tipePagar
  ]);

  // Estimasi Total Anggaran
  const totalEstimasiBiaya = useMemo(() => {
    return infrastructureCost({ hargaPaving, hargaAbuBatu, hargaSirtu, hargaKanstin, hargaUditch, hargaTutupUditch, hargaGalian, includePosSatpam, includeGerbang, lebarGerbang, hargaPagar, hargaPosSatpam, hargaGerbang, sendPaving, sendAbuBatu, sendSirtu, sendKanstin, sendUditch, sendTutupUditch, sendGalianSaluran, sendPagarKawasan, sendPosSatpam, sendGerbangKawasan, calc });
  }, [
    calc, sendPaving, sendAbuBatu, sendSirtu, sendKanstin, sendUditch, sendTutupUditch, sendGalianSaluran,
    sendPagarKawasan, includePosSatpam, sendPosSatpam, includeGerbang, sendGerbangKawasan,
    hargaPaving, hargaAbuBatu, hargaSirtu, hargaKanstin, hargaUditch, hargaTutupUditch, hargaGalian,
    hargaPagar, hargaPosSatpam, hargaGerbang, lebarGerbang
  ]);

  // Kirim ke BoQ
  // Bahan yang dikirim ke BoQ; bilah hasil menampilkan daftar yang sama.
  const buildItems = () => infrastructureBoqItems({ hargaPaving, hargaAbuBatu, hargaSirtu, hargaKanstin, panjangSaluran, tipeTutup, hargaUditch, hargaTutupUditch, hargaGalian, tipePagar, includePosSatpam, tipePos, includeGerbang, lebarGerbang, hargaPagar, hargaPosSatpam, hargaGerbang, sendPaving, sendAbuBatu, sendSirtu, sendKanstin, sendUditch, sendTutupUditch, sendGalianSaluran, sendPagarKawasan, sendPosSatpam, sendGerbangKawasan, calc });

  const handleSendToBoQ = () => {
    const itemsToSend = buildItems();

    if (itemsToSend.length === 0) {
      showToast("Pilih minimal satu item pekerjaan infrastruktur untuk dikirim ke BoQ.", "warning");
      return;
    }

    queueCalculatedItems(itemsToSend, () => {
      // Optional reset
    });
  };

  return (
    <div className="space-y-6 pb-28 max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6">
      
      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-3xl bg-slate-900 text-white p-4 sm:p-7 border border-slate-800 shadow-2xl">
        <div className="absolute -top-24 -right-24 w-72 sm:w-80 h-72 sm:h-80 bg-emerald-500/15 rounded-full blur-3xl pointer-events-none" />
        
        <div className="relative z-10 space-y-3 sm:space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 px-2.5 sm:px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-mono font-bold tracking-wide truncate">
              <Trees className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">CLUSTER INFRASTRUCTURE & SITE WORKS</span>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('boq')}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-semibold border border-slate-700 transition-all shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Ke BoQ</span>
            </button>
          </div>

          <div className="max-w-2xl">
            <h1 className="font-heading text-2xl sm:text-3xl font-black tracking-tight text-white uppercase">
              Infrastruktur Kawasan Cluster
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1 leading-relaxed">
              Kalkulasi pekerjaan luar kavling (*site works*): perkerasan jalan paving block & kanstin, drainase U-ditch precast depan kavling, pagar kawasan, dan gerbang / pos keamanan.
            </p>
          </div>
        </div>
      </div>

      {/* Grid Konten 3 Kolom Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* ==================== CARD 1: JALAN PAVING & KANSTIN ==================== */}
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-paper-300 shadow-xl space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-paper-200">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-600 flex items-center justify-center font-bold">
                  <Route className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-heading font-black text-slate-900 uppercase">
                    1. Jalan Paving & Kanstin
                  </h2>
                  <p className="text-xs text-slate-500">Perkerasan jalan lingkungan cluster</p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 font-mono font-bold text-xs border border-amber-200">
                {formatNumber(calc.totalLuasPaving, 1)} m²
              </span>
            </div>

            {/* Inputs Jalan */}
            <div className="grid grid-cols-2 gap-2 text-xs font-mono">
              <div>
                <label className="block text-xs text-slate-500 uppercase mb-1">Panjang Jalan (m)</label>
                <input
                  type="number"
                  step="1"
                  value={pavingPanjang}
                  onChange={e => setPavingPanjang(e.target.value)}
                  className="w-full p-2 rounded-xl border border-slate-200 font-bold bg-slate-50 focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 uppercase mb-1">Lebar Jalan (m)</label>
                <input
                  type="number"
                  step="0.5"
                  value={pavingLebar}
                  onChange={e => setPavingLebar(e.target.value)}
                  className="w-full p-2 rounded-xl border border-slate-200 font-bold bg-slate-50 focus:bg-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-500 uppercase font-mono mb-1">Area Tambahan (Carport/Belokan m²)</label>
              <input
                type="number"
                step="1"
                value={pavingAreaTambahan}
                onChange={e => setPavingAreaTambahan(e.target.value)}
                placeholder="mis. 24"
                className="w-full p-2 rounded-xl border border-slate-200 text-xs font-mono font-bold bg-slate-50 focus:bg-white"
              />
            </div>

            {/* Tipe Paving */}
            <div>
              <label className="block text-xs text-slate-500 uppercase font-mono mb-1">Jenis Paving Block</label>
              <select
                value={pavingType}
                onChange={e => setPavingType(e.target.value)}
                className="w-full p-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
              >
                <option value="bata_6">Paving Bata Tebal 6 cm (K-250) — Mobil Ringan</option>
                <option value="bata_8">Paving Bata Tebal 8 cm (K-300) — Heavy Duty / Truk</option>
                <option value="segi_enam">Hexagon / Segi Enam 6 cm (29 pcs/m²)</option>
                <option value="grass_block">Grass Block Lubang Rumput 8 cm</option>
              </select>
            </div>

            {/* Kanstin Toggle */}
            <div className="p-3 rounded-2xl bg-amber-50/60 border border-amber-200 space-y-2 text-xs">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="font-semibold text-amber-950 flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={hitungKanstin}
                    onChange={e => setHitungKanstin(e.target.checked)}
                    className="w-3.5 h-3.5 text-amber-600 rounded"
                  />
                  Kanstin Beton Pengunci Tepi
                </span>
                <select
                  value={sisiKanstin}
                  onChange={e => setSisiKanstin(e.target.value)}
                  disabled={!hitungKanstin}
                  className="p-1 text-xs font-mono bg-white border border-amber-300 rounded"
                >
                  <option value="2">2 Sisi (Kiri & Kanan)</option>
                  <option value="1">1 Sisi Saja</option>
                </select>
              </label>
              {hitungKanstin && (
                <p className="text-xs font-mono text-amber-800">
                  Panjang: <b>{calc.panjangKanstinMeter} m&apos;</b> (≈ <b>{calc.pcsKanstin} pcs</b> kanstin 40cm)
                </p>
              )}
            </div>

            {/* Material Result Summary */}
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs font-mono">
              <div className="flex justify-between">
                <span className="text-slate-600">Total Keping Paving:</span>
                <span className="font-bold text-amber-800">± {formatNumber(calc.totalPcsPaving)} pcs</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Abu Batu Alas (t=5cm):</span>
                <span className="font-bold text-slate-900">{calc.volAbuBatu} m³</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Sirtu Agregat (t=15cm):</span>
                <span className="font-bold text-slate-900">{calc.volSirtu} m³</span>
              </div>
            </div>
          </div>
        </div>

        {/* ==================== CARD 2: SALURAN DRAINASE U-DITCH ==================== */}
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-paper-300 shadow-xl space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-paper-200">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-sky-500/20 text-sky-600 flex items-center justify-center font-bold">
                  <Droplets className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-heading font-black text-slate-900 uppercase">
                    2. Drainase U-Ditch
                  </h2>
                  <p className="text-xs text-slate-500">Saluran air hujan depan kavling</p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded bg-sky-50 text-sky-800 font-mono font-bold text-xs border border-sky-200">
                {parseNum(panjangSaluran)} m&apos;
              </span>
            </div>

            {/* Inputs Drainase */}
            <div>
              <label className="block text-xs text-slate-500 uppercase font-mono mb-1">Panjang Saluran Total (m&apos;)</label>
              <input
                type="number"
                step="1"
                value={panjangSaluran}
                onChange={e => setPanjangSaluran(e.target.value)}
                className="w-full p-2 rounded-xl border border-slate-200 text-xs font-mono font-bold bg-slate-50 focus:bg-white"
              />
              <span className="text-xs text-slate-600">Total panjang saluran di sisi kiri & kanan jalan</span>
            </div>

            <div>
              <label className="block text-xs text-slate-500 uppercase font-mono mb-1">Tipe Saluran Precast</label>
              <select
                value={tipeSaluran}
                onChange={e => setTipeSaluran(e.target.value)}
                className="w-full p-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
              >
                <option value="uditch_30">U-Ditch Precast 30×30 cm (Standar Cluster)</option>
                <option value="uditch_40">U-Ditch Precast 40×40 cm (Saluran Utama)</option>
                <option value="uditch_50">U-Ditch Precast 50×50 cm (Kapasitas Besar)</option>
                <option value="batu_kali">Pasangan Batu Kali Konvensional</option>
              </select>
            </div>

            {/* Cover / Tutup U-ditch */}
            <div className="p-3 rounded-2xl bg-sky-50/60 border border-sky-200 space-y-2 text-xs">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="font-semibold text-sky-950 flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={pakaiTutupUditch}
                    onChange={e => setPakaiTutupUditch(e.target.checked)}
                    className="w-3.5 h-3.5 text-sky-600 rounded"
                  />
                  Tutup Beton Bertulang (Cover)
                </span>
                <select
                  value={tipeTutup}
                  onChange={e => setTipeTutup(e.target.value)}
                  disabled={!pakaiTutupUditch}
                  className="p-1 text-xs font-mono bg-white border border-sky-300 rounded"
                >
                  <option value="heavy">Heavy Duty (Mobil)</option>
                  <option value="light">Light Duty (Pedestrian)</option>
                </select>
              </label>
              {pakaiTutupUditch && (
                <p className="text-xs font-mono text-sky-800">
                  Kebutuhan Cover: <b>{calc.tutupUditch} buah</b> (modul 60cm)
                </p>
              )}
            </div>

            {/* Material Result Summary */}
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs font-mono">
              <div className="flex justify-between">
                <span className="text-slate-600">Modul U-Ditch 1.2m:</span>
                <span className="font-bold text-sky-800">{calc.batangUditch} batang</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Galian Tanah Saluran:</span>
                <span className="font-bold text-slate-900">{calc.volGalianSaluran} m³</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Pasir Urug Alas:</span>
                <span className="font-bold text-slate-900">{calc.volPasirUrugSaluran} m³</span>
              </div>
            </div>
          </div>
        </div>

        {/* ==================== CARD 3: PAGAR KELILING & GERBANG ==================== */}
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-paper-300 shadow-xl space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-paper-200">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-indigo-500/20 text-indigo-600 flex items-center justify-center font-bold">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-heading font-black text-slate-900 uppercase">
                    3. Pagar & Keamanan
                  </h2>
                  <p className="text-xs text-slate-500">Batas kawasan, pos & gerbang</p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 font-mono font-bold text-xs border border-indigo-200">
                {parseNum(panjangPagar)} m&apos;
              </span>
            </div>

            {/* Inputs Pagar */}
            <div className="grid grid-cols-2 gap-2 text-xs font-mono">
              <div>
                <label className="block text-xs text-slate-500 uppercase mb-1">Panjang Pagar (m)</label>
                <input
                  type="number"
                  step="1"
                  value={panjangPagar}
                  onChange={e => setPanjangPagar(e.target.value)}
                  className="w-full p-2 rounded-xl border border-slate-200 font-bold bg-slate-50 focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 uppercase mb-1">Tinggi Pagar (m)</label>
                <input
                  type="number"
                  step="0.2"
                  value={tinggiPagar}
                  onChange={e => setTinggiPagar(e.target.value)}
                  className="w-full p-2 rounded-xl border border-slate-200 font-bold bg-slate-50 focus:bg-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-500 uppercase font-mono mb-1">Tipe Konstruksi Pagar</label>
              <select
                value={tipePagar}
                onChange={e => setTipePagar(e.target.value)}
                className="w-full p-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
              >
                <option value="panel_beton">Pagar Panel Beton Pracetak (Kolom H-Beam)</option>
                <option value="bata_plester">Pagar Bata Merah / Hebel Diplester Aci</option>
                <option value="brc">Pagar BRC Galvanis</option>
              </select>
            </div>

            {/* Pos Satpam & Gerbang Checks */}
            <div className="p-3 rounded-2xl bg-indigo-50/60 border border-indigo-200 space-y-2 text-xs">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="font-semibold text-indigo-950 flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includePosSatpam}
                    onChange={e => setIncludePosSatpam(e.target.checked)}
                    className="w-3.5 h-3.5 text-indigo-600 rounded"
                  />
                  Pos Satpam / Security
                </span>
                <select
                  value={tipePos}
                  onChange={e => setTipePos(e.target.value)}
                  disabled={!includePosSatpam}
                  className="p-1 text-xs font-mono bg-white border border-indigo-300 rounded"
                >
                  <option value="standar">2×2m Standar</option>
                  <option value="lengkap">2×3m + Toilet</option>
                </select>
              </label>

              <label className="flex items-center justify-between cursor-pointer pt-1 border-t border-indigo-100">
                <span className="font-semibold text-indigo-950 flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeGerbang}
                    onChange={e => setIncludeGerbang(e.target.checked)}
                    className="w-3.5 h-3.5 text-indigo-600 rounded"
                  />
                  Pintu Gerbang Utama
                </span>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    step="0.5"
                    value={lebarGerbang}
                    onChange={e => setLebarGerbang(e.target.value)}
                    disabled={!includeGerbang}
                    className="w-12 p-0.5 text-center font-mono text-xs bg-white border border-indigo-300 rounded"
                  />
                  <span className="text-xs text-slate-500">m</span>
                </div>
              </label>
            </div>

            {/* Material Result Summary */}
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs font-mono">
              <div className="flex justify-between">
                <span className="text-slate-600">Luas Bidang Pagar:</span>
                <span className="font-bold text-slate-900">{calc.luasPagarM2.toFixed(1)} m²</span>
              </div>
              {tipePagar === 'panel_beton' && (
                <>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Panel Daun Beton:</span>
                    <span className="font-bold text-indigo-800">{calc.panelPcs} lembar</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Tiang Kolom H-Beam:</span>
                    <span className="font-bold text-indigo-800">{calc.tiangKolomPcs} batang</span>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

      </div>

      {/* ==================== HARGA SATUAN ESTIMASI ==================== */}
      <div className="rounded-3xl bg-white border border-paper-300 p-5 sm:p-6 shadow-sm">
        <div className="flex items-center gap-2.5 mb-2">
          <span className="w-6 h-6 rounded-md bg-emerald-700 text-white font-mono text-xs font-bold flex items-center justify-center">04</span>
          <h2 className="font-heading text-base font-bold uppercase tracking-wide text-paper-900 flex items-center gap-2">
            <span>Harga Satuan Pekerjaan Infrastruktur</span>
            <span className="text-xs font-mono font-normal lowercase bg-paper-100 text-paper-600 px-2 py-0.5 rounded border border-paper-300">
              Acuan Pasar & Perwali Kota Semarang TA 2026
            </span>
          </h2>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-xs font-mono pt-2">
          <div>
            <label className="block text-xs text-slate-500 uppercase mb-1">Paving Block (Rp/m²)</label>
            <input
              type="number"
              value={hargaPaving}
              onChange={e => setHargaPaving(e.target.value)}
              className="w-full p-2 rounded-xl border border-slate-200 bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 uppercase mb-1">Abu Batu (Rp/m³)</label>
            <input
              type="number"
              value={hargaAbuBatu}
              onChange={e => setHargaAbuBatu(e.target.value)}
              className="w-full p-2 rounded-xl border border-slate-200 bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 uppercase mb-1">Sirtu Urug (Rp/m³)</label>
            <input
              type="number"
              value={hargaSirtu}
              onChange={e => setHargaSirtu(e.target.value)}
              className="w-full p-2 rounded-xl border border-slate-200 bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 uppercase mb-1">Kanstin (Rp/buah)</label>
            <input
              type="number"
              value={hargaKanstin}
              onChange={e => setHargaKanstin(e.target.value)}
              className="w-full p-2 rounded-xl border border-slate-200 bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 uppercase mb-1">U-Ditch (Rp/btg)</label>
            <input
              type="number"
              value={hargaUditch}
              onChange={e => setHargaUditch(e.target.value)}
              className="w-full p-2 rounded-xl border border-slate-200 bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 uppercase mb-1">Cover U-Ditch (Rp/bh)</label>
            <input
              type="number"
              value={hargaTutupUditch}
              onChange={e => setHargaTutupUditch(e.target.value)}
              className="w-full p-2 rounded-xl border border-slate-200 bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 uppercase mb-1">Pagar Kawasan (Rp/m&apos;)</label>
            <input
              type="number"
              value={hargaPagar}
              onChange={e => setHargaPagar(e.target.value)}
              className="w-full p-2 rounded-xl border border-slate-200 bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 uppercase mb-1">Galian Saluran (Rp/m³)</label>
            <input
              type="number"
              value={hargaGalian}
              onChange={e => setHargaGalian(e.target.value)}
              className="w-full p-2 rounded-xl border border-slate-200 bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 uppercase mb-1">Pos Satpam (Rp/unit)</label>
            <input
              type="number"
              value={hargaPosSatpam}
              onChange={e => setHargaPosSatpam(e.target.value)}
              className="w-full p-2 rounded-xl border border-slate-200 bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 uppercase mb-1">Main Gate Gerbang (Rp/m²)</label>
            <input
              type="number"
              value={hargaGerbang}
              onChange={e => setHargaGerbang(e.target.value)}
              className="w-full p-2 rounded-xl border border-slate-200 bg-slate-50"
            />
          </div>
        </div>
      </div>

      {/* ==================== PENGIRIMAN KE BOQ ==================== */}
      <div className="rounded-3xl bg-gradient-to-br from-emerald-50/80 via-white to-teal-50/80 border-2 border-dashed border-emerald-400/80 p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-6 h-6 rounded-md bg-emerald-700 text-white font-mono text-xs font-bold flex items-center justify-center">05</span>
            <div>
              <h2 className="font-heading text-base font-bold uppercase tracking-wide text-emerald-950">
                Kirim Pekerjaan Infrastruktur ke BoQ Tools
              </h2>
              <p className="text-xs text-emerald-800/80">
                Pilih item pekerjaan luar kavling untuk dimasukkan ke WBS proyek Anda.
              </p>
            </div>
          </div>

          <div className="text-right">
            <span className="text-xs font-mono uppercase tracking-wider text-emerald-800 block">Total Estimasi Infrastruktur</span>
            <span className="font-mono text-xl sm:text-2xl font-black text-emerald-950">
              {formatRp(totalEstimasiBiaya)}
            </span>
          </div>
        </div>

        {/* Checkbox Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 bg-white p-4 rounded-2xl border border-emerald-200">
          <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-800">
            <input type="checkbox" checked={sendPaving} onChange={e => setSendPaving(e.target.checked)} className="w-4 h-4 text-emerald-600 rounded" />
            <span>Paving Block — <b className="font-mono text-emerald-900">{formatNumber(calc.totalLuasPaving, 1)} m²</b></span>
          </label>

          <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-800">
            <input type="checkbox" checked={sendAbuBatu} onChange={e => setSendAbuBatu(e.target.checked)} className="w-4 h-4 text-emerald-600 rounded" />
            <span>Abu Batu Alas — <b className="font-mono text-emerald-900">{calc.volAbuBatu} m³</b></span>
          </label>

          <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-800">
            <input type="checkbox" checked={sendSirtu} onChange={e => setSendSirtu(e.target.checked)} className="w-4 h-4 text-emerald-600 rounded" />
            <span>Pondasi Sirtu — <b className="font-mono text-emerald-900">{calc.volSirtu} m³</b></span>
          </label>

          {hitungKanstin && (
            <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-800">
              <input type="checkbox" checked={sendKanstin} onChange={e => setSendKanstin(e.target.checked)} className="w-4 h-4 text-emerald-600 rounded" />
              <span>Kanstin Pengunci — <b className="font-mono text-emerald-900">{calc.pcsKanstin} buah</b></span>
            </label>
          )}

          <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-800">
            <input type="checkbox" checked={sendUditch} onChange={e => setSendUditch(e.target.checked)} className="w-4 h-4 text-emerald-600 rounded" />
            <span>U-Ditch Precast — <b className="font-mono text-emerald-900">{calc.batangUditch} btg</b></span>
          </label>

          {pakaiTutupUditch && (
            <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-800">
              <input type="checkbox" checked={sendTutupUditch} onChange={e => setSendTutupUditch(e.target.checked)} className="w-4 h-4 text-emerald-600 rounded" />
              <span>Cover U-Ditch — <b className="font-mono text-emerald-900">{calc.tutupUditch} buah</b></span>
            </label>
          )}

          <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-800">
            <input type="checkbox" checked={sendGalianSaluran} onChange={e => setSendGalianSaluran(e.target.checked)} className="w-4 h-4 text-emerald-600 rounded" />
            <span>Galian Saluran — <b className="font-mono text-emerald-900">{calc.volGalianSaluran} m³</b></span>
          </label>

          <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-800">
            <input type="checkbox" checked={sendPagarKawasan} onChange={e => setSendPagarKawasan(e.target.checked)} className="w-4 h-4 text-emerald-600 rounded" />
            <span>Pagar Keliling — <b className="font-mono text-emerald-900">{calc.pPagar} m&apos;</b></span>
          </label>

          {includePosSatpam && (
            <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-800">
              <input type="checkbox" checked={sendPosSatpam} onChange={e => setSendPosSatpam(e.target.checked)} className="w-4 h-4 text-emerald-600 rounded" />
              <span>Pos Satpam — <b className="font-mono text-emerald-900">1 Unit</b></span>
            </label>
          )}

          {includeGerbang && (
            <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-800">
              <input type="checkbox" checked={sendGerbangKawasan} onChange={e => setSendGerbangKawasan(e.target.checked)} className="w-4 h-4 text-emerald-600 rounded" />
              <span>Gerbang Utama — <b className="font-mono text-emerald-900">{lebarGerbang} m&apos;</b></span>
            </label>
          )}
        </div>

        {/* Submit Button */}
        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={handleSendToBoQ}
            className="flex items-center gap-2 px-6 py-3 rounded-2xl bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-800 text-white font-heading font-bold text-sm shadow-lg shadow-emerald-900/30 transition-all transform hover:-translate-y-0.5 active:translate-y-0"
          >
            <Send className="w-4 h-4" />
            <span>Kirim Terpilih ke Antrian BoQ</span>
          </button>
          <CalcResultBar items={buildItems()} onSend={handleSendToBoQ} />
        </div>
      </div>

    </div>
  );
}
