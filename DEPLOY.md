# Panduan Deployment — SR Studio BoQ & RAB Tools

Aplikasi ini adalah **situs statis** (hasil `npm run build` di folder `dist/`). Tidak ada server backend yang perlu
dijalankan: data realtime disimpan di Firebase Realtime Database dan akun di Firebase Authentication, keduanya diakses
langsung dari browser. Hak akses ditegakkan oleh Security Rules (`database.rules.json`).

## Berkas deploy

| Berkas | Fungsi |
| --- | --- |
| `vercel.json` | Konfigurasi Vercel dari source: build Vite → `dist`, header keamanan, cache aset, fallback SPA |
| `public/vercel.json` | Versi tanpa perintah build; ikut tersalin ke `dist/` untuk deploy drag & drop |
| `netlify.toml`, `public/_headers`, `public/_redirects` | Konfigurasi Netlify (build, header, fallback SPA) |
| `database.rules.json` | Security Rules Realtime Database — **dihasilkan** dari `src/services/cloud/rulesSpec.js` (`npm run rules:build`), diterapkan manual |
| `.env.example` | Daftar environment variable (`VITE_FIREBASE_API_KEY` wajib) |
| `dist/` | Bundle produksi siap unggah (dibuat `npm run build`, tidak masuk Git) |
| `sr-studio-vercel-dist.zip` | Arsip `dist/` untuk drag & drop (dibuat `npm run package`, tidak masuk Git) |

## Sebelum deploy

```bash
npm ci
npm run check      # lint + unit test (termasuk uji Security Rules) + build → dist/
npm run package    # opsional: sr-studio-vercel-dist.zip
```

`VITE_FIREBASE_API_KEY` harus sudah terisi **saat build** (di `.env.local` untuk build lokal/drag & drop, atau di
Environment Variables Vercel). Tanpa itu halaman depan menampilkan "Login belum dikonfigurasi".

## Aktivasi login akun (4.0.0) — lakukan BERURUTAN

Urutan ini penting: aplikasi baru tetap berjalan dengan aturan database lama, tetapi aplikasi lama **tidak** bisa
berjalan dengan aturan baru. Jadi aturan baru dipublikasikan paling akhir.

1. **Aktifkan provider login** — Firebase Console → *Authentication* → *Get started* → *Sign-in method* →
   **Email/Password** → Enable (opsi "Email link / passwordless" tidak perlu) → Save.
2. **Ambil Web API key** — *Project settings* → *General* → *Your apps*. Bila belum ada Web app, klik `</>` untuk
   menambah (hosting tidak perlu dicentang). Salin `apiKey` dari `firebaseConfig`.
3. **Isi environment variable** `VITE_FIREBASE_API_KEY`:
   - lokal: `.env.local` (lihat `.env.example`);
   - Vercel: *Project → Settings → Environment Variables* (Production + Preview).
4. **URL aksi email** — *Authentication → Templates* → ikon pensil → *Customize action URL* →
   `https://<domain-produksi>/` (akar situs). Halaman bawaan Firebase gagal memverifikasi pada proyek ini
   (lihat changelog 4.0.1); aplikasi sendiri yang menangani tautan `?mode=…&oobCode=…`.
   Pada proyek `sr-tool-94937` pengubahan ini **ditolak Firebase** (API maupun Console) — pengguna memakai kolom
   *Tempel tautan dari email* di aplikasi (4.0.2). Bila suatu saat bisa diubah, kolom itu tetap aman dipakai.
5. **(Disarankan)** *Authentication → Settings*: pastikan *Email enumeration protection* aktif; *Templates* →
   ubah bahasa email ke Bahasa Indonesia.
6. **Deploy aplikasi** (lihat opsi di bawah). Aturan database lama masih aktif → semua tetap bisa bekerja.
7. **Aktifkan Master** — buka situs, *Daftar* dengan email pemilik (`muhrafi118b@gmail.com`), klik tautan
   verifikasi di email, tekan *Saya sudah memverifikasi* → *Aktifkan sebagai Master*.
8. **Undang tim** — setiap orang mendaftar sendiri & memverifikasi email, lalu muncul sebagai permintaan di
   *Pusat Sinkronisasi → Anggota workspace*. Setujui sebagai Klien atau Master.
9. **Periksa daftar anggota** di *Pusat Sinkronisasi* (atau Console → Realtime Database →
   `sr_studio_v3/sr_boq_78odeb/members`). Selama aturan lama masih aktif siapa pun dapat menulis ke database,
   jadi hapus entri yang tidak Anda kenal sebelum lanjut.
10. **Uji aturan baru** di Firebase Console → *Realtime Database* → *Rules*: tempel isi `database.rules.json`, lalu
   pakai *Rules Playground* (mis. baca `/sr_studio_v3/sr_boq_78odeb/projects` tanpa autentikasi → harus *Denied*;
   dengan UID Master Anda → *Allowed*).
11. **Publish** aturan. Periksa: membuka
   `https://sr-tool-94937-default-rtdb.asia-southeast1.firebasedatabase.app/sr_studio_v3.json` di browser
   harus menghasilkan `Permission denied`.
12. **Verifikasi data** (baca-saja, login sebagai Master):
    `SR_EMAIL=... SR_PASSWORD=... npm run verify:cloud` (PowerShell: `$env:SR_EMAIL='...'; $env:SR_PASSWORD='...'; npm run verify:cloud`).

**Rollback darurat:** tempel aturan lama berikut di Console lalu Publish (membuka kembali akses tanpa login —
hanya sementara):

```json
{ "rules": { ".read": false, ".write": false,
  "sr_studio_v3": { ".read": true, ".write": true },
  "sr_studio_library": { ".read": true, ".write": false } } }
```

## Rilis 4.1.0 (peran per proyek) — urutan

1. `npm run check` lalu `npm run rules:build` (pastikan `database.rules.json` terbaru).
2. Publish aturan: Firebase Console → Realtime Database → Rules (atau `firebase deploy --only database` dari folder
   berisi `firebase.json` `{"database":{"rules":"database.rules.json"}}`).
