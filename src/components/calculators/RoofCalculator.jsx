import React, { useMemo } from 'react';
import { useBoQ } from '../../context/BoQContext';
import { formatNumber, parseNum, formatRp } from '../../utils/formatters';
import { roofBoqItems, roofCost, roofQuantities } from '../../utils/calc/roof';
import { ClusterMultiplierBar } from '../common/ClusterMultiplierBar';
import {
  Home,
  Send,
  Layers,
  Info,
  Compass,
} from 'lucide-react';
import { RoofTrussStudio } from './RoofTrussStudio';
import { StructurePreview } from '../structure3d/StructurePreview';
import { usePersistentState } from '../../hooks/usePersistentCalculatorState';
import { ceilQty } from '../../utils/calc/rounding';
import { CalcResultBar } from '../common/CalcResultBar';
import { useCalcPrice } from '../../hooks/useCalcPrice';
import { useProjectCatalog } from '../../hooks/useProjectCatalog';
import { useWorkItems } from '../../hooks/useWorkItems';
import { WorkItemsPanel } from './WorkItemsPanel';
import { clusterNote, roofWork } from '../../utils/calc/workItems';
import { CalcHeader } from './CalcHeader';
import { PlanFloors } from './mep/PlanFloors';
import { SourceSwitch } from './mep/planUi';
import { usePlanFloors } from './mep/usePlanFloors';
import { RoofPlanEditor } from './mep/RoofPlanEditor';
import { roofFloor, roofPlan } from '../../utils/calc/planRoof';

/** Harga penutup atap per jenis (Rp per satuan penutup): kode daftar harga + cadangan. */
const PENUTUP_ATAP = {
  metal_pasir: { resource: ['M.161', 'm2'], harga: '30500' },
  spandek: { resource: ['M.162', 'm2'], harga: '49300' },
  genteng_beton: { resource: ['M.195', 'buah'], harga: '7900' },
  genteng_morando: { resource: ['M.199', 'buah'], harga: '5300' },
};

