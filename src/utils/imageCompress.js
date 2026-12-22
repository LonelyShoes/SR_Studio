/**
 * Kompresi foto di perangkat sebelum diunggah (laporan lapangan): sisi terpanjang dibatasi dan
 * disimpan sebagai JPEG data URL, kualitas diturunkan bertahap sampai di bawah batas ukuran.
 */

export const PHOTO_MAX_EDGE = 1280;
/** Batas panjang data URL (Security Rules menolak > 700.000 karakter). */
export const PHOTO_MAX_CHARS = 650000;

/** Ukuran baru yang muat dalam `maxEdge` dengan rasio tetap (tidak pernah memperbesar). */
export function fitSize(width, height, maxEdge = PHOTO_MAX_EDGE) {
  const w = Math.max(1, Math.round(Number(width) || 1));
  const h = Math.max(1, Math.round(Number(height) || 1));
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** Perkiraan ukuran byte dari data URL base64. */
export const dataUrlBytes = (dataUrl) => Math.round(((String(dataUrl).split(',')[1] || '').length * 3) / 4);

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('Berkas tidak bisa dibaca.'));
    reader.readAsDataURL(file);
  });
}

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      /* jatuh ke <img> */
    }
  }
  const url = await readAsDataUrl(file);
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Format gambar tidak didukung.'));
    image.src = url;
  });
}

/**
 * @param {File|Blob} file
 * @returns {Promise<{ dataUrl: string, w: number, h: number, size: number }>}
 */
export async function compressImage(file, { maxEdge = PHOTO_MAX_EDGE, quality = 0.75, maxChars = PHOTO_MAX_CHARS, type = 'image/jpeg' } = {}) {
  const png = type === 'image/png';
  if (!file || !/^image\//.test(file.type || '')) throw new Error('Berkas bukan gambar.');
  const source = await decode(file);
  const naturalW = source.naturalWidth || source.width;
  const naturalH = source.naturalHeight || source.height;
  let edge = maxEdge;
  let q = quality;
  try {
    for (let attempt = 0; attempt < 8; attempt++) {
      const { width, height } = fitSize(naturalW, naturalH, edge);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      // PNG mempertahankan latar transparan (logo, tanda tangan); JPEG diberi latar putih.
      if (!png) {
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
      }
      context.drawImage(source, 0, 0, width, height);
      const dataUrl = canvas.toDataURL(type, q);
      if (dataUrl.startsWith(`data:${type}`) && dataUrl.length <= maxChars) {
        return { dataUrl, w: width, h: height, size: dataUrlBytes(dataUrl) };
      }
      if (!png && q > 0.5) q = Math.round((q - 0.12) * 100) / 100;
      else edge = Math.round(edge * 0.8);
    }
  } finally {
    if (typeof source.close === 'function') source.close();
  }
  throw new Error('Foto terlalu besar untuk dikompresi.');
}