3. Segera deploy aplikasi (`vercel --prod`). Aturan lama tidak mengenal peran Editor/Peninjau, aplikasi lama tidak
   mengenal `projectAccess` — jeda di antara keduanya sebaiknya sesingkat mungkin.
4. Buka aplikasi dengan akun Master sekali: anggota "Klien" lama dimigrasikan menjadi Peninjau, sisa OTP dibersihkan.
5. Atur peran default di *Pusat Sinkronisasi → Anggota workspace* dan akses per proyek di Library → *Akses*.

**Rollback 4.1.0:** publish kembali `database.rules.json` versi 4.0.2 (`git show 339dadf:database.rules.json`) dan
deploy ulang commit `339dadf`. Anggota yang sudah dimigrasikan menjadi `viewer`/`editor` tidak dikenali aturan 4.0 —
ubah kembali perannya ke `client` di Console bila rollback.

## Rilis 4.2.0 (backup otomatis) — urutan

Tidak ada perubahan Security Rules: cabang `backups`/`backupData` sudah tertutup untuk selain Master oleh aturan 4.1.0.

1. `npm run check` lalu deploy aplikasi (`vercel --prod`, Git, atau drag & drop `dist/` / zip).
2. Buka aplikasi dengan akun Master: backup otomatis pertama dibuat dalam beberapa detik. Periksa di
   Library → **Backup Otomatis**.

**Rollback 4.2.0:** deploy ulang commit `566580a`. Data backup yang sudah dibuat tidak mengganggu versi lama
(bisa dihapus dari Console: `sr_studio_v3/<workspace>/backups` dan `backupData`).

## Rilis 4.38.0 (ekspor Excel lebih rapi) — urutan

1. Aturan database dan bentuk data tidak berubah; cukup deploy aplikasi (Vercel, atau Drag & Drop `sr-studio-vercel-dist.zip`).

**Rollback 4.38.0:** deploy ulang `4be9a97` (4.37.0). Tidak ada data yang hilang.

## Rilis 4.37.0 (pemeriksaan teknis MEP, perbandingan revisi RAB) — urutan

1. Aturan database dan bentuk data tidak berubah; cukup deploy aplikasi (Vercel, atau Drag & Drop `sr-studio-vercel-dist.zip`).
2. Peringatan bisa langsung muncul di denah MEP yang sudah ada. Volume dan harga di RAB tetap.

**Rollback 4.37.0:** deploy ulang `7f25098` (4.36.0). Tidak ada data yang hilang.

## Rilis 4.36.0 (tangga dari denah, cetak denah ke PDF) — urutan

1. Aturan database tidak berubah; cukup deploy aplikasi (Vercel, atau Drag & Drop `sr-studio-vercel-dist.zip`).
2. Minta semua pengguna memuat ulang halaman. Versi lama membuang tangga dari denah bila denah itu diubah di sana.
3. Tangga yang diketik tetap dihitung seperti sebelumnya.

**Rollback 4.36.0:** deploy ulang `674ec15` (4.35.0). Volume di RAB tetap; tangga di denah hilang saat denahnya diubah di versi lama.

## Rilis 4.35.0 (atap dan dak dari denah) — urutan

1. Aturan database tidak berubah; cukup deploy aplikasi (Vercel, atau Drag & Drop `sr-studio-vercel-dist.zip`).
2. Proyek yang ukuran atapnya sudah diketik tetap memakai ketikan. Pilih **Denah atau CAD** untuk beralih.

**Rollback 4.35.0:** deploy ulang `7a6944e` (4.34.0). Volume di RAB tetap; ukuran atap kembali ke ketikan.

## Rilis 4.34.0 (penanda denah berubah dan kusen dari denah) — urutan

1. Aturan database tidak berubah; cukup deploy aplikasi (Vercel, atau Drag & Drop `sr-studio-vercel-dist.zip`).
2. Buka RAB proyek yang memakai denah. Bila muncul "Denah berubah", tekan **Bandingkan volume** dan pilih item yang diperbarui.

**Rollback 4.34.0:** deploy ulang `32f54c1` (4.33.0). Volume yang sudah diperbarui tetap tersimpan; jadwal kusen kembali memakai ketikan.

## Rilis 4.33.0 (denah bertingkat, balok, dan pelat) — urutan

1. Aturan database tidak berubah; cukup deploy aplikasi (Vercel, atau Drag & Drop `sr-studio-vercel-dist.zip`).
2. Denah yang sudah ada otomatis menjadi Lantai 1. Lantai atas disimpan terpisah di `sr_calc_mep_floors`.

**Rollback 4.33.0:** deploy ulang `8ada7fa` (4.32.0). Lantai atas tetap tersimpan tetapi tidak terhitung di versi lama; pilihan balok di Lantai 1 hilang bila denahnya diubah di versi lama.

## Rilis 4.32.0 (kolom, footplat, dan tulangan dari denah) — urutan

1. Aturan database tidak berubah.
2. Deploy aplikasi: `npm run build && npm run package`, lalu `vercel --prod` atau unggah `dist/` / `sr-studio-vercel-dist.zip`.

**Rollback 4.32.0:** deploy ulang `4200446` (4.31.0). Dinding dan hasil hitungan tetap ada; kolom hilang dari denah bila denahnya diubah di versi lama.

## Rilis 4.31.0 (pondasi dan sloof dari denah) — urutan

1. Aturan database tidak berubah.
2. Deploy aplikasi: `npm run build && npm run package`, lalu `vercel --prod` atau unggah `dist/` / `sr-studio-vercel-dist.zip`.

**Rollback 4.31.0:** deploy ulang `b952594` (4.30.0). Denah tetap ada; pilihan jalur pondasi dan sloof hilang bila denahnya diubah di versi lama.

## Rilis 4.30.0 (lantai dan plafon dari denah) — urutan

1. Aturan database tidak berubah.
2. Deploy aplikasi: `npm run build && npm run package`, lalu `vercel --prod` atau unggah `dist/` / `sr-studio-vercel-dist.zip`.

