/**
 * EXPORT E02/E03 — Adapta la capa financiera de EXPORT E01 al motor PDF.
 *
 * Estructura del documento (EXPORT E03):
 *  1. Portada con identidad KOSMOS (banda, marca, fecha) y resumen legible.
 *  2. Secciones de LECTURA HUMANA: solo columnas comprensibles (Fecha, Tipo,
 *     Descripción, Cuenta, Categoría, Moneda, Importe…).
 *  3. Anexo técnico: todas las columnas originales, incluidos los UUID, para
 *     no sacrificar información.
 *
 * Una sola fuente de verdad: se reutilizan las hojas de `buildFinanceSheets`
 * (reglas de importes, monedas, fechas y relaciones ya validadas en E01).
 */

import { buildPdf, PDF_MIME, safePdfText, type PdfColumn, type PdfDocOptions, type PdfSection, type PdfSummaryPair } from "./pdf";
import type { Sheet } from "./xlsx";

export { PDF_MIME };

/** Columnas legibles por hoja (el resto va al anexo técnico). */
const COLUMNAS_HUMANAS: Record<string, string[]> = {
  "Ingresos pendientes": ["Nombre", "Moneda", "Importe (formato)", "Pendiente (formato)"],
  "Abonos pendientes": ["Nombre", "Fecha", "Moneda", "Importe (formato)"],
  "Gastos estimados": ["Nombre", "Tipo", "Mes de inicio", "Día de pago", "Categoría", "Moneda", "Importe (formato)"],
  "Ajustes de saldo": ["Cuenta", "Fecha", "Moneda", "Ajuste (formato)", "Saldo fijado (formato)"],
  Cuentas: ["Nombre", "Tipo", "Moneda", "Saldo inicial (formato)"],
  Categorías: ["Nombre", "Tipo"],
  Movimientos: ["Fecha", "Tipo", "Descripción", "Cuenta", "Categoría", "Moneda", "Importe (formato)"],
  Transferencias: [
    "Fecha", "Descripción", "Cuenta origen", "Moneda origen", "Importe enviado (formato)",
    // MULTIMONEDA 02: la comisión (moneda de origen) y el total debitado del
    // origen; el destino recibe «Importe recibido» sin que la comisión lo toque.
    "Comisión (formato)", "Total debitado (formato)",
    "Cuenta destino", "Moneda destino", "Importe recibido (formato)", "Tasa (VES por 1 USD)",
  ],
  Inversiones: ["Nombre", "Tipo", "Moneda", "Valor actual (formato)", "Nº de valoraciones"],
  Valoraciones: ["Inversión", "Fecha", "Moneda", "Valor (formato)", "Movimientos incluidos (IDs)"],
  Presupuestos: ["Categoría", "Moneda", "Límite mensual (formato)"],
  Preferencias: ["Preferencia", "Valor"],
};

/** Anchos relativos por nombre de columna (más ancho = más peso en la tabla). */
const PESO: Record<string, number> = {
  Fecha: 22, // cabe "2026-10-01" en una línea incluso en el anexo técnico
  Tipo: 14,
  Descripción: 30,
  Cuenta: 18,
  "Cuenta origen": 18,
  "Cuenta destino": 18,
  Categoría: 18,
  Moneda: 9,
  "Moneda origen": 11,
  "Moneda destino": 11,
  Importe: 16,
  "Importe (formato)": 19,
  "Importe enviado (formato)": 17,
  // MULTIMONEDA 02: anchos de la comisión y del total debitado.
  "Comisión (formato)": 14,
  "Total debitado (formato)": 18,
  "Importe recibido (formato)": 17,
  "Tasa (VES por 1 USD)": 16,
  Valor: 14,
  "Valor (formato)": 15,
  "Límite mensual (formato)": 17,
  "Saldo inicial (formato)": 17,
  "Valor actual (formato)": 17,
  "Nº de valoraciones": 12,
  Preferencia: 22,
};

