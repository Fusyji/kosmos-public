import { describe, expect, it } from "vitest";
import { buildFinanceSheets, exportFileName } from "@/lib/export/finance-sheets";
import { buildXlsx, readZipEntry } from "@/lib/export/xlsx";
import type { AppData } from "@/domain/types";

const DATOS: AppData = {
  accounts: [
    { id: "acc-1", name: "Banco", type: "bank", currency: "USD", openingBalance: 150000 },
    { id: "acc-2", name: "Efectivo", type: "cash", currency: "VES", openingBalance: -25050 },
  ],
  categories: [
    { id: "cat-1", name: "Sueldo", kind: "income" },
    { id: "cat-2", name: "=cmd|' /C calc'!A0", kind: "expense" },
  ],
  transactions: [
    { id: "tx-1", type: "income", date: "2026-10-01", amount: 150000, accountId: "acc-1", categoryId: "cat-1", description: "Nómina" },
    { id: "tx-2", type: "expense", date: "2026-10-02", amount: 12345, accountId: "acc-1", categoryId: "cat-2", description: "=SUM(A1)" },
    { id: "tx-3", type: "transfer", date: "2026-10-03", amount: 100000, accountId: "acc-1", toAccountId: "acc-2", toAmount: 3600000, description: "Cambio" },
  ],
  investments: [
    { id: "inv-1", name: "AAPL", kind: "stock", currency: "USD", currentValue: 200000, valuations: [{ date: "2026-10-01", value: 200000, includedTxIds: ["tx-1"] }] },
  ],
  budgets: [{ id: "bud-1", categoryId: "cat-2", currency: "USD", limit: 50000 }],
  settings: { mainCurrency: "USD", hideAmounts: false },
};

const META = { userId: "user-uuid-1", generatedAt: "2026-10-13T22:00:00.000Z" };
const hojas = () => buildFinanceSheets(DATOS, META);
const hoja = (name: string) => {
  const s = hojas().find((h) => h.name === name);
  if (!s) throw new Error(`falta la hoja ${name}`);
  return s;
};