**Rollback 4.30.0:** deploy ulang `3315e1a` (4.29.0). Dinding dan titik MEP tetap ada; nama ruang dan garis batas hilang bila denahnya diubah di versi lama.

## Rilis 4.29.0 (luas dinding dari denah) — urutan

1. Aturan database tidak berubah.
2. Deploy aplikasi: `npm run build && npm run package`, lalu `vercel --prod` atau unggah `dist/` / `sr-studio-vercel-dist.zip`.

**Rollback 4.29.0:** deploy ulang `4fe15cb` (4.28.0). Titik dan jalur MEP tetap ada; dinding dan bukaan terukur hilang bila denahnya diubah di versi lama.

## Rilis 4.28.0 (denah MEP dari CAD, 2D, dan 3D) — urutan

Tidak ada perubahan Security Rules. Denah disimpan di isian kalkulator (`sr_calc_mep_layout`), jadi ikut tersinkron per proyek.
Cukup deploy aplikasi (`vercel --prod` atau unggah `sr-studio-vercel-dist.zip`).

**Rollback 4.28.0:** deploy ulang `5aa5889` (4.27.2). Isian jarak lama tidak diubah; denah tersimpan tetap ada tetapi tidak tampil.

## Rilis 4.27.2 (header tablet & HP) — urutan

Tidak ada perubahan Security Rules maupun skema data. Cukup deploy aplikasi (`vercel --prod` atau unggah `sr-studio-vercel-dist.zip`).

**Rollback 4.27.2:** deploy ulang `e3c7c60` (4.27.1).

## Rilis 4.27.1 (bilah bawah RAB) — urutan

Tidak ada perubahan Security Rules maupun skema data. Cukup deploy aplikasi (`vercel --prod` atau unggah `sr-studio-vercel-dist.zip`).

**Rollback 4.27.1:** deploy ulang `0f46b4d` (4.27.0).

## Rilis 4.27.0 (kalkulator mengirim item pekerjaan) — urutan

1. Deploy aplikasi (`vercel --prod` atau unggah `sr-studio-vercel-dist.zip`). Aturan database tidak berubah.
2. Antrean kalkulator mendapat field opsional `ahsp`. Klien 4.4 ke atas menyimpannya apa adanya; proyek lama tidak dikonversi.

**Rollback 4.27.0:** deploy ulang `af72867` (4.26.0).

## Rilis 4.26.0 (tampilan seragam) — urutan

1. Deploy aplikasi (`vercel --prod` atau unggah `sr-studio-vercel-dist.zip`). Aturan database dan data tidak berubah.

**Rollback 4.26.0:** deploy ulang `79c0bd0` (4.25.1).

## Rilis 4.25.1 (panel cluster dilipat) — urutan

Tidak ada perubahan Security Rules maupun skema data. Cukup `npm run check` lalu deploy aplikasi.

**Rollback 4.25.1:** deploy ulang `10fdcb7` (4.25.0).

## Rilis 4.25.0 (bilah hasil kalkulator, menu satu baris, dialog konfirmasi) — urutan

Tidak ada perubahan Security Rules maupun skema data. Cukup `npm run check` lalu deploy aplikasi.

**Rollback 4.25.0:** deploy ulang `2a24b9e` (4.24.1).

## Rilis 4.24.1 (penuntasan target sentuh & keterbacaan) — urutan

Tidak ada perubahan Security Rules maupun skema data. Cukup `npm run check` lalu deploy aplikasi.

**Rollback 4.24.1:** deploy ulang `ffbe774` (4.24.0).

## Rilis 4.24.0 (Kurva S baru & keterbacaan) — urutan

Tidak ada perubahan Security Rules maupun skema data. Cukup `npm run check` lalu deploy aplikasi.

- `src/utils/sCurve.js` (interpolasi kubik monoton, +tes) → `SCurveChart.jsx` dipakai layar & dokumen cetak.
- `Disclosure.jsx`: panel lipat, status di localStorage `sr_studio_panel_*` (tidak disinkronkan).
- `tailwind.config.js` `textColor.paper`: warna TEKS paper-400/500/600 lebih gelap daripada warna garis/latarnya.
- `index.css`: target sentuh 44 px hanya untuk `pointer: coarse`.

**Rollback 4.24.0:** deploy ulang `5b022e8` (4.23.0).

## Rilis 4.23.0 (pustaka AHSP resmi) — urutan

Tidak ada perubahan Security Rules maupun skema data. Cukup `npm run check` lalu deploy aplikasi.

- `src/data/ahspDatabase.js`: koefisien template disesuaikan dengan tabel resmi (`AHSP_REFERENCES`: SE DJBK
  47/SE/Dk/2026 Lamp. VI, Permen PUPR 8/2023; seri K SNI 7394:2008 = `legacy` + `successor`). Tiap template membawa
  `ref: { doc, code }`. `source` tetap `'sni'` karena klien ≤4.22 menormalkan nilai tak dikenal menjadi `custom`.
- `src/data/ahspPrevious.js` = ARSIP koefisien pustaka 4.4–4.22 (jangan diubah). `analysisLibraryStatus` mengenali
  analisa yang koefisiennya persis pustaka lama → Pemeriksa RAB (`ahsp-library`) menawarkan pembaruan; analisa yang
  sudah disunting tidak disentuh. `upgradeAnalysis` mempertahankan harga dasar komponen yang sama.
- **Item RAB yang sudah ada TIDAK berubah otomatis** — harganya baru berubah bila pengguna menekan "Perbarui ke koefisien
  resmi". Contoh: galian tanah biasa 1 m (mandor 0,025 → 0,038) Rp 124.300 → Rp 126.731 pada harga bawaan.
- Uji: `ahspDatabase.test.js` 43 tes (koefisien = tabel), `ahsp.test.js`/`audit.test.js` diperluas; e2e `ahspLibrary`
  (13 cek) → 22 suite; angka harapan `ahsp` & `pricelist` disesuaikan.

