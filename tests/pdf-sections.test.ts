import { describe, expect, it } from "vitest";
import { buildFinanceSheets, exportFileName } from "@/lib/export/finance-sheets";
import { pdfFileName, pdfFromSheets } from "@/lib/export/pdf-sections";
import { buildPdf, decodePdfPlaceholders } from "@/lib/export/pdf";
import { inflateSync } from "node:zlib";
import type { AppData } from "@/domain/types";

const DATOS: AppData = {
  accounts: [
    { id: "acc-1", name: "Banco", type: "bank", currency: "USD", openingBalance: 150000 },
    { id: "acc-2", name: "Efectivo", type: "cash", currency: "VES", openingBalance: -25050 },
  ],
  categories: [
    { id: "cat-1", name: "Sueldo", kind: "income" },
    { id: "cat-2", name: "Varios", kind: "expense" },
  ],
  transactions: [
    { id: "tx-1", type: "income", date: "2026-10-01", amount: 150000, accountId: "acc-1", categoryId: "cat-1", description: "Nómina" },
    { id: "tx-2", type: "expense", date: "2026-10-02", amount: 12345, accountId: "acc-1", categoryId: "cat-2", description: "Compra con descripción muy larga ".repeat(12) },
    { id: "tx-3", type: "transfer", date: "2026-10-03", amount: 100000, accountId: "acc-1", toAccountId: "acc-2", toAmount: 3600000, description: "Cambio" },
  ],
  investments: [
    { id: "inv-1", name: "AAPL", kind: "stock", currency: "USD", currentValue: 200000, valuations: [{ date: "2026-10-01", value: 200000, includedTxIds: ["tx-1"] }] },
  ],
  budgets: [{ id: "bud-1", categoryId: "cat-2", currency: "USD", limit: 50000 }],
  settings: { mainCurrency: "USD", hideAmounts: false },
};

const META = { userId: "user-uuid-1", generatedAt: "2026-10-13T22:00:00.000Z" };
const larga = (n: number, semilla: string) => Array.from({ length: n }, (_, i) => `${semilla}-${i}`).join(" ");

