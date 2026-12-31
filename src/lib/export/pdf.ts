/**
 * EXPORT E02 — Generador PDF con tablas, paginación y encabezados repetidos.
 *
 * Capa fina sobre pdf-lib (pura JS, sin dependencias nativas, funciona en
 * Node y navegador). Proporciona:
 *  - Páginas A4 con márgenes, encabezado y pie (numeración).
 *  - Tablas con cabecera repetida al cambiar de página.
 *  - Secciones con título.
 *  - Texto seguro: sin evaluación de fórmulas (no aplica en PDF, pero se
 *    escapan caracteres de control para robustez).
 *
 * Sin lógica de dominio ni dependencia de AppData.
 */

import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from "pdf-lib";

// ── Constantes de diseño (A4 portrait) ──────────────────────────────────────

const A4_W = 595.28;
const A4_H = 841.89;
const MARGIN_TOP = 60;
const MARGIN_BOTTOM = 50;
const MARGIN_LEFT = 40;
const MARGIN_RIGHT = 40;
const CONTENT_W = A4_W - MARGIN_LEFT - MARGIN_RIGHT;

const FONT_SIZE_TITLE = 16;
const FONT_SIZE_SECTION = 12;
const FONT_SIZE_BODY = 8;
const FONT_SIZE_HEADER = 8.5;
const FONT_SIZE_FOOTER = 7;

const LINE_HEIGHT = 13;
const LINE_H_BODY = FONT_SIZE_BODY * 1.3; // alto de línea del texto envuelto
const LINE_HEADER = FONT_SIZE_HEADER * 1.25; // alto de línea en cabeceras
const CELL_VPAD = 2; // relleno vertical de celda
const SECTION_GAP = 22;
const TABLE_HEADER_HEIGHT = 16;
const ROW_HEIGHT = 14; // alto mínimo de fila (compatibilidad)
const CELL_PAD = 3;

/** Colores del diseño KOSMOS. */
const COLOR_PRIMARY = rgb(0.12, 0.12, 0.14);
const COLOR_HEADER_BG = rgb(0.94, 0.94, 0.96);
const COLOR_HEADER_TEXT = rgb(0.15, 0.15, 0.2);
const COLOR_BODY = rgb(0.2, 0.2, 0.22);
const COLOR_LIGHT = rgb(0.45, 0.45, 0.5);
const COLOR_LINE = rgb(0.85, 0.85, 0.88);
const COLOR_ON_BAND = rgb(1, 1, 1);
const COLOR_BAND = rgb(0.12, 0.12, 0.14);
const COLOR_BOX = rgb(0.97, 0.97, 0.98);

// ── Tipos públicos ──────────────────────────────────────────────────────────

export type PdfColumn = { header: string; width: number; align?: "left" | "right"; /** No debe partirse (fechas, importes, monedas). */ atomic?: boolean };
export type PdfRow = string[];
export type PdfTable = { columns: PdfColumn[]; rows: PdfRow[]; /** Anchos calculados con métricas reales de fuente (anexos densos). */ adaptive?: boolean };
export type PdfSection = { title: string; tables: PdfTable[]; emptyText?: string };

export type PdfSummaryPair = { label: string; value: string };

export type PdfDocOptions = {
  title: string;
  /** Marca de la cabecera (identidad visual). */
  brand?: string;
  subtitle?: string;
  headerRight?: string;
  footerLeft?: string;
  /** Resumen inicial legible (se muestra en una cuadícula de dos columnas). */
  summary?: PdfSummaryPair[];
  /** Notas breves bajo el resumen. */
  notes?: string[];
  sections: PdfSection[];
};

// ── Utilidades ──────────────────────────────────────────────────────────────

/**
 * Caracteres que WinAnsiEncoding define en el rango 0x80–0x9F (el resto de ese
 * rango está sin asignar y no puede representarse con Helvetica).
 */
const WINANSI_EXTRA = new Set([
  "\u20AC", "\u201A", "\u0192", "\u201E", "\u2026", "\u2020", "\u2021", "\u02C6", "\u2030", "\u0160", "\u2039", "\u0152", "\u017D",
  "\u2018", "\u2019", "\u201C", "\u201D", "\u2022", "\u2013", "\u2014", "\u02DC", "\u2122", "\u0161", "\u203A", "\u0153", "\u017E", "\u0178",
]);