**Rollback 4.23.0:** deploy ulang `a93c762` (4.22.0). Analisa yang sudah diperbarui tetap valid (hanya koefisien).

## Rilis 4.22.0 (jejak kalkulator di item RAB) — urutan

Tidak ada perubahan Security Rules (`docs/$id` sudah bisa ditulis Editor). Cukup `npm run check` lalu deploy aplikasi.

- Skema baru di dokumen RAB: `traces/<id>` = { calc, name, at, by, inputs{kunci isian: JSON} } disimpan SEKALI per
  kiriman; `cats/*/items/*/trace` = { idKiriman: volume } dan `queue/*/trace` = idKiriman. Klien 4.4–4.21 melestarikan
  field ini lewat `extra`/`docExtra` (codec), klien ≥ 4.7 dimuat ulang otomatis saat rilis — aman.
- Kiriman yang tidak lagi dirujuk item/antrean dipangkas otomatis (`pruneTraces`) agar dokumen tidak membengkak.
- `src/utils/calcTrace.js` (9 unit test termasuk round-trip codec): perekaman isian per kalkulator (tanpa kunci tampilan
  lokal), pencocokan item lama (kalkulator + satuan + label dasar) untuk mode **perbarui** (`replace::cat::item`).
- Uji browser `trace` (11 cek) → 21 suite.

**Rollback 4.22.0:** deploy ulang `e278699` (4.21.0). Data `traces` yang terlanjur tersimpan tetap aman (dilestarikan
klien lama sebagai field tak dikenal).

## Rilis 4.21.0 (Pemeriksa RAB) — urutan

Tidak ada perubahan Security Rules maupun skema data. Cukup `npm run check` lalu deploy aplikasi.

- `src/utils/audit.js` (murni, 10 unit test): aturan galat/peringatan/info, dampak perbaikan ke total (`impact`) dan
  nilai yang mungkin ganda (`exposure`), memakai `planPriceListApply` & `refreshAnalysisPrices` yang sama dengan
  fitur daftar harga/AHSP. `useProjectCatalog` kini juga mengembalikan daftar harga aktif (`list`).
- Perbaikan lewat aksi baru `patchItem` & `mergeItems` (boqActions) → tercatat di undo & riwayat item.
- Uji browser `audit` (10 cek) → 20 suite.

**Rollback 4.21.0:** deploy ulang `a9ac3cc` (4.20.1).

## Rilis 4.20.1 (perbaikan pembulatan jumlah material) — urutan

Tidak ada perubahan Security Rules maupun data tersimpan. Cukup `npm run check` lalu deploy aplikasi.

Galat floating point JavaScript membuat `Math.floor(1,2 / 0,2)` = 5 dan `Math.ceil(4,2 / 0,15)` = 29. Semua pembulatan
kuantitas di kalkulator, rekap BOM, dan model 3D kini lewat `src/utils/calc/rounding.js` (toleransi relatif 1e-9):
jumlah per jarak (`countBySpacing`), kemasan/batang/lembar (`ceilQty`), pembagian pail/galon (`floorQty`). Hasil untuk
isian biasa tidak berubah (semua uji lama lulus tanpa perubahan angka); hanya kasus tepi yang sebelumnya kurang/lebih 1
yang terkoreksi — mis. footplat 1,2 m @200 mm kini 7 batang (dulu 6), sengkang 1,2 m @20 cm 7 (dulu 6), spiral bore
pile 4,2 m @150 mm 28 lilitan (dulu 29). Item yang sudah ada di RAB tidak berubah; hanya perhitungan baru.
Rumus footplat (`buildFootplatItem`) dan elemen Tulangan Besi (`utils/calc/rebar.js`) dipindah apa adanya ke fungsi
murni + uji regresi.

**Rollback 4.20.1:** deploy ulang `f642cf5` (4.20.0).

## Rilis 4.20.0 (pratinjau 3D studio kuda-kuda setara mode luas) — urutan

Tidak ada perubahan Security Rules maupun data. Cukup `npm run check` lalu deploy aplikasi.

- Studio kuda-kuda: pratinjau 3D kini kartu sendiri yang langsung tampil di atas gambar 2D (seperti mode luas),
  bukan tab tersembunyi; nilai tab "3d" lama yang tersimpan di perangkat jatuh ke tampak muka 2D.
- Model rangka: batang C75 berprofil kanal C berbibir, 8 batang ikatan angin (4 lajur memanjang + X di bentang ujung,
  sesuai hitungan studio), ring balok sebagai konteks, label sudut, legenda lengkap (C75, reng, penutup, nok, lisplang,
  talang). Penutup atap menjadi "kulit" Padat/Tembus/Sembunyi (bawaan Tembus agar rangka terlihat); nok, lisplang,
  talang di lapisan baru "Aksesoris atap" — juga di mode luas.

**Rollback 4.20.0:** deploy ulang `76bdf67` (4.19.0).

## Rilis 4.19.0 (pratinjau struktur 3D interaktif) — urutan

Tidak ada perubahan Security Rules maupun data. Cukup `npm run check` lalu deploy aplikasi.

- Dependensi baru: `three` 0.188 (MIT). Dimuat malas dalam chunk `Viewer3D-*.js` (~610 kB, ~157 kB gzip) hanya saat
  kalkulator struktur dibuka; bundel awal tidak bertambah. Tanpa `eval`/`new Function` → aman dengan CSP yang ada.
- Model 3D murni di `src/utils/structure3d/model.js` (28 unit test; jumlah besi/begel/spiral/kuda-kuda/reng dibandingkan
  dengan fungsi kalkulator). Preferensi tab 3D/2D disimpan lokal (`sr_studio_preview_mode_v1`), tidak ikut sinkron.
- Uji browser `structure3d` (24 cek; Chrome/Edge dijalankan dengan `--use-angle=swiftshader --enable-unsafe-swiftshader`
  agar WebGL tersedia di runner CI tanpa GPU).
