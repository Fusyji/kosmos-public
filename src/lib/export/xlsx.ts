/**
 * Generador XLSX mínimo, sin dependencias (EXPORT E01).
 *
 * Decisiones de formato (documentadas en docs/fase-export-e01.md):
 *  - ZIP con entradas ALMACENADAS (sin compresión): válido, determinista y
 *    usable tanto en el servidor (Node) como en el navegador (modo demo),
 *    sin zlib ni librerías externas.
 *  - Texto como `inlineStr`: una celda de texto NUNCA se interpreta como
 *    fórmula, ni siquiera si empieza por "=". Aun así, los valores de texto
 *    se sanean antes de escribir (ver `safeText`).
 *  - Números como `<v>` en su forma entera exacta: los importes viajan en
 *    unidades menores (enteros), representables sin pérdida en IEEE-754
 *    hasta 2^53 (el dominio acota a 10^12).
 */

/** Formato visual de una columna (EXPORT E03: presentación sin perder datos). */
export type CellFormat = "text" | "number" | "money" | "date" | "id";

export type Column = { header: string; width?: number; format?: CellFormat };
export type Sheet = { name: string; columns: Column[]; rows: (string | number)[][]; filter?: boolean };
export type Cell = string | number;

/** Estilos de celda (índices en cellXfs de styles.xml). */
const STYLE = {
  default: 0,
  header: 1,
  band: 2,
  id: 3,
  bandId: 4,
  number: 5,
  bandNumber: 6,
  money: 7,
  bandMoney: 8,
  date: 9,
  bandDate: 10,
  key: 11, // etiqueta del resumen (negrita)
} as const;

function styleFor(format: CellFormat | undefined, band: boolean): number {
  switch (format) {
    case "id":
      return band ? STYLE.bandId : STYLE.id;
    case "number":
      return band ? STYLE.bandNumber : STYLE.number;
    case "money":
      return band ? STYLE.bandMoney : STYLE.money;
    case "date":
      return band ? STYLE.bandDate : STYLE.date;
    default:
      return band ? STYLE.band : STYLE.default;
  }
}

const XML_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };

export function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => XML_ESCAPES[c]);
}

/**
 * Inyección de fórmulas: si un texto empieza por un carácter que Excel podría
 * interpretar como fórmula al teclearlo, se antepone un apóstrofo. Con celdas
 * inlineStr no hay evaluación posible; esto es defensa en profundidad.
 */
export function safeText(value: string): string {
  if (!value) return value;
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

/** Nombres de hooma válidos para Excel: sin []:*?/\ y como máximo 31 caracteres. */
export function safeSheetName(name: string): string {
  const limpio = name.replace(/[\\/?*[\]:]/g, " ").trim();
  return (limpio || "Hoja").slice(0, 31);
}

// ---------------------------------------------------------------- CRC-32 (ZIP) --

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// ------------------------------------------------------------------ ZIP (STORED) --

type ZipEntry = { name: string; data: Uint8Array };

function u16(view: DataView, offset: number, value: number) {
  view.setUint16(offset, value, true);
}
function u32(view: DataView, offset: number, value: number) {
  view.setUint32(offset, value, true);
}

function localEntry(name: string, data: Uint8Array, crc: number): Uint8Array {
  const nameBytes = new TextEncoder().encode(name);
  const out = new Uint8Array(30 + nameBytes.length + data.length);
  const view = new DataView(out.buffer);
  u32(view, 0, 0x04034b50); // firma local file header
  u16(view, 4, 20); // versión necesaria
  u16(view, 6, 0x0800); // bandera: nombres en UTF-8
  u16(view, 8, 0); // método 0 = almacenado
  u16(view, 10, 0); // hora
  u16(view, 12, 0x2151); // fecha fija (01/01/2026): salida determinista
  u32(view, 14, crc);
  u32(view, 18, data.length);
  u32(view, 22, data.length);
  u16(view, 26, nameBytes.length);
  u16(view, 28, 0); // sin campos extra
  out.set(nameBytes, 30);
  out.set(data, 30 + nameBytes.length);
  return out;
}

function centralEntry(name: string, data: Uint8Array, crc: number, offset: number): Uint8Array {
  const nameBytes = new TextEncoder().encode(name);
  const out = new Uint8Array(46 + nameBytes.length);
  const view = new DataView(out.buffer);
  u32(view, 0, 0x02014b50); // firma central directory header
  u16(view, 4, 20); // versión que creó
  u16(view, 6, 20); // versión necesaria
  u16(view, 8, 0x0800);
  u16(view, 10, 0);
  u16(view, 12, 0);
  u16(view, 14, 0x2151);
  u32(view, 16, crc);
  u32(view, 20, data.length);
  u32(view, 24, data.length);
  u16(view, 28, nameBytes.length);
  u16(view, 30, 0); // extra
  u16(view, 32, 0); // comentario
  u16(view, 34, 0); // disco
  u16(view, 36, 0); // atributos internos
  u32(view, 38, 0); // atributos externos
  u32(view, 42, offset);
  out.set(nameBytes, 46);
  return out;
}

function eocd(count: number, centralSize: number, centralOffset: number): Uint8Array {
  const out = new Uint8Array(22);
  const view = new DataView(out.buffer);
  u32(view, 0, 0x06054b50);
  u16(view, 4, 0); // disco
  u16(view, 6, 0); // disco del central
  u16(view, 8, count);
  u16(view, 10, count);
  u32(view, 12, centralSize);
  u32(view, 16, centralOffset);
  u16(view, 20, 0); // comentario
  return out;
}

function zip(entries: ZipEntry[]): Uint8Array<ArrayBuffer> {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const crc = crc32(entry.data);
    const local = localEntry(entry.name, entry.data, crc);
    locals.push(local);
    centrals.push(centralEntry(entry.name, entry.data, crc, offset));
    offset += local.length;
  }
  const centralSize = centrals.reduce((n, c) => n + c.length, 0);
  const total = offset + centralSize + 22;
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const part of [...locals, ...centrals, eocd(entries.length, centralSize, offset)]) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out;
}

