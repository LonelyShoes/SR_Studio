import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/** `version.json` di akar build: dibandingkan aplikasi yang sedang terbuka untuk mendeteksi rilis baru. */
function versionFile() {
  return {
    name: 'sr-studio-version-file',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: `${JSON.stringify({ version: pkg.version })}\n` });
    },
  };
}

/** Memisahkan pustaka pihak ketiga yang besar agar cache browser tetap berlaku antar rilis. */
function vendorChunk(id) {
  if (!id.includes('node_modules')) return undefined;
  if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'vendor-react';
  if (/[\\/]node_modules[\\/](firebase|@firebase)[\\/]/.test(id)) return 'vendor-firebase';
  return undefined;
}

export default defineConfig({
  base: './',
  plugins: [react(), versionFile()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  server: {
    host: true,
    port: 3000,
    open: true,
  },
  preview: {
    port: 4173,
    open: false,
  },
  build: {
    // Chunk besar yang dimuat malas: xlsx (~500 kB, saat impor/ekspor Excel) dan pratinjau 3D three.js (~610 kB,
    // saat kalkulator struktur dibuka). Bundel awal tetap kecil, jadi batas peringatan dinaikkan untuk keduanya.
    chunkSizeWarningLimit: 650,
    rollupOptions: {
      output: {
        manualChunks: vendorChunk,
      },
    },
  },
});