export function RoofCalculator() {
  const { queueCalculatedItems, showToast, clusterUnits, updateClusterUnits } = useBoQ();
  const harga = useProjectCatalog();
  const [clusterApplyMode, setClusterApplyMode] = usePersistentState('sr_calc_rf_cluster_mode', 'multiplied');
  const [activeMode, setActiveMode] = usePersistentState('sr_calc_rf_active_mode', 'standard'); // 'standard' | 'studio'

  // Model Atap: 'pelana' (Gable) | 'limasan' (Hip) | 'miring' (Shed) | 'datar' (Flat)
  const [roofType, setRoofType] = usePersistentState('sr_calc_rf_type', 'pelana');
  
  // Dimensi Bangunan
  const [typedLength, setLength] = usePersistentState('sr_calc_rf_length', null); // Panjang (m); null = belum diketik
  const [typedWidth, setWidth] = usePersistentState('sr_calc_rf_width', null);    // Lebar (m)
  const length = typedLength ?? '12';
  const width = typedWidth ?? '8';
  const [overhang, setOverhang] = usePersistentState('sr_calc_rf_overhang', '0.8'); // Overstek tritisan (m)
  const [pitch, setPitch] = usePersistentState('sr_calc_rf_pitch', '30');   // Kemiringan atap (derajat)

  // Jenis Penutup Atap
  const [coveringType, setCoveringType] = usePersistentState('sr_calc_rf_covering_type', 'metal_pasir'); 
  // 'metal_pasir' | 'spandek' | 'genteng_beton' | 'genteng_morando'

  // Custom Harga Satuan (Rp)
  const [hargaTrussC75, setHargaTrussC75] = useCalcPrice('sr_calc_rf_harga_truss', harga.catalog, ['M.436', 'btg'], '99700'); // Rp / Batang (6m)
  const [hargaRengR32, setHargaRengR32] = useCalcPrice('sr_calc_rf_harga_reng', harga.catalog, ['M.440', 'm', 6], '99700');   // Rp / Batang (6m)
  const [hargaPenutup, setHargaPenutup] = useCalcPrice('sr_calc_rf_harga_penutup', harga.catalog, PENUTUP_ATAP[coveringType]?.resource, PENUTUP_ATAP[coveringType]?.harga);   // Rp / Satuan
  const [hargaNok, setHargaNok] = useCalcPrice('sr_calc_rf_harga_nok', harga.catalog, coveringType === 'genteng_beton' ? ['M.230', 'buah'] : ['M.231', 'buah'], '25700');           // Rp / Buah
  const [hargaLisplang, setHargaLisplang] = useCalcPrice('sr_calc_rf_harga_lisplang', harga.catalog, null, '65000'); // Rp / Lembar 2.4m
  const [hargaSekrup, setHargaSekrup] = useCalcPrice('sr_calc_rf_harga_sekrup', harga.catalog, null, '450');       // Rp / Baut
  const [hargaTalang, setHargaTalang] = useCalcPrice('sr_calc_rf_harga_talang', harga.catalog, null, '45000');

  // Checkbox pemilihan item untuk dikirim ke BoQ
  const [sendTruss, setSendTruss] = usePersistentState('sr_calc_rf_send_truss', true);
  const [sendReng, setSendReng] = usePersistentState('sr_calc_rf_send_reng', true);
  const [sendCovering, setSendCovering] = usePersistentState('sr_calc_rf_send_covering', true);
  const [sendNok, setSendNok] = usePersistentState('sr_calc_rf_send_nok', true);
  const [sendLisplang, setSendLisplang] = usePersistentState('sr_calc_rf_send_lisplang', true);
  const [sendSekrup, setSendSekrup] = usePersistentState('sr_calc_rf_send_sekrup', false);
  const [sekrupDispatchUnit, setSekrupDispatchUnit] = usePersistentState('sr_calc_rf_sekrup_unit', 'buah'); // 'buah' | 'dus'

  // Kustomisasi Lisplang & Pilihan Sisi (Manual / Sisi Tertentu)
  const [lisplangMode, setLisplangMode] = usePersistentState('sr_calc_rf_lisplang_mode', 'sides'); // 'auto' | 'sides' | 'manual'
  const [lisplangSisiDepan, setLisplangSisiDepan] = usePersistentState('sr_calc_rf_lisplang_depan', true);
  const [lisplangSisiBelakang, setLisplangSisiBelakang] = usePersistentState('sr_calc_rf_lisplang_belakang', true);
  const [lisplangSisiKiri, setLisplangSisiKiri] = usePersistentState('sr_calc_rf_lisplang_kiri', false);
  const [lisplangSisiKanan, setLisplangSisiKanan] = usePersistentState('sr_calc_rf_lisplang_kanan', false);
  const [lisplangManualMeter, setLisplangManualMeter] = usePersistentState('sr_calc_rf_lisplang_manual', '');

  // Kustomisasi Nok / Bubungan
  const [nokMode, setNokMode] = usePersistentState('sr_calc_rf_nok_mode', 'auto'); // 'auto' | 'manual'
  const [nokManualMeter, setNokManualMeter] = usePersistentState('sr_calc_rf_nok_manual', '');

  // Kustomisasi Talang Air Hujan / Seng Jurai
  const [sendTalang, setSendTalang] = usePersistentState('sr_calc_rf_send_talang', false);
  const [talangManualMeter, setTalangManualMeter] = usePersistentState('sr_calc_rf_talang_manual', '');

  // Parsing angka
  const oVal = parseNum(overhang);

  // Ukuran bangunan: diketik, atau dari sisi luar dinding di denah (bersama kalkulator lain).
  const plan = usePlanFloors('sr_calc_rf');
  const [pilihanCara, setCara] = usePersistentState('sr_calc_rf_cara', ''); // 'denah' | 'langsung'
  const [lantaiAtap, setLantaiAtap] = usePersistentState('sr_calc_rf_atap_lantai', ''); // '' = lantai teratas
  const [arahNok, setArahNok] = usePersistentState('sr_calc_rf_arah', 'panjang'); // 'panjang' | 'pendek'
  const adaDinding = plan.floors.some((f) => f.layout.wl.length > 0);
  const dariDenah = (pilihanCara || (adaDinding && !typedLength && !typedWidth ? 'denah' : 'langsung')) === 'denah';
  const melintang = arahNok === 'pendek' && roofType !== 'limasan';
  const diatapi = roofFloor(plan.floors, lantaiAtap);
  const garisLuar = useMemo(() => roofPlan(diatapi.layout, melintang), [diatapi, melintang]);
  const lebihLuas = useMemo(() => {
    if (!dariDenah || !garisLuar) return null;
    const below = plan.floors.filter((f) => f.no < diatapi.no).map((f) => ({ name: f.name, area: roofPlan(f.layout)?.area || 0 })).sort((a, b) => b.area - a.area)[0];
    return below && below.area - garisLuar.area > 1 ? { ...below, area: below.area - garisLuar.area } : null;
  }, [dariDenah, garisLuar, plan.floors, diatapi]);
  const lVal = dariDenah ? garisLuar?.length || 0 : parseNum(length);
  const wVal = dariDenah ? garisLuar?.width || 0 : parseNum(width);
  const notch = dariDenah ? garisLuar?.notch || 0 : 0;
  const pVal = parseNum(pitch);

  // Kalkulasi Geometri Atap
  const calc = useMemo(() => {
    return roofQuantities({ clusterApplyMode, roofType, coveringType, lisplangMode, lisplangSisiDepan, lisplangSisiBelakang, lisplangSisiKiri, lisplangSisiKanan, lisplangManualMeter, nokMode, nokManualMeter, talangManualMeter, lVal, wVal, oVal, pVal, clusterUnits, notch });
  }, [lVal, wVal, oVal, pVal, notch, roofType, coveringType, clusterApplyMode, clusterUnits, lisplangMode, lisplangSisiDepan, lisplangSisiBelakang, lisplangSisiKiri, lisplangSisiKanan, lisplangManualMeter, nokMode, nokManualMeter, talangManualMeter]);

  // Estimasi Biaya
  const totalCost = useMemo(() => {
    return roofCost({ hargaTrussC75, hargaRengR32, hargaPenutup, hargaNok, hargaLisplang, hargaSekrup, hargaTalang, sendTruss, sendReng, sendCovering, sendNok, sendLisplang, sendSekrup, sekrupDispatchUnit, sendTalang, calc });
  }, [calc, sendTruss, sendReng, sendCovering, sendNok, sendLisplang, sendTalang, sendSekrup, sekrupDispatchUnit, hargaTrussC75, hargaRengR32, hargaPenutup, hargaNok, hargaLisplang, hargaTalang, hargaSekrup]);

  // Handle Send to BoQ Divisi V (Atap)
  // Bahan yang dikirim ke BoQ; bilah hasil menampilkan daftar yang sama.
  const buildBahan = (pilih = {}) => (calc.slopedArea <= 0 ? [] : roofBoqItems({ hargaTrussC75, hargaRengR32, hargaPenutup, hargaNok, hargaLisplang, hargaSekrup, hargaTalang, sendTruss, sendReng, sendCovering, sendNok, sendLisplang, sendSekrup, sekrupDispatchUnit, sendTalang, pVal, calc, ...pilih }));
  const kerja = useWorkItems({
    specs: sendCovering ? roofWork({ coveringType, luas: calc.slopedArea, note: clusterNote(clusterApplyMode === 'multiplied' ? clusterUnits : 1) }) : [],
    extras: buildBahan({ sendCovering: false }),
    bahan: buildBahan(),
    price: harga,
  });
  const buildItems = () => kerja.items;

  const handleSendToBoQ = () => {
    if (calc.slopedArea <= 0) {
      showToast(dariDenah ? 'Sisi luar bangunan belum terbaca di denah. Impor DXF, gambar dindingnya, atau pilih Ketik ukuran.' : 'Masukkan dimensi bangunan (> 0 meter) terlebih dahulu.', 'warning');
      return;
    }

    const itemsToSend = buildItems();

    if (itemsToSend.length === 0) {
      showToast("Pilih minimal satu item material untuk dikirim ke BoQ.", "warning");
      return;
    }

    queueCalculatedItems(itemsToSend, () => {
      // Optional reset
    });
  };

  return (
    <div className="space-y-6 pb-28 max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6">
      
      <CalcHeader
        icon={Home}
        title="Kalkulator Rangka Atap Baja Ringan & Genteng"
        description="Hitung otomatis luas bidang miring atap, kebutuhan batang Truss C75, Reng R.32, genteng metal/beton, nok, lisplang, dan langsung transfer ke BoQ Divisi V."
      >
        {/* Mode Switcher Buttons */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setActiveMode('standard')}
            className={`px-4 py-2 rounded-xl text-xs font-heading font-bold transition-all flex items-center gap-2 ${
              activeMode === 'standard'
                ? 'bg-amber-500 text-slate-950 shadow-md'
                : 'bg-slate-800 text-slate-300 hover:text-white border border-slate-700'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>Mode Standar (Kalkulator Luas)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveMode('studio')}
            className={`px-4 py-2 rounded-xl text-xs font-heading font-bold transition-all flex items-center gap-2 ${
              activeMode === 'studio'
                ? 'bg-cyan-500 text-slate-950 shadow-md'
                : 'bg-slate-800 text-slate-300 hover:text-white border border-slate-700'
            }`}
          >
            <Compass className="w-4 h-4" />
            <span>Studio Rangka Kuda-Kuda Kreatif (3D Interaktif)</span>
            <span className="text-xs font-mono px-1.5 py-0.2 rounded bg-cyan-950/60 text-cyan-300 font-bold border border-cyan-400/40">
              BARU
            </span>
          </button>
        </div>
      </CalcHeader>

      {/* RENDER MODE STUDIO VS MODE STANDAR */}
      {activeMode === 'studio' ? (
        <RoofTrussStudio />
      ) : (
        <>
          {/* REUSABLE CLUSTER MULTIPLIER TOOLBAR */}
          <ClusterMultiplierBar 
            multiplier={clusterUnits}
            onChange={updateClusterUnits}
            applyMode={clusterApplyMode}
            onToggleApplyMode={setClusterApplyMode}
            unitLabel="Atap Unit Cluster / Kavling"
          />

      {/* Main Grid: Inputs + Blueprint Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left Column: Form Parameters (7 cols) */}
        <div className="lg:col-span-7 space-y-6">
          
          {/* Card 1: Pilihan Tipe Atap & Penutup */}
          <div className="bg-white rounded-3xl p-5 sm:p-6 border border-paper-300 shadow-xl space-y-5">
            <div>
              <h2 className="text-sm sm:text-base font-heading font-black text-slate-900 flex items-center gap-2">
                1. Tipe Bentuk Atap & Penutup
              </h2>
              <p className="text-xs text-slate-500">Pilih model arsitektural dan spesifikasi material penutup atap.</p>
            </div>

            {/* Model Atap Buttons */}
            <div>
              <label className="text-xs font-bold text-slate-600 uppercase block mb-2">Model Bentuk Atap</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'pelana', label: 'Pelana', desc: 'Gable (2 Lereng)' },
                  { id: 'limasan', label: 'Limasan', desc: 'Hip (4 Lereng)' },
                  { id: 'miring', label: 'Miring / Shed', desc: '1 Lereng Sandar' },
                  { id: 'datar', label: 'Datar / Kanopi', desc: 'Low Slope' }
                ].map(item => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setRoofType(item.id)}
                    className={`p-3 rounded-2xl border text-left transition-all ${
                      roofType === item.id 
                        ? 'border-amber-500 bg-amber-50/70 shadow-sm ring-1 ring-amber-400' 
                        : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    <div className={`font-bold text-xs ${roofType === item.id ? 'text-amber-900' : 'text-slate-900'}`}>
                      {item.label}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">{item.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Penutup Atap Selector */}
            <div>
              <label className="text-xs font-bold text-slate-600 uppercase block mb-2">Jenis Penutup Atap</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'metal_pasir', label: 'Genteng Metal', sub: 'Berpasir 2×4' },
                  { id: 'spandek', label: 'Spandek', sub: 'Galvalum 0.35' },
                  { id: 'genteng_beton', label: 'Genteng Beton', sub: '9.8 bh / m²' },
                  { id: 'genteng_morando', label: 'Morando', sub: '18 bh / m²' }
                ].map(c => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setCoveringType(c.id);
                      setHargaPenutup('');
                    }}
                    className={`p-2.5 rounded-2xl border text-center transition-all ${
                      coveringType === c.id 
                        ? 'border-blue-600 bg-blue-50/70 shadow-sm ring-1 ring-blue-500' 
                        : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    <div className={`font-bold text-xs ${coveringType === c.id ? 'text-blue-950' : 'text-slate-900'}`}>{c.label}</div>
                    <div className="text-xs text-slate-500 mt-0.5">{c.sub}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Card 2: Dimensi & Sudut Kemiringan */}
          <div className="bg-white rounded-3xl p-5 sm:p-6 border border-paper-300 shadow-xl space-y-5">
            <div>
              <h2 className="text-sm sm:text-base font-heading font-black text-slate-900 flex items-center gap-2">
                2. Dimensi Denah & Sudut Kemiringan
              </h2>
              <p className="text-xs text-slate-500">{dariDenah ? 'Ukuran bangunan dari denah. Tritisan dan sudut kemiringan diisi di sini.' : 'Masukkan ukuran bangunan dalam meter dan sudut kemiringan kuda-kuda.'}</p>
            </div>

            <SourceSwitch label="Cara mengisi ukuran bangunan" value={dariDenah ? 'denah' : 'langsung'} onChange={setCara} options={[['denah', 'Denah atau CAD'], ['langsung', 'Ketik ukuran']]} />
            {dariDenah && (
              <>
                <PlanFloors plan={plan} use="atap" pick={{ label: 'Atap di atas', value: diatapi.id, onChange: (id) => setLantaiAtap(id === plan.floors.at(-1).id ? '' : id) }} amount={(f) => `${formatNumber(roofPlan(f.layout)?.area || 0, 2)} m²`}>
                  {(props) => <RoofPlanEditor {...props} type={roofType} across={melintang} overhang={oVal} units={clusterApplyMode === 'multiplied' ? clusterUnits : 1} />}
                </PlanFloors>
                {lebihLuas && <p data-roof-below className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">{lebihLuas.name} lebih luas {formatNumber(lebihLuas.area, 2)} m² daripada {diatapi.name}. Atap atau dak di bagian itu belum dihitung.</p>}
                {roofType !== 'limasan' && roofType !== 'datar' && <SourceSwitch label="Arah nok" value={arahNok} onChange={setArahNok} options={[['panjang', 'Nok sejajar sisi panjang'], ['pendek', 'Sejajar sisi pendek']]} />}
              </>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {!dariDenah && <><div>
                <label className="text-xs font-bold text-slate-600 uppercase block mb-1">Panjang Denah (m)</label>
                <input
                  type="number"
                  step="0.1"
                  min="1"
                  value={length}
                  onChange={(e) => setLength(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm font-bold focus:outline-none focus:ring-2 focus:ring-amber-500 bg-slate-50"
                  placeholder="12.0"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-600 uppercase block mb-1">Lebar Denah (m)</label>
                <input
                  type="number"
                  step="0.1"
                  min="1"
                  value={width}
                  onChange={(e) => setWidth(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm font-bold focus:outline-none focus:ring-2 focus:ring-amber-500 bg-slate-50"
                  placeholder="8.0"
                />
              </div></>}

              <div>
                <label className="text-xs font-bold text-slate-600 uppercase block mb-1">Tritisan Overstek (m)</label>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  value={overhang}
                  onChange={(e) => setOverhang(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm font-bold focus:outline-none focus:ring-2 focus:ring-amber-500 bg-slate-50"
                  placeholder="0.8"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-600 uppercase block mb-1">Sudut Kemiringan (°)</label>
                <input
                  type="number"
                  step="1"
                  min="5"
                  max="60"
                  value={pitch}
                  onChange={(e) => setPitch(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm font-bold focus:outline-none focus:ring-2 focus:ring-amber-500 bg-slate-50"
                  placeholder="30"
                />
              </div>
            </div>

            {/* Quick Angle Badges */}
            <div className="flex items-center gap-2 pt-1 text-xs">
              <span className="text-xs text-slate-600">Rekomendasi Sudut:</span>
              {[25, 30, 35, 40].map(deg => (
                <button
                  key={deg}
                  type="button"
                  onClick={() => setPitch(deg.toString())}
                  className={`px-2 py-0.5 rounded text-xs font-mono font-bold transition-colors ${
                    pVal === deg 
                      ? 'bg-amber-500 text-slate-950 font-black' 
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {deg}°
                </button>
              ))}
            </div>
          </div>

          {/* Card 3: Daftar Item Material & Checkbox Kirim ke BoQ */}
          <div className="bg-white rounded-3xl p-5 sm:p-6 border border-paper-300 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm sm:text-base font-heading font-black text-slate-900 flex items-center gap-2">
                  3. Rincian Material & Pengiriman ke BoQ
                </h2>
                <p className="text-xs text-slate-500">Pilih item yang ingin ditambahkan ke anggaran pekerjaan atap.</p>
              </div>

              <div className="text-right">
                <span className="text-xs text-slate-600 uppercase block">Estimasi Biaya Atap</span>
                <span className="text-sm sm:text-base font-black font-mono text-emerald-700">
                  {formatRp(totalCost)}
                </span>
              </div>
            </div>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden text-xs">
              
              {/* Item 1: Truss C75 */}
              <div className="p-3 flex items-center justify-between hover:bg-slate-50 gap-2">
                <label className="flex items-center gap-3 cursor-pointer flex-1">
                  <input
                    type="checkbox"
                    checked={sendTruss}
                    onChange={(e) => setSendTruss(e.target.checked)}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                  />
                  <div>
                    <div className="font-bold text-slate-900">Baja Ringan Truss C75.75 (Kuda-kuda Utama)</div>
                    <div className="text-xs text-slate-500 font-mono">
                      {calc.trussMeter.toFixed(1)} m&apos; &bull; <strong>{calc.trussBatang} Batang</strong> (panjang 6m)
                    </div>
                  </div>
                </label>
                <div className="w-28">
                  <input
                    type="number"
                    value={hargaTrussC75}
                    onChange={(e) => setHargaTrussC75(e.target.value)}
                    className="w-full text-right px-2 py-1 bg-slate-50 border border-slate-200 rounded text-xs font-mono font-bold"
                  />
                  <span className="text-xs text-slate-600 text-right block">Rp / Batang</span>
                </div>
              </div>

              {/* Item 2: Reng R32 */}
              <div className="p-3 flex items-center justify-between hover:bg-slate-50 gap-2">
                <label className="flex items-center gap-3 cursor-pointer flex-1">
                  <input
                    type="checkbox"
                    checked={sendReng}
                    onChange={(e) => setSendReng(e.target.checked)}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                  />
                  <div>
                    <div className="font-bold text-slate-900">Reng Baja Ringan R.32 (0.45mm)</div>
                    <div className="text-xs text-slate-500 font-mono">
                      {calc.rengMeter.toFixed(1)} m&apos; &bull; <strong>{calc.rengBatang} Batang</strong> (panjang 6m)
                    </div>
                  </div>
                </label>
                <div className="w-28">
                  <input
                    type="number"
                    value={hargaRengR32}
                    onChange={(e) => setHargaRengR32(e.target.value)}
                    className="w-full text-right px-2 py-1 bg-slate-50 border border-slate-200 rounded text-xs font-mono font-bold"
                  />
                  <span className="text-xs text-slate-600 text-right block">Rp / Batang</span>
                </div>
              </div>

              {/* Item 3: Penutup Atap */}
              <div className="p-3 flex items-center justify-between hover:bg-slate-50 gap-2">
                <label className="flex items-center gap-3 cursor-pointer flex-1">
                  <input
                    type="checkbox"
                    checked={sendCovering}
                    onChange={(e) => setSendCovering(e.target.checked)}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                  />
                  <div>
                    <div className="font-bold text-slate-900">{calc.coveringDesc}</div>
                    <div className="text-xs text-slate-500 font-mono">
                      Kebutuhan: <strong>{calc.coveringQty} {calc.coveringUnit}</strong>
                    </div>
                  </div>
                </label>
                <div className="w-28">
                  <input
                    type="number"
                    value={hargaPenutup}
                    onChange={(e) => setHargaPenutup(e.target.value)}
                    className="w-full text-right px-2 py-1 bg-slate-50 border border-slate-200 rounded text-xs font-mono font-bold"
                  />
                  <span className="text-xs text-slate-600 text-right block">Rp / {calc.coveringUnit}</span>
                </div>
              </div>

              {/* Item 4: Nok / Bubungan */}
              <div className="p-3.5 bg-white hover:bg-slate-50/80 transition-all space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-3 cursor-pointer flex-1">
                    <input
                      type="checkbox"
                      checked={sendNok}
                      onChange={(e) => setSendNok(e.target.checked)}
                      className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                    />
                    <div>
                      <div className="font-bold text-slate-900 flex items-center gap-2">
                        <span>Nok / Bubungan Puncak Atap</span>
                        {nokMode === 'manual' && (
                          <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 font-bold">
                            Manual Meter
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 font-mono">
                        Panjang <strong>{calc.ridgeLength.toFixed(1)} m&apos;</strong> &bull; <strong>{calc.nokQty} Buah</strong>
                      </div>
                    </div>
                  </label>
                  <div className="w-28">
                    <input
                      type="number"
                      value={hargaNok}
                      onChange={(e) => setHargaNok(e.target.value)}
                      className="w-full text-right px-2 py-1 bg-slate-50 border border-slate-200 rounded text-xs font-mono font-bold"
                    />
                    <span className="text-xs text-slate-600 text-right block">Rp / Buah</span>
                  </div>
                </div>

                {sendNok && (
                  <div className="ml-7 flex flex-wrap items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setNokMode(prev => prev === 'auto' ? 'manual' : 'auto')}
                      className="text-xs font-mono text-blue-600 hover:text-blue-800 underline cursor-pointer"
                    >
                      {nokMode === 'auto' ? '✏️ Ingin custom panjang nok manual?' : '🔄 Kembalikan ke panjang otomatis'}
                    </button>
                    {nokMode === 'manual' && (
                      <div className="flex items-center gap-1.5 ml-1 animate-fadeIn">
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          value={nokManualMeter}
                          onChange={e => setNokManualMeter(e.target.value)}
                          placeholder="mis. 8.5"
                          className="w-20 px-2 py-0.5 text-xs font-mono font-bold bg-slate-50 border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                        <span className="text-xs font-mono text-slate-500">meter lari</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Item 5: Lisplang GRC / Kayu dengan Kustomisasi Sisi */}
              <div className="p-3.5 bg-white hover:bg-slate-50/80 transition-all space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-3 cursor-pointer flex-1">
                    <input
                      type="checkbox"
                      checked={sendLisplang}
                      onChange={(e) => setSendLisplang(e.target.checked)}
                      className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                    />
                    <div>
                      <div className="font-bold text-slate-900 flex items-center gap-2">
                        <span>Lisplang GRC / Kayu</span>
                        <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                          {lisplangMode === 'sides' ? '🎯 Pilihan Sisi Aktif' : lisplangMode === 'manual' ? '✏️ Manual Meter' : '🔄 4 Sisi Keliling'}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 font-mono">
                        Panjang <strong>{calc.perimeterLisplang.toFixed(1)} m&apos;</strong> &bull; <strong>{calc.lisplangQty} Lembar</strong> (papan 2.4m)
                      </div>
                    </div>
                  </label>
                  <div className="w-28">
                    <input
                      type="number"
                      value={hargaLisplang}
                      onChange={(e) => setHargaLisplang(e.target.value)}
                      className="w-full text-right px-2 py-1 bg-slate-50 border border-slate-200 rounded text-xs font-mono font-bold"
                    />
                    <span className="text-xs text-slate-600 text-right block">Rp / Lembar</span>
                  </div>
                </div>

                {/* Sub-panel Kustomisasi Sisi Lisplang */}
                {sendLisplang && (
                  <div className="ml-7 p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-mono font-bold text-slate-700 uppercase tracking-wide">
                        Mode Perhitungan Sisi Lisplang:
                      </span>
                      <div className="inline-flex rounded-lg bg-slate-200/80 p-0.5 text-xs font-mono">
                        <button
                          type="button"
                          onClick={() => setLisplangMode('auto')}
                          className={`px-2 py-1 rounded-md transition-all ${lisplangMode === 'auto' ? 'bg-white text-slate-900 font-bold shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
                        >
                          Keliling 4 Sisi
                        </button>
                        <button
                          type="button"
                          onClick={() => setLisplangMode('sides')}
                          className={`px-2 py-1 rounded-md transition-all ${lisplangMode === 'sides' ? 'bg-blue-600 text-white font-bold shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
                        >
                          Pilih Sisi Tertentu
                        </button>
                        <button
                          type="button"
                          onClick={() => setLisplangMode('manual')}
                          className={`px-2 py-1 rounded-md transition-all ${lisplangMode === 'manual' ? 'bg-white text-slate-900 font-bold shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
                        >
                          Input Meter Langsung
                        </button>
                      </div>
                    </div>

                    {/* Mode 1: Pilih Sisi Tertentu (Sangat pas untuk rumah cluster!) */}
                    {lisplangMode === 'sides' && (
                      <div className="space-y-2 pt-1 border-t border-slate-200/80 animate-fadeIn">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <label className={`p-2 rounded-lg border cursor-pointer transition-all flex items-center gap-2 ${lisplangSisiDepan ? 'bg-blue-50/90 border-blue-400 text-blue-950 font-bold shadow-xs' : 'bg-white border-slate-200 text-slate-600'}`}>
                            <input
                              type="checkbox"
                              checked={lisplangSisiDepan}
                              onChange={e => setLisplangSisiDepan(e.target.checked)}
                              className="w-3.5 h-3.5 text-blue-600 rounded"
                            />
                            <div className="text-xs leading-tight">
                              <div>Sisi Depan</div>
                              <div className="text-xs font-mono text-slate-500">{calc.sisiDepanM.toFixed(1)} m</div>
                            </div>
                          </label>

                          <label className={`p-2 rounded-lg border cursor-pointer transition-all flex items-center gap-2 ${lisplangSisiBelakang ? 'bg-blue-50/90 border-blue-400 text-blue-950 font-bold shadow-xs' : 'bg-white border-slate-200 text-slate-600'}`}>
                            <input
                              type="checkbox"
                              checked={lisplangSisiBelakang}
                              onChange={e => setLisplangSisiBelakang(e.target.checked)}
                              className="w-3.5 h-3.5 text-blue-600 rounded"
                            />
                            <div className="text-xs leading-tight">
                              <div>Sisi Belakang</div>
                              <div className="text-xs font-mono text-slate-500">{calc.sisiBelakangM.toFixed(1)} m</div>
                            </div>
                          </label>

                          <label className={`p-2 rounded-lg border cursor-pointer transition-all flex items-center gap-2 ${lisplangSisiKiri ? 'bg-blue-50/90 border-blue-400 text-blue-950 font-bold shadow-xs' : 'bg-white border-slate-200 text-slate-600'}`}>
                            <input
                              type="checkbox"
                              checked={lisplangSisiKiri}
                              onChange={e => setLisplangSisiKiri(e.target.checked)}
                              className="w-3.5 h-3.5 text-blue-600 rounded"
                            />
                            <div className="text-xs leading-tight">
                              <div>Samping Kiri</div>
                              <div className="text-xs font-mono text-slate-500">{calc.sisiKiriM.toFixed(1)} m</div>
                            </div>
                          </label>

                          <label className={`p-2 rounded-lg border cursor-pointer transition-all flex items-center gap-2 ${lisplangSisiKanan ? 'bg-blue-50/90 border-blue-400 text-blue-950 font-bold shadow-xs' : 'bg-white border-slate-200 text-slate-600'}`}>
                            <input
                              type="checkbox"
                              checked={lisplangSisiKanan}
                              onChange={e => setLisplangSisiKanan(e.target.checked)}
                              className="w-3.5 h-3.5 text-blue-600 rounded"
                            />
                            <div className="text-xs leading-tight">
                              <div>Samping Kanan</div>
                              <div className="text-xs font-mono text-slate-500">{calc.sisiKananM.toFixed(1)} m</div>
                            </div>
                          </label>
                        </div>
                        <p className="text-xs text-slate-500 italic">
                          💡 <em>Tips Cluster:</em> Rumah deret/kopel yang sisi sampingnya menempel dinding tetangga cukup mencentang <strong>Sisi Depan</strong> dan <strong>Sisi Belakang</strong> saja.
                        </p>
                      </div>
                    )}

                    {/* Mode 2: Input Manual Meter */}
                    {lisplangMode === 'manual' && (
                      <div className="flex items-center gap-2 pt-1 border-t border-slate-200/80 animate-fadeIn">
                        <label className="text-xs text-slate-700 font-mono">Panjang Lisplang Custom:</label>
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          value={lisplangManualMeter}
                          onChange={e => setLisplangManualMeter(e.target.value)}
                          placeholder="mis. 14.5"
                          className="w-24 px-2.5 py-1 text-xs font-mono font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                        <span className="text-xs font-mono text-slate-500">meter lari</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Item 6: Talang Air Hujan / Seng Jurai (Opsional) */}
              <div className="p-3.5 bg-white hover:bg-slate-50/80 transition-all space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-3 cursor-pointer flex-1">
                    <input
                      type="checkbox"
                      checked={sendTalang}
                      onChange={(e) => setSendTalang(e.target.checked)}
                      className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                    />
                    <div>
                      <div className="font-bold text-slate-900 flex items-center gap-2">
                        <span>Talang Air Hujan / Seng Jurai Atap</span>
                        <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                          Opsional
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 font-mono">
                        Panjang <strong>{(calc.talangMeter || 0).toFixed(1)} m&apos;</strong>
                      </div>
                    </div>
                  </label>
                  <div className="w-28">
                    <input
                      type="number"
                      value={hargaTalang}
                      onChange={(e) => setHargaTalang(e.target.value)}
                      className="w-full text-right px-2 py-1 bg-slate-50 border border-slate-200 rounded text-xs font-mono font-bold"
                    />
                    <span className="text-xs text-slate-600 text-right block">Rp / m&apos;</span>
                  </div>
                </div>

                {sendTalang && (
                  <div className="ml-7 flex items-center gap-2 text-xs animate-fadeIn">
                    <label className="text-xs font-mono text-slate-600">Panjang Talang Air:</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      value={talangManualMeter}
                      onChange={e => setTalangManualMeter(e.target.value)}
                      placeholder="mis. 12"
                      className="w-24 px-2.5 py-1 text-xs font-mono font-bold bg-slate-50 border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                    <span className="text-xs font-mono text-slate-500">meter lari</span>
                  </div>
                )}
              </div>

              {/* Item 7: Sekrup Roofing */}
              <div className="p-3 flex items-center justify-between hover:bg-slate-50 gap-2">
                <label className="flex items-center gap-3 cursor-pointer flex-1">
                  <input
checked={sendSekrup}
                    onChange={(e) => setSendSekrup(e.target.checked)}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                  />
                    <div>
                      <div className="font-bold text-slate-900">Sekrup / Baut Roofing Baja Ringan</div>
                      <div className="text-xs text-slate-500 font-mono flex items-center gap-2 mt-0.5">
                        <span>Kebutuhan: <strong>{calc.sekrupQty} Buah</strong> ({ceilQty(calc.sekrupQty / 500)} Dus)</span>
                        <div className="inline-flex rounded bg-slate-200 p-0.5 text-xs">
                          <button
                            type="button"
                            onClick={() => setSekrupDispatchUnit('buah')}
                            className={`px-1.5 py-0.5 rounded font-bold ${sekrupDispatchUnit === 'buah' ? 'bg-blue-600 text-white' : 'text-slate-700'}`}
                          >
                            Buah
                          </button>
                          <button
                            type="button"
                            onClick={() => setSekrupDispatchUnit('dus')}
                            className={`px-1.5 py-0.5 rounded font-bold ${sekrupDispatchUnit === 'dus' ? 'bg-blue-600 text-white' : 'text-slate-700'}`}
                          >
                            Dus (@500)
                          </button>
                        </div>
                      </div>
                    </div>
                </label>
                <div className="w-32">
                  <input
                    type="number"
                    value={hargaSekrup}
                    onChange={(e) => setHargaSekrup(e.target.value)}
                    placeholder={sekrupDispatchUnit === 'dus' ? 'mis. 125000' : 'mis. 450'}
                    className="w-full text-right px-2 py-1 bg-slate-50 border border-slate-200 rounded text-xs font-mono font-bold"
                  />
                  <span className="text-xs text-slate-600 text-right block">
                    {sekrupDispatchUnit === 'dus' ? 'Rp / Dus @500' : 'Rp / Buah'}
                  </span>
                </div>
              </div>

            </div>

            {/* Tombol Kirim ke BoQ */}
            <WorkItemsPanel kerja={kerja} noTableNote="Rangka baja ringan dan penutup ini belum ada di tabel AHSP yang dimuat (tersedia: genteng beton), jadi dikirim sebagai bahan." />
            <div className="pt-2">
              <button
                type="button"
                onClick={handleSendToBoQ}
                className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-black text-xs uppercase tracking-wider shadow-lg shadow-amber-500/25 flex items-center justify-center gap-2 transition-all transform hover:-translate-y-0.5 active:translate-y-0"
              >
                <Send className="w-4 h-4" />
                <span>Kirim Material Terpilih ke BoQ (Divisi V - Atap)</span>
              </button>
              <CalcResultBar items={buildItems()} onSend={handleSendToBoQ} />
            </div>
          </div>

        </div>

        {/* Right Column: Visual Blueprint & Geometrical Summary (5 cols) */}
        <div className="lg:col-span-5 space-y-6">

          {/* Pratinjau 3D atap: bentuk, kemiringan, tritisan, penutup, nok, lisplang */}
          <StructurePreview
            type="roof"
            params={{ lVal, wVal, oVal, pVal, roofType, coveringType, calc, units: clusterApplyMode === 'multiplied' ? Math.max(1, clusterUnits || 1) : 1 }}
          />
          
          {/* Blueprint SVG Card */}
          <div className="bg-slate-900 rounded-3xl p-5 border border-slate-800 text-white shadow-xl relative overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
              <div className="flex items-center gap-2">
                <Compass className="w-4 h-4 text-amber-400" />
                <span className="font-heading font-black text-xs uppercase tracking-wider text-slate-200">
                  Visual Skematik Atap (2D Blueprint)
                </span>
              </div>
              <span className="text-xs font-mono text-amber-400 uppercase font-bold">
                Model: {roofType.toUpperCase()}
              </span>
            </div>

            {/* SVG Render */}
            <div className="bg-slate-950/80 rounded-2xl p-4 border border-slate-800 flex items-center justify-center min-h-[220px]">
              <svg viewBox="0 0 360 220" className="w-full h-auto select-none max-h-[200px]">
                {/* Architectural Grid Background */}
                <defs>
                  <pattern id="roofGrid" width="20" height="20" patternUnits="userSpaceOnUse">
                    <path d="M 20 0 L 0 0 0 20" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="0.8" />
                  </pattern>
                </defs>
                <rect width="360" height="220" fill="url(#roofGrid)" />

                {/* Overhang Outline (Tritisan) */}
                <rect 
                  x="40" 
                  y="30" 
                  width="280" 
                  height="160" 
                  fill="none" 
                  stroke="#64748b" 
                  strokeWidth="1.5" 
                  strokeDasharray="4 4"
                />

                {/* Building Wall Outline */}
                <rect 
                  x="60" 
                  y="50" 
                  width="240" 
                  height="120" 
                  fill="rgba(59, 130, 246, 0.08)" 
                  stroke="#3b82f6" 
                  strokeWidth="2" 
                />

                {/* Roof Lines based on roofType */}
                {roofType === 'pelana' && (
                  <g>
                    {/* Main Ridge Line (Nok Tengah) */}
                    <line x1="40" y1="110" x2="320" y2="110" stroke="#f59e0b" strokeWidth="3" />
                    {/* Ridge Circles */}
                    <circle cx="40" cy="110" r="4" fill="#f59e0b" />
                    <circle cx="320" cy="110" r="4" fill="#f59e0b" />
                    {/* Slope Arrows */}
                    <path d="M 180 85 L 180 65 M 175 70 L 180 65 L 185 70" stroke="#94a3b8" strokeWidth="1.5" fill="none" />
                    <path d="M 180 135 L 180 155 M 175 150 L 180 155 L 185 150" stroke="#94a3b8" strokeWidth="1.5" fill="none" />
                    <text x="180" y="118" fill="#f59e0b" fontSize="10" fontFamily="monospace" fontWeight="bold" textAnchor="middle">
                      NOK PUNCAK ({calc.lEff.toFixed(1)}m)
                    </text>
                  </g>
                )}

                {roofType === 'limasan' && (
                  <g>
                    {/* Central Ridge */}
                    <line x1="120" y1="110" x2="240" y2="110" stroke="#f59e0b" strokeWidth="3" />
                    {/* 4 Hip Hips (Jurai Luar) */}
                    <line x1="40" y1="30" x2="120" y2="110" stroke="#f59e0b" strokeWidth="2" />
                    <line x1="40" y1="190" x2="120" y2="110" stroke="#f59e0b" strokeWidth="2" />
                    <line x1="320" y1="30" x2="240" y2="110" stroke="#f59e0b" strokeWidth="2" />
                    <line x1="320" y1="190" x2="240" y2="110" stroke="#f59e0b" strokeWidth="2" />
                    <text x="180" y="105" fill="#f59e0b" fontSize="10" fontFamily="monospace" fontWeight="bold" textAnchor="middle">
                      NOK UTAMA
                    </text>
                  </g>
                )}

                {roofType === 'miring' && (
                  <g>
                    {/* Shed Top Ridge */}
                    <line x1="40" y1="30" x2="320" y2="30" stroke="#f59e0b" strokeWidth="3" />
                    {/* Downward Slope Arrow */}
                    <path d="M 180 70 L 180 150 M 172 142 L 180 150 L 188 142" stroke="#f59e0b" strokeWidth="2" fill="none" />
                    <text x="180" y="110" fill="#94a3b8" fontSize="10" fontFamily="monospace" textAnchor="middle">
                      Kemiringan {pVal}°
                    </text>
                  </g>
                )}

                {roofType === 'datar' && (
                  <g>
                    <line x1="40" y1="30" x2="320" y2="190" stroke="#64748b" strokeWidth="1" strokeDasharray="4 4" />
                    <line x1="40" y1="190" x2="320" y2="30" stroke="#64748b" strokeWidth="1" strokeDasharray="4 4" />
                    <text x="180" y="115" fill="#94a3b8" fontSize="11" fontFamily="monospace" textAnchor="middle">
                      Datar / Dak Kanopi
                    </text>
                  </g>
                )}

                {/* Dimension Annotations */}
                <text x="180" y="22" fill="#94a3b8" fontSize="9" fontFamily="monospace" textAnchor="middle">
                  Panjang Atap: {calc.lEff.toFixed(1)} m
                </text>
                <text x="25" y="115" fill="#94a3b8" fontSize="9" fontFamily="monospace" textAnchor="middle" transform="rotate(-90 25 115)">
                  Lebar: {calc.wEff.toFixed(1)} m
                </text>
              </svg>
            </div>

            {/* Legend */}
            <div className="mt-3 flex items-center justify-between text-xs text-slate-400 font-mono">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 bg-blue-500/20 border border-blue-400 rounded-sm"></span> Dinding Bangunan
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-0.5 bg-amber-500"></span> Nok / Jurai Puncak
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 border border-dashed border-slate-500"></span> Tritisan ({oVal}m)
              </span>
            </div>
          </div>

          {/* Geometrical KPI Summary Cards */}
          <div className="bg-white rounded-3xl p-5 border border-paper-300 shadow-xl space-y-3">
            <h3 className="font-heading font-black text-xs text-slate-900 uppercase tracking-wider">
              Ringkasan Perhitungan Geometris Atap
            </h3>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-2xl bg-amber-50/80 border border-amber-200">
                <span className="text-xs font-bold text-amber-800 uppercase block">Luas Bidang Miring</span>
                <span className="text-xl font-black font-mono text-amber-950">
                  {calc.slopedArea.toFixed(2)} m²
                </span>
                <span className="text-xs text-amber-700 block mt-0.5 font-mono">
                  Datar: {calc.flatArea.toFixed(1)} m²
                </span>
              </div>

              <div className="p-3 rounded-2xl bg-blue-50/80 border border-blue-200">
                <span className="text-xs font-bold text-blue-800 uppercase block">Faktor Kemiringan</span>
                <span className="text-xl font-black font-mono text-blue-950">
                  {calc.pitchFactor.toFixed(3)}
                </span>
                <span className="text-xs text-blue-700 block mt-0.5 font-mono">
                  1 / cos({pVal}°)
                </span>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <span className="text-xs font-bold text-slate-500 uppercase block">Panjang Garis Nok</span>
                <span className="text-lg font-black font-mono text-slate-800">
                  {calc.ridgeLength.toFixed(1)} m&apos;
                </span>
                <span className="text-xs text-slate-600 block mt-0.5 font-mono">
                  {calc.nokQty} keping bubungan
                </span>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <span className="text-xs font-bold text-slate-500 uppercase block">Keliling Lisplang</span>
                <span className="text-lg font-black font-mono text-slate-800">
                  {calc.perimeterLisplang.toFixed(1)} m&apos;
                </span>
                <span className="text-xs text-slate-600 block mt-0.5 font-mono">
                  {calc.lisplangQty} lembar papan
                </span>
              </div>
            </div>

            <div className="pt-2 text-xs text-slate-500 leading-relaxed border-t border-slate-100 flex items-start gap-1.5">
              <Info className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <span>
                Kebutuhan batang Truss C75 dan Reng R.32 dihitung berdasarkan pedoman SNI baja ringan dengan faktor cadangan (waste) 5%.
              </span>
            </div>
          </div>

        </div>

      </div>
      </>
      )}

    </div>
  );
}