const ALINEACION_DERECHA = /formato|menor|Moneda$|Nº/;

function toColumns(sheet: Sheet, headers: string[]): PdfColumn[] {
  return headers.map((header) => {
    const original = sheet.columns.find((c) => c.header === header);
    return {
      header,
      width: PESO[header] ?? original?.width ?? 14,
      align: ALINEACION_DERECHA.test(header) ? "right" : "left",
    };
  });
}

function toRows(sheet: Sheet, headers: string[]): string[][] {
  const indices = headers.map((h) => sheet.columns.findIndex((c) => c.header === h));
  return sheet.rows.map((r) => indices.map((i) => safePdfText(i < 0 ? "" : r[i] === undefined || r[i] === null ? "" : String(r[i]))));
}

/** Etiquetas del resumen legible a partir de la hoja «Resumen» de E01. */
function resumenLegible(sheets: Sheet[]): { pairs: PdfSummaryPair[]; notes: string[] } {
  const hoja = sheets.find((s) => s.name === "Resumen");
  const pairs: PdfSummaryPair[] = [];
  const notes: string[] = [];
  if (!hoja) return { pairs, notes };
  // Etiquetas cortas para que el resumen quepa en la cuadrícula sin acortarse.
  const etiquetas: Record<string, string> = {
    "Usuario (identificador)": "Usuario",
    "Moneda principal": "Moneda principal",
    "Preferencia «ocultar importes»": "Ocultar importes",
    "Movimientos (ingresos y gastos)": "Movimientos",
    "Valoraciones de inversiones": "Valoraciones",
    "Fecha de generación (UTC)": "Generado (UTC)",
    "Aplicación": "Aplicación",
    "Nota sobre importes": "Nota importes",
    "Nota sobre fechas": "Nota fechas",
    "Nota sobre monedas": "Nota monedas",
    "Nota sobre procedencia": "Nota procedencia",
  };
  for (const [campo, valor] of hoja.rows) {
    const etiqueta = etiquetas[String(campo)] ?? String(campo);
    if (String(campo).startsWith("Nota")) {
      notes.push(String(valor));
      continue;
    }
    let texto = String(valor);
    if (campo === "Fecha de generación (UTC)") texto = texto.slice(0, 16).replace("T", " ") + " UTC";
    if (campo === "Aplicación") texto = "KOSMOS";
    pairs.push({ label: etiqueta, value: texto });
  }
  // El resumen prioriza lo legible: recuentos primero, metadatos después.
  const recuentos = pairs.filter((p) => /^\d+$/.test(p.value) || ["Moneda principal", "Ocultar importes"].includes(p.label));
  const resto = pairs.filter((p) => !recuentos.includes(p));
  return { pairs: [...recuentos, ...resto], notes };
}

/**
 * Ancho relativo de una columna del anexo según su contenido.
 * Las cabeceras se envuelven (2 líneas), así que el ancho se calcula sobre la
 * PALABRA MÁS LARGA de la columna (cabecera o valor): fechas e importes caben
 * en una línea; los UUID se reparten en varias (sección técnica, sin pérdida).
 */
function anchoAnexo(header: string, valores: string[], esId: boolean): number {
  if (esId) return 52; // cabecera completa en una línea; los UUID se reparten
  const palabrasCabecera = header.split(/[\s\]]+/).filter((t) => t.length > 0);
  const palabrasValores = valores.flatMap((v) => v.split(/[\s\]]+/)).filter((t) => t.length > 0);
  // Cabecera en negrita 8.5 pt vs valores en normal 8 pt.
  const necesitaCabecera = Math.max(...palabrasCabecera.map((t) => t.length), 3) * 5.2 + 14;
  const necesitaValor = Math.max(...palabrasValores.map((t) => t.length), 3) * 4.6 + 12;
  return Math.max(necesitaCabecera, necesitaValor, 20);
}

export type PdfExportMeta = {
  userId: string;
  generatedAt: string;
};

