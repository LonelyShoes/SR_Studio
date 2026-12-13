/**
 * Menghasilkan `database.rules.json` dari `src/services/cloud/rulesSpec.js`.
 *
 *   npm run rules:build
 *
 * Berkas hasilnya diterapkan MANUAL di Firebase Console → Realtime Database → Rules → Publish
 * (atau `firebase deploy --only database`). Skrip ini tidak menghubungi Firebase sama sekali.
 */
import { writeFileSync } from 'node:fs';
import { rulesJson } from '../src/services/cloud/rulesSpec.js';

const target = new URL('../database.rules.json', import.meta.url);
writeFileSync(target, rulesJson());
console.log('database.rules.json diperbarui. Terapkan lewat Firebase Console → Realtime Database → Rules.');