- Perbaikan tata letak HP: pilihan "Dinding Ganda/Bersama" di semua kalkulator tidak lagi melebarkan halaman.

**Rollback 4.19.0:** deploy ulang `69bbda5` (4.18.1).

## Rilis 4.18.1 (seluruh kalkulator jadi fungsi murni teruji) — urutan

Tidak ada perubahan Security Rules maupun perilaku. Cukup `npm run check` lalu deploy aplikasi.

Melanjutkan 4.18.0: perhitungan **atap** (`utils/calc/roof.js`), **studio kuda-kuda** (`roofTruss.js`, beserta data nok,
lisplang & talang) dan **MEP & sanitasi** (`mepSanitation.js`) dipindah apa adanya; validasi sirkuit MEP kini berupa
nilai `{ error }` (pesan & alert sama). Semua 11 kalkulator kini memakai fungsi murni teruji. Uji browser
`calculators` 15 cek (studio kuda-kuda dibandingkan langsung dengan fungsi murninya).

**Rollback 4.18.1:** deploy ulang `fcba7a0` (4.18.0).

## Rilis 4.18.0 (kalkulator jadi fungsi murni teruji) — urutan

Tidak ada perubahan Security Rules maupun perilaku. Cukup `npm run check` lalu deploy aplikasi.

Perhitungan 6 kalkulator (dinding, lantai, plafond, cor beton, kusen & bukaan, infrastruktur) dipindah **apa adanya** ke
`src/utils/calc/*.js` (komponen hanya memanggilnya) dengan 35 unit test berangka hasil hitung tangan; uji browser
`calculators` memeriksa angka tampil & item yang masuk antrean RAB untuk keenamnya. Validasi form cor beton kini berupa
nilai `{ error }` (pesan sama).

**Rollback 4.18.0:** deploy ulang `a77f391` (4.17.1).

## Rilis 4.17.1 (perbaikan pengadaan, kalkulator dinding & lantai teruji) — urutan

Tidak ada perubahan Security Rules. Cukup `npm run check` lalu deploy aplikasi.

- Perbaikan: di dialog pengadaan, isian pesanan bisa menimpa pemasok yang baru saja dipilih (bergantung kecepatan
  perangkat) — kini semua isian memakai pembaruan state fungsional.
- Kalkulator dinding & lantai: perhitungan dipindah apa adanya ke `src/utils/calc/wall.js` & `floor.js` dengan unit test
  (hasil tidak berubah; diverifikasi uji browser `calculators`).

**Rollback 4.17.1:** deploy ulang `da7f5ef` (4.17.0).

## Rilis 4.17.0 (pemantauan error & kuota) — urutan

Rilis ini **mengubah Security Rules**: cabang baru `errors/<id>` (anggota menambah atas nama sendiri — tidak bisa mengubah,
menghapus, atau membaca; pesan ≤500 & jejak ≤2000 karakter; hanya Master yang membaca & menghapus).

1. `npm run check` — `database.rules.json` sudah dibangun ulang.
2. **Publish aturan lebih dulu**, lalu deploy aplikasi. Tanpa aturan baru, laporan error ditolak diam-diam (aplikasi
   tetap berjalan normal).

Firebase tidak menyediakan angka pemakaian ke aplikasi; panel menampilkan koneksi serentak (dari presence) dan perkiraan
data berat, plus tautan ke halaman *Usage* Realtime Database di Firebase Console untuk angka pasti.

**Rollback 4.17.0:** deploy ulang `fdaf2e2` (4.16.1). Aturan 4.17.0 boleh tetap aktif.

## Rilis 4.16.1 (pustaka Excel aman, CI & uji browser di repo) — urutan

Tidak ada perubahan Security Rules. Cukup `npm run check` lalu deploy aplikasi.

- `xlsx` kini rilis resmi SheetJS **0.20.3** dari `https://cdn.sheetjs.com/` (npm hanya punya 0.18.5 yang rentan:
  Prototype Pollution & ReDoS). `npm ci` di Vercel/CI mengunduh tarball itu (terkunci integritasnya di package-lock).
- `npm audit --omit=dev`: **0 kerentanan** (`websocket-driver` 0.8.3, Vite 6.4.6). Sisa temuan hanya alat
  pengembangan (Vitest/esbuild server dev; perbaikannya butuh Vitest versi mayor).
- CI GitHub Actions (lint, unit test, build, 16 suite uji browser) aktif di setiap push.

**Rollback 4.16.1:** deploy ulang `5cd0bf7` (4.16.0).

## Rilis 4.16.0 (RAB ringan di HP) — urutan

Tidak ada perubahan Security Rules. Cukup `npm run check` lalu deploy aplikasi. Desktop/tablet (≥ 640 px) tetap memakai
tabel yang sama.

**Rollback 4.16.0:** deploy ulang `da54e63` (4.15.0).

## Rilis 4.15.0 (pencarian lintas proyek & item) — urutan

Tidak ada perubahan Security Rules. Cukup `npm run check` lalu deploy aplikasi. Isi proyek lain untuk pencarian item
dimuat dari cache snapshot yang sudah dipakai Library (dibaca ulang hanya bila proyek berubah), 3 proyek sekaligus.

**Rollback 4.15.0:** deploy ulang `7e4d9ce` (4.14.0).

## Rilis 4.14.0 (sedang diedit oleh… & notifikasi perubahan) — urutan

Tidak ada perubahan Security Rules (field `focus`/`focusAt` ikut di objek presence milik sendiri, yang sudah diizinkan;
perangkat versi lama mengabaikannya). Cukup `npm run check` lalu deploy aplikasi.

Notifikasi perubahan memakai umpan riwayat perubahan item (`itemHistory`, 20 entri terakhir proyek aktif) yang sudah
ditulis sejak 4.3 — tidak ada data baru.

**Rollback 4.14.0:** deploy ulang `5fc8688` (4.13.0).

## Rilis 4.13.0 (permintaan akses satu ketukan & pemberitahuan) — urutan

