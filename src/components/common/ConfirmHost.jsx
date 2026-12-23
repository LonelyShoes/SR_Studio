import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, HelpCircle } from 'lucide-react';
import { currentConfirm, settleConfirm, subscribeConfirm } from '../../utils/confirm';

/** Menampilkan permintaan dari utils/confirm.js. Dipasang sekali di App. */
export function ConfirmHost() {
  const request = useSyncExternalStore(subscribeConfirm, currentConfirm);
  return request ? <ConfirmCard key={request.id} request={request} /> : null;
}

function ConfirmCard({ request }) {
  const { id, title, message, confirmLabel, cancelLabel, danger, copyValue } = request;
  const cardRef = useRef(null);
  const initialRef = useRef(null);

  useEffect(() => {
    const previous = document.activeElement;
    initialRef.current?.focus();
    initialRef.current?.select?.();

    // Fase capture: tombol tidak boleh sampai ke jendela di belakang (Esc menutupnya, Ctrl+Z membatalkan edit).
    const onKey = (event) => {
      event.stopImmediatePropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        settleConfirm(id, false);
      } else if (event.key === 'Enter' && event.repeat) {
        event.preventDefault(); // Enter yang masih tertahan dari tombol pembuka
      } else if (event.key === 'Tab') {
        const stops = [...cardRef.current.querySelectorAll('button, input')];
        const at = stops.indexOf(document.activeElement);
        event.preventDefault();
        stops[(at + (event.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      if (previous?.isConnected) previous.focus?.();
    };
  }, [id]);

  const Icon = danger ? AlertTriangle : HelpCircle;
  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-4 bg-slate-950/70 no-print"
      onClick={(event) => event.target === event.currentTarget && settleConfirm(id, false)}
    >
      <div
        ref={cardRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby={message ? 'confirm-message' : undefined}
        className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-2xl bg-white p-5 text-paper-900 shadow-2xl"
      >
        <div className="flex items-start gap-3">
          <Icon className={`w-5 h-5 mt-0.5 shrink-0 ${danger ? 'text-red-600' : 'text-blueprint-600'}`} aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h2 id="confirm-title" className="text-base font-bold break-words">{title}</h2>
            {message && <p id="confirm-message" className="mt-1.5 text-sm leading-relaxed text-paper-700 whitespace-pre-line break-words">{message}</p>}
            {copyValue && (
              <input
                ref={initialRef}
                readOnly
                value={copyValue}
                aria-label="Teks untuk disalin"
                className="mt-3 w-full rounded-lg border border-paper-300 px-3 py-2 text-sm font-mono"
              />
            )}
          </div>
        </div>
        <div className="mt-5 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          {cancelLabel && (
            <button
              ref={danger ? initialRef : undefined}
              type="button"
              onClick={() => settleConfirm(id, false)}
              className="px-4 py-2 rounded-xl border border-paper-300 bg-white hover:bg-paper-100 text-sm font-semibold"
            >
              {cancelLabel}
            </button>
          )}
          <button
            ref={danger || copyValue ? undefined : initialRef}
            type="button"
            data-confirm-ok
            onClick={() => settleConfirm(id, true)}
            className={`px-4 py-2 rounded-xl text-white text-sm font-semibold ${danger ? 'bg-red-700 hover:bg-red-800' : 'bg-blueprint-600 hover:bg-blueprint-700'}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
