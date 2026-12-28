/**
 * Penulis .xlsx bergaya. SheetJS edisi komunitas membuang gaya sel (huruf, garis, warna, perataan) saat menulis,
 * jadi lembar kerja disusun dengan SheetJS lalu ditulis di sini.
 *
 * Tambahan pada worksheet SheetJS:
 *   sel.s        { bold, italic, size, fill: 'RRGGBB', h, v, wrap, border }
 *   ws['!page']  { landscape, titleRow, freeze: { row, col }, footer }   (titleRow = nomor baris Excel yang diulang saat cetak;
 *                freeze = jumlah baris/kolom yang dibekukan)
 *   ws['!rows']  [{ hpt }]
 */

const FONT = 'Calibri';
const FONT_SIZE = 12;
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const esc = (value) =>
  String(value)
    // Karakter kendali tidak sah di XML dan membuat Excel menolak berkas.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Memberi gaya pada rentang sel (indeks mulai 0), membuat sel kosong bila perlu agar garis tabel utuh. */
export function styleRange(XLSX, ws, r1, c1, r2, c2, style) {
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) {
      const ref = XLSX.utils.encode_cell({ r, c });
      if (!ws[ref]) ws[ref] = { t: 's', v: '' };
      ws[ref].s = { ...ws[ref].s, ...style };
    }
  }
  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
  range.e.r = Math.max(range.e.r, r2);
  range.e.c = Math.max(range.e.c, c2);
  ws['!ref'] = XLSX.utils.encode_range(range);
}

/** Menggabungkan sel (indeks mulai 0). Rentang satu sel diabaikan karena Excel menganggapnya rusak. */
export function mergeRange(ws, r1, c1, r2, c2) {
  if (r1 === r2 && c1 === c2) return;
  (ws['!merges'] ||= []).push({ s: { r: r1, c: c1 }, e: { r: r2, c: c2 } });
}

