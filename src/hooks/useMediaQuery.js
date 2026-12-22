import { useSyncExternalStore } from 'react';

/** true bila media query cocok (mengikuti perubahan ukuran layar). */
export function useMediaQuery(query) {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window === 'undefined' || !window.matchMedia) return () => {};
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false),
    () => false
  );
}

/** Layar HP (di bawah breakpoint `sm` Tailwind). */
export const PHONE_QUERY = '(max-width: 639px)';