Rilis ini **mengubah Security Rules**: cabang baru `accessRequests/<uid>/<proyek>` (anggota membuat/membatalkan miliknya
tanpa status, proyek harus ada, peran hanya Editor/Tim Lapangan; Master membaca semua & memutuskan).

1. `npm run check` — `database.rules.json` sudah dibangun ulang.
2. **Publish aturan lebih dulu**, lalu deploy aplikasi. Tanpa aturan baru, tombol *Minta akses* ditolak server.

Catatan: service worker naik ke `sr-studio-v7` (menangani klik/tombol pemberitahuan sistem). Pemberitahuan sistem hanya
saat aplikasi terbuka (termasuk tab di latar belakang) — tanpa server push; persetujuan dari tombol pemberitahuan
diteruskan ke halaman yang sedang login.

**Rollback 4.13.0:** deploy ulang `405037e` (4.12.0). Aturan 4.13.0 boleh tetap aktif.

## Rilis 4.12.0 (tautan langsung & tombol Back) — urutan

Tidak ada perubahan Security Rules. Cukup `npm run check` lalu deploy aplikasi.

Tautan memakai **hash** (`/#/proyek/<id>/<tab>`), bukan path: aset dibangun dengan base relatif (`./`) agar bisa dihosting
di subfolder, dan hash bekerja di semua hosting (Vercel, Netlify, Cloudflare, cPanel), saat offline, dan dengan service
worker — tanpa aturan rewrite tambahan. Tautan dari perangkat versi lama tetap dibuka sebagai halaman utama.

**Rollback 4.12.0:** deploy ulang `4117192` (4.11.0).

## Rilis 4.11.0 (kop surat, penomoran, PDF langsung) — urutan

Rilis ini **mengubah Security Rules**: cabang baru `settings/company` (Master), `docCounters` (naik tepat 1; Editor/Master),
`issuedDocs` (register tambah-saja, `.indexOn: projectId`).

1. `npm run check` — `database.rules.json` sudah dibangun ulang.
2. **Publish aturan lebih dulu**, lalu deploy aplikasi. Tanpa aturan baru, menyimpan kop & menerbitkan nomor ditolak server
   (dokumen tetap tampil dengan kop bawaan).

Catatan:
- Kop bawaan = kop lama yang tertanam (SR STUDIO, Semarang, dst.), jadi dokumen tidak berubah sampai Master mengubah profil.
- PDF dibuat di perangkat dengan jsPDF 4.2 + jspdf-autotable 5 (MIT), dimuat terpisah saat tombol *Unduh PDF* ditekan
  (±130 kB gzip). Chunk PDF diperiksa tidak memakai `eval`/`new Function` (aman dengan CSP `script-src 'self'`).
- Menerbitkan nomor butuh koneksi (transaksi server) dan peran default Editor/Master.
- `npm audit`: `xlsx` (rencana no. 22) dan `websocket-driver` turunan `@firebase/database` (transport Node; peramban memakai
  WebSocket bawaan) — keduanya sudah ada sebelumnya, bukan dari rilis ini.

**Rollback 4.11.0:** deploy ulang `82aca51` (4.10.0). Aturan 4.11.0 boleh tetap aktif.

## Rilis 4.10.0 (pengadaan dari BOM) — urutan

Rilis ini **mengubah Security Rules**: cabang baru `procurement` (dibaca anggota; dikelola Editor proyek; Tim Lapangan
proyek hanya mencatat penerimaan miliknya; validasi jumlah > 0, harga ≥ 0, tanggal).

1. `npm run check` — `database.rules.json` sudah dibangun ulang.
2. **Publish aturan lebih dulu**, lalu deploy aplikasi. Tanpa aturan baru, pencatatan pengadaan ditolak server.

Perbaikan BOM yang ikut rilis ini dapat **mengubah angka BOM** proyek tertentu (ke arah yang benar):
- Harga dinamis kini peka satuan: harga semen per sak di RAB tidak lagi dipakai sebagai harga per kg untuk semen hasil
  analisa (sebelumnya biaya semen bisa membengkak puluhan kali lipat); satuan tak sebanding memakai harga bawaan.
- Satuan `m3`/`m³` dan `m2`/`m²` disatukan, jadi material yang sama tidak lagi muncul dua baris.

**Rollback 4.10.0:** deploy ulang `21452d4` (4.9.0). Aturan 4.10.0 boleh tetap aktif; catatan pengadaan tetap tersimpan.

## Rilis 4.9.0 (laporan lapangan & peran Tim Lapangan) — urutan

Rilis ini **mengubah Security Rules**: cabang baru `fieldReports` & `fieldPhotos`, dan nilai `lapangan` (Tim Lapangan)
diizinkan pada `projectAccess/<proyek>/<uid>`.

1. `npm run check` — `database.rules.json` sudah dibangun ulang.
2. **Publish aturan lebih dulu** (hanya menambah cabang & nilai baru; klien lama tidak terpengaruh), lalu deploy aplikasi.
   Tanpa aturan baru, menyimpan laporan ditolak server ("Ditolak server") — data lain aman.
3. Setelah deploy, minta anggota memuat ulang aplikasi (banner "Versi baru tersedia"). Perangkat versi ≤4.8 tidak mengenal
   Tim Lapangan dan menganggapnya peran default: Editor yang dijadikan Tim Lapangan di sebuah proyek akan mendapati
   perubahan RAB-nya ditolak server sampai ia memperbarui aplikasi (data tetap aman).

Foto disimpan sebagai data URL JPEG di Realtime Database (≤ ~0,7 MB per foto, maks. 8 per laporan; biasanya 80–200 KB
setelah dikompresi). Daftar laporan hanya memuat teks; foto diunduh saat laporan dibuka — hemat kuota unduh paket gratis.
Backup di luar database (`npm run backup:cloud`) kini ikut menyimpan isi laporan (tanpa berkas foto).

**Rollback 4.9.0:** deploy ulang `8cb96fd` (4.8.0). Aturan 4.9.0 boleh tetap aktif; laporan yang sudah dibuat tetap tersimpan.