describe("hojas de exportación financiera", () => {
  it("crea las nueve hojas requeridas", () => {
    expect(hojas().map((h) => h.name)).toEqual([
      "Resumen", "Cuentas", "Categorías", "Movimientos", "Transferencias", "Inversiones", "Valoraciones", "Presupuestos", "Preferencias",
    ]);
  });

  it("el resumen incluye usuario, fecha y recuentos por entidad", () => {
    const rows = hoja("Resumen").rows;
    expect(rows).toContainEqual(["Usuario (identificador)", "user-uuid-1"]);
    expect(rows).toContainEqual(["Fecha de generación (UTC)", "2026-10-13T22:00:00.000Z"]);
    expect(rows).toContainEqual(["Cuentas", 2]);
    expect(rows).toContainEqual(["Movimientos (ingresos y gastos)", 2]);
    expect(rows).toContainEqual(["Transferencias", 1]);
    expect(rows).toContainEqual(["Valoraciones de inversiones", 1]);
    expect(rows).toContainEqual(["Presupuestos", 1]);
    // Las notas explican la representación de importes, fechas y monedas.
    const claves = rows.map((r) => String(r[0]));
    expect(claves.some((c) => c.startsWith("Nota sobre importes"))).toBe(true);
    expect(claves.some((c) => c.startsWith("Nota sobre fechas"))).toBe(true);
    expect(claves.some((c) => c.startsWith("Nota sobre monedas"))).toBe(true);
  });

  it("movimientos: solo ingresos y gastos, con importe exacto y moneda", () => {
    const rows = hoja("Movimientos").rows;
    expect(rows).toHaveLength(2);
    // ID, fecha, tipo, descripción, moneda, importe menor, importe formato
    expect(rows[0][0]).toBe("tx-1");
    expect(rows[0][1]).toBe("2026-10-01");
    expect(rows[0][2]).toBe("Ingreso");
    expect(rows[0][3]).toBe("income");
    expect(rows[0][9]).toBe("USD");
    expect(rows[0][10]).toBe(150000); // entero exacto en unidades menores
    expect(rows[0][11]).toContain("1.500,00");
  });

  it("transferencias: una sola fila contable con origen y destino", () => {
    const rows = hoja("Transferencias").rows;
    expect(rows).toHaveLength(1);
    expect(rows[0][0]).toBe("tx-3");
    expect(rows[0][5]).toBe("USD");
    expect(rows[0][6]).toBe(100000);
    // MULTIMONEDA 02: sin comisión, la exportación muestra 0 y total = principal.
    expect(rows[0][8]).toBe(0); // Comisión (menor)
    expect(rows[0][10]).toBe(100000); // Total debitado (menor) = importe enviado
    expect(rows[0][14]).toBe("VES");
    expect(rows[0][15]).toBe(3600000);
    // No se duplica en Movimientos.
    expect(hoja("Movimientos").rows.some((r) => r[0] === "tx-3")).toBe(false);
  });

  it("cuentas, categorías, inversiones, valoraciones y presupuestos conservan referencias", () => {
    expect(hoja("Cuentas").rows[0]).toEqual(["acc-1", "Banco", "Banco", "bank", "USD", 150000, expect.any(String)]);
    expect(hoja("Cuentas").rows[1][5]).toBe(-25050); // saldo negativo exacto
    expect(hoja("Categorías").rows[0]).toEqual(["cat-1", "Sueldo", "Ingreso"]);
    expect(hoja("Inversiones").rows[0][5]).toBe(200000);
    expect(hoja("Valoraciones").rows[0]).toEqual(["inv-1", "AAPL", "2026-10-01", "USD", 200000, expect.any(String), "tx-1"]);
    expect(hoja("Presupuestos").rows[0]).toEqual(["bud-1", "cat-2", expect.any(String), "USD", 50000, expect.any(String)]);
    expect(hoja("Preferencias").rows).toEqual([
      ["Moneda principal", "USD"],
      ["Ocultar importes", "No"],
    ]);
  });

  it("ARS aparece con su código en Excel aunque el símbolo comercial sea $", () => {
    const data: AppData = {
      ...DATOS,
      accounts: [...DATOS.accounts, { id: "ars", name: "Cuenta ARS", type: "bank", currency: "ARS", openingBalance: 12_500_050 }],
      transactions: [...DATOS.transactions, { id: "tx-ars", type: "income", date: "2026-10-04", amount: 12_500_050, accountId: "ars", categoryId: "cat-1" }],
      investments: [...DATOS.investments, { id: "inv-ars", name: "Bonos ARS", kind: "other", currency: "ARS", currentValue: 12_500_050, valuations: [] }],
      budgets: [...DATOS.budgets, { id: "bud-ars", categoryId: "cat-2", currency: "ARS", limit: 15_000_000 }],
      settings: { ...DATOS.settings, mainCurrency: "ARS" },
    };
    const sheets = buildFinanceSheets(data, META);
    const rows = (name: string) => sheets.find((s) => s.name === name)!.rows;
    expect(rows("Cuentas").find((r) => r[0] === "ars")).toEqual(["ars", "Cuenta ARS", "Banco", "bank", "ARS", 12_500_050, "ARS 125.000,50"]);
    expect(rows("Movimientos").find((r) => r[0] === "tx-ars")?.slice(9, 12)).toEqual(["ARS", 12_500_050, "ARS 125.000,50"]);
    expect(rows("Preferencias")[0]).toEqual(["Moneda principal", "ARS"]);
  });

  it("los campos de texto con posible fórmula se sanean al escribir el archivo", () => {
    // La capa de datos conserva el valor original; el saneo lo aplica el
    // generador XLSX (safeText) a toda celda de texto: en el archivo final
    // queda con apóstrofo y como inlineStr, imposible de evaluar.
    expect(hoja("Movimientos").rows[1][4]).toBe("=SUM(A1)");
    const bytes = buildXlsx(hojas());
    const xml = readZipEntry(bytes, "xl/worksheets/sheet4.xml")!; // hoja «Movimientos»
    expect(xml).toContain("&apos;=SUM(A1)");
    expect(xml).not.toContain("<f>");
    expect(hoja("Categorías").rows[1][1]).toBe("=cmd|' /C calc'!A0");
  });

  it("usuario sin registros: hojas con cabecera y cero filas", () => {
    const vacio: AppData = { accounts: [], categories: [], transactions: [], investments: [], budgets: [], settings: { mainCurrency: "USD", hideAmounts: true } };
    const sheets = buildFinanceSheets(vacio, META);
    for (const name of ["Cuentas", "Categorías", "Movimientos", "Transferencias", "Inversiones", "Valoraciones", "Presupuestos"]) {
      const sheet = sheets.find((s) => s.name === name)!;
      expect(sheet.rows, name).toEqual([]);
      expect(sheet.columns.length, name).toBeGreaterThan(0);
    }
    // El resumen nunca está vacío: contiene metadatos de la exportación.
    expect(sheets.find((s) => s.name === "Resumen")!.rows.length).toBeGreaterThan(5);
  });

  it("el nombre del archivo usa la fecha real de generación", () => {
    expect(exportFileName(new Date("2026-10-13T18:30:00Z"))).toBe("KOSMOS_Exportacion_2026-10-13.xlsx");
  });
});