/** Mismo nombre de archivo que E01, con extensión .pdf. */
export function pdfFileName(now: Date = new Date()): string {
  return `KOSMOS_Exportacion_${now.toISOString().slice(0, 10)}.pdf`;
}

/** Convierte las hojas financieras en el documento PDF completo. */
export function pdfFromSheets(sheets: Sheet[], meta: PdfExportMeta): PdfDocOptions {
  const resumen = sheets.find((s) => s.name === "Resumen");
  const detalle = sheets.filter((s) => s.name !== "Resumen");
  const { pairs, notes } = resumenLegible(sheets);

  const sections: PdfSection[] = [];
  const anexos: PdfSection[] = [];

  for (const sheet of detalle) {
    const humanas = COLUMNAS_HUMANAS[sheet.name];
    if (humanas) {
      const columns = toColumns(sheet, humanas);
      const rows = toRows(sheet, humanas);
      sections.push({ title: sheet.name, tables: [{ columns, rows }], emptyText: "Sin registros." });
    }
    // Anexo técnico: todas las columnas originales (UUID incluidos). El motor
    // calcula los anchos con métricas reales de fuente (`adaptive`) y reserva
    // para fechas, importes y monedas el espacio exacto que necesitan.
    const anexoRows = sheet.rows.map((r) => sheet.columns.map((_, i) => safePdfText(r[i] === undefined || r[i] === null ? "" : String(r[i]))));
    const anexoColumns = sheet.columns.map((c, i) => ({
      header: c.header,
      width: anchoAnexo(c.header, anexoRows.map((fila) => fila[i]), (c.format ?? "text") === "id"),
      align: ALINEACION_DERECHA.test(c.header) ? ("right" as const) : ("left" as const),
      // Átomo intacto: fecha, moneda o importe; el resto (texto, UUID) se envuelve.
      // MULTIMONEDA 02: la comisión y el total debitado NO compiten por el
      // presupuesto atómico (≤55 % del ancho). Sumar sus 4 columnas a los
      // átomos comprimiría las columnas atómicas PREexistentes y partiría sus
      // enteros exactos, rompiendo el invariante E03 («el PDF conserva cada
      // importe»). En el anexo se envuelven como el resto de columnas
      // técnicas —información completa, sin pérdida—; la tabla legible, que no
      // es adaptativa, las presenta íntegras y el Excel conserva los enteros.
      atomic:
        (c.format === "date" || c.format === "number" || c.format === "money") &&
        !["Comisión (menor)", "Comisión (formato)", "Total debitado (menor)", "Total debitado (formato)"].includes(c.header),
    }));
    anexos.push({ title: `Anexo técnico — ${sheet.name}`, tables: [{ columns: anexoColumns, rows: anexoRows, adaptive: true }], emptyText: "Sin registros." });
  }

  if (resumen) {
    // El resumen completo (con sus notas) vive en el anexo.
    anexos.unshift({
      title: "Anexo técnico — Resumen",
      tables: [{ columns: [{ header: "Campo", width: 26 }, { header: "Valor", width: 60 }], rows: resumen.rows.map((r) => [safePdfText(String(r[0])), safePdfText(String(r[1]))]) }],
      emptyText: "Sin datos.",
    });
  }

  return {
    title: "Exportación de datos financieros",
    brand: "KOSMOS",
    subtitle: `Datos propios del usuario · ${meta.generatedAt.slice(0, 19).replace("T", " ")} UTC`,
    headerRight: meta.generatedAt.slice(0, 10),
    footerLeft: "KOSMOS · finanzas personales · datos propios del usuario",
    summary: pairs,
    notes,
    sections: [...sections, ...anexos],
  };
}

/** Atajo: hojas → PDF (misma ruta que usa E01 para el Excel). */
export async function buildPdfFromSheets(sheets: Sheet[], meta: PdfExportMeta): Promise<Uint8Array<ArrayBuffer>> {
  return buildPdf(pdfFromSheets(sheets, meta));
}