// ------------------------------------------------------------------- XML del libro --

function colRef(index: number): string {
  let n = index + 1;
  let ref = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    ref = String.fromCharCode(65 + rem) + ref;
    n = Math.floor((n - 1) / 26);
  }
  return ref;
}

function cellXml(ref: string, value: Cell, style: number = STYLE.default): string {
  const attr = style === STYLE.default ? "" : ` s="${style}"`;
  if (typeof value === "number" && Number.isFinite(value)) {
    // Entero exacto (los importes del dominio son enteros en unidades menores).
    return `<c r="${ref}"${attr}><v>${Number.isInteger(value) ? value : String(value)}</v></c>`;
  }
  return `<c r="${ref}"${attr} t="inlineStr"><is><t xml:space="preserve">${escapeXml(safeText(String(value)))}</t></is></c>`;
}

function sheetXml(sheet: Sheet): string {
  const widths = sheet.columns
    .map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.min(Math.max(c.width ?? 14, 8), 60)}" customWidth="1"/>`)
    .join("");
  const header = sheet.columns
    .map((c, i) => `<c r="${colRef(i)}1" s="1" t="inlineStr"><is><t xml:space="preserve">${escapeXml(safeText(c.header))}</t></is></c>`)
    .join("");
  const rows = sheet.rows
    .map((row, r) => {
      const band = r % 2 === 1; // alternancia suave
      const cells = sheet.columns
        .map((c, i) => cellXml(`${colRef(i)}${r + 2}`, row[i] ?? "", styleFor(c.format, band)))
        .join("");
      return `<row r="${r + 2}">${cells}</row>`;
    })
    .join("");
  // Filtros solo en hojas tabulares con registros (nunca en el resumen).
  const autoFilter =
    sheet.filter && sheet.rows.length > 0
      ? `<autoFilter ref="A1:${colRef(sheet.columns.length - 1)}${sheet.rows.length + 1}"/>`
      : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><cols>${widths}</cols><sheetData><row r="1">${header}</row>${rows}</sheetData>${autoFilter}</worksheet>`;
}

/** Estilos: 0 = general, 1 = cabecera en negrita. */
const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0"/></numFmts><fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><sz val="10"/><color rgb="FF6B7280"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF1F2937"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F2937"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF3F4F6"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFD1D5DB"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="12"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right"/></xf><xf numFmtId="164" fontId="0" fillId="3" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1" applyAlignment="1"><alignment horizontal="right"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="right"/></xf><xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1" applyAlignment="1"><alignment horizontal="right"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="center"/></xf><xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1" applyAlignment="1"><alignment horizontal="center"/></xf><xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function workbookXml(names: string[]): string {
  const sheets = names.map((n, i) => `<sheet name="${escapeXml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets}</sheets></workbook>`;
}

function workbookRels(count: number): string {
  const rels = Array.from({ length: count }, (_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}<Relationship Id="rId${count + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>{{SHEETS}}</Types>`;
const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * Lee una entrada del ZIP generado (utilidad para pruebas y verificación).
 * Devuelve su contenido como texto UTF-8, o null si no existe.
 */
export function readZipEntry(bytes: Uint8Array, name: string): string | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = bytes.length - 22;
  if (view.getUint32(eocd, true) !== 0x06054b50) return null;
  let cursor = view.getUint32(eocd + 16, true);
  while (view.getUint32(cursor, true) === 0x02014b50) {
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const entryName = new TextDecoder().decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    if (entryName === name) {
      const localOffset = view.getUint32(cursor + 42, true);
      const dataLen = view.getUint32(cursor + 20, true);
      const dataStart = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
      return new TextDecoder().decode(bytes.subarray(dataStart, dataStart + dataLen));
    }
    cursor += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

/** Construye el archivo .xlsx completo a partir de las hojas.
 *  El tipo preciso `Uint8Array<ArrayBuffer>` permite usarlo directamente como
 *  cuerpo de Response/Blob sin casts (TS 5.7+). */
export function buildXlsx(sheets: Sheet[]): Uint8Array<ArrayBuffer> {
  if (sheets.length === 0) throw new Error("Un libro necesita al menos una hoja");
  const safe = sheets.map((s) => ({ ...s, name: safeSheetName(s.name) }));
  const names = safe.map((s) => s.name);
  const sheetOverrides = safe
    .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
    .join("");
  const encoder = new TextEncoder();
  const entries: ZipEntry[] = [
    { name: "[Content_Types].xml", data: encoder.encode(CONTENT_TYPES.replace("{{SHEETS}}", sheetOverrides)) },
    { name: "_rels/.rels", data: encoder.encode(ROOT_RELS) },
    { name: "xl/workbook.xml", data: encoder.encode(workbookXml(names)) },
    { name: "xl/_rels/workbook.xml.rels", data: encoder.encode(workbookRels(safe.length)) },
    { name: "xl/styles.xml", data: encoder.encode(STYLES_XML) },
    ...safe.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: encoder.encode(sheetXml(s)) })),
  ];
  return zip(entries);
}