/** El mismo DATOS con una transferencia trazada: tasa tal como la devuelve NUMERIC(30,12). */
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

describe("MULTIMONEDA 01A · tasa en la exportación Excel", () => {
  const hojaTasa = () => buildFinanceSheets(CON_TASA, META).find((h) => h.name === "Transferencias")!;

  it("la columna de tasa es TEXTO EXACTO con los12 decimales guardados (sin parsear ni escalar)", () => {
    const s = hojaTasa();
    expect(s.columns.find((c) => c.header === "Tasa (VES por 1 USD)")!.format).toBe("text");
    const conTasa = s.rows.find((r) => r[0] === "tx-4")!;
    expect(conTasa[17]).toBe("876.797600000000");
    expect(conTasa[18]).toBe("2026-10-04");
    expect(conTasa[19]).toBe("usuario");
    expect(conTasa[20]).toBe("declarada-usuario");
    // Los importes originales quedan intactos (enteros exactos, sin tocar).
    expect(conTasa[6]).toBe(100_000);
    expect(conTasa[15]).toBe(87_679_760);
    // Sin tasa: celdas vacías, nunca cero ni «undefined».
    const sinTasa = s.rows.find((r) => r[0] === "tx-3")!;
    expect(sinTasa.slice(17, 21)).toEqual(["", "", "", ""]);
  });

  it("en el XLSX la tasa queda como texto inline (nunca un número de Excel)", () => {
    const bytes = buildXlsx(buildFinanceSheets(CON_TASA, META));
    const xml = readZipEntry(bytes, "xl/worksheets/sheet5.xml")!; // hoja «Transferencias»
    expect(xml).toContain("876.797600000000"); // valor textual completo
    expect(xml).toContain("t=\"inlineStr\"");
    expect(xml).not.toContain("<v>876.7976"); // jamás como valor numérico escalado
    // Otras hojas intactas (regresión: Movimientos sigue en su hoja).
    expect(readZipEntry(bytes, "xl/worksheets/sheet4.xml")).toContain("Nómina");
  });
});

/** CON_TASA + una transferencia con referencia histórica de fx_rates (01B). */
const CON_REF: AppData = {
  ...DATOS,
  transactions: [
    ...DATOS.transactions,
    {
      id: "tx-4", type: "transfer", date: "2026-10-04", amount: 100_000, accountId: "acc-1", toAccountId: "acc-2",
      toAmount: 87_679_760, rate: "876.797600000000", rateEffectiveDate: "2026-10-04",
      rateSource: "usuario", rateVerificationMethod: "declarada-usuario",
    },
    {
      id: "tx-5", type: "transfer", date: "2026-10-05", amount: 100_000, accountId: "acc-1", toAccountId: "acc-2",
      toAmount: 87_679_760, rate: "876.797600000000", rateEffectiveDate: "2026-10-04",
      rateSource: "usuario", rateVerificationMethod: "seleccionada-fx-rates",
      rateFxRateId: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
    },
  ],
};