/**
 * Sustituye cada carácter no representable en WinAnsi por un marcador textual
 * REVERSIBLE `[U+XXXX]` (p. ej. `[U+1F9FE]`): nunca se pierde información y la
 * exportación jamás falla por Unicode. Ver `decodePdfPlaceholders`.
 */
export function toWinAnsiSafe(text: string): string {
  let out = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if ((cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff) || WINANSI_EXTRA.has(ch)) {
      out += ch;
      continue;
    }
    out += `[U+${cp.toString(16).toUpperCase().padStart(4, "0")}]`;
  }
  return out;
}

/** Invierte `toWinAnsiSafe`: recupera los caracteres originales. */
export function decodePdfPlaceholders(text: string): string {
  return text.replace(/\[U\+([0-9A-Fa-f]{4,6})\]/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)));
}

/**
 * Sanea texto del usuario para el PDF: elimina caracteres de control (los saltos
 * y tabulaciones pasan a espacio) y aplica `toWinAnsiSafe`. NO trunca: el
 * contenido íntegro se conserva y el motor se encarga del ajuste de línea.
 */
export function safePdfText(value: string): string {
  const clean = value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "").replace(/[\r\n\t]+/g, " ");
  return toWinAnsiSafe(clean);
}

/** Envuelve texto al ancho disponible (por palabras; por caracteres si una palabra no cabe). */
export function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  // Saneado aquí (última línea de defensa): pdf-lib LANZA si el texto contiene
  // caracteres fuera de WinAnsi, así que ningún camino puede romper el PDF.
  const source = toWinAnsiSafe(text ?? "");
  if (!source.trim()) return [source];
  const palabras = source.split(/\s+/).filter((p) => p.length > 0);
  if (palabras.length === 0) return [source];
  const lines: string[] = [];
  let cur = "";
  const pushWord = (w: string) => {
    if (!cur) {
      cur = w;
      return;
    }
    if (font.widthOfTextAtSize(`${cur} ${w}`, fontSize) <= maxWidth) {
      cur = `${cur} ${w}`;
      return;
    }
    lines.push(cur);
    cur = w;
  };
  for (const w of palabras) {
    if (font.widthOfTextAtSize(w, fontSize) <= maxWidth) {
      pushWord(w);
      continue;
    }
    if (cur) {
      lines.push(cur);
      cur = "";
    }
    // Palabra más ancha que la columna: se parte por unidades, manteniendo los
    // marcadores [U+XXXX] indivisos (reversibilidad de Unicode).
    let chunk = "";
    for (const unit of w.match(/\[U\+[0-9A-F]{4,6}\]|[\s\S]/g) ?? [w]) {
      if (font.widthOfTextAtSize(chunk + unit, fontSize) <= maxWidth) {
        chunk += unit;
      } else {
        if (chunk) lines.push(chunk);
        chunk = unit;
      }
    }
    cur = chunk;
  }
  if (cur) lines.push(cur);
  return lines.length > 0 ? lines : [""];
}

/** Trunca texto para que quepa en un ancho dado con la fuente especificada. */
function fitText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string {
  if (!text) return "";
  const t = toWinAnsiSafe(text);
  const ellipsis = "…";
  // Rápido: cabe entero.
  if (font.widthOfTextAtSize(t, fontSize) <= maxWidth) return t;
  // Bisección: busca el corte.
  let lo = 0;
  let hi = t.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (font.widthOfTextAtSize(t.slice(0, mid) + ellipsis, fontSize) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo === 0 ? ellipsis : t.slice(0, lo) + ellipsis;
}

/** Palabra más ancha de un texto, medida con la fuente indicada. */
function palabraMasAncha(text: string, font: PDFFont, size: number, maxChars = Number.POSITIVE_INFINITY): number {
  const palabras = text.split(/[\s\]]+/).filter((p) => p.length > 0 && p.length <= maxChars);
  return palabras.length ? Math.max(...palabras.map((p) => font.widthOfTextAtSize(p, size))) : 0;
}

/**
 * Anchos para tablas densas (anexo técnico) usando métricas reales de fuente.
 * Las columnas ATOMICAS (fechas, importes, monedas) conservan el ancho que
 * necesitan sus átomos; el resto se reparte el espacio sobrante y se envuelve.
 */