describe("PDF a partir de la capa financiera de E01", () => {
  it("estructura E03: identidad KOSMOS, resumen legible, secciones humanas y anexo técnico", () => {
    const doc = pdfFromSheets(buildFinanceSheets(DATOS, META), META);
    expect(doc.brand).toBe("KOSMOS");
    expect(doc.subtitle).toContain("Datos propios del usuario");
    expect(doc.headerRight).toBe("2026-10-13");
    const titulos = doc.sections.map((s) => s.title);
    // Secciones de lectura humana…
    expect(titulos).toContain("Cuentas");
    expect(titulos).toContain("Movimientos");
    expect(titulos).not.toContain("Resumen");
    // …y anexo técnico con TODAS las columnas originales (UUID incluidos).
    expect(titulos).toContain("Anexo técnico — Movimientos");
    expect(titulos).toContain("Anexo técnico — Resumen");
    // El resumen legible contiene los recuentos.
    expect((doc.summary ?? []).some((p) => p.label === "Cuentas" && p.value === "2")).toBe(true);
    expect((doc.notes ?? []).length).toBeGreaterThan(0);
  });

  it("las tablas humanas solo traen columnas legibles; los UUID van al anexo", () => {
    const doc = pdfFromSheets(buildFinanceSheets(DATOS, META), META);
    const movimientos = doc.sections.find((s) => s.title === "Movimientos")!.tables[0];
    expect(movimientos.columns.map((c) => c.header)).toEqual([
      "Fecha", "Tipo", "Descripción", "Cuenta", "Categoría", "Moneda", "Importe (formato)",
    ]);
    const anexo = doc.sections.find((s) => s.title === "Anexo técnico — Movimientos")!.tables[0];
    expect(anexo.columns.map((c) => c.header)).toContain("ID");
    expect(anexo.rows[0][0]).toBe("tx-1"); // el UUID original sigue disponible
  });

  it("alineación: importes y monedas a la derecha, texto a la izquierda", () => {
    const doc = pdfFromSheets(buildFinanceSheets(DATOS, META), META);
    const movimientos = doc.sections.find((s) => s.title === "Movimientos")!.tables[0];
    expect(movimientos.columns.find((c) => c.header === "Importe (formato)")!.align).toBe("right");
    expect(movimientos.columns.find((c) => c.header === "Fecha")!.align).toBe("left");
  });

  it("conserva importes, fechas y monedas (formato legible en tablas; enteros en el anexo)", () => {
    const doc = pdfFromSheets(buildFinanceSheets(DATOS, META), META);
    const filas = doc.sections.find((s) => s.title === "Movimientos")!.tables[0].rows;
    expect(filas[0]).toContain("2026-10-01");
    expect(filas[0]).toContain("$1.500,00"); // formato legible con moneda
    expect(filas[0]).toContain("USD");
    const anexo = doc.sections.find((s) => s.title === "Anexo técnico — Movimientos")!.tables[0].rows;
    expect(anexo[0]).toContain("150000"); // entero exacto en unidades menores
    // La transferencia NO está duplicada en Movimientos.
    expect(filas.some((f) => f.includes("tx-3"))).toBe(false);
    const transferencias = doc.sections.find((s) => s.title === "Transferencias")!.tables[0].rows;
    expect(transferencias[0]).toContain("Bs. 36.000,00");
    expect(transferencias[0]).toContain("VES");
  });

  it("ARS conserva el código ISO en las tablas legibles del PDF y el importe menor en el anexo", () => {
    const data: AppData = {
      ...DATOS,
      accounts: [...DATOS.accounts, { id: "ars", name: "Cuenta ARS", type: "bank", currency: "ARS", openingBalance: 12_500_050 }],
      transactions: [...DATOS.transactions, { id: "tx-ars", type: "income", date: "2026-10-04", amount: 12_500_050, accountId: "ars", categoryId: "cat-1" }],
    };
    const doc = pdfFromSheets(buildFinanceSheets(data, META), META);
    const rows = doc.sections.find((s) => s.title === "Movimientos")!.tables[0].rows;
    expect(rows.find((r) => r.includes("ARS 125.000,50"))).toBeDefined();
    expect(doc.sections.find((s) => s.title === "Anexo técnico — Movimientos")!.tables[0].rows.find((r) => r[0] === "tx-ars")).toContain("12500050");
  });

  it("descripciones largas se conservan ÍNTEGRAS (sin truncado)", () => {
    const doc = pdfFromSheets(buildFinanceSheets(DATOS, META), META);
    const filas = doc.sections.find((s) => s.title === "Movimientos")!.tables[0].rows;
    const descripcion = filas[1].find((c) => c.includes("Compra con descripción"))!;
    expect(descripcion.endsWith("…")).toBe(false);
    expect(descripcion).toBe("Compra con descripción muy larga ".repeat(12));
  });

  it("una descripción de 2.000+ caracteres llega completa al documento", async () => {
    const datos: AppData = {
      ...DATOS,
      transactions: [{ id: "tx-larga", type: "expense", date: "2026-10-05", amount: 999, accountId: "acc-1", categoryId: "cat-2", description: larga(320, "bloque") }],
    };
    const doc = pdfFromSheets(buildFinanceSheets(datos, META), META);
    const filas = doc.sections.find((s) => s.title === "Movimientos")!.tables[0].rows;
    expect(filas[0][2]).toBe(larga(320, "bloque")); // columna Descripción
    // Y el PDF generado la contiene de principio a fin.
    const bytes = await buildPdf(doc);
    const visto = decodePdfPlaceholders(visible(bytes).replace(/\n/g, " "));
    expect(visto).toContain("bloque-0");
    expect(visto).toContain("bloque-319");
  });

  it("usuario sin registros: secciones con texto explicativo", () => {
    const vacio: AppData = { accounts: [], categories: [], transactions: [], investments: [], budgets: [], settings: { mainCurrency: "USD", hideAmounts: true } };
    const doc = pdfFromSheets(buildFinanceSheets(vacio, META), META);
    const cuentas = doc.sections.find((s) => s.title === "Cuentas")!;
    expect(cuentas.tables[0].rows).toHaveLength(0);
    expect(cuentas.emptyText).toBe("Sin registros.");
  });

  it("el nombre del archivo usa la fecha real de generación", () => {
    expect(pdfFileName(new Date("2026-10-13T18:30:00Z"))).toBe("KOSMOS_Exportacion_2026-10-13.pdf");
    expect(exportFileName(new Date("2026-10-13T18:30:00Z"))).toBe("KOSMOS_Exportacion_2026-10-13.xlsx");
  });
});

/** DATOS con una transferencia trazada: la tasa tal como la devuelve NUMERIC(30,12). */
const CON_TASA: AppData = {
  ...DATOS,
  transactions: [
    ...DATOS.transactions,
    {
      id: "tx-4", type: "transfer", date: "2026-10-04", amount: 100_000, accountId: "acc-1", toAccountId: "acc-2",
      toAmount: 87_679_760, rate: "876.797600000000", rateEffectiveDate: "2026-10-04",
      rateSource: "usuario", rateVerificationMethod: "declarada-usuario",
    },
  ],
};