describe("MULTIMONEDA 01B · referencia FX en la exportación Excel", () => {
  const hojaRef = () => buildFinanceSheets(CON_REF, META).find((h) => h.name === "Transferencias")!;

  it("distingue la referencia histórica de la tasa manual en la columna nueva", () => {
    const s = hojaRef();
    expect(s.columns.find((c) => c.header === "Referencia FX (ID)")!.format).toBe("id");
    const hist = s.rows.find((r) => r[0] === "tx-5")!;
    expect(hist[20]).toBe("seleccionada-fx-rates");
    expect(hist[21]).toBe("6f9619ff-8b86-4d01-b42d-00cf4fc964ff");
    // La tasa manual (A) y la transferencia sin tasa no llevan referencia: celda vacía,
    // nunca cero ni «undefined» (así se distinguen a simple vista al auditar).
    expect(s.rows.find((r) => r[0] === "tx-4")![21]).toBe("");
    expect(s.rows.find((r) => r[0] === "tx-3")![21]).toBe("");
  });

  it("la columna nueva cae automáticamente en el anexo técnico del PDF (no en la tabla legible)", async () => {
    const { pdfFromSheets } = await import("@/lib/export/pdf-sections");
    const doc = pdfFromSheets(buildFinanceSheets(CON_REF, META), META);
    const anexo = doc.sections.find((s) => s.title === "Anexo técnico — Transferencias");
    expect(anexo).toBeTruthy();
    expect(anexo!.tables[0].columns.some((c) => c.header === "Referencia FX (ID)")).toBe(true);
    // La tabla legible de transferencias no crece: mantiene sus columnas humanas.
    const legible = doc.sections.find((s) => s.title === "Transferencias");
    expect(legible).toBeTruthy();
    expect(legible!.tables[0].columns.some((c) => c.header === "Referencia FX (ID)")).toBe(false);
  });
});

/** CON_TASA + una transferencia con comisión en la moneda de origen (02). */
const CON_COMISION: AppData = {
  ...DATOS,
  transactions: [
    ...DATOS.transactions,
    {
      id: "tx-6", type: "transfer", date: "2026-10-06", amount: 100_000, accountId: "acc-1", toAccountId: "acc-2",
      toAmount: 87_679_760, rate: "876.797600000000", rateEffectiveDate: "2026-10-04",
      rateSource: "usuario", rateVerificationMethod: "declarada-usuario", feeAmount: 250,
    },
  ],
};

describe("MULTIMONEDA 02 · comisión en la exportación Excel y el PDF", () => {
  const hojaFee = () => buildFinanceSheets(CON_COMISION, META).find((h) => h.name === "Transferencias")!;

  it("la comisión y el total debitado se exportan en la moneda de origen", () => {
    const s = hojaFee();
    expect(s.columns.find((c) => c.header === "Comisión (menor)")!.format).toBe("number");
    expect(s.columns.find((c) => c.header === "Total debitado (formato)")!.format).toBe("money");
    const conFee = s.rows.find((r) => r[0] === "tx-6")!;
    expect(conFee[8]).toBe(250); // Comisión (menor): centavos de la moneda de origen
    expect(conFee[9]).toContain("2,50");
    expect(conFee[10]).toBe(100_250); // Total debitado del origen = principal + comisión
    expect(conFee[11]).toContain("1.002,50");
    // El importe recibido y la tasa siguen intactos: la comisión no los toca.
    expect(conFee[15]).toBe(87_679_760);
    expect(conFee[17]).toBe("876.797600000000");
  });

  it("las transferencias históricas exportan comisión 0 y total = principal", () => {
    const sinFee = hojaFee().rows.find((r) => r[0] === "tx-3")!;
    expect(sinFee[8]).toBe(0);
    expect(sinFee[9]).toContain("0,00");
    expect(sinFee[10]).toBe(100_000);
  });

  it("la comisión y el total debitado aparecen en las tablas del PDF (legible y anexo)", async () => {
    const { pdfFromSheets } = await import("@/lib/export/pdf-sections");
    const doc = pdfFromSheets(buildFinanceSheets(CON_COMISION, META), META);
    const legible = doc.sections.find((s) => s.title === "Transferencias")!;
    expect(legible.tables[0].columns.some((c) => c.header === "Comisión (formato)")).toBe(true);
    expect(legible.tables[0].columns.some((c) => c.header === "Total debitado (formato)")).toBe(true);
    // El anexo técnico (todas las columnas) también las conserva.
    const anexo = doc.sections.find((s) => s.title === "Anexo técnico — Transferencias")!;
    expect(anexo.tables[0].columns.some((c) => c.header === "Comisión (menor)")).toBe(true);
    expect(anexo.tables[0].columns.some((c) => c.header === "Total debitado (menor)")).toBe(true);
  });
});
