# Uji browser (e2e)

Menguji UI setelah login di browser sungguhan tanpa menyentuh Firebase produksi: build **harness**
(`VITE_E2E_HARNESS=1`) mengganti Firebase dengan server memori + simulator Security Rules + akun tiruan
(`?as=master|editor|viewer|lapangan`). Data awal: Proyek A & B, pengecualian akses per proyek (lihat
`src/services/cloud/testing/e2eHarness.js`).

```bash
npm run test:e2e                      # build harness + 16 suite
npm run test:e2e -- search collab     # suite tertentu
npm run test:e2e -- --no-build roles  # pakai build yang ada (dist-e2e/)
E2E_CHANNEL=chrome npm run test:e2e   # browser lain (bawaan: msedge; "bundled" = Chromium unduhan playwright)
E2E_HEADED=1 npm run test:e2e -- documents
```

- Tiap suite menjalankan server statis sendiri (port 4179–4198) yang meniru `vercel.json` **tanpa CSP** (simulator aturan
  memakai `new Function`). CSP produksi diuji terpisah di `npm run check` (build) dan secara manual.
- Tiap halaman harness punya server memori sendiri: "pengguna lain" disimulasikan dengan menulis ke
  `globalThis.__SR_E2E__.server` sambil mematikan `server.rules` sementara.
- Tangkapan layar, unduhan, dan berkas uji ditulis ke `e2e/.tmp/` (diabaikan git; diunggah CI sebagai artefak bila gagal).
- CI (`.github/workflows/ci.yml`) menjalankan semua suite dengan Google Chrome bawaan runner (`E2E_CHANNEL=chrome`).