describe("MULTIMONEDA 01A · tasa en el PDF", () => {
  it("la tabla legible de Transferencias incluye la tasa con sus12 decimales", () => {
    const doc = pdfFromSheets(buildFinanceSheets(CON_TASA, META), META);
    const tabla = doc.sections.find((s) => s.title === "Transferencias")!.tables[0];
    expect(tabla.columns.map((c) => c.header)).toContain("Tasa (VES por 1 USD)");
    expect(tabla.rows.some((r) => r.includes("876.797600000000"))).toBe(true);
    // La transferencia SIN tasa queda con celda vacía (no «0» ni «undefined»).
    const iTasa = tabla.columns.findIndex((c) => c.header === "Tasa (VES por 1 USD)");
    const filaSinTasa = tabla.rows.find((r) => r.includes("Bs. 36.000,00"))!;
    expect(filaSinTasa[iTasa]).toBe("");
  });

  it("el anexo técnico conserva la tasa completa y sus metadatos", () => {
    const doc = pdfFromSheets(buildFinanceSheets(CON_TASA, META), META);
    const anexo = doc.sections.find((s) => s.title === "Anexo técnico — Transferencias")!.tables[0];
    expect(anexo.columns.map((c) => c.header)).toContain("Tasa (VES por 1 USD)");
    expect(anexo.rows.some((r) => r.includes("876.797600000000"))).toBe(true);
    expect(anexo.rows.some((r) => r.includes("usuario"))).toBe(true);
    expect(anexo.rows.some((r) => r.includes("declarada-usuario"))).toBe(true);
    // Regresión: sin tasa, la columna existe y las filas siguen alineadas.
    const docSinTasa = pdfFromSheets(buildFinanceSheets(DATOS, META), META);
    const tabla = docSinTasa.sections.find((s) => s.title === "Transferencias")!.tables[0];
    expect(tabla.columns.map((c) => c.header)).toContain("Tasa (VES por 1 USD)");
    expect(tabla.rows).toHaveLength(1);
  });
});

/** Igual que en pdf.test.ts: decodifica el texto visible del PDF. */
function visible(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes).toString("latin1");
  const out: string[] = [];
  const streams = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let s: RegExpExecArray | null;
  while ((s = streams.exec(raw)) !== null) {
    let content = "";
    try {
      content = inflateSync(Buffer.from(s[1], "latin1")).toString("latin1");
    } catch {
      content = Buffer.from(s[1], "latin1").toString("latin1");
    }
    const tj = /\(((?:[^()\\]|\\.)*)\)\s*Tj|<([0-9A-Fa-f\s]+)>\s*Tj/g;
    let m: RegExpExecArray | null;
    while ((m = tj.exec(content)) !== null) {
      out.push(m[1] !== undefined ? m[1] : Buffer.from(m[2].replace(/\s+/g, ""), "hex").toString("latin1"));
    }
  }
  return out.join("\n");
}

describe("EXPORT E03 — anexo técnico adaptativo", () => {
  it("marca la tabla del anexo como adaptativa y sus columnas atómicas", () => {
    const doc = pdfFromSheets(buildFinanceSheets(DATOS, META), META);
    const anexo = doc.sections.find((s) => s.title === "Anexo técnico — Movimientos")!.tables[0];
    expect(anexo.adaptive).toBe(true);
    const atomicas = anexo.columns.filter((c) => c.atomic).map((c) => c.header);
    expect(atomicas).toContain("Fecha");
    expect(atomicas).toContain("Moneda");
    expect(atomicas).toContain("Importe (menor)");
    expect(atomicas).not.toContain("ID");
    expect(atomicas).not.toContain("Descripción");
  });

  it("todas las columnas originales están en el anexo (nada se pierde)", () => {
    const hojas = buildFinanceSheets(DATOS, META);
    const doc = pdfFromSheets(hojas, META);
    for (const hoja of hojas.filter((h) => h.name !== "Resumen")) {
      const anexo = doc.sections.find((s) => s.title === `Anexo técnico — ${hoja.name}`)!.tables[0];
      expect(anexo.columns.map((c) => c.header)).toEqual(hoja.columns.map((c) => c.header));
      expect(anexo.rows).toHaveLength(hoja.rows.length);
    }
  });

  it("el PDF completo conserva cada importe del anexo", async () => {
    const doc = pdfFromSheets(buildFinanceSheets(DATOS, META), META);
    const bytes = await buildPdf(doc);
    const texto = decodePdfPlaceholders(visible(bytes).replace(/\n/g, " "));
    for (const importe of ["150000", "$1.500,00", "12345", "$123,45", "3600000", "36.000,00", "200000", "$2.000,00", "50000", "$500,00"]) {
      expect(texto.replace(/\s+/g, " ")).toContain(importe);
    }
  });
});
