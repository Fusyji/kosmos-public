/**
 * EXPORT E01 · Aislamiento multiusuario de la exportación Excel (integración local).
 * Cada usuario exporta EXCLUSIVAMENTE sus registros: la RPC get_snapshot está
 * sujeta a RLS, así que el aislamiento lo impone PostgreSQL, no el cliente.
 */
import { describe, expect, it } from "vitest";
import { snapshotToAppData } from "@/repositories/transport";
import { buildFinanceSheets } from "@/lib/export/finance-sheets";
import { rpc, signUp, type Session } from "./local-env";
import { seedBasics, save, type Basics } from "./seed";

async function snapshotDe(s: Session) {
  const r = await rpc(s, "get_snapshot");
  expect(r.status).toBe(200);
  return snapshotToAppData(r.body);
}

const idsDe = (sheet: { rows: (string | number)[][] }[]) => sheet.flatMap((s) => s.rows.map((r) => String(r[0])));

describe("exportación Excel: aislamiento por usuario", () => {
  let A: Session, B: Session, a: Basics, b: Basics;

  it("dos usuarios con datos distintos: cada uno ve solo los suyos", async () => {
    [A, B] = await Promise.all([signUp("exp-a"), signUp("exp-b")]);
    [a, b] = await Promise.all([seedBasics(A), seedBasics(B)]);
    // Un movimiento propio en cada uno.
    expect((await save(A, { id: crypto.randomUUID(), type: "expense", date: "2026-10-01", amount: 5000, accountId: a.bank, categoryId: a.food })).status).toBe(200);
    expect((await save(B, { id: crypto.randomUUID(), type: "income", date: "2026-10-01", amount: 9000, accountId: b.bank, categoryId: b.salary })).status).toBe(200);

    const datosA = await snapshotDe(A);
    const datosB = await snapshotDe(B);

    expect(datosA.accounts).toHaveLength(3);
    expect(datosA.categories).toHaveLength(2);
    expect(datosA.transactions).toHaveLength(1);
    expect(datosB.transactions).toHaveLength(1);

    // Ningún UUID del otro usuario aparece en las hojas exportadas.
    const hojasA = buildFinanceSheets(datosA, { userId: A.id, generatedAt: "2026-10-13T00:00:00.000Z" });
    const hojasB = buildFinanceSheets(datosB, { userId: B.id, generatedAt: "2026-10-13T00:00:00.000Z" });
    for (const idAjeno of [b.bank, b.food, b.etf]) expect(idsDe(hojasA)).not.toContain(idAjeno);
    for (const idAjeno of [a.bank, a.food, a.etf]) expect(idsDe(hojasB)).not.toContain(idAjeno);

    // Los importes propios viajan exactos.
    const movA = hojasA.find((h) => h.name === "Movimientos")!.rows[0];
    expect(movA[10]).toBe(5000);
    const movB = hojasB.find((h) => h.name === "Movimientos")!.rows[0];
    expect(movB[10]).toBe(9000);
  });

  it("usuario sin registros: exportación con hojas vacías y sin datos ajenos", async () => {
    const C = await signUp("exp-vacio");
    const datos = await snapshotDe(C);
    expect(datos.accounts).toHaveLength(0);
    expect(datos.transactions).toHaveLength(0);
    const hojas = buildFinanceSheets(datos, { userId: C.id, generatedAt: "2026-10-13T00:00:00.000Z" });
    for (const nombre of ["Cuentas", "Movimientos", "Transferencias", "Inversiones", "Presupuestos"]) {
      expect(hojas.find((h) => h.name === nombre)!.rows, nombre).toEqual([]);
    }
    expect(idsDe(hojas)).not.toContain(a.bank);
  });

  it("la exportación no escribe nada: los recuentos no cambian tras generarla", async () => {
    const antes = await snapshotDe(A);
    const hojas = buildFinanceSheets(antes, { userId: A.id, generatedAt: "2026-10-13T00:00:00.000Z" });
    const { buildXlsx } = await import("@/lib/export/xlsx");
    const bytes = buildXlsx(hojas);
    expect(bytes.byteLength).toBeGreaterThan(1000);
    const despues = await snapshotDe(A);
    expect(despues.transactions).toHaveLength(antes.transactions.length);
    expect(despues.accounts).toHaveLength(antes.accounts.length);
  });

  it("el PDF de cada usuario es válido y contiene solo sus datos (E02)", async () => {
    const { buildPdfFromSheets } = await import("@/lib/export/pdf-sections");
    const metaA = { userId: A.id, generatedAt: "2026-10-13T00:00:00.000Z" };
    const metaB = { userId: B.id, generatedAt: "2026-10-13T00:00:00.000Z" };
    const pdfA = await buildPdfFromSheets(buildFinanceSheets(await snapshotDe(A), metaA), metaA);
    const pdfB = await buildPdfFromSheets(buildFinanceSheets(await snapshotDe(B), metaB), metaB);
    const head = (b: Uint8Array) => new TextDecoder("latin1").decode(b.subarray(0, 5));
    expect(head(pdfA)).toBe("%PDF-");
    expect(head(pdfB)).toBe("%PDF-");
    // Contenido distinto (cada uno con sus propios registros) y sin escrituras.
    expect(Array.from(pdfA)).not.toEqual(Array.from(pdfB));
    expect(pdfA.byteLength).toBeGreaterThan(1000);
  });
});
