import React from 'react';
import { contactLine } from '../../utils/company';
import { logoSrc } from '../../hooks/useCompanyProfile';

/**
 * Kop surat dari profil perusahaan (dipakai SPH, jadwal, BOM/SPO, laporan lapangan).
 * `aside`: isi kanan (mis. label dokumen) — teks perusahaan lalu rata kiri di samping logo.
 */
export function Letterhead({ company, aside = null, compact = false }) {
  const contacts = contactLine(company);
  const logo = (
    <img
      src={logoSrc(company)}
      alt={`Logo ${company.name}`}
      onError={(event) => {
        event.currentTarget.onerror = null;
        event.currentTarget.src = '/icon.png';
      }}
      className={`${compact ? 'w-12 h-12' : 'w-14 h-14 sm:w-16 sm:h-16'} object-contain rounded shrink-0`}
    />
  );
  const text = (
    <>
      <h1 className={`font-heading font-black tracking-tight text-slate-950 uppercase leading-none ${compact ? 'text-base sm:text-lg' : 'text-xl sm:text-2xl'}`}>{company.name}</h1>
      {company.tagline && <p className="text-[10px] sm:text-[11px] font-bold tracking-wide text-slate-800 uppercase mt-0.5">{company.tagline}</p>}
      {company.description && <p className="text-[9.5px] sm:text-[10px] text-slate-600 leading-tight mt-0.5">{company.description}</p>}
      {contacts && <p className="text-[8.5px] sm:text-[9.5px] font-mono text-slate-600 mt-0.5">{contacts}</p>}
    </>
  );
  return (
    <div className="pb-2 border-b-2 border-slate-950" data-letterhead>
      {aside ? (
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {logo}
            <div className="min-w-0">{text}</div>
          </div>
          <div className="text-right shrink-0">{aside}</div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3">
          {logo}
          <div className="text-right flex-1 pl-2 min-w-0">{text}</div>
        </div>
      )}
      <div className="mt-1.5 pt-0.5 border-t border-slate-950" />
    </div>
  );
}