## Rilis 4.8.0 (Kurva S lanjutan) — urutan

Tidak ada perubahan Security Rules. Cukup `npm run check` lalu deploy aplikasi. Data Kurva S lanjutan disimpan di kanal isian
kalkulator (`docs/<id>/calc`, kunci `sr_calc_sched_*`) yang dipertahankan semua versi — codec jadwal versi ≤4.7 membuang
field yang tidak dikenalnya, jadi field baru sengaja tidak ditaruh di `docs/<id>/schedule`.

**Rollback 4.8.0:** deploy ulang `76f4ad4` (4.7.0). Laporan yang sudah diisi tetap tersimpan (tidak dipakai versi lama).

## Rilis 4.7.0 (komponen biaya & pemberitahuan rilis) — urutan

Tidak ada perubahan Security Rules. Cukup `npm run check` lalu deploy aplikasi.

- Build kini menulis `version.json`; aplikasi ≥4.7 membandingkannya dengan versinya sendiri (saat dibuka, tiap 10 menit,
  dan saat tab kembali terlihat), menampilkan "Versi baru tersedia — Muat ulang", dan memuat ulang otomatis saat tab
  disembunyikan tanpa perubahan tertunda. `version.json` & `sw.js` dikirim tanpa cache (`vercel.json`,
  `public/_headers`); `CACHE_VERSION` service worker dinaikkan ke `sr-studio-v6`.
- Komponen biaya disimpan di `costs` dokumen. Tab versi ≤4.3 yang masih terbuka bisa membuangnya (total kembali ke
  biaya langsung + PPN 11%) — perangkat ≥4.4 mempertahankannya; mulai 4.7 tab lama terdorong memuat ulang sendiri.

**Rollback 4.7.0:** deploy ulang `43ba31d` (4.6.0). Proyek dengan komponen biaya tetap aman (perangkat 4.4–4.6 mempertahankan
`costs`), tetapi totalnya akan dihitung tanpa komponen itu sampai 4.7 dipasang lagi.

## Rilis 4.6.0 (impor RAB dari Excel) — urutan

Tidak ada perubahan Security Rules. Cukup `npm run check` lalu deploy aplikasi. Impor memakai pustaka `xlsx` yang sudah
ada (peringatan keamanan → rencana nomor 22); impor sebaiknya dari berkas yang dipercaya.

**Rollback 4.6.0:** deploy ulang `e37eacf` (4.5.0).

## Rilis 4.5.0 (daftar harga per daerah & tahun) — urutan

Rilis ini **menambah Security Rules** untuk `priceLists` dan `priceListData` (dibaca semua anggota, ditulis Master).

1. `npm run check` — `database.rules.json` sudah dibangun ulang.
2. Publish aturan lebih dulu (aturan baru hanya menambah izin baca), lalu deploy aplikasi.

Urutan terbalik aman: tanpa aturan baru, anggota non-Master hanya melihat daftar bawaan (Master tetap bisa semuanya).
Pilihan daftar harga proyek disimpan di `project.priceList` dokumen; tab versi ≤4.3 yang masih terbuka bisa
mengosongkannya (label kembali ke daftar bawaan) — harga item RAB sendiri tidak berubah.

Impor Excel memakai pustaka `xlsx` yang sudah ada (masih membawa peringatan keamanan — rencana nomor 22); hanya Master
yang dapat mengimpor, dan sebaiknya hanya dari berkas yang dipercaya.

**Rollback 4.5.0:** deploy ulang `aa94372` (4.4.0). Aturan 4.5.0 boleh tetap aktif.

## Rilis 4.4.0 (modul AHSP) — urutan

Tidak ada perubahan Security Rules. Cukup `npm run check` lalu deploy aplikasi.

**Kompatibilitas dengan tab versi lama yang masih terbuka:** perangkat ≤4.3 membuang field item yang tidak dikenalnya
saat menyinkronkan. Karena itu analisa disimpan di field `source` item dengan awalan `AHSP:` (string JSON kanonik) —
field yang dipertahankan apa adanya oleh semua versi dan tidak ditampilkan di mana pun. Perangkat lama melihat item AHSP
sebagai item kustom biasa; bila mereka mengubah harganya langsung, versi baru menandai harga itu (kuning) dan editor
analisa menawarkan penyelarasan. Mulai 4.4.0 field dokumen yang tidak dikenal juga dipertahankan & ditulis kembali
(`extra`), sehingga skema versi mendatang aman dari perangkat 4.4.

**Rollback 4.4.0:** deploy ulang `ff4a898` (4.3.0). Item beranalisa tetap tampil sebagai item kustom dengan harga terakhir.

## Rilis 4.3.0 (undo/redo & riwayat per item) — urutan

Rilis ini **menambah Security Rules** untuk cabang `itemHistory` (riwayat perubahan per item).

1. `npm run check` (termasuk uji aturan) — `database.rules.json` sudah dibangun ulang dari `rulesSpec.js`.
2. **Publish aturan lebih dulu** (Firebase Console → Realtime Database → Rules, atau `firebase deploy --only database`
   dari folder berisi `firebase.json` `{"database":{"rules":"database.rules.json"}}`). Aturan baru hanya
   *menambah* cabang; aplikasi 4.2.0 tidak terpengaruh.
3. Deploy aplikasi (`vercel --prod`, Git, atau drag & drop `dist/` / zip).

Urutan terbalik juga aman: selama aturan lama masih aktif, perubahan dokumen tetap tersimpan normal — hanya catatan
riwayat milik Editor yang ditolak server (diabaikan diam-diam), dan panel riwayat menampilkan pesan bahwa aturan
belum diperbarui. Undo/redo tidak bergantung pada aturan.

Periksa setelah publish (Rules Playground): anggota bisa *read* `/sr_studio_v3/<ws>/itemHistory/<proyek>`;
Editor bisa *write* entri baru dengan `by/uid` = UID-nya sendiri, tetapi tidak bisa mengubah entri orang lain.