function createStyles() {
  const table = (first) => {
    const list = [...first];
    return { list, add: (xml) => (list.includes(xml) ? list.indexOf(xml) : list.push(xml) - 1) };
  };
  const font = ({ bold, italic, size } = {}) => `<font>${bold ? '<b/>' : ''}${italic ? '<i/>' : ''}<sz val="${size || FONT_SIZE}"/><name val="${FONT}"/><family val="2"/></font>`;
  const side = (name) => `<${name} style="thin"><color auto="1"/></${name}>`;
  const fonts = table([font()]);
  const fills = table(['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>']);
  const borders = table(['<border><left/><right/><top/><bottom/><diagonal/></border>']);
  const formats = table([]);
  const xfs = table(['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>']);

  return {
    index(style = {}, z) {
      const fontId = fonts.add(font(style));
      const fillId = style.fill ? fills.add(`<fill><patternFill patternType="solid"><fgColor rgb="FF${style.fill}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
      const borderId = style.border ? borders.add(`<border>${['left', 'right', 'top', 'bottom'].map(side).join('')}<diagonal/></border>`) : 0;
      const numFmtId = z && z !== 'General' ? 164 + formats.add(z) : 0;
      const align = [style.h && `horizontal="${style.h}"`, style.v && `vertical="${style.v}"`, style.wrap && 'wrapText="1"'].filter(Boolean).join(' ');
      return xfs.add(
        `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"${align ? ` applyAlignment="1"><alignment ${align}/></xf>` : '/>'}`
      );
    },
    xml() {
      const group = (tag, list) => `<${tag} count="${list.length}">${list.join('')}</${tag}>`;
      const numFmts = formats.list.length ? group('numFmts', formats.list.map((z, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(z)}"/>`)) : '';
      return `${HEAD}<styleSheet xmlns="${NS}">${numFmts}${group('fonts', fonts.list)}${group('fills', fills.list)}${group('borders', borders.list)}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${group('cellXfs', xfs.list)}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    },
  };
}

function cellXml(ref, cell, styles, strings) {
  const s = styles.index(cell.s, cell.z);
  const open = `<c r="${ref}"${s ? ` s="${s}"` : ''}`;
  const isNumber = typeof cell.v === 'number';
  const value = isNumber ? (Number.isFinite(cell.v) ? `<v>${cell.v}</v>` : '') : '';
  if (cell.f) return isNumber ? `${open}><f>${esc(cell.f)}</f>${value}</c>` : `${open} t="str"><f>${esc(cell.f)}</f><v>${esc(cell.v ?? '')}</v></c>`;
  if (isNumber) return value ? `${open}>${value}</c>` : `${open}/>`;
  // Sel teks kosong tanpa gaya tidak ditulis, supaya teks di kirinya boleh meluber.
  if (cell.v === '' || cell.v === null || cell.v === undefined) return s ? `${open}/>` : '';
  const text = String(cell.v);
  if (!strings.has(text)) strings.set(text, strings.size);
  return `${open} t="s"><v>${strings.get(text)}</v></c>`;
}

function sheetXml(XLSX, ws, styles, strings, active) {
  const { encode_cell: at, encode_range: encodeRange, decode_range: decodeRange } = XLSX.utils;
  const range = decodeRange(ws['!ref'] || 'A1');
  const page = ws['!page'] || {};
  const rows = [];
  for (let r = 0; r <= range.e.r; r++) {
    let cells = '';
    for (let c = 0; c <= range.e.c; c++) {
      const ref = at({ r, c });
      if (ws[ref]) cells += cellXml(ref, ws[ref], styles, strings);
    }
    const height = ws['!rows']?.[r]?.hpt;
    if (cells || height) rows.push(`<row r="${r + 1}"${height ? ` ht="${height}" customHeight="1"` : ''}>${cells}</row>`);
  }

  let pane = '';
  const { row = 0, col = 0 } = page.freeze || {};
  if (row || col) {
    const name = row && col ? 'bottomRight' : row ? 'bottomLeft' : 'topRight';
    pane = `<pane${col ? ` xSplit="${col}"` : ''}${row ? ` ySplit="${row}"` : ''} topLeftCell="${at({ r: row, c: col })}" activePane="${name}" state="frozen"/><selection pane="${name}"/>`;
  }
  const cols = (ws['!cols'] || []).map(({ wch }, i) => `<col min="${i + 1}" max="${i + 1}" width="${wch}" customWidth="1"/>`).join('');
  const merges = (ws['!merges'] || []).map((m) => `<mergeCell ref="${encodeRange(m)}"/>`);
  // Di kepala/kaki halaman "&" adalah kode; "&&" mencetak tanda & biasa.
  const footer = `&L&9${String(page.footer || '').replace(/&/g, '&&').slice(0, 120)}&R&9Halaman &P dari &N`;

  return `${HEAD}<worksheet xmlns="${NS}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="${encodeRange(range)}"/><sheetViews><sheetView${active ? ' tabSelected="1"' : ''} workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15.75"/>${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${rows.join('')}</sheetData>${merges.length ? `<mergeCells count="${merges.length}">${merges.join('')}</mergeCells>` : ''}<printOptions horizontalCentered="1"/><pageMargins left="0.5" right="0.5" top="0.6" bottom="0.7" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${page.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>${esc(footer)}</oddFooter></headerFooter></worksheet>`;
}

/**
 * @param {object} XLSX modul SheetJS
 * @param {Array<{ name: string, ws: object }>} sheets
 * @returns {Uint8Array} isi berkas .xlsx
 */
export function writeStyledXlsx(XLSX, sheets) {
  const styles = createStyles();
  const strings = new Map();
  const parts = sheets.map(({ ws }, i) => sheetXml(XLSX, ws, styles, strings, i === 0));
  const each = (fn) => sheets.map(fn).join('');
  const names = each(({ name, ws }, i) => {
    const row = ws['!page']?.titleRow;
    return row ? `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${esc(`'${name.replace(/'/g, "''")}'!$${row}:$${row}`)}</definedName>` : '';
  });
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

  const files = {
    '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/>${each((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}.worksheet+xml"/>`)}<Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="${type}.sharedStrings+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${PKG_REL}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets>${each(({ name }, i) => `<sheet name="${esc(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)}</sheets>${names ? `<definedNames>${names}</definedNames>` : ''}</workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PKG_REL}">${each((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId${sheets.length + 2}" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
    'xl/sharedStrings.xml': `<sst xmlns="${NS}" uniqueCount="${strings.size}">${[...strings.keys()].map((text) => `<si><t xml:space="preserve">${esc(text)}</t></si>`).join('')}</sst>`,
  };

  const encoder = new TextEncoder();
  const zip = XLSX.CFB.utils.cfb_new();
  const add = (path, xml) => XLSX.CFB.utils.cfb_add(zip, `/${path}`, encoder.encode(xml));
  for (const [path, xml] of Object.entries(files)) add(path, HEAD + xml);
  add('xl/styles.xml', styles.xml());
  parts.forEach((xml, i) => add(`xl/worksheets/sheet${i + 1}.xml`, xml));
  return new Uint8Array(XLSX.CFB.write(zip, { type: 'array', fileType: 'zip', compression: true }));
}

/** Mengunduh isi berkas .xlsx di browser. */
export function downloadXlsx(bytes, fileName) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