function adaptiveWidths(table: PdfTable, fontRegular: PDFFont, fontBold: PDFFont): number[] {
  const need = table.columns.map((c, i) => {
    const cabecera = palabraMasAncha(c.header, fontBold, FONT_SIZE_HEADER) + CELL_PAD * 2;
    // Los tokens muy largos (UUID, descripciones) se envuelven: no inflan el ancho.
    const valor =
      Math.max(0, ...table.rows.slice(0, 60).map((r) => palabraMasAncha(String(r[i] ?? ""), fontRegular, FONT_SIZE_BODY, 26))) + CELL_PAD * 2;
    return Math.max(cabecera, valor, 26);
  });
  const atomico = table.columns.map((c) => c.atomic === true);
  const nic = need.reduce((sum, n, i) => (atomico[i] ? sum + n : sum), 0);
  const nenv = need.reduce((sum, n, i) => (atomico[i] ? sum : sum + n), 0);
  const disponibleAtomico = Math.min(nic, CONTENT_W * 0.55);
  const disponibleEnvoluble = Math.max(CONTENT_W - disponibleAtomico, 40);
  return need.map((n, i) => {
    if (atomico[i]) return nic === 0 ? n : n * (disponibleAtomico / nic);
    return nenv === 0 ? n : n * (disponibleEnvoluble / nenv);
  });
}

/** Distribuye columnas proporcionalmente al ancho disponible. */
function normalizeWidths(columns: PdfColumn[]): number[] {
  const total = columns.reduce((s, c) => s + c.width, 0);
  return columns.map((c) => (c.width / total) * CONTENT_W);
}

// ── Construcción del documento ──────────────────────────────────────────────

