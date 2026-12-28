# Panduan Deploy ke Vercel — SR Studio BoQ Tools

Proyek Vercel: **sr-studio** · Produksi: https://sr-studio-alpha.vercel.app

## Cara deploy

> **Sejak 4.0.0** build membutuhkan `VITE_FIREBASE_API_KEY` (Vercel → *Settings → Environment Variables*,
> Production + Preview) dan aktivasi login di Firebase Console. Ikuti urutan
> [Aktivasi login akun di DEPLOY.md](./DEPLOY.md#aktivasi-login-akun-400--lakukan-berurutan) — aturan database baru
> dipublikasikan **setelah** aplikasi 4.0.0 live dan akun Master aktif.

### Opsi 1 — CLI (paling cepat, proyek sudah tertaut)

```bash
npm run check     # lint + test + build
vercel --prod
```

### Opsi 2 — Git (otomatis setiap push)

1. `git push origin main`
2. Bila repositori sudah dihubungkan di dashboard Vercel, deploy berjalan otomatis.
   Belum terhubung? *Add New → Project → Import* repositori `SR_Studio`; pengaturan build dibaca dari
   [`vercel.json`](./vercel.json) (framework Vite, `npm run build`, output `dist`).

### Opsi 3 — Drag & drop (tanpa Git / Node.js di server)

```bash
npm run build && npm run package
```

Unggah folder **`dist/`** atau **`sr-studio-vercel-dist.zip`** di dashboard Vercel. `dist/vercel.json` sudah memuat
header keamanan & fallback SPA yang sama.

## Yang diatur `vercel.json`

- Build: `npm ci` → `npm run build` → `dist/`
- Header keamanan: Content-Security-Policy (hanya origin sendiri, Google Fonts, Firebase Realtime Database, dan
  endpoint Firebase Authentication `identitytoolkit`/`securetoken.googleapis.com`),
  `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`
- Cache: `assets/*` immutable 1 tahun (nama berkas ber-hash); `sw.js` tidak pernah di-cache
- Fallback SPA untuk path non-berkas (aset yang hilang tetap 404, tidak dialihkan ke `index.html`)

---

## Changelog

### 4.38.0 — 2026-12-28 · Ekspor Excel lebih rapi

- Semua lembar ekspor RAB kini bergaris tabel, berjudul di tengah, dengan kepala tabel, divisi, dan baris jumlah abu-abu tebal.
- Siap cetak A4: lebar pas satu halaman, kepala tabel RAB berulang di tiap halaman, dan nomor halaman di kaki.
- Volume ditampilkan dua desimal, jadi cocok dengan jumlah harganya. Kelompok bahan memakai nama biasa ("Semen & Agregat").
- Bobot mingguan Kurva S menjadi rumus, jadi ikut berubah bila volume atau harga diubah di Excel.
- Perbaikan: subtotal upah pada BOM tanpa tenaga kerja tidak lagi merujuk dirinya sendiri.
- Baris "Konsultan Perencana" dan kolom tanda tangan di Rekapitulasi dihapus.
- Perbandingan revisi dan Analisa Harga Satuan memakai gaya yang sama. Hasil ekspor tetap bisa diimpor balik.

**Urutan rilis 4.38.0:** cukup deploy aplikasi. **Rollback:** deploy ulang `4be9a97` (4.37.0).

### 4.37.0 — 2026-12-24 · Pemeriksaan teknis MEP dan perbandingan revisi RAB

- Denah listrik memberi peringatan bila titik per MCB terlalu banyak, MCB terlalu besar untuk kabelnya, atau susut tegangan lebih dari 4% (PUIL 2011).
- Denah air memberi peringatan bila tujuan buangan terlalu dangkal untuk kemiringan pipanya, atau pipa lebih dalam daripada tujuannya (SNI 8153:2015).
- Tiap jalur menampilkan jarak titik terjauhnya. Semua pemeriksaan hanya peringatan; volume tidak berubah.
- RAB: tombol **Bandingkan revisi**. Item baru, dihapus, dan yang volume, harga, satuan, nama, atau divisinya berubah, beserta selisihnya.
- Selisih total dirinci menurut penyebabnya. Dua revisi mana pun bisa dibandingkan dan diunduh ke Excel.
- Selisih di daftar revisi kini dibaca dari versi lama ke versi aktif ("Kini naik" atau "Kini turun").

**Urutan rilis 4.37.0:** cukup deploy aplikasi. **Rollback:** deploy ulang `7f25098` (4.36.0).

### 4.36.0 — 2026-12-24 · Tangga dari denah dan cetak denah ke PDF

- Cor Beton: tangga digambar di denah, lurus atau U dengan bordes. Tinggi naik mengikuti tinggi dinding ditambah pelat 12 cm.
- Kotak tangga otomatis mengurangi pelat, dak, dan lantai di atasnya, serta plafon lantai tempat tangga berdiri.
- Pijakan yang kurang dari 25 cm diberitahukan beserta panjang yang diperlukan.
- Tangga tampil di 2D dan 3D, dan ikut penanda "Denah berubah" di RAB.
- **Cetak denah** di bilah lantai: PDF berskala A4 atau A3, satu lembar per lantai untuk dinding dan ruang, listrik, dan air.
- Perbaikan: tombol pilihan cara mengisi ukuran di HP kini setinggi 44 px.

**Urutan rilis 4.36.0:** cukup deploy aplikasi. **Rollback:** deploy ulang `674ec15` (4.35.0).

### 4.35.0 — 2026-12-24 · Atap dan dak dari denah

- Kalkulator Atap mengambil ukuran bangunan dari sisi luar dinding lantai teratas, lalu menambah tritisan. Lantai yang diatapi dan arah nok bisa dipilih.
- Bangunan berbentuk L: luas atap mengikuti bentuknya. Nok dihitung dari persegi terluar, jadi nok cabang diisi manual.
- Bila lantai bawah lebih luas daripada lantai yang diatapi, selisihnya diberitahukan karena belum dihitung.
- Cor Beton: pilihan **Dak atap** mengukur dak dari ruang lantai teratas.
- Item atap dan dak ikut penanda "Denah berubah" di RAB.
- Perbaikan: mengosongkan ukuran di Kalkulator Atap tidak lagi membuat halaman macet.

**Urutan rilis 4.35.0:** cukup deploy aplikasi. **Rollback:** deploy ulang `7a6944e` (4.34.0).

### 4.34.0 — 2026-12-24 · Penanda denah berubah dan kusen dari denah

- RAB menandai item yang masih memakai ukuran dari denah lama. **Bandingkan volume** menampilkan volume lama dan baru; hanya item yang dicentang yang berubah, dan bisa dibatalkan.
- Volume baru dihitung oleh kalkulator asalnya dengan isian saat item dikirim. Bila hitungan lamanya tidak cocok dengan angka yang dulu dikirim, item diminta dikirim ulang, bukan ditebak.
- Harga satuan tetap. Pengecualian: titik lampu dan stop kontak yang panjang kabelnya diukur dari denah, dan perubahannya ditampilkan.
- Kusen, pintu, dan jendela terisi dari denah di semua lantai, dikelompokkan per ukuran. Jumlah daun dan luas kaca tetap diisi sendiri.
- Kolom, sloof, balok, pelat, tulangan, dan footplat dari denah yang dikirim sebelum 4.34 tidak bisa dihitung ulang otomatis dan perlu dikirim ulang sekali.

**Urutan rilis 4.34.0:** cukup deploy aplikasi. **Rollback:** deploy ulang `32f54c1` (4.33.0).

### 4.33.0 — 2026-12-24 · Denah bertingkat, balok, dan pelat

- Satu proyek kini memuat denah sampai 10 lantai. **Tambah lantai** menyalin dinding, bukaan, dan kolom lantai teratas; lantai itu lalu diubah sendiri atau diisi dari DXF, dan otomatis ditumpuk ke lantai di bawahnya.
- Dinding, Lantai, Plafon, Cor Beton, Tulangan, MEP, dan Sanitasi menjumlah lantai yang dicentang, dengan jumlah tiap lantai. Pondasi, footplat, dan sloof tetap dari Lantai 1.
- Balok dan pelat lantai atas diukur dari denah. Kolom dipisah menurut ukuran dan tinggi lantainya.
- Titik **Naik dari lantai bawah** menghitung kabel dan pipa tegak antar lantai.
- 3D menampilkan lantai lain secara samar; 2D menampilkan dinding lantai di bawahnya.
- Memulihkan isian dari jejak MEP lama tidak lagi menghapus denah.

**Urutan rilis 4.33.0:** cukup deploy aplikasi. **Rollback:** deploy ulang `8ada7fa` (4.32.0).

### 4.32.0 — 2026-12-24 · Kolom, footplat, dan tulangan dari denah
- Impor DXF juga membaca kolom dari layer kolom (mis. `S-COLS`, `KOLOM`). Garis tepi, arsiran, dan salinan yang bertumpuk dihitung satu kolom.
- Kolom bisa ditaruh, digeser, diubah ukurannya, dan dihapus di denah. **Kolom di sudut dan pertemuan** menaruhnya otomatis di sudut dan pertemuan dinding.
- Pondasi (footplat), Cor Beton (kolom), dan Tulangan Besi (kolom, sloof) punya pilihan **Denah atau CAD**. Ketik jumlah dan ukuran tetap ada.
- **Hitung / lewati** untuk footplat terpisah dari kolom, sehingga kolom praktis tetap dicor tanpa footplat.
- Tulangan sloof dihitung per jalur: kait, sengkang, dan pola potong mengikuti panjang as tiap jalur.
- Tampilan 3D menggambar kolom dan pelat footplat. Tombol tampilan tidak lagi menutupi denah di HP.

**Urutan rilis 4.32.0:** cukup deploy aplikasi. **Rollback:** deploy ulang `4200446` (4.31.0).

### 4.31.0 — 2026-12-24 · Pondasi batu kali dan sloof dari denah
- Kalkulator Pondasi (batu kali) dan Cor Beton (sloof) punya pilihan **Denah atau CAD**, memakai denah yang sama dengan kalkulator lain. Ketik panjang tetap ada.
- Panjang jalur mengikuti as dinding dan menerus di bawah pintu. Jalur sekat dipotong selebar pondasi/sloof yang ditumpunya.
- **Hitung / lewati** memilih jalur dengan satu ketukan, terpisah untuk pondasi dan sloof. **Balik pilihan** memudahkan dua ukuran dalam satu denah.
- **Jalur tanpa dinding** untuk tepi teras. Bila menutup area, areanya ikut terbaca di Lantai dan Plafon.
- Tampilan 3D menggambar penampang pondasi atau sloof di bawah dinding.

**Urutan rilis 4.31.0:** cukup deploy aplikasi. **Rollback:** deploy ulang `b952594` (4.30.0).

### 4.30.0 — 2026-12-24 · Lantai dan plafon dari denah
- Kalkulator Lantai dan Plafon punya pilihan **Denah atau CAD**, memakai denah yang sama dengan Dinding dan MEP. Ketik luas dan ketik ukuran tetap ada.
- Ruang dicari otomatis dari dinding yang tertutup, termasuk bentuk L. Luas dan keliling diukur di muka dalam dinding.
- **Nama ruang** diambil dari teks di gambar DXF. KM/WC ditandai area basah: tanpa plint, dan luasnya bisa dipakai untuk waterproofing.
- **Garis batas** menutup teras atau memisahkan ruang tanpa sekat, tanpa menambah dinding, plint, atau lis.
- Tiap ruang bisa dikecualikan terpisah untuk lantai dan plafon. Plint = keliling dikurangi pintu; lis = keliling penuh.
- Asumsi hitung: lantai tepat di bawah pintu tidak ikut, dan tebal plester belum dikurangkan.

**Urutan rilis 4.30.0:** cukup deploy aplikasi. **Rollback:** deploy ulang `3315e1a` (4.29.0).

### 4.29.0 — 2026-12-24 · Luas dinding dari denah
- Kalkulator Dinding punya pilihan **Denah atau CAD**: luas bersih = panjang dinding × tinggi, dikurangi pintu dan jendela di denah. Ketik luas dan Panjang × tinggi tetap ada.
- **Impor DXF:** dinding bergaris ganda disatukan melewati kolom, pintu dikenali dari busur ayunannya, jendela dari kotak di badan dinding. Roster yang digambar sebagai blok kecil terpisah masih dihitung sebagai dinding. Denah dipilih lewat gambar kecil; layer bisa dicocokkan sendiri.
- **Gambar dan geser di 2D/3D:** ruang, dinding, pintu, jendela, bukaan tanpa daun. Bukaan ikut saat dindingnya digeser. Dinding bisa dikecualikan dari hitungan.
- Tinggi bukaan tidak ada di denah, jadi diisi sekali per tipe (bawaan pintu 2,1 m; jendela 1,2 m dengan ambang 0,9 m).
- Denahnya sama dengan denah Elektrikal dan Plumbing. Impor dinding mempertahankan titik MEP; impor MEP tidak menimpa dinding yang sudah diolah.
- Asumsi hitung: sudut dari as ke as, sekat sampai muka dinding yang ditumpunya, kolom di garis dinding ikut terhitung sebagai dinding.

**Urutan rilis 4.29.0:** cukup deploy aplikasi. **Rollback:** deploy ulang `4fe15cb` (4.28.0).

### 4.28.0 — 2026-12-24 · Kabel dan pipa diukur dari denah
- Kalkulator Elektrikal dan Plumbing memakai satu denah bersama. Panjang = jalur mendatar + bagian tegak ke tinggi pasang tiap titik.
- **Impor DXF:** blok (lampu, saklar, stop kontak, panel, kran, floor drain, kloset, meter) dan layer jalur dikenali otomatis dan bisa dicocokkan sendiri. Tinggi pasang dibaca dari teks di dekat simbol. Beberapa denah dalam satu berkas dipilih lewat gambar kecil; denah listrik dan plumbing ditumpuk memakai dinding yang sama. Berkas dibaca di perangkat, tidak diunggah. DWG perlu disimpan dulu sebagai DXF.
- **Gambar sendiri di 2D:** ruang, titik, dan jalur. Rute otomatis dihitung ulang setiap titik digeser, atau garisnya diseret sendiri.
- **Atur di 3D:** taruh dan seret titik, ubah tinggi lewat pegangan ↕.
- Analisa AHSP titik lampu dan stop kontak memakai panjang kabel terukur per titik, bukan rata-rata tabel (8,8 m dan 14,3 m).
- Isian jarak tetap tersedia; proyek yang sudah berisi angka tetap memakai angkanya. Di mode denah pipa riser hanya ikut bila dinyalakan.

**Urutan rilis 4.28.0:** cukup deploy aplikasi. **Rollback:** deploy ulang `5aa5889` (4.27.2).

### 4.27.2 — 2026-12-23 · Header rapi di tablet dan HP
- Logo, nama proyek, dan tombol header tidak lagi bertumpuk pada lebar 320–1366 px, termasuk saat total miliaran dan ada antrean kalkulator.
- Tablet: total tampil ringkas (mis. "Rp 29,05 M"); label TA, status proyek, dan status sinkronisasi muncul di layar lebih lebar.
- HP: total di header disembunyikan di halaman RAB (sudah ada di bilah bawah) dan saat ada antrean. Di bawah 360 px, Cetak SPH pindah ke menu ⋮.

**Urutan rilis 4.27.2:** cukup deploy aplikasi. **Rollback:** deploy ulang `e3c7c60` (4.27.1).

### 4.27.1 — 2026-12-23 · Bilah bawah halaman RAB dirapikan
- Bilah berisi batalkan/ulangi/riwayat dan ringkasan biaya saja. Tombol Simpan, Cetak SPH, dan Rekap Material yang ganda dihapus; ketiganya tetap ada di header dan baris alat. Di HP tombol Simpan tetap di bilah.
- Menekan **Total RAB** membuka rincian (biaya langsung, penyesuaian, PPN) dan tautan ke komponen biaya.
- Perbaikan: total terpotong di tablet, footer halaman dan notifikasi tertutup bilah, ruang kosong berlebih di bawah divisi terakhir.

**Urutan rilis 4.27.1:** cukup deploy aplikasi. **Rollback:** deploy ulang `0f46b4d` (4.27.0).

### 4.27.0 — 2026-12-23 · Kalkulator mengirim item pekerjaan
- Kalkulator mengirim **item pekerjaan** ber-analisa AHSP (upah, bahan, alat) sebagai bawaan; pilihan **Bahan** tetap ada. Hasil tanpa tabel AHSP tetap dikirim sebagai bahan dan ditandai. Bila RAB sudah berisi kiriman jenis lain dari kalkulator yang sama, muncul peringatan hitungan ganda.
- BOM & HOK (layar, cetak, Excel): kolom **Keterangan Pos** menyebut semua pos pekerjaan beserta volumenya, bukan hanya pos pertama. Tabel HOK kini juga memilikinya.
- Harga di kalkulator mengikuti daftar harga proyek selama tidak diketik sendiri; ada tombol untuk kembali ke daftar.
- Kalkulator Dinding: luas bisa dihitung dari panjang × tinggi per ruas, dikurangi bukaan dari kalkulator Kusen dan bukaan lain.
- Perbaikan: harga mortar satuan kg di kalkulator Lantai tidak lagi dibagi 40; perkiraan biaya kusen per batang memakai jumlah batang.
- Uji: suite baru `calcWork`.

**Urutan rilis 4.27.0:** cukup deploy aplikasi. **Rollback:** deploy ulang `af72867` (4.26.0).

### 4.26.0 — 2026-12-23 · Tampilan seragam & Dashboard untuk proyek baru
- Perbaikan tautan: membuka `#/proyek/<id>/dashboard` langsung kini membuka Dashboard; sebelumnya selalu berakhir di RAB.
- Dashboard: proyek tanpa volume menampilkan tiga langkah awal, bukan tabel nol. Lokasi kosong tertulis "belum diisi" (dulu tertulis "Semarang, Jawa Tengah"). Donat dengan satu divisi kini tergambar, dan porsinya bisa dilihat lewat ketukan atau keyboard.
- Kurva S: "Reset Standar" menjadi "Susun ulang jadwal" dan bertanya dulu, karena juga menghapus realisasi mingguan.
- Kepala 11 kalkulator memakai satu komponen; label Inggris yang terpotong di HP dihapus. Laporan dan Pengadaan selebar halaman lain. Tombol alat Library berlabel di HP.
- HP: ikon dan teks pada tombol lebar kembali berdampingan (sebelumnya terpisah jauh).
- Persentase memakai koma, tanggal Dashboard dan Library memakai nama bulan, tanda bintang mentah dihapus.

**Urutan rilis 4.26.0:** cukup deploy aplikasi. **Rollback:** deploy ulang `79c0bd0` (4.25.1).

### 4.25.1 — 2026-12-23 · Panel cluster dilipat
- 9 kalkulator: panel "Cluster & multi-unit" terlipat sehingga isian pertama langsung terlihat di HP. Ringkasannya tetap menyebut jumlah unit, jenis dinding, dan pengali volume; pilihan buka/tutup diingat per perangkat.

**Urutan rilis 4.25.1:** cukup deploy aplikasi. **Rollback:** deploy ulang `10fdcb7` (4.25.0).

### 4.25.0 — 2026-12-23 · Bilah hasil kalkulator, menu satu baris, dialog konfirmasi
- 11 kalkulator: bilah bawah menampilkan bahan utama, jumlah bahan lain, perkiraan biaya, dan tombol **Kirim ke BoQ**. Bilah hilang saat tombol kirim utama terlihat.
- Menu desktop satu baris: 6 halaman utama + satu menu **Kalkulator** (3 kelompok). Mode "Semua Tab" dihapus; BOM dan Excel pindah dari header ke menu ⋮ (di halaman RAB tetap ada).
- Konfirmasi memakai dialog aplikasi, bukan dialog browser. Untuk tindakan menghapus, fokus awal di **Batal**. Peringatan isian kalkulator tampil sebagai notifikasi.
- Perbaikan: tombol Esc di pengelola daftar harga tidak lagi membuang perubahan yang belum disimpan tanpa bertanya.
- Uji: suite baru `shell`; aturan ESLint `no-alert`.

**Urutan rilis 4.25.0:** cukup deploy aplikasi. **Rollback:** deploy ulang `2a24b9e` (4.24.1).

### 4.24.1 — 2026-12-23 · Penuntasan target sentuh & keterbacaan
- Kalkulator di HP: seluruh baris kotak centang bisa diketuk (44 px) dan penggeser "Potong penampang" mudah digeser.
- Label ukuran pratinjau 3D menjadi 12 px; sisa teks pucat di kalkulator dan jendela dialog digelapkan.
- Uji: `mobile-boq` kini memeriksa ukuran sentuh & teks di RAB dan 4 kalkulator.

**Urutan rilis 4.24.1:** cukup deploy aplikasi. **Rollback:** deploy ulang `ffbe774` (4.24.0).

### 4.24.0 — 2026-12-23 · Kurva S baru & tampilan lebih mudah dipakai
- **Kurva S** digambar ulang (layar & dokumen cetak): mulai dari 0%, garis halus tanpa anak tangga, bobot per minggu di
  bawahnya, garis "Hari ini", dan penanda termin yang mengikuti pengaturan termin proyek (dulu tetap 50% & 80%).
  Angka jadwal, bobot, dan ekspor Excel tidak berubah. Tanpa laporan, status menjadi "Belum ada progres".
- **RAB langsung ke tabel**: data proyek, HPP, dan kalkulator bantu menjadi panel lipat dengan ringkasan (pilihan
  buka/tutup diingat per perangkat). Label "Terverifikasi" dihapus karena sebagian harga masih estimasi.
- **Lebih terbaca**: teks antarmuka minimal 12 px dan abu-abu lebih gelap. Lembar dokumen cetak & gambar teknik tetap.
- **HP**: tombol dan isian minimal 44 px di layar sentuh; nama proyek punya baris sendiri di bilah atas.

**Urutan rilis 4.24.0:** cukup deploy aplikasi.

### 4.23.0 — 2026-12-23 · Pustaka AHSP mengikuti tabel resmi
- Koefisien 38 analisa kini sama dengan tabel resmi (SE DJBK 47/SE/Dk/2026 Lamp. VI dan Permen PUPR 8/2023); beton seri K
  (SNI 7394:2008) ditandai **tabel lama** dengan tautan ke padanan f'c terdekat. Pustaka bertambah menjadi 44 analisa.
- Pemilih AHSP: lencana asal (SE 47/2026, Permen 8/2023, SNI 2008 · lama, Estimasi), kode tabel, dan pencarian lewat kode.
- Editor analisa: status **Sesuai tabel resmi / Koefisien disunting / Koefisien pustaka lama** + tombol kembali ke
  koefisien resmi (harga dasar tetap).
- Pemeriksa RAB: analisa dari pustaka lama yang belum disunting → **Perbarui ke koefisien resmi** (dampak ke total
  ditampilkan, bisa massal & dibatalkan). Lembar Excel analisa menyebut tabel rujukan & statusnya.

### 4.22.0 — 2026-12-23 · Jejak kalkulator di item RAB
- Item dari kalkulator bertanda **🧮 Cor Beton** (dst.). Klik → **Asal angka**: kalkulator, waktu, pengirim, kontribusi
  volume tiap kiriman, isian yang tersimpan, dan peringatan bila volume diubah manual setelah dikirim.
- **Pulihkan isian ini**: isian kalkulator kembali seperti saat dikirim (mis. daftar elemen beton) untuk dihitung ulang.
- Kirim ulang dari kalkulator yang sama **memperbarui** item lama (volume diganti, label ikut hasil terbaru) — tidak lagi
  menggandakan item lewat "Terapkan & Buka BoQ"; panel antrean menyarankan "↻ Perbarui" dan tetap bisa diganti.
- Pemeriksa RAB menandai volume yang berbeda dari kiriman kalkulator. HP: lencana 🧮 dan tombol Asal angka di lembar edit.
- Uji: 380 unit test + 21 suite uji browser (338 cek).

**Urutan rilis 4.22.0:** cukup deploy aplikasi.

### 4.21.0 — 2026-12-23 · Pemeriksa RAB
- Tombol **Periksa RAB** di tab RAB dengan lencana terkini (merah = ada galat, kuning = peringatan, hijau = bersih).
- Memeriksa: harga Rp 0 pada item bervolume, angka tidak valid, satuan kosong, item ganda, harga yang belum mengikuti
  daftar harga aktif / menyimpang ≥ 25%, analisa AHSP dengan harga dasar usang, harga satuan yang ditimpa, biaya umum
  > 15%, satuan item ≠ analisa, koefisien estimasi, volume m² janggal, antrean kalkulator yang belum diterapkan.
- Tiap temuan: dampak ke total, **Lihat** (lompat & sorot baris), **Perbaiki** (pakai harga daftar, perbarui harga dasar,
  gabungkan item ganda, turunkan biaya umum, hapus item kosong) dan perbaikan massal; semua bisa dibatalkan.
- Uji: 371 unit test + 20 suite uji browser (327 cek).

**Urutan rilis 4.21.0:** cukup deploy aplikasi.

### 4.20.1 — 2026-12-23 · Perbaikan pembulatan jumlah material
- Perbaikan galat floating point pada pembulatan jumlah: footplat 1,2 m jarak 200 mm kini **7** batang (dulu 6),
  sengkang 1,2 m jarak 20 cm **7** (dulu 6), spiral bore pile 4,2 m @150 mm **28** lilitan (dulu 29), dan pembulatan
  kemasan (sak, lembar, batang, roll, pail) yang pembagiannya pas tidak lagi bertambah 1.
- Berlaku di semua kalkulator, rekap BOM, tampilan konversi kemasan, dan pratinjau 3D (satu modul
  `utils/calc/rounding.js`). Hasil isian biasa tidak berubah; item yang sudah di RAB tidak diubah.
- Rumus footplat & elemen Tulangan Besi kini fungsi murni teruji. Uji: 361 unit test + 19 suite uji browser.

**Urutan rilis 4.20.1:** cukup deploy aplikasi.

### 4.20.0 — 2026-12-23 · Pratinjau 3D studio kuda-kuda setara mode luas
- Studio Rangka Kuda-Kuda kini langsung menampilkan **pratinjau 3D** (kartu yang sama dengan mode luas) di atas gambar
  tampak muka/atas 2D; tombol mode menjadi "Studio Rangka Kuda-Kuda Kreatif (3D Interaktif)".
- Rangka lebih nyata: batang **C75 berprofil kanal C**, **ikatan angin** (4 lajur memanjang + X-bracing di bentang
  ujung, sesuai jumlah C75 yang dihitung), reng R32, ring balok & dinding sebagai konteks, label sudut kemiringan.
- **Penutup: Padat/Tembus/Sembunyi** (bawaan Tembus di studio agar rangka terlihat); nok, lisplang, talang di lapisan
  **Aksesoris atap**; legenda lengkap C75, reng, penutup, nok, lisplang, talang. Mode luas memakai kontrol yang sama.
- Uji: 350 unit test + 19 suite uji browser.

**Urutan rilis 4.20.0:** cukup deploy aplikasi.

### 4.19.0 — 2026-12-23 · Pratinjau struktur 3D interaktif
- **Pratinjau 3D** di kalkulator pondasi (batu kali, footplat, bore pile), cor beton (sloof, balok, kolom, pelat, tangga),
  tulangan besi (rangka + stek), atap standar, dan tab baru **3D Rangka Atap** di studio kuda-kuda. Model mengikuti isian
  secara langsung dan memakai rumus yang sama dengan kalkulatornya (mis. 27 begel untuk sloof 4 m @15 cm, anyaman footplat
  2 lapis, 30 lilitan spiral bore pile 6 m @20 cm, 11 kuda-kuda @1,2 m).
- Interaksi: seret untuk memutar, scroll/cubit untuk zoom, klik kanan/Shift untuk menggeser, tombol Isometri/Depan/Samping/
  Atas, beton padat/tembus/sembunyi, lapisan (tulangan, bekisting, tanah, rangka, penutup atap, konteks), **potong
  penampang**, label dimensi, info tiap bagian saat disorot/diketuk. Di HP geser vertikal tetap menggulir halaman.
- Gambar 2D lama tetap ada di tab **Gambar 2D** (isometrik semu yang jumlah begelnya tidak sesuai disembunyikan); tanpa
  WebGL otomatis kembali ke 2D. three.js dimuat malas (~157 kB gzip), bundel awal tidak bertambah.
- Perbaikan: pilihan "Dinding Ganda/Bersama" tidak lagi melebarkan halaman kalkulator di HP.
- Uji: 349 unit test + 19 suite uji browser (315 cek).

**Urutan rilis 4.19.0:** cukup deploy aplikasi.

### 4.18.1 — 2026-12-23 · Seluruh kalkulator jadi fungsi murni teruji
- Perhitungan **atap**, **studio kuda-kuda** (geometri rangka Fink/Howe/Pratt/King/Queen/Monopitch, C75, reng, nok,
  lisplang, talang, sekrup) dan **MEP & sanitasi** (kabel per sirkuit, rekap elektrikal, pipa & saniter) kini fungsi
  murni di `src/utils/calc/` — hasil tidak berubah. Semua 11 kalkulator kini teruji.
- 19 unit test baru berangka hitung tangan (mis. atap 10 × 8 m tritisan 0,5 m 30° = 114,32 m² miring, 85 batang C75,
  163 lembar genteng metal; kuda-kuda king post 8 m = 52 batang C75; sirkuit 9 titik = 46,75 m kabel).
- Uji browser `calculators` 15 cek (atap, studio kuda-kuda, MEP, sanitasi ditambahkan).
- Uji: 321 unit test + 18 suite uji browser (291 cek). CI 4.17.1 & 4.18.0 lulus di GitHub.

**Urutan rilis 4.18.1:** cukup deploy aplikasi.

### 4.18.0 — 2026-12-23 · Kalkulator jadi fungsi murni teruji
- Perhitungan kalkulator **dinding, lantai, plafond, cor beton, kusen & bukaan, infrastruktur** kini fungsi murni di
  `src/utils/calc/` (luas efektif cluster/dinding bersama, bahan, kemasan, biaya, dan item ke RAB) — hasil tidak berubah.
- 35 unit test kalkulator (angka hitung tangan: mis. 100 m² bata merah = 7.000 buah & 72 sak semen 2 sisi; ruangan plafond
  20 m² = 8 lembar gypsum & 14 batang rangka; sloof 10 m 15/20 = 0,300 m³), uji browser `calculators` 11 cek.
- CI: nama job uji browser diperbarui; semua 18 suite lulus.
- Uji: 302 unit test + 18 suite uji browser (287 cek).

**Urutan rilis 4.18.0:** cukup deploy aplikasi.

### 4.17.1 — 2026-12-23 · Perbaikan pengadaan, kalkulator dinding & lantai teruji
- **Perbaikan:** dialog pengadaan — pesanan bisa tercatat atas pemasok lama bila isian diketik tepat setelah memilih
  pemasok (terlihat di CI pada mesin yang lebih lambat). Semua isian kini memakai pembaruan state fungsional.
- Kalkulator **dinding** & **lantai**: perhitungan (luas efektif cluster/dinding bersama, bahan, keramik, adukan, nat,
  waterproofing, nosing, plint, dan item yang dikirim ke RAB) kini fungsi murni di `src/utils/calc/` dengan 14 unit test;
  hasil identik (uji browser kalkulator baru).
- Uji: 281 unit test + 18 suite uji browser (281 cek).

**Urutan rilis 4.17.1:** cukup deploy aplikasi.

### 4.17.0 — 2026-12-23 · Pemantauan error & kuota
- **Laporan error otomatis** dari semua anggota: error tak tertangani, promise ditolak, crash tampilan (layar "aplikasi
  berhenti"), dan gangguan sinkronisasi — dengan versi aplikasi, rute (`#/proyek/…`), peramban, dan nama anggota.
  Sekali per jenis per sesi, maks. 8 per jam; parameter URL dibuang.
- **Panel Pemantauan** (Master, Pusat Sinkronisasi): error dikelompokkan (jumlah, pengguna, versi, terakhir, jejak) dengan
  tombol *Selesai*/*Hapus semua*; **koneksi serentak vs batas 100** paket gratis (waspada ≥80, kritis ≥90); perkiraan
  data berat (foto laporan); tautan ke pemakaian Realtime Database di Firebase. Error >30 hari dibuang otomatis.
- Uji: 267 unit test + 17 suite uji browser (276 cek, termasuk pemantauan 10/10).

**Urutan rilis 4.17.0:** publish Security Rules dulu, lalu deploy aplikasi.

### 4.16.1 — 2026-12-23 · Pustaka Excel aman, CI & uji browser di repo
- Pustaka Excel diganti ke rilis resmi SheetJS 0.20.3 (perbaikan Prototype Pollution & ReDoS); fungsi impor/ekspor Excel
  tetap sama. `npm audit` untuk dependensi aplikasi: 0 kerentanan.
- **CI** (`.github/workflows/ci.yml`): setiap push & PR menjalankan lint, unit test, build, dan **16 suite uji browser**
  (Chrome di runner Linux) — lulus di GitHub.
- Uji browser kini di repo (`e2e/`, `npm run test:e2e`).
- Vercel ↔ GitHub: variabel Preview sudah disiapkan; penghubungan otomatis menunggu *Login Connection* GitHub di akun
  Vercel (lihat DEPLOY.md, "Menghubungkan Git").

**Urutan rilis 4.16.1:** cukup deploy aplikasi.

### 4.16.0 — 2026-12-23 · RAB ringan di HP
- Layar HP (< 640 px): setiap kategori RAB tampil sebagai **daftar ketuk** (uraian, volume × harga satuan, jumlah, AHSP,
  kode) tanpa kolom input; kategori besar dibagi **30 item per halaman** ("Tampilkan 30 item lagi").
- Mengetuk item membuka **lembar sunting** satu item: volume (keyboard angka), harga (atau analisa AHSP), uraian & satuan
  item kustom, riwayat perubahan, kosongkan/hapus. Pada proyek uji yang dibuka penuh: 758 input di desktop → 36 di HP.
- Penanda "sedang diedit", sorotan perubahan orang lain, dan lompatan dari pencarian (halaman otomatis diperluas) tetap
  berfungsi di daftar HP. Desktop/tablet tidak berubah.
- Uji: 261 unit test + uji browser RAB HP 9/9; pencarian 11/11, kolaborasi 11/11, permintaan akses 16/16, tautan 15/15,
  dokumen 21/21, pengadaan 18/18, laporan 24/24, Kurva S lanjutan 13/13, komponen biaya 13/13, impor 13/13,
  daftar harga 20/20, AHSP 20/20, undo/riwayat 31/31, peran 20/20, backup 11/11.

**Urutan rilis 4.16.0:** cukup deploy aplikasi.

### 4.15.0 — 2026-12-23 · Pencarian lintas proyek & item
- **Pencarian global** (Ctrl/⌘+K atau tombol *Cari proyek & item*): modul, proyek (nama, klien, lokasi), dan **item
  pekerjaan di semua proyek** — semua kata harus cocok (tanpa membedakan huruf besar/aksen), awal kata diprioritaskan.
- Hasil item menampilkan proyek, kategori, kode, volume, dan nilai; bawaan hanya item yang sudah diisi (opsi *termasuk item
  belum diisi* untuk template). Navigasi ↑/↓ + Enter.
- Memilih item: proyek dibuka di tab RAB, saringan yang menyembunyikan baris dibersihkan, kategori dibuka, baris digulir
  ke tengah layar & disorot. Peninjau: proyek dibuka untuk ditinjau dengan keterangan item.
- Uji: 261 unit test + uji browser pencarian 11/11; kolaborasi 11/11, permintaan akses 16/16, tautan 15/15, dokumen 21/21,
  pengadaan 18/18, laporan 24/24, Kurva S lanjutan 13/13, komponen biaya 13/13, impor 13/13, daftar harga 20/20,
  AHSP 20/20, undo/riwayat 31/31, peran 20/20, backup 11/11.

**Urutan rilis 4.15.0:** cukup deploy aplikasi.

### 4.14.0 — 2026-12-22 · "Sedang diedit oleh…" & notifikasi perubahan
- **Penanda per baris RAB**: baris yang sedang difokuskan anggota lain di proyek yang sama menampilkan inisialnya dan garis
  warna di tepi kiri (warna tetap per orang). Fokus sendiri diumumkan otomatis saat mengetik di baris, dihapus saat keluar.
- **Notifikasi perubahan**: perubahan RAB dari orang lain memunculkan pemberitahuan singkat ("Edi mengubah 3 isian RAB:
  …", maks. sekali per 30 detik per orang) dan menyorot baris yang berubah ±8 detik dengan nama pengubah. Suntingan sendiri
  tidak diumumkan.
- Perbaikan saat pengembangan: sorotan kini benar-benar hilang tepat waktu.
- Uji: 258 unit test + uji browser kolaborasi 11/11; permintaan akses 16/16, tautan 15/15, dokumen 21/21, pengadaan 18/18,
  laporan 24/24, Kurva S lanjutan 13/13, komponen biaya 13/13, impor 13/13, daftar harga 20/20, AHSP 20/20,
  undo/riwayat 31/31, peran 20/20, backup 11/11.

**Urutan rilis 4.14.0:** cukup deploy aplikasi.

### 4.13.0 — 2026-12-22 · Permintaan akses satu ketukan & pemberitahuan
- **Minta akses Editor** satu ketukan di kartu Library (Peninjau/Tim Lapangan) dan di lonceng (Editor atau Tim Lapangan
  untuk proyek yang sedang dibuka). Status: menunggu → disetujui/ditolak; pemohon bisa membatalkan/menutup.
- **Lonceng pemberitahuan** di bilah atas: Master melihat permintaan bergabung (pilih Peninjau/Editor) dan permintaan akses
  proyek, lalu **Setujui/Tolak** dengan satu ketukan — peran proyek langsung berlaku di perangkat pemohon.
- **Pemberitahuan sistem** opsional (Master): muncul saat aplikasi di latar belakang, dengan tombol **Setujui/Tolak**
  langsung dari pemberitahuan (peramban yang mendukung). Permintaan lama tidak diumumkan ulang saat aplikasi dibuka.
- Anggota yang dicabut ikut kehilangan permintaannya; persetujuan tercatat di log aktivitas.
- Uji: 256 unit test + uji browser permintaan akses 16/16; tautan 15/15, dokumen 21/21, pengadaan 18/18, laporan 24/24,
  Kurva S lanjutan 13/13, komponen biaya 13/13, impor 13/13, daftar harga 20/20, AHSP 20/20, undo/riwayat 31/31,
  peran 20/20, backup 11/11.

**Urutan rilis 4.13.0:** publish Security Rules dulu, lalu deploy aplikasi.

### 4.12.0 — 2026-12-22 · Tautan langsung & tombol Back
- Alamat per proyek & tab: `/#/proyek/<id>/<tab>` (`rab`, `kurva-s`, `laporan`, `pengadaan`, `library`, `dashboard`, nama
  kalkulator) dan `/#/<tab>`. Membuka tautan langsung membuka proyek & tab itu setelah login.
- **Back/Forward** peramban berpindah antar tab dan antar proyek; mengubah alamat secara manual juga diterapkan.
- **Salin tautan**: ikon tautan di kartu Library (proyek) dan di samping nama proyek di bilah atas (proyek + tab aktif).
- Tautan ke proyek yang tidak ada/tidak bisa diakses memberi pesan jelas; tab khusus Editor dari tautan dialihkan ke tab
  yang tersedia untuk peran pengguna. Judul tab peramban memuat nama proyek & bagian.
- Uji: 252 unit test + uji browser tautan 15/15; dokumen 21/21, pengadaan 18/18, laporan lapangan 24/24, Kurva S
  lanjutan 13/13, komponen biaya 13/13, impor 13/13, daftar harga 20/20, AHSP 20/20, undo/riwayat 31/31, peran 20/20,
  backup 11/11.

**Urutan rilis 4.12.0:** cukup deploy aplikasi.

### 4.11.0 — 2026-12-22 · Kop surat, penomoran & PDF langsung
- **Kop surat & profil perusahaan** (Library → *Kop & Nomor*; Master mengubah, anggota melihat): nama, tagline, deskripsi,
  alamat, kota tanggal surat, telepon, email, website, NPWP, **logo** dan **gambar tanda tangan** (diunggah, diperkecil
  otomatis), nama & jabatan penanda tangan — dipakai SPH, jadwal, BOM/SPO, dan laporan lapangan.
- **Penomoran surat**: pola dengan token `{nomor}` `{kode}` `{bulan}` (romawi) `{bulan2}` `{tahun}` `{tahun2}`, jumlah digit,
  kode per jenis (SPH, SPO, Jadwal, Laporan). Tombol **Terbitkan nomor** di SPH & SPO memakai penghitung server per jenis &
  tahun (transaksi — dua orang tidak pernah mendapat nomor sama); Master dapat mengatur nomor awal. **Register nomor**
  mencatat semua nomor terbit (tanggal, dokumen, proyek, penerbit).
- **PDF langsung** (tanpa dialog cetak browser): SPH 1 halaman atau proposal lengkap dengan Lampiran I rincian RAB, dan
  laporan lapangan dengan tabel cuaca/tenaga, opname, foto, dan kolom tanda tangan — kop & penomoran halaman otomatis.
- Uji: 249 unit test (termasuk isi PDF) + uji browser dokumen 21/21; pengadaan 18/18, laporan lapangan 24/24, Kurva S
  lanjutan 13/13, komponen biaya 13/13, impor 13/13, daftar harga 20/20, AHSP 20/20, undo/riwayat 31/31, peran 20/20,
  backup 11/11.

**Urutan rilis 4.11.0:** publish Security Rules dulu, lalu deploy aplikasi.

### 4.10.0 — 2026-12-22 · Pengadaan dari BOM
- **Tab Pengadaan**: setiap material BOM punya catatan pengadaan —
  - **Perbandingan penawaran pemasok**: harga per satuan, total untuk kebutuhan penuh, selisih vs harga RAB, yang
    termurah ditandai, pilih pemasok.
  - **Pesanan**: pemasok, jumlah, harga, tanggal, perkiraan tiba, no. PO/nota (bawaan: pemasok terpilih & sisa kebutuhan).
  - **Penerimaan di lokasi**: jumlah, tanggal, no. surat jalan, catatan — bisa dicatat **Tim Lapangan**.
  - Status otomatis: Belum dipesan · Dipesan · Diterima sebagian · Lengkap; saringan status/kelompok & pencarian.
- Ringkasan: anggaran material BOM, nilai pesanan, **selisih vs RAB** (hemat/lebih mahal), nilai diterima; **rekap
  pemasok** (ditawar, termurah, nilai pesanan); **ekspor Excel** (status pengadaan + rekap pemasok).
- Satuan beli opsional per material (mis. 1 sak = 40 kg) — data tetap tersimpan dalam satuan BOM.
- Tombol **Kelola Pengadaan** di pratinjau BOM. Backup luar database ikut menyimpan catatan pengadaan.
- Perbaikan BOM: harga dinamis peka satuan (harga semen per sak tidak lagi terbaca per kg — biaya semen sebelumnya bisa
  membengkak), satuan m3/m³ & m2/m² disatukan (tidak ada baris ganda).
- Uji: 238 unit test + uji browser pengadaan 18/18; laporan lapangan 24/24, Kurva S lanjutan 13/13, komponen biaya 13/13,
  impor 13/13, daftar harga 20/20, AHSP 20/20, undo/riwayat 31/31, peran 20/20, backup 11/11.

**Urutan rilis 4.10.0:** publish Security Rules dulu, lalu deploy aplikasi.

### 4.9.0 — 2026-12-22 · Laporan lapangan & peran Tim Lapangan
- **Tab Laporan** (semua peran bisa melihat): laporan **harian** & **mingguan** — tanggal, cuaca pagi/siang/sore, tenaga
  kerja per jenis (pekerja, tukang, kepala tukang, mandor, lainnya), pekerjaan, material masuk, peralatan, kendala.
  Daftar per bulan, saringan & pencarian, ringkasan (rata-rata tenaga/hari, hari hujan, jumlah foto, opname terakhir).
- **Foto**: hingga 8 per laporan, dari kamera HP atau galeri, dikompresi di perangkat (JPEG ≤ 1280 px, ±100–200 KB),
  keterangan per foto; disimpan terpisah dan baru diunduh saat laporan dibuka.
- **Opname** pada laporan mingguan: % selesai kumulatif per pekerjaan (vs rencana & progres tercatat). Editor/Master
  **menerapkannya ke Kurva S** dari lembar laporan atau dari banner di Kurva S → Progres per pekerjaan.
- **Lembar laporan A4** siap cetak/PDF (kop proyek, tabel cuaca & tenaga, foto bernomor, kolom tanda tangan).
- **Peran per proyek "Tim Lapangan"** (Library → Akses): melihat proyek + mengirim laporan, tanpa bisa mengubah RAB.
  Laporan hanya bisa diubah/dihapus penulisnya atau Master (ditegakkan Security Rules).
- Perbaikan: total impor berkas backup Library kini memakai komponen biaya & tarif PPN proyek (sebelumnya PPN 11% polos).
- Uji: 225 unit test + uji browser laporan lapangan 24/24; Kurva S lanjutan 13/13, komponen biaya 13/13, impor 13/13,
  daftar harga 20/20, AHSP 20/20, undo/riwayat 31/31, peran 20/20, backup 11/11.

**Urutan rilis 4.9.0:** publish Security Rules dulu, lalu deploy aplikasi.

### 4.8.0 — 2026-12-22 · Kurva S lanjutan
- **Progres aktual per pekerjaan:** laporan mingguan % kumulatif tiap kategori (kosong = laporan terakhir dibawa maju,
  "Salin dari minggu sebelumnya"); progres total tertimbang bobot biaya otomatis menggantikan input progres mingguan tunggal
  di grafik, tabel jadwal, cetak jadwal, dan Excel. Deviasi per pekerjaan terhadap rencana.
- **Biaya aktual vs rencana:** biaya keluar per minggu → PV (rencana), EV (progres × anggaran), AC (biaya kumulatif), SPI & CPI.
- **Termin & arus kas:** uang muka %, retensi %, termin dengan syarat progres & porsi (bawaan 4 × 25%), nilai bruto/potongan/
  dibayar, minggu rencana & minggu tercapai (dari progres aktual), pengembalian retensi; arus kas rencana mingguan dengan
  **kebutuhan modal kerja puncak**.
- Data per proyek di isian kalkulator (kunci per minggu → dua pelapor minggu berbeda tidak saling menimpa), terlindung dari
  perangkat versi lama. Peninjau hanya melihat.
- Uji: 214 unit test + uji browser Kurva S lanjutan 13/13; komponen biaya 13/13, impor 13/13, daftar harga 20/20, AHSP 20/20,
  undo/riwayat 31/31, peran 20/20, backup 11/11.

**Urutan rilis 4.8.0:** cukup deploy aplikasi.

### 4.7.0 — 2026-12-22 · Komponen biaya, tarif PPN & pemberitahuan rilis
- **Komponen biaya** per proyek (tab BoQ → *Komponen biaya*): biaya umum & keuntungan %, kontingensi %, diskon (% atau Rp),
  PPN disertakan + **tarif yang bisa diatur** (bawaan 11%, tombol cepat 11%/12%), pembulatan total (Rp 1.000 – 1.000.000).
  Urutan: biaya langsung → biaya umum → kontingensi → diskon → DPP → PPN → pembulatan → total. Tanpa pengaturan, total
  identik dengan versi sebelumnya. Peringatan bila item AHSP (yang sudah memuat biaya umum) ditambah biaya umum proyek.
- Rincian yang sama di bilah bawah (Penyesuaian & PPN x%), kartu HPP, Dashboard, dokumen SPH (dua ringkasan), ringkasan
  Library, dan Excel (Rekapitulasi & RAB Detail dengan rumus hidup; label PPN tidak lagi tertanam 11%). Satu langkah undo,
  tercatat di riwayat ("Komponen biaya"), bisa dikembalikan.
- **Pemberitahuan rilis baru:** `version.json` dibandingkan dengan versi yang berjalan → banner "Muat ulang" dan muat ulang
  otomatis saat tab disembunyikan (tanpa perubahan tertunda). Tab lama tidak lagi bertahan berhari-hari di versi usang.
- **Perbaikan impor RAB (4.6.0):** impor sebagai proyek baru dari berkas yang isinya identik dengan proyek yang ada (mis. hasil
  ekspor) sebelumnya tersambung ke proyek asli; kini nama yang sudah dipakai diberi akhiran " (impor)" dan selalu jadi draf baru.
- Modal lama (SPH, jadwal, BOM, HOK, dinding bersama, kirim ke BoQ) kini bertanda dialog (`role="dialog"`, `aria-modal`) —
  Ctrl+Z tidak lagi membatalkan RAB di belakang pratinjau yang terbuka; tombol tutup SPH berlabel.
- Uji: 208 unit test (perhitungan, penyimpanan, riwayat, rumus Excel, deteksi rilis) + uji browser komponen biaya 13/13;
  impor 13/13, daftar harga 20/20, AHSP 20/20, undo/riwayat 31/31, peran 20/20, backup 11/11.

**Urutan rilis 4.7.0:** cukup deploy aplikasi.

### 4.6.0 — 2026-12-22 · Impor RAB dari Excel
- **Impor RAB Excel/CSV** dari tab BoQ (gabung ke RAB yang sedang dibuka) atau Library (buat proyek baru → draf).
- Pengurai mengenali kop proyek (Nama Proyek/Kegiatan, Lokasi, Pemilik, Tanggal), baris judul dengan variasi nama kolom
  ("Uraian/Jenis Pekerjaan", "Sat.", "Vol.", "Harga Satuan (Rp)", "Jumlah Harga"), kategori bernomor romawi/huruf,
  melewati subtotal/jumlah/PPN/total, membaca angka gaya Indonesia, dan menghitung harga dari jumlah ÷ volume bila perlu.
  Memilih lembar bernama RAB/Detail/Rincian secara otomatis; lembar "RAB Detail" hasil ekspor aplikasi bisa diimpor balik.
- Pemetaan: kategori dicocokkan dengan nama, item standar dengan uraian + satuan (volume diisi); sisanya jadi item/kategori
  kustom. Pratinjau menampilkan subtotal per kategori & laporan (cocok, baru, kategori baru, harga diperbarui/dipertahankan).
  Opsi menolkan volume item lain & memakai harga dari berkas — harga item standar hanya diubah untuk Master.
- Satu langkah undo, tercatat di riwayat perubahan.
- Uji: 199 unit test + uji browser impor 13/13 (ekspor→impor total sama, format lain, peran Editor, HP); daftar harga 20/20,
  AHSP 20/20, undo/riwayat 31/31, peran 20/20, backup 11/11 tetap lulus.

**Urutan rilis 4.6.0:** cukup deploy aplikasi.

### 4.5.0 — 2026-12-22 · Daftar harga per daerah & tahun
- **Daftar harga satuan dasar di cloud** (`priceLists`/`priceListData`): banyak daerah & tahun anggaran. Daftar bawaan
  Kota Semarang TA 2026 tetap tersedia (hanya-baca, bisa diduplikasi). Library → **Daftar Harga** (semua anggota melihat).
- Master: duplikat, ubah nama/daerah/tahun/sumber, sunting harga, **penyesuaian massal** (persen untuk hasil saringan
  kategori/jenis/pencarian atau semua item, dibulatkan ke Rp 1/100/500/1.000), **impor Excel/CSV** (baris judul & kolom
  "Uraian Barang", "Sat.", "Harga Satuan (Rp)" dideteksi otomatis; harga "Rp 1.234,50" terbaca; gabung ke daftar atau
  buat daftar baru — sumber daya yang tercantum di banyak kategori ikut diperbarui semua), **ekspor Excel**, hapus.
  Penyimpanan per field sehingga dua Master tidak saling menimpa.
- **Per proyek:** banner sumber harga di tab BoQ menampilkan daftar yang dipakai; Master memilih daftar lalu **Terapkan ke
  RAB** dengan pratinjau (jumlah harga diperbarui/dilewati, perkiraan selisih total, daftar perubahan). Harga standar yang
  diubah manual tidak ditimpa kecuali diminta; opsi menambah item daftar yang belum ada & memperbarui harga dasar AHSP.
  Satu langkah undo, tercatat di riwayat perubahan.
- **AHSP** kini memakai harga dasar dari daftar harga proyek (pemilih, editor, "Perbarui harga dasar").
- HP: tabel daftar harga menyembunyikan kolom kode agar harga langsung terlihat.
- Uji: 194 unit test (bawaan, penyesuaian, impor/ekspor, penerapan, AHSP, klien cloud & aturan) + uji browser daftar
  harga 20/20; AHSP 20/20, undo/riwayat 31/31, peran 20/20, backup 11/11 tetap lulus.

**Urutan rilis 4.5.0:** publish `database.rules.json` lalu deploy aplikasi.

### 4.4.0 — 2026-12-22 · Modul Analisa Harga Satuan Pekerjaan (AHSP)
- Item pekerjaan kini bisa memiliki **analisa harga satuan**: A. tenaga kerja, B. bahan, C. peralatan (koefisien × harga
  satuan dasar), D. jumlah, E. biaya umum & keuntungan (bawaan 10%, peringatan di atas 15% sesuai Permen PUPR 1/2022),
  F. harga satuan (dibulatkan) → menjadi harga item RAB. Harga tidak lagi berupa angka jadi yang tak bisa ditelusuri.
- **Pustaka 37 analisa** (31 mengacu SNI / AHSP PUPR, 6 estimasi; tanah, pondasi, beton K-100–K-300, pembesian, bekisting, dinding bata, plester, acian, keramik,
  cat, plus estimasi bata ringan, gypsum, genteng, titik listrik, paving) yang merujuk kode harga dasar Perwali; semen
  dihitung per kg dari harga per sak (1 sak = 40 kg). Tombol **Pekerjaan dari AHSP** (toolbar) dan **AHSP** per kategori.
- **Editor analisa** (lencana AHSP / klik harga): ubah koefisien & harga dasar, tambah komponen dari daftar harga atau
  manual, kolom kebutuhan untuk volume item, *Perbarui harga dasar dari daftar harga*, *Lepas analisa*. Analisa kustom
  dari nol. Input desimal menerima koma ("0,025").
- Terintegrasi: undo/redo, riwayat perubahan (mis. "Koef. Pekerja: 0,75 → 0,9"), rekap bahan & HOK (BOM) diuraikan
  persis dari koefisien, dan lembar Excel **Analisa Harga Satuan** dengan rumus hidup.
- **Kompatibilitas antarversi:** analisa disimpan di `source` item berawalan `AHSP:` agar tab versi ≤4.3 yang masih terbuka
  (yang membuang field tak dikenal) tidak menghapusnya; harga yang diubah langsung dari perangkat lama ditandai kuning
  dan bisa diselaraskan. Field dokumen dari versi mendatang kini dipertahankan & ditulis kembali apa adanya.
- Uji: 183 unit test (perhitungan, konversi satuan, penyimpanan, simulasi perangkat lama, field masa depan, riwayat,
  BOM, Excel) + uji browser AHSP 20/20; uji undo/riwayat 31/31, peran 20/20, backup 11/11 tetap lulus.

**Urutan rilis 4.4.0:** cukup deploy aplikasi (tanpa perubahan aturan database).

### 4.3.0 — 2026-12-22 · Undo/redo & riwayat perubahan per item
- **Undo/redo** di tab BoQ: tombol di bilah bawah, `Ctrl+Z` dan `Ctrl+Y` / `Ctrl+Shift+Z`. Hanya membatalkan
  suntingan **sendiri**: bila pengguna lain sudah mengubah field yang sama sesudahnya, field itu dilewati dan
  dijelaskan lewat notifikasi. Ketikan beruntun pada satu kolom = satu langkah; label tombol menyebut apa yang dibatalkan
  (mis. *Volume "Galian Tanah"*). Kolom pencarian & isian di dalam modal tetap memakai undo bawaan browser.
- **Riwayat perubahan per item** (cloud, 180 hari): siapa, kapan, dan nilai dari → ke untuk item, kategori, data proyek,
  dan PPN. Ikon jam di setiap baris RAB (riwayat item) dan di bilah bawah (riwayat proyek, dengan filter). Tombol
  **Kembalikan / Pulihkan** membalik satu perubahan (termasuk membuat ulang item/kategori yang dihapus) dan bisa
  di-undo lagi. Dari Library → *Riwayat Versi* → *Riwayat perubahan item* (hanya-baca, juga untuk Peninjau).
- Security Rules baru: `itemHistory` terbaca semua anggota; Editor proyek hanya menulis entri miliknya; entri lewat
  masa simpan dan seluruh riwayat draf boleh dibersihkan Editor; Master tetap penuh. Riwayat ikut terhapus saat proyek
  dihapus permanen atau draf dilebur ke proyek tersimpan.
- Perbaikan tampilan HP di tab BoQ: bilah bawah dipadatkan dan halaman tidak lagi melebar ke samping.
- Uji: 168 unit test (undo kolaboratif, ringkasan perubahan, aturan `itemHistory`) + uji browser 31/31
  (undo/redo, konflik, riwayat & pengembalian, Editor, Peninjau, HP); uji peran 20/20 & backup 11/11 tetap lulus.

**Urutan rilis 4.3.0:** publish `database.rules.json` lalu deploy aplikasi (urutan terbalik pun aman — lihat DEPLOY.md).

### 4.2.0 — 2026-12-22 · Backup otomatis terjadwal
- **Backup workspace otomatis** sekali sehari (hanya bila ada perubahan) oleh perangkat Master yang membuka aplikasi;
  disimpan 14 backup otomatis + 5 manual terakhir di `backups`/`backupData` (hanya Master — aturan 4.1.0 sudah
  menutupnya, tidak perlu publish aturan). Kunci transaksi mencegah dua perangkat Master membackup bersamaan.
- Library → **Backup Otomatis** (Master): daftar backup, *Backup sekarang*, unduh sebagai JSON (bisa *Import JSON*),
  **pulihkan per proyek** (isi saat ini disimpan dulu sebagai revisi otomatis) atau buat kembali proyek yang sudah dihapus.
- Backup di luar database: `npm run backup:cloud` (baca-saja, opsional terenkripsi AES-256-GCM) dan workflow harian
  GitHub Actions `cloud-backup.yml` (aktif setelah secrets diisi — lihat DEPLOY.md).
- Uji: 143 unit test (termasuk backup & aturan aksesnya) + uji browser backup 11/11 lewat harness e2e.

**Urutan rilis 4.2.0:** cukup deploy aplikasi. Tidak ada perubahan Security Rules.

### 4.1.0 — 2026-12-13 · Peran per proyek (Master / Editor / Peninjau)
- Peran default anggota: **Master**, **Editor**, **Peninjau**; Master dapat memberi/membatasi akses **per proyek**
  (Library → tombol *Akses* di kartu proyek). Library menampilkan lencana peran Anda di tiap proyek.
- **Kode OTP & izin per tab dihapus.** Editor langsung menyunting proyeknya; Peninjau hanya melihat (tab BoQ &
  kalkulator terkunci, jadwal hanya-baca). Panel Anggota punya pilihan peran default; permintaan akses bisa disetujui
  sebagai Peninjau, Editor, atau Master.
- Security Rules baru: izin tulis per proyek (`projectAccess`), cabang OTP (`security`, `grants`) ditutup untuk
  selain Master. Perangkat Master memigrasikan otomatis anggota "Klien" → Peninjau dan membersihkan sisa OTP.
- Tulisan yang ditolak server kini terbukti dikembalikan ke data cloud (uji engine), dan UI mengalihkan ke Dashboard
  bila peran di proyek aktif diturunkan.
- Uji: 137 unit test (aturan, engine di bawah aturan, peran efektif) + uji browser peran 20/20 lewat harness e2e.

**Urutan rilis 4.1.0:** publish `database.rules.json` lalu deploy aplikasi (berurutan, tanpa jeda panjang) — aturan lama
tidak mengenal peran Editor/Peninjau.

### 4.0.2 — 2026-12-13 · Tempel tautan email
- Firebase menolak pengubahan URL aksi template email untuk proyek ini (API: `EMAIL_TEMPLATE_UPDATE_NOT_ALLOWED`;
  Console: "An error occurred updating action URL"), sehingga tautan di email tetap menuju halaman bawaan yang gagal.
- Layar "Verifikasi email" dan "Atur ulang kata sandi" kini punya kolom **Tempel tautan dari email**: salin
  tautan (jangan diklik), tempel, tekan Proses → kode diterapkan oleh halaman aksi aplikasi.
- `sr-studio-alpha.vercel.app` ditambahkan ke *Authorized domains* Firebase Auth.

### 4.0.1 — 2026-12-13 · Tautan email ditangani aplikasi
- Tautan verifikasi email & atur ulang kata sandi selalu gagal ("sudah tidak berlaku") karena halaman bawaan
  Firebase memakai `apiKey` dari tautan (`AQ.…`) yang ditolak API (401). Tautan kini diarahkan ke aplikasi
  (`https://sr-studio-alpha.vercel.app/?mode=…&oobCode=…`) yang menerapkan kode memakai API key Web app.
- Pengaturan Firebase: *Authentication → Templates → (ikon pensil) → Customize action URL* =
  `https://sr-studio-alpha.vercel.app/` (diubah lewat API admin). Bila domain produksi berganti, ubah juga di sini.

### 4.0.0 — 2026-12-13 · Login akun & Security Rules berbasis peran

**Akun & peran**
- Masuk dengan akun Firebase Authentication (email + kata sandi, wajib verifikasi email, lupa kata sandi).
  Pilihan peran "1 klik" dan **Master Code dihapus**: peran kini disimpan di database (`members/<uid>`).
- Pengguna baru mendaftar sendiri lalu mengirim permintaan akses; Master menyetujui (Klien/Master), mengubah peran,
  atau mencabut akses dari *Pusat Sinkronisasi → Anggota workspace*. Email pemilik mengaktifkan Master pertama.
- Peran terakhir disimpan di perangkat sehingga aplikasi tetap terbuka offline.

**Security Rules ditegakkan server** (`database.rules.json`, dihasilkan dari `rulesSpec.js`)
- Tanpa login / bukan anggota: tidak bisa membaca atau menulis apa pun (sebelumnya siapa pun yang tahu URL bisa).
- Klien: membaca proyek; menulis hanya presence & log aktivitas miliknya. Menyunting butuh izin OTP.
- OTP kini ditegakkan server: kode tersimpan di cabang yang hanya terbaca Master, ditukar menjadi izin tulis
  12 jam (`grants/<uid>`), terhapus pada tulisan yang sama (sekali pakai), percobaan dibatasi 1 per 3 detik per akun.
  Sebelumnya hash + salt terbaca semua perangkat sehingga 6 digit bisa ditebak offline.
- Klien berizin tidak bisa menghapus proyek tersimpan, memulihkan, atau mengosongkan Sampah. Data versi 2 hanya
  terbaca Master. Migrasi data lama hanya dijalankan perangkat Master.
- Uji otomatis 109 → 131: simulator Security Rules + uji baru (penyerang tanpa login, akun asing, Klien, OTP,
  kedaluwarsa izin, alur login/verifikasi/persetujuan, engine lengkap untuk Master & Klien).

**Lainnya**
- `npm run verify:cloud` login sebagai Master lewat `SR_EMAIL`/`SR_PASSWORD` (tetap baca-saja).
- `npm run hash:master` diganti `npm run rules:build`. Cache service worker dinaikkan ke `sr-studio-v4`.

**Tindakan dari Anda:** ikuti [Aktivasi login akun](./DEPLOY.md#aktivasi-login-akun-400--lakukan-berurutan).

### 3.0.0 — 2026-11-11 · Kolaborasi realtime & audit menyeluruh

**Realtime cloud**
- Semua input (BoQ, antrian kalkulator, isian kalkulator, jadwal & progres Kurva S, operasi Library) tersimpan
  otomatis dan tampil langsung di semua perangkat. Tombol "Sinkronkan" dihapus — tidak lagi diperlukan.
- Sinkronisasi per-field dengan merge 3 arah: dua orang yang mengedit item berbeda tidak saling menimpa;
  ketikan yang sedang berlangsung tidak tergeser data masuk.
- Offline-first: perubahan saat offline disimpan di perangkat (outbox) dan dikirim saat tersambung;
  Library tetap terbuka offline dari cache IndexedDB.
- Indikator status di bar atas + **Pusat Sinkronisasi**: siapa yang online, proyek apa yang dibuka, log aktivitas.
- Draf otomatis: pekerjaan yang belum disimpan langsung terlihat di Library dengan lencana "Draf".
- Jadwal/Kurva S kini **per proyek** (sebelumnya satu jadwal dipakai semua proyek dan tidak tersinkron).
- Riwayat versi: 5 slot manual + 5 cadangan otomatis sebelum sesi edit. Sampah: proyek terhapus dapat dipulihkan 30 hari.

**Data lama dipertahankan**
- Migrasi otomatis & idempoten dari data versi 2 (cloud + Library lokal tiap perangkat). Data versi 2 tidak diubah
  dan tetap menjadi cadangan. Diverifikasi: 6 proyek + seluruh revisi identik (total, item, volume).
- Salinan kerja lokal yang berbeda dari cloud tidak pernah menimpa proyek bersama — dijadikan draf terpisah.
- Area kerja lama yang isinya identik dengan proyek tersimpan disambungkan kembali ke proyeknya (isian kalkulator
  di perangkat ikut terunggah) — tidak membuat draf kembar. Perangkat menunggu bila migrasi sedang dikerjakan perangkat lain.

**Keamanan**
- Master Code tidak lagi tampil di halaman depan dan tidak ada di bundle (verifikasi hash PBKDF2).
- Kode OTP: hanya hash yang disimpan di cloud, sekali pakai lewat transaksi atomik, kedaluwarsa 30 menit,
  terkunci setelah 5 kali salah. OTP "algoritmik" yang bisa dihitung siapa pun dihapus.
- Unggah cadangan ke layanan publik pihak ketiga (`restful-api.dev`) dan QR yang menyematkan seluruh Library
  ke URL dihapus. Impor data lewat tautan `#sync=` (bisa menimpa Library) dihapus.
- Header keamanan (CSP, anti-clickjacking, dsb.) + `database.rules.json`.

**Perbaikan bug**
- Luas bangunan per unit hilang setiap halaman dimuat ulang & tidak ikut tersimpan ke Library.
- Komparasi proyek: biaya/m² selalu 0 dan tipologi dinding bersama tidak pernah terdeteksi (nama field salah).
- Ekspor Excel dari Library memakai jadwal proyek lain.
- Kotak OTP tidak bisa ditempel (paste); verifikasi ganda saat auto-submit.
- Toast error tampil sebagai "Informasi"; toast baru bisa terhapus oleh timer toast lama.
- Kelas Tailwind yang tidak pernah terdefinisi (`xs:`, `shadow-xs`, `ml-8.5`, animasi modal, dll.) kini aktif.
- Aset lama yang hilang setelah deploy dialihkan ke `index.html` (layar error) → kini muat ulang otomatis.

**Kualitas kode & performa**
- BoQContext 1.555 baris dipecah: transisi state murni (`boqActions`), engine sinkronisasi tanpa React, driver.
- ESLint 364 masalah → 0 (`--max-warnings 0`). Unit test 18 → 109 (termasuk simulasi multi-perangkat & offline).
- Bundle awal 595 kB → 230 kB + React 143 kB (gzip 187 kB → 111 kB); xlsx & Firebase dimuat saat dibutuhkan.
- Dependensi tak terpakai dibuang; peringatan keamanan dependensi produksi 5 → 1 (xlsx, hanya dipakai menulis file).

**Tindakan dari Anda (sekali saja)**
1. Terapkan `database.rules.json` di Firebase Console → Realtime Database → Rules.
2. Ganti Master Code: `npm run hash:master -- <kode-baru>` → set `VITE_MASTER_CODE_HASH` di Vercel → Redeploy.

### 2.0.0 — 2026-09-28 · Kalkulator per Library + PWA
- Isian kalkulator tersimpan per proyek Library; migrasi otomatis isian lama.
- PWA: manifest, ikon, dan service worker (cache offline app shell + aset).

### 2026-09-26 · Audit bug
- Pemulihan `getInitialSchedule`/`getInitialRole`, perbaikan rules-of-hooks pada modal jadwal, kunci jadwal ekspor
  Excel, sambungan lewatan 40D pada tulangan > 12 m, `parseNum` menerima koma desimal.
