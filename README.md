# SR Studio — BoQ & Construction Estimator Suite

Aplikasi web untuk menyusun **Rencana Anggaran Biaya (RAB/BoQ)**, Kurva S, rekap material, dan 11 kalkulator
bantu konstruksi — dengan **kolaborasi realtime**: setiap input langsung tersimpan di cloud dan terbaca semua
pengguna tanpa tombol sinkron.

- Produksi: https://sr-studio-alpha.vercel.app
- Stack: React 18 · Vite 6 · Tailwind CSS 3 · Firebase Realtime Database + Authentication · PWA (offline)

## Fitur utama

| Area | Ringkasan |
| --- | --- |
| BoQ / RAB | Database harga satuan (Perwali Kota Semarang TA 2026), item & kategori kustom, PPN, multi-unit kavling, undo/redo (Ctrl+Z / Ctrl+Y) yang hanya membatalkan suntingan sendiri, riwayat perubahan per item (siapa, kapan, dari → ke) dengan tombol *Kembalikan* |
| Analisa (AHSP) | Item pekerjaan dengan Analisa Harga Satuan: koefisien tenaga kerja, bahan & alat × harga satuan dasar + biaya umum & keuntungan. Pustaka 44 analisa dengan rujukan tabel resmi per template (32 SE DJBK 47/SE/Dk/2026 Lamp. VI, 6 Permen PUPR 8/2023, 5 seri K SNI 7394:2008 bertanda "tabel lama" + padanan f'c, 1 estimasi); lencana asal & kode tabel di pemilih (bisa dicari lewat kode, mis. "3.7.4"), status kesesuaian di editor (sesuai tabel resmi / disunting / pustaka lama) dengan tombol kembali ke koefisien resmi; Pemeriksa RAB menawarkan **Perbarui ke koefisien resmi** untuk analisa dari pustaka ≤4.22 yang belum disunting (harga dasar tetap), analisa kustom, editor koefisien, perbarui harga dasar, rincian di riwayat, rekap bahan & lembar Excel "Analisa Harga Satuan" |
| Komponen biaya | Biaya umum & keuntungan, kontingensi, diskon (% atau Rp), tarif PPN yang bisa diatur (bawaan 11%, cepat 12%), pembulatan total — rincian berurutan (biaya langsung → DPP → PPN → total) di BoQ, Dashboard, SPH, dan Excel (rumus hidup) |
| Daftar harga | Daftar harga satuan dasar per daerah & tahun anggaran di cloud (bawaan: Kota Semarang TA 2026). Master menduplikat, menyunting, menyesuaikan massal (persen per jenis/kategori/pencarian + pembulatan), impor & ekspor Excel. Tiap proyek memilih daftarnya; "Terapkan ke RAB" dengan pratinjau (harga yang diubah manual tidak ditimpa kecuali diminta), opsi tambah item & perbarui harga dasar AHSP |
| Kalkulator | Pondasi, beton, pembesian (cutting stock 12 m), atap & rangka baja ringan, dinding, lantai, plafond, kusen, MEP, sanitasi, infrastruktur |
| Jejak kalkulator | Item yang dikirim kalkulator bertanda **🧮 nama kalkulator**; **Asal angka** menunjukkan kiriman (kalkulator, waktu, pengirim, kontribusi volume), selisih bila volume diubah manual sesudahnya, dan isian yang tersimpan. **Pulihkan isian ini** mengembalikan isian kalkulator seperti saat dikirim untuk dihitung ulang; pengiriman ulang dari kalkulator yang sama **memperbarui** item lama (volume diganti), bukan menggandakan — lewat dialog Kirim maupun panel antrean |
| Pemeriksa RAB | Tombol **Periksa RAB** di tab RAB dengan lencana jumlah masalah terkini: item bervolume berharga Rp 0, angka tidak valid, satuan kosong, item yang mungkin terhitung ganda (huruf/spasi/m3–m³ diseragamkan), harga yang belum mengikuti daftar harga aktif atau menyimpang ≥ 25%, harga dasar analisa AHSP yang usang, harga satuan yang ditimpa manual, biaya umum > 15%, satuan item ≠ satuan analisa, koefisien estimasi, volume m² janggal terhadap luas bangunan, usulan kalkulator yang belum diterapkan. Tiap temuan menunjukkan dampaknya ke total, tombol **Lihat** (lompat ke baris) dan **Perbaiki** (juga massal); perbaikan tercatat di riwayat & bisa dibatalkan |
| Pratinjau struktur 3D | Kalkulator pondasi (batu kali, footplat, bore pile), cor beton (sloof, balok, kolom, pelat, tangga), tulangan besi, dan atap (mode luas & studio kuda-kuda — rangka C75 berprofil kanal, ikatan angin, reng, penutup tembus pandang) menampilkan model 3D yang mengikuti isian secara langsung: putar/zoom/geser (sentuh di HP), sudut pandang Isometri/Depan/Samping/Atas, beton/penutup padat/tembus/sembunyi, lapisan (tulangan, bekisting, tanah, rangka, aksesoris atap), **potong penampang**, label dimensi, dan info tiap bagian saat disorot/diketuk. Jumlah begel, anyaman, spiral, kuda-kuda, dan reng memakai rumus yang sama dengan kalkulatornya. three.js dimuat hanya saat dibutuhkan; tanpa WebGL otomatis kembali ke gambar 2D |
| Laporan lapangan | Tab **Laporan**: laporan harian & mingguan per proyek (cuaca pagi/siang/sore, tenaga kerja per jenis, pekerjaan, material masuk, peralatan, kendala), hingga 8 foto per laporan yang dikompresi di perangkat (JPEG ≤ 1280 px), opname progres per pekerjaan pada laporan mingguan yang bisa diterapkan Editor ke Kurva S, lembar cetak/PDF A4 dengan tanda tangan. Bisa dikirim dari HP oleh **Tim Lapangan** |
| Pemantauan | Error aplikasi (error tak tertangani, promise ditolak, crash tampilan, gangguan sinkron) dari semua anggota dicatat otomatis — sekali per jenis per sesi, maks. 8/jam, tanpa parameter URL — ke `errors/` (hanya Master yang membaca). Panel **Pemantauan** (Master, Pusat Sinkronisasi): error dikelompokkan (jumlah, pengguna, versi, rute, jejak), koneksi serentak vs batas paket gratis (100; waspada ≥80), perkiraan data berat (foto laporan), tautan pemakaian Firebase. Error >30 hari dibersihkan otomatis |
| RAB di HP | Di layar < 640 px tabel RAB diganti **daftar ringan**: satu baris ketuk per item (uraian, volume × harga, jumlah, penanda AHSP/kode/penyunting), 30 item per halaman per kategori; mengetuk item membuka **lembar sunting** satu item (volume, harga/analisa AHSP, uraian & satuan item kustom, riwayat, kosongkan/hapus). Dari ±750 input menjadi ±35 pada proyek yang sama |
| Pencarian global | **Ctrl/⌘+K** (atau tombol *Cari* di bilah atas): modul, proyek Library (nama, klien, lokasi), dan **item pekerjaan di semua proyek** (uraian, kode, kategori; bawaan hanya item bervolume, opsi *termasuk item belum diisi*), dengan volume & nilai. Navigasi panah + Enter. Memilih item membuka proyeknya di tab RAB, membersihkan saringan yang menyembunyikannya, membuka kategorinya, lalu menggulir & menyorot barisnya |
| Kolaborasi langsung | **"Sedang diedit oleh…"** per baris RAB: baris yang sedang difokuskan anggota lain ditandai inisial & garis warna orangnya (dari presence; penanda basi >10 menit diabaikan). **Notifikasi perubahan**: saat orang lain mengubah RAB proyek yang sedang dibuka, muncul pemberitahuan singkat (maks. sekali per 30 detik per orang) dan baris yang berubah disorot beberapa detik dengan nama pengubahnya |
| Permintaan akses | **Satu ketukan**: Peninjau/Tim Lapangan menekan *Minta akses Editor* (kartu Library atau lonceng) → Master menerima **pemberitahuan** (lonceng berlencana + toast; opsional pemberitahuan sistem dengan tombol *Setujui/Tolak* saat aplikasi di latar belakang) dan menyetujui dengan satu ketukan — peran proyek langsung berlaku. Permintaan bergabung workspace juga bisa disetujui dari lonceng. Pemohon melihat status menunggu/disetujui/ditolak |
| Tautan langsung | Setiap proyek & tab punya alamat sendiri, mis. `…/#/proyek/<id>/kurva-s` (juga `rab`, `laporan`, `pengadaan`, `library`, kalkulator): tombol **Back/Forward** peramban berpindah antar tab & proyek, tautan bisa disalin (ikon tautan di kartu Library & di samping nama proyek) dan dibagikan — penerima tetap perlu login & punya akses. Judul tab peramban memuat nama proyek & bagian |
| Dokumen | **Kop surat & profil perusahaan** (nama, tagline, alamat, kota, kontak, NPWP, logo, penanda tangan & gambar tanda tangan — Library → *Kop & Nomor*) dipakai di SPH, jadwal, BOM/SPO, dan laporan lapangan. **Penomoran surat** berpola (`{nomor}/{kode}/…/{bulan}/{tahun}`) dengan penghitung server per jenis & tahun (tidak pernah ganda) + register nomor terbit. **PDF langsung** (bukan cetak browser) untuk SPH (+ Lampiran I rincian RAB) dan laporan lapangan berfoto |
| Pengadaan | Tab **Pengadaan**: kebutuhan material dari BOM → **perbandingan penawaran pemasok** (termurah ditandai, selisih vs harga RAB, total untuk kebutuhan penuh, pilih pemasok), **pesanan** (jumlah, harga, no. PO/nota, perkiraan tiba), **penerimaan di lokasi** (no. surat jalan; bisa dicatat Tim Lapangan), status Belum dipesan / Dipesan / Diterima sebagian / Lengkap, ringkasan nilai pesanan & selisih vs RAB, rekap pemasok, satuan beli opsional (mis. 1 sak = 40 kg), ekspor Excel |
| Kurva S | Jadwal per kategori, bobot mingguan, grafik progres aktual vs rencana dengan penanda termin — tersimpan **per proyek**. Lanjutan: opname progres per pekerjaan (total tertimbang bobot biaya), nilai hasil (PV/EV/AC, SPI/CPI) dengan biaya aktual mingguan, termin pembayaran (uang muka, retensi, syarat progres) & arus kas dengan kebutuhan modal kerja puncak |
| Library | Arsip proyek di cloud, riwayat versi + rollback, komparasi dua proyek, duplikasi, Sampah (pulihkan 30 hari), backup workspace otomatis harian (Master) dengan pemulihan per proyek |
| Dokumen | Cetak SPH/RAB resmi, jadwal, BOM material, ekspor Excel multi-sheet berumus, **impor RAB dari Excel/CSV** (gabung ke RAB terbuka atau jadi proyek baru; ekspor aplikasi bisa diimpor balik) |
| Realtime | Edit bersama per-field, indikator siapa yang online & membuka proyek apa, log aktivitas |
| Offline | PWA: aplikasi & Library tetap terbuka tanpa internet; perubahan terkirim saat tersambung lagi |

## Cara kerja sinkronisasi realtime

```
UI React ──setState──▶ SyncEngine ──▶ SyncChannel (BoQ │ jadwal │ kalkulator)
   ▲                        │                 │ diff per-field → outbox → Firebase RTDB
   └──── merge 3 arah ◀─────┴──── listener ◀──┘ (WebSocket, fallback long-polling)
```

- **Per-field, bukan per-dokumen.** Di cloud, kategori/item disimpan sebagai map berkunci id. Mengubah satu volume
  hanya menulis satu path kecil, jadi dua orang yang mengedit item berbeda tidak pernah saling menimpa.
- **Merge 3 arah.** Data masuk dari server digabung dengan ketikan lokal yang belum terkirim; yang sedang diketik
  tidak pernah hilang.
- **Outbox (write-ahead log).** Setiap perubahan dicatat sebelum dikirim. Jika tab ditutup saat offline, perubahan
  dikirim ulang pada pembukaan berikutnya.
- **Draf otomatis.** Pekerjaan baru yang belum disimpan langsung menjadi *draf* di cloud (terlihat di Library dengan
  lencana "Draf"). Tombol **Simpan** menjadikannya proyek resmi atau membuat titik versi.
- **Cadangan otomatis.** Sebelum sesi edit pada proyek tersimpan, keadaan sebelumnya dicatat ke Riwayat Versi
  (5 slot manual + 5 slot otomatis).
- **Undo/redo aman kolaborasi.** Setiap edit lokal dicatat sebagai patch dokumen (nilai sebelum & sesudah). Undo hanya
  membalik path yang nilainya masih hasil edit kita; field yang sudah diubah orang lain sesudahnya dilewati dan
  dilaporkan, sehingga undo tidak pernah menimpa pekerjaan pengguna lain. Ketikan beruntun digabung jadi satu langkah.
- **Riwayat per item.** Saat kanal BoQ mengirim patch, perangkat pengirim juga mencatat ringkasannya ke
  `itemHistory` (tulisan terpisah, best-effort — tidak pernah menahan sinkronisasi dokumen). Edit beruntun pengguna
  yang sama pada item yang sama dalam 2 menit digabung menjadi satu entri.

### Struktur data (`sr_studio_v3/<workspaceId>/…`)

| Path | Isi |
| --- | --- |
| `projects/<id>` | Metadata ringan untuk daftar Library (nama, total, status draf/tersimpan, diperbarui oleh) |
| `docs/<id>/boq` | Dokumen RAB hidup (proyek, kategori, item, antrian kalkulator, `costs` = komponen biaya bila bukan bawaan, `traces` = isian kalkulator per kiriman yang dirujuk `item.trace` / `queue.trace`). Item beranalisa menyimpan analisanya di `source` = `"AHSP:" + JSON kanonik` (komponen, koefisien, harga dasar, biaya umum %) — field yang dipertahankan perangkat versi lama |
| `docs/<id>/schedule` · `docs/<id>/calc` | Jadwal Kurva S · isian kalkulator (termasuk Kurva S lanjutan: `sr_calc_sched_prog_w<N>`, `sr_calc_sched_cost_w<N>`, `sr_calc_sched_terms`) |
| `revisions/<id>` + `revisionData/<id>` | Indeks riwayat versi + isi snapshot |
| `itemHistory/<id>/<push>` | Riwayat perubahan per item/kategori/data proyek (siapa, kapan, dari → ke), disimpan 180 hari |
| `backups/<id>` + `backupData/<id>/<proyek>` | Backup workspace harian (indeks + isi per proyek), hanya Master |
| `priceLists/<id>` + `priceListData/<id>` | Daftar harga satuan dasar (indeks + isi: kategori & item), dibaca semua anggota, ditulis Master |
| `trash/<id>` + `trashData/<id>` | Proyek terhapus (dapat dipulihkan Master) |
| `tombstones/<id>` | Penanda agar proyek terhapus tidak muncul lagi dari data lama |
| `presence/<sesi>` · `activity/<id>` | Pengguna online · log aktivitas |
| `members/<uid>` · `requests/<uid>` | Anggota workspace & perannya · permintaan akses akun baru |
| `projectAccess/<id>/<uid>` | Pengecualian peran per proyek: `editor`, `viewer`, atau `lapangan` (Tim Lapangan) — ditulis Master |
| `errors/<id>` | Laporan error klien (tambah-saja atas nama sendiri, ukuran dibatasi); dibaca & dibersihkan Master |
| `accessRequests/<uid>/<proyek>` | Permintaan akses Editor/Tim Lapangan per proyek: pemohon membuat/membatalkan miliknya (tanpa status), Master membaca semua & memutuskan |
| `settings/company` | Profil perusahaan & kop surat (logo/tanda tangan sebagai data URL). Dibaca anggota, ditulis Master |
| `docCounters/<jenis>/<tahun>` · `issuedDocs/<id>` | Penomoran dokumen: penghitung hanya naik tepat 1 lewat transaksi (Editor/Master; Master boleh mengatur), register nomor terbit hanya bisa ditambah atas nama sendiri |
| `procurement/<id>/<material>` | Pengadaan per material BOM: `info` (nama, satuan, satuan beli), `quotes`, `chosen`, `orders`, `receipts`. Dibaca semua anggota; dikelola Editor; Tim Lapangan mencatat penerimaan miliknya |
| `fieldReports/<id>/<lap>` + `fieldPhotos/<id>/<lap>/<foto>` | Laporan lapangan & fotonya (data URL JPEG, dimuat saat laporan dibuka). Dibaca semua anggota; dibuat Editor/Tim Lapangan proyek; diubah/dihapus penulisnya atau Master |

Data versi 2 (`sr_studio_library/<workspaceId>`) **tidak pernah diubah** — tetap utuh sebagai cadangan dan dimigrasikan
otomatis (idempoten) saat aplikasi pertama kali tersambung.

## Akun, peran & izin

Setiap pengguna masuk dengan **akun Firebase Authentication** (email + kata sandi, email wajib terverifikasi).
Akun baru mengirim permintaan akses; Master menyetujuinya di *Pusat Sinkronisasi → Anggota workspace*. Email pemilik
(`VITE_MASTER_EMAIL`, sama dengan yang tertanam di aturan) dapat mengaktifkan dirinya sebagai Master pertama.

Setiap anggota punya **peran default** (`members/<uid>/role`). Master dapat menimpanya **per proyek**
(`projectAccess/<proyek>/<uid>`) dari Library → tombol *Akses* pada kartu proyek. Peran efektif di sebuah proyek =
Master → Master; selain itu pengecualian proyek bila ada, kalau tidak peran default.

| Peran | Hak (ditegakkan server) |
| --- | --- |
| **Master** | Akses penuh: kelola anggota, peran default & akses per proyek, hapus/pulihkan proyek, Sampah, harga standar |
| **Editor** | Menyunting proyek tempat ia Editor: BoQ, kalkulator, jadwal, revisi, simpan, buang draf. Membuat proyek baru / duplikat / impor butuh peran *default* Editor. Tidak bisa menghapus proyek tersimpan atau mengatur akses |
| **Tim Lapangan** (khusus per proyek) | Seperti Peninjau, ditambah membuat laporan lapangan (harian/mingguan, foto, opname) dan mencatat penerimaan material di proyek itu, serta mengubah/menghapus catatan miliknya sendiri. Tidak bisa mengubah RAB, jadwal, maupun menerapkan opname ke Kurva S |
| **Peninjau** | Melihat Dashboard, Kurva S, Laporan, Library, riwayat versi, riwayat perubahan item & ekspor. Tab BoQ & kalkulator terkunci; tidak menulis apa pun selain status online & log aktivitasnya |
| Belum login / bukan anggota | Tidak bisa membaca maupun menulis apa pun |

Kode OTP (versi 4.0) dihapus sejak 4.1.0: izin edit kini berasal dari peran. Anggota lama berperan "Klien"
otomatis menjadi Peninjau.

## Keamanan

Hak akses di atas **ditegakkan oleh Firebase Security Rules**, bukan hanya oleh aplikasi:

- [`database.rules.json`](./database.rules.json) dihasilkan dari [`src/services/cloud/rulesSpec.js`](./src/services/cloud/rulesSpec.js)
  dengan `npm run rules:build`, lalu dipublikasikan manual di Firebase Console (lihat urutan aktivasi di
  [`DEPLOY.md`](./DEPLOY.md)). Uji `rules.test.js` gagal bila JSON tidak sinkron dengan sumbernya.
- Aturan diuji otomatis dengan simulator Security Rules (`src/services/cloud/testing/rulesSimulator.js`):
  penyerang tanpa login, akun asing, Peninjau, Editor, pengecualian per proyek, migrasi, dan engine sinkronisasi lengkap.
  Simulator meniru semantik Firebase tetapi bukan server asli — tetap coba di *Rules Playground* sebelum publish.
- Uji browser UI per peran memakai harness e2e (`VITE_E2E_HARNESS=1`, server memori + simulator aturan; tidak ikut
  bundle produksi).
- Header keamanan (CSP, `X-Frame-Options`, `nosniff`, dsb.) dikirim lewat `vercel.json` / `public/_headers`.

## Pengembangan

```bash
npm ci
npm run dev        # http://localhost:3000
npm run check      # lint (0 peringatan) + test + build
```

| Skrip | Fungsi |
| --- | --- |
| `npm run dev` / `build` / `preview` | Server dev · build produksi ke `dist/` · pratinjau build |
| `npm run lint` · `npm test` | ESLint (`--max-warnings 0`) · Vitest |
| `npm run test:e2e` | Uji browser: build harness (tanpa Firebase) + 16 suite di `e2e/` (bawaan Microsoft Edge; `E2E_CHANNEL=chrome`). Lihat [`e2e/README.md`](./e2e/README.md) |
| `npm run package` | Membuat `sr-studio-vercel-dist.zip` dari `dist/` (deploy drag & drop) |
| `npm run rules:build` | Menghasilkan `database.rules.json` dari `rulesSpec.js` (tidak menghubungi Firebase) |
| `npm run verify:cloud` | Verifikasi **baca-saja** data versi lama vs realtime v3. Butuh `SR_EMAIL`/`SR_PASSWORD` akun Master setelah aturan baru aktif |

Konfigurasi lewat environment variable — lihat [`.env.example`](./.env.example); `VITE_FIREBASE_API_KEY` wajib
untuk login. Untuk bereksperimen tanpa menyentuh data asli, jalankan dengan workspace terpisah:
`VITE_WORKSPACE_ID=uji_coba npm run dev` (akun pemilik lalu mengaktifkan Master di workspace itu).

### Struktur kode

```
src/
  context/        BoQContext (state & aksi UI) · boqActions (transisi murni) · cloudStore (engine + hook)
  services/cloud/ engine · syncChannel · workspace · access · auth · rulesSpec · migration · codec · tree · outbox · drivers/ · testing/
  services/storage/ localStore (localStorage aman) · libraryCache (IndexedDB)
  hooks/          usePersistentCalculatorState (store isian kalkulator tersinkron)
  components/     auth · layout · boq · calculators · schedule · library · document · structure3d · common
  utils/          normalize · exportExcel · materialTakeoff · formatters · activity · audit (Pemeriksa RAB) · pdf/ · …
  utils/calc/     perhitungan kalkulator murni & teruji: dinding, lantai, plafond, cor beton, kusen & bukaan, infrastruktur,
                  atap, studio kuda-kuda, MEP & sanitasi, elemen tulangan (pondasi: utils/foundationCalc) ·
                  rounding.js = pembulatan jumlah kebal galat floating point (ceilQty, floorQty, countBySpacing)
  utils/structure3d/ model pratinjau 3D murni & teruji (bagian, dimensi, legenda) → components/structure3d (three.js, malas)
```

Logika sinkronisasi tidak bergantung pada React maupun Firebase secara langsung (lewat antarmuka *driver*),
sehingga diuji dengan driver memori yang mensimulasikan banyak perangkat, offline, dan penolakan server.

### CI

`.github/workflows/ci.yml` berjalan di setiap push & pull request: `npm run check` (lint + unit test termasuk Security
Rules + build), lalu seluruh uji browser (`npm run test:e2e` dengan Google Chrome runner). Artefak (tangkapan layar,
unduhan) diunggah bila gagal.

## Deploy

Lihat [`DEPLOY.md`](./DEPLOY.md) (semua platform) dan [`VERCEL_DEPLOY.md`](./VERCEL_DEPLOY.md) (Vercel + changelog).
Ringkasnya: isi `VITE_FIREBASE_API_KEY`, lalu `vercel --prod` dari folder proyek, atau — setelah repositori dihubungkan ke
Vercel (lihat DEPLOY.md, "Menghubungkan Git") — cukup `git push` ke `main` (produksi) dan branch lain (preview). Untuk 4.0.0 ikuti urutan aktivasi login di `DEPLOY.md`.
