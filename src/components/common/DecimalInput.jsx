import React, { useEffect, useRef, useState } from 'react';

/**
 * Mengurai angka ketikan pengguna Indonesia:
 *   "0,025" → 0.025   "1.748,75" → 1748.75   "145.000" → 145000   "0.5" → 0.5
 * Mengembalikan null untuk teks yang belum menjadi angka (mis. "" atau "-").
 */
export function parseDecimal(raw) {
  let text = String(raw ?? '').replace(/\s|Rp/gi, '');
  if (!text) return null;
  if (text.includes(',')) text = text.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, '');
  if (!/^-?\d*\.?\d*$/.test(text) || text === '.' || text === '-') return null;
  const value = parseFloat(text);
  return Number.isFinite(value) ? value : null;
}

export function formatDecimal(value, maxDigits = 6) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '';
  return number.toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: maxDigits });
}

/**
 * Kolom angka desimal yang ramah ketikan: teks mentah dipertahankan selama fokus (sehingga "0,0"
 * tidak berubah menjadi "0"), nilai angka dikirim lewat `onValue` setiap kali ketikan valid,
 * dan tampilan dirapikan saat fokus lepas.
 */
export function DecimalInput({ value, onValue, maxDigits = 6, min = 0, className = '', ...rest }) {
  const [text, setText] = useState(() => formatDecimal(value, maxDigits));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(formatDecimal(value, maxDigits));
  }, [value, maxDigits]);

  return (
    <input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={text}
      onFocus={(event) => {
        focused.current = true;
        event.target.select();
      }}
      onBlur={() => {
        focused.current = false;
        setText(formatDecimal(value, maxDigits));
      }}
      onChange={(event) => {
        setText(event.target.value);
        const parsed = parseDecimal(event.target.value);
        if (parsed !== null) onValue(Math.max(min, parsed));
        else if (event.target.value.trim() === '') onValue(min);
      }}
      className={className}
      {...rest}
    />
  );
}