/** Tipo preciso: pdf-lib devuelve un Uint8Array sobre un ArrayBuffer propio. */
export async function buildPdf(opts: PdfDocOptions): Promise<Uint8Array<ArrayBuffer>> {
  const doc = await PDFDocument.create();
  doc.setTitle(opts.title);
  doc.setProducer("KOSMOS");
  doc.setCreator("KOSMOS — finanzas personales");

  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const titulo = toWinAnsiSafe(opts.title);
  const headerRight = opts.headerRight ? toWinAnsiSafe(opts.headerRight) : undefined;
  const footerLeft = opts.footerLeft ? toWinAnsiSafe(opts.footerLeft) : undefined;

  const pages: PDFPage[] = [];
  // newPage() inicializa ambas antes de cualquier uso (asignación garantizada).
  let page!: PDFPage;
  let y!: number;

  function newPage(): PDFPage {
    page = doc.addPage([A4_W, A4_H]);
    pages.push(page);
    y = A4_H - MARGIN_TOP;
    return page;
  }

  /** ¿Cabe una cantidad de puntos en la página actual? */
  function fits(height: number): boolean {
    return y - height >= MARGIN_BOTTOM;
  }

  /** Avanza a nueva página si no cabe `height`. */
  function ensureSpace(height: number) {
    if (!fits(height)) newPage();
  }

  // ── Portada: banda de identidad KOSMOS + resumen legible ────────────────

  newPage();

  const BAND_H = 46;
  const BAND_Y = y + 8; // parte superior de la banda
  page.drawRectangle({ x: MARGIN_LEFT, y: BAND_Y - BAND_H, width: CONTENT_W, height: BAND_H, color: COLOR_BAND });

  const brand = opts.brand ? toWinAnsiSafe(opts.brand) : "";
  page.drawText(brand, { x: MARGIN_LEFT + 12, y: BAND_Y - 20, size: FONT_SIZE_TITLE, font: fontBold, color: COLOR_ON_BAND });
  if (headerRight) {
    const hw = fontRegular.widthOfTextAtSize(headerRight, FONT_SIZE_BODY);
    page.drawText(headerRight, { x: A4_W - MARGIN_RIGHT - 12 - hw, y: BAND_Y - 20, size: FONT_SIZE_BODY, font: fontRegular, color: COLOR_ON_BAND });
  }
  page.drawText(toWinAnsiSafe(opts.subtitle ?? ""), { x: MARGIN_LEFT + 12, y: BAND_Y - BAND_H + 10, size: FONT_SIZE_BODY, font: fontRegular, color: COLOR_ON_BAND });

  y = BAND_Y - BAND_H - 20;

  // Título del documento bajo la banda.
  page.drawText(titulo, { x: MARGIN_LEFT, y, size: FONT_SIZE_TITLE, font: fontBold, color: COLOR_PRIMARY });
  y -= FONT_SIZE_TITLE + 6;

  // ── Resumen inicial legible (cuadrícula de dos columnas) ───────────────

  if (opts.summary && opts.summary.length > 0) {
    const pares = opts.summary;
    const COL_W = CONTENT_W / 2;
    const filas = Math.ceil(pares.length / 2);
    const BOX_H = filas * 16 + 12;
    page.drawRectangle({ x: MARGIN_LEFT, y: y - BOX_H, width: CONTENT_W, height: BOX_H, color: COLOR_BOX });
    page.drawText("Resumen", { x: MARGIN_LEFT + 10, y: y - 12, size: FONT_SIZE_SECTION, font: fontBold, color: COLOR_PRIMARY });
    y -= 26;
    for (let i = 0; i < pares.length; i++) {
      const col = i % 2;
      const fila = Math.floor(i / 2);
      const x = MARGIN_LEFT + 10 + col * COL_W;
      const label = fitText(pares[i].label, fontRegular, FONT_SIZE_BODY, COL_W * 0.58 - 20);
      const value = fitText(pares[i].value, fontBold, FONT_SIZE_BODY, COL_W * 0.42 - 20);
      page.drawText(label, { x, y: y - fila * 16, size: FONT_SIZE_BODY, font: fontRegular, color: COLOR_LIGHT });
      const vw = fontBold.widthOfTextAtSize(value, FONT_SIZE_BODY);
      page.drawText(value, { x: x + COL_W * 0.58 - 20 + (COL_W * 0.42 - 20 - vw), y: y - fila * 16, size: FONT_SIZE_BODY, font: fontBold, color: COLOR_BODY });
    }
    y -= filas * 16 + 10;
  }

  // Notas breves bajo el resumen.
  if (opts.notes && opts.notes.length > 0) {
    for (const nota of opts.notes) {
      if (!fits(LINE_HEIGHT)) break;
      const lineas = wrapText(toWinAnsiSafe(nota), fontRegular, FONT_SIZE_FOOTER, CONTENT_W - 10);
      for (const linea of lineas) {
        if (!fits(FONT_SIZE_FOOTER + 2)) break;
        page.drawText(linea, { x: MARGIN_LEFT, y, size: FONT_SIZE_FOOTER, font: fontRegular, color: COLOR_LIGHT });
        y -= FONT_SIZE_FOOTER + 3;
      }
    }
  }

  y -= SECTION_GAP / 2;

  // ── Línea separadora tras el resumen ──────────────────────────────────
  page.drawLine({ start: { x: MARGIN_LEFT, y }, end: { x: A4_W - MARGIN_RIGHT, y }, thickness: 0.5, color: COLOR_LINE });
  y -= SECTION_GAP;

  // ── Secciones ─────────────────────────────────────────────────────────

  for (const section of opts.sections) {
    // Título de sección: necesita al menos título + una fila o el texto vacío.
    const minNeeded = FONT_SIZE_SECTION + SECTION_GAP + ROW_HEIGHT;
    ensureSpace(minNeeded);

    page.drawText(toWinAnsiSafe(section.title), { x: MARGIN_LEFT, y, size: FONT_SIZE_SECTION, font: fontBold, color: COLOR_PRIMARY });
    y -= FONT_SIZE_SECTION + 8;

    for (const table of section.tables) {
      if (table.rows.length === 0) {
        // Tabla vacía: mostrar texto explicativo.
        ensureSpace(LINE_HEIGHT);
        page.drawText(toWinAnsiSafe(section.emptyText ?? "Sin registros."), { x: MARGIN_LEFT + 4, y, size: FONT_SIZE_BODY, font: fontRegular, color: COLOR_LIGHT });
        y -= LINE_HEIGHT + 4;
        continue;
      }

      const widths = table.adaptive
        ? adaptiveWidths(table, fontRegular, fontBold)
        : normalizeWidths(table.columns);

      // Función para dibujar la cabecera de la tabla.
      function drawTableHeader() {
        // Cabecera envuelta (hasta 2 líneas) para no truncar etiquetas largas.
        const wrapped = table.columns.map((col, c) => wrapText(col.header, fontBold, FONT_SIZE_HEADER, widths[c] - CELL_PAD * 2).slice(0, 2));
        const lineas = Math.max(...wrapped.map((w) => w.length));
        const height = TABLE_HEADER_HEIGHT + (lineas - 1) * LINE_HEADER;
        ensureSpace(height + ROW_HEIGHT);
        // Fondo de cabecera.
        page.drawRectangle({ x: MARGIN_LEFT, y: y - height + 4, width: CONTENT_W, height, color: COLOR_HEADER_BG });
        let cx = MARGIN_LEFT + CELL_PAD;
        for (let c = 0; c < table.columns.length; c++) {
          const col = table.columns[c];
          for (let i = 0; i < wrapped[c].length; i++) {
            const text = wrapped[c][i];
            const tx = col.align === "right" ? cx + widths[c] - CELL_PAD * 2 - fontBold.widthOfTextAtSize(text, FONT_SIZE_HEADER) : cx;
            page.drawText(text, { x: tx, y: y - FONT_SIZE_HEADER - i * LINE_HEADER + 1, size: FONT_SIZE_HEADER, font: fontBold, color: COLOR_HEADER_TEXT });
          }
          cx += widths[c];
        }
        y -= height;
        // Línea bajo cabecera.
        page.drawLine({ start: { x: MARGIN_LEFT, y: y + 3 }, end: { x: A4_W - MARGIN_RIGHT, y: y + 3 }, thickness: 0.4, color: COLOR_LINE });
      }

      drawTableHeader();

      // Filas: contenido envuelto, altura calculada y división entre páginas.
      for (let r = 0; r < table.rows.length; r++) {
        const row = table.rows[r];
        const wrapped = table.columns.map((_, c) => wrapText(String(row[c] ?? ""), fontRegular, FONT_SIZE_BODY, widths[c] - CELL_PAD * 2));
        const totalLines = Math.max(...wrapped.map((l) => l.length));
        let drawn = 0;
        // Cada iteración dibuja al menos una línea o fuerza página nueva: sin bucles infinitos.
        while (drawn < totalLines) {
          const disponibles = Math.floor((y - MARGIN_BOTTOM - CELL_VPAD * 2) / LINE_H_BODY);
          if (disponibles <= 0) {
            newPage();
            drawTableHeader();
            continue;
          }
          const take = Math.min(disponibles, totalLines - drawn);
          let cx = MARGIN_LEFT + CELL_PAD;
          for (let c = 0; c < table.columns.length; c++) {
            const col = table.columns[c];
            for (let i = 0; i < take; i++) {
              const text = wrapped[c][drawn + i] ?? "";
              const tx = col.align === "right" ? cx + widths[c] - CELL_PAD * 2 - fontRegular.widthOfTextAtSize(text, FONT_SIZE_BODY) : cx;
              page.drawText(text, { x: tx, y: y - FONT_SIZE_BODY - i * LINE_H_BODY, size: FONT_SIZE_BODY, font: fontRegular, color: COLOR_BODY });
            }
            cx += widths[c];
          }
          y -= take * LINE_H_BODY + CELL_VPAD * 2;
          drawn += take;
          if (drawn < totalLines) {
            newPage();
            drawTableHeader();
          }
        }

        // Separador suave entre filas.
        page.drawLine({ start: { x: MARGIN_LEFT, y: y + CELL_VPAD }, end: { x: A4_W - MARGIN_RIGHT, y: y + CELL_VPAD }, thickness: 0.2, color: COLOR_LINE });
      }

      // Línea final de la tabla.
      page.drawLine({ start: { x: MARGIN_LEFT, y: y + 3 }, end: { x: A4_W - MARGIN_RIGHT, y: y + 3 }, thickness: 0.4, color: COLOR_LINE });
      y -= 10;
    }

    y -= SECTION_GAP / 2;
  }

  // ── Pie de página con numeración ────────────────────────────────────────

  const footerY = MARGIN_BOTTOM / 2 + 2;
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const numText = `Página ${i + 1} de ${pages.length}`;
    const numW = fontRegular.widthOfTextAtSize(numText, FONT_SIZE_FOOTER);
    p.drawText(numText, { x: A4_W - MARGIN_RIGHT - numW, y: footerY, size: FONT_SIZE_FOOTER, font: fontRegular, color: COLOR_LIGHT });
    if (footerLeft) {
      p.drawText(footerLeft, { x: MARGIN_LEFT, y: footerY, size: FONT_SIZE_FOOTER, font: fontRegular, color: COLOR_LIGHT });
    }
    // Línea encima del pie.
    p.drawLine({ start: { x: MARGIN_LEFT, y: footerY + 10 }, end: { x: A4_W - MARGIN_RIGHT, y: footerY + 10 }, thickness: 0.3, color: COLOR_LINE });
  }

  // pdf-lib devuelve Uint8Array<ArrayBufferLike>; su buffer es un ArrayBuffer exacto.
  return (await doc.save()) as Uint8Array<ArrayBuffer>;
}

export const PDF_MIME = "application/pdf";