**Rollback 4.3.0:** deploy ulang aplikasi 4.2.0 (`e40bf74`). Aturan 4.3.0 boleh tetap aktif (hanya menambah cabang),
atau publish kembali `git show e40bf74:database.rules.json`. Data `itemHistory` bisa dihapus dari Console.

## Backup di luar database (opsional, disarankan)

Backup otomatis di aplikasi tersimpan di database yang sama. Untuk salinan terpisah:

- **Manual / lokal (baca-saja):** `SR_EMAIL=... SR_PASSWORD=... npm run backup:cloud` → `backups/sr-studio-backup-<waktu>.json`
  (format file backup Library, dipulihkan lewat *Import JSON*; isi laporan lapangan ikut di `fieldReports` tiap proyek
  tanpa berkas foto, dan catatan pengadaan di `procurement`). Tambahkan `BACKUP_PASSPHRASE=...` untuk
  mengenkripsi (AES-256-GCM, berkas `.enc.json`); buka dengan
  `BACKUP_PASSPHRASE=... npm run backup:cloud -- --decrypt <berkas.enc.json>`.
  PowerShell: `$env:SR_EMAIL='...'; $env:SR_PASSWORD='...'; npm run backup:cloud`.
- **Terjadwal harian (GitHub Actions):** `.github/workflows/cloud-backup.yml` berjalan pukul 02.00 WIB dan
  menyimpan berkas terenkripsi sebagai artefak (30 hari). Aktifkan dengan Secrets repo `SR_BACKUP_EMAIL`,
  `SR_BACKUP_PASSWORD`, `FIREBASE_API_KEY`, `BACKUP_PASSPHRASE`. Sebaiknya buat **akun khusus backup** berperan
  Peninjau (cukup untuk membaca proyek). Tanpa secrets, job hanya melewatkan diri. Simpan passphrase di tempat aman —
  tanpa itu artefak tidak bisa dibuka.

## Opsi A — Vercel (direkomendasikan)

**Lewat CLI** (proyek sudah tertaut ke `sr-studio`):

```bash
vercel --prod
```

**Lewat Git (otomatis + preview per branch) — "Menghubungkan Git":**

1. Sekali saja, di akun Vercel: *Account Settings → Authentication → Login Connections → Connect GitHub* (izinkan akses
   ke repositori `LonelyShoes/SR_Studio`). Tanpa koneksi ini CLI menolak dengan pesan "add a Login Connection".
2. Dari folder proyek: `vercel git connect https://github.com/LonelyShoes/SR_Studio.git --yes`
   (atau dashboard: proyek `sr-studio` → *Settings → Git → Connect Git Repository*).
3. Selesai: `git push` ke `main` = deploy produksi; push branch lain = **URL preview** sendiri. Variabel
   `VITE_FIREBASE_API_KEY` sudah tersedia untuk Production **dan Preview**.

Catatan urutan: bila rilis mengubah Security Rules, **publish aturan dulu** baru push ke `main` (push langsung men-deploy).
CI (`.github/workflows/ci.yml`) menguji setiap push; periksa tab *Actions* sebelum/sesudah merge.

**Drag & drop:** `npm run build && npm run package` (dengan `.env.local` berisi `VITE_FIREBASE_API_KEY`), lalu unggah
folder `dist/` atau `sr-studio-vercel-dist.zip` di dashboard Vercel.

Detail & changelog: [`VERCEL_DEPLOY.md`](./VERCEL_DEPLOY.md).

## Opsi B — Netlify

- **Git:** import repositori → Netlify membaca `netlify.toml` → isi `VITE_FIREBASE_API_KEY` di *Site settings →
  Environment variables* → Deploy.
- **Drag & drop:** tarik folder `dist/` ke Netlify Drop (`_headers` dan `_redirects` sudah ada di dalamnya).

## Opsi C — Cloudflare Pages

Build command `npm run build`, output directory `dist`, environment variable `VITE_FIREBASE_API_KEY`. Berkas
`_headers` dan `_redirects` di `dist/` otomatis dipakai.

## Opsi D — Hosting biasa (cPanel / Apache / Nginx)

1. `npm run build` (dengan `.env.local`), lalu unggah **isi** folder `dist/` ke `public_html`.
2. Nginx: aktifkan `try_files $uri $uri/ /index.html;`.
3. Situs **wajib HTTPS** — service worker (mode offline) dan Firebase Authentication membutuhkannya.
4. Jangan beri cache panjang pada `sw.js` dan `index.html`; folder `assets/` aman di-cache selamanya.
5. Bila hosting menambahkan CSP sendiri, izinkan `connect-src` ke `https://identitytoolkit.googleapis.com`,
   `https://securetoken.googleapis.com`, dan domain Firebase Realtime Database (lihat `public/_headers`).

## Setelah deploy

1. Buka situs → masuk dengan akun → indikator di bar atas menunjukkan **Realtime**.
2. Buka situs di perangkat kedua dengan akun lain → ubah satu volume → perubahan muncul di perangkat pertama tanpa refresh.
3. Pada akun Klien: buka BoQ → masukkan Kode OTP dari Master → suntingan tersinkron; tanpa OTP, tulisan ditolak server.

## Environment variable

| Variabel | Kegunaan |
| --- | --- |
| `VITE_FIREBASE_API_KEY` | **Wajib.** Web API key Firebase untuk login akun |
| `VITE_FIREBASE_PROJECT_ID` / `VITE_FIREBASE_AUTH_DOMAIN` | Proyek Firebase lain (bawaan `sr-tool-94937`) |
| `VITE_FIREBASE_DATABASE_URL` | Memakai database Firebase lain |
| `VITE_WORKSPACE_ID` | Memisahkan ruang data (mis. staging) |
| `VITE_MASTER_EMAIL` | Email pemilik (kontak + Master pertama). Harus sama dengan email di `database.rules.json` |

Di Vercel: *Project → Settings → Environment Variables*, lalu **Redeploy** (variabel `VITE_*` dibaca saat build).
