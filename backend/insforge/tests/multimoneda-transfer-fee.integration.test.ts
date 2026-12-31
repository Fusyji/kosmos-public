/**
 * MULTIMONEDA 02 · Comisión opcional en transferencias (integración local).
 *
 * Cubre los criterios de la fase sobre el esquema nuevo (el resto ya está
 * cubierto por multimoneda-rate (01A), multimoneda-fx-reference (01B) —que
 * deben seguir pasando— y por tests unitarios):
 *   1. Transferencia SIN comisión: comportamiento histórico idéntico
 *      (fee_amount NULL; la instantánea no inventa el campo).
 *   2. USD→USD con comisión: el origen debita principal + comisión.
 *   3. USD→VES con tasa manual + comisión: la comisión NO entra en la tasa.
 *   4. VES→USD con referencia histórica 01B + comisión: conviven.
 *   5. USDT sin tasa BCV + comisión.
 *   6. Comisión cero explícita; negativa, no entera, fuera de rango, en un
 *      gasto y como número JSON se RECHAZAN (validación PostgreSQL).
 *   7. Fondos insuficientes al sumar comisión: el débito refleja exactamente
 *      principal + comisión (saldos negativos permitidos, regla vigente).
 *   8. Edición de comisión con versión exigida; versión obsoleta → conflicto.
 *   9. Eliminación: revierte principal y comisión exactamente.
 *  10. Idempotencia (mismo request_id) y ledger SIN duplicados.
 *  11. Aislamiento entre usuarios.
 *  12. Compatibilidad con movimientos anteriores (appDataSchema).
 *  13. Exportación Excel/PDF con datos reales de la RPC.
 *  14. Seguridad de la RPC: auxiliares sin EXECUTE; sin sesión no se escribe.
 *
 * SOLO LOCAL: nunca contra InsForge Cloud.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { ANON, call, daysAgo, fromSnapshot, insert, rpc, select, signUp, uuid, type Res, type Session } from "./local-env";
import { save, type Basics } from "./seed";
import { accountBalances } from "@/domain/calculations";
import { appDataSchema } from "@/validation/schemas";
import { convertUsdMinorToVesMinor } from "@/modules/fx/fx-money";
import type { Transaction } from "@/domain/types";

const RATE = "876.7976";
const PROC = { rateSource: "usuario", rateVerificationMethod: "declarada-usuario" } as const;

/** Siembra de fx_rates con la clave administrativa de la instancia LOCAL desechable. */
function adminKey(): string {
  const dir = process.env.INSFORGE_LOCAL_DIR!;
  const project = JSON.parse(readFileSync(path.join(dir, ".insforge/project.json"), "utf8")) as { api_key: string };
  return project.api_key;
}
const admin = (method: string, p: string, body?: unknown): Promise<Res> => call(adminKey(), method, p, body);

// Fecha única por ejecución (par+fecha es único en la instancia reutilizable).
const D_REF = daysAgo(900 + Math.floor(Math.random() * 15_000));
const REF_ID = uuid();

async function basics(s: Session): Promise<Basics> {
  const b: Basics = { bank: uuid(), savings: uuid(), ves: uuid(), food: uuid(), salary: uuid(), etf: uuid(), btc: uuid() };
  const ok = (r: { status: number }) => expect(r.status, "alta directa").toBe(201);
  ok(await insert(s, "accounts", [
    { id: b.bank, name: "Banco USD", type: "bank", currency: "USD", opening_balance: 1_000_000 },
    { id: b.savings, name: "Ahorro USD", type: "savings", currency: "USD", opening_balance: 0 },
    { id: b.ves, name: "Banco VES", type: "bank", currency: "VES", opening_balance: 1_000_000_000 },
  ]));
  ok(await insert(s, "categories", [{ id: b.food, name: "Comida", kind: "expense" }]));
  return b;
}

async function readTx(s: Session, id: string) {
  const r = await select(s, "transactions", `?select=amount,to_amount,fee_amount,row_version&id=eq.${id}`);
  expect(r.status).toBe(200);
  expect(r.body).toHaveLength(1);
  return r.body[0] as { amount: number; to_amount: number | null; fee_amount: number | null; row_version: number };
}

async function balances(s: Session) {
  const snap = await rpc(s, "get_snapshot");
  expect(snap.status).toBe(200);
  const data = fromSnapshot(snap.body);
  return { data, bal: accountBalances(data) };
}

/** Payload crudo contra la RPC (tal como lo recibiría una solicitud manipulada). */
function raw(s: Session, tx: Record<string, unknown>): Promise<Res> {
  return rpc(s, "save_transaction", { p_request_id: uuid(), p_tx: tx });
}
const textoError = (r: Res) => `${r.body?.message ?? ""} ${r.body?.details ?? ""}`;

describe("MULTIMONEDA 02 · comisión opcional en transferencias (integración local)", () => {
  beforeAll(async () => {
    const r = await admin("POST", "/api/database/records/fx_rates", [
      { id: REF_ID, base_currency: "USD", quote_currency: "VES", rate: RATE, effective_date: D_REF, source: "BCV", verification_method: "manual-operador" },
    ]);
    expect(r.status, "siembra local de fx_rates").toBe(201);
  });

  it("1 · sin comisión: comportamiento histórico idéntico y sin feeAmount en la instantánea", async () => {
    const A = await signUp("fee-sin");
    const b = await basics(A);
    const id = uuid();
    const r = await save(A, { id, type: "transfer", date: "2026-10-13", amount: 50_000, accountId: b.bank, toAccountId: b.savings, toAmount: 50_000 });
    expect(r.status).toBe(200);
    expect((await readTx(A, id)).fee_amount).toBeNull();
    const { data, bal } = await balances(A);
    const t = data.transactions.find((x) => x.id === id)!;
    expect("feeAmount" in t).toBe(false); // la instantánea no inventa el campo
    expect(appDataSchema.safeParse(data).success).toBe(true); // 01A/01B intactos
    expect(bal.get(b.bank)).toBe(950_000);
    expect(bal.get(b.savings)).toBe(50_000);
  });

  it("2 · USD→USD con comisión: el origen debita principal + comisión", async () => {
    const A = await signUp("fee-usdusd");
    const b = await basics(A);
    const id = uuid();
    const r = await save(A, { id, type: "transfer", date: "2026-10-13", amount: 50_000, accountId: b.bank, toAccountId: b.savings, toAmount: 50_000, feeAmount: 250 });
    expect(r.status).toBe(200);
    expect((await readTx(A, id)).fee_amount).toBe(250);
    const { data, bal } = await balances(A);
    expect(data.transactions.find((x) => x.id === id)!.feeAmount).toBe(250);
    expect(bal.get(b.bank)).toBe(1_000_000 - 50_000 - 250); // principal + comisión
    expect(bal.get(b.savings)).toBe(50_000); // el destino recibe intacto
  });

  it("3 · USD→VES con tasa manual + comisión: la comisión NO entra en la tasa", async () => {
    const A = await signUp("fee-usdves");
    const b = await basics(A);
    const recibido = Number(convertUsdMinorToVesMinor(100_000n, RATE)!);
    const id = uuid();
    const r = await save(A, {
      id, type: "transfer", date: "2026-10-13", amount: 100_000, accountId: b.bank, toAccountId: b.ves,
      toAmount: recibido, rate: RATE, rateEffectiveDate: "2026-10-13", ...PROC, feeAmount: 1_000,
    });
    expect(r.status).toBe(200); // el trigger de coherencia validó to_amount SIN considerar la comisión
    const row = await readTx(A, id);
    expect(row.to_amount).toBe(recibido);
    expect(row.fee_amount).toBe(1_000);
    const { bal } = await balances(A);
    expect(bal.get(b.ves)).toBe(1_000_000_000 + recibido);
    expect(bal.get(b.bank)).toBe(1_000_000 - 100_000 - 1_000);
  });

  it("4 · VES→USD con referencia histórica 01B + comisión: conviven", async () => {
    const A = await signUp("fee-ref");
    const b = await basics(A);
    const id = uuid();
    const r = await save(A, {
      id, type: "transfer", date: D_REF, amount: 876_797_600, accountId: b.ves, toAccountId: b.bank,
      toAmount: 1_000_000, rate: RATE, rateEffectiveDate: D_REF,
      rateSource: "usuario", rateVerificationMethod: "seleccionada-fx-rates", rateFxRateId: REF_ID,
      feeAmount: 100_000,
    });
    expect(r.status).toBe(200);
    const row = await readTx(A, id);
    expect(row.fee_amount).toBe(100_000);
    expect(row.to_amount).toBe(1_000_000); // recibido intacto por la comisión
    const { data, bal } = await balances(A);
    const t = data.transactions.find((x) => x.id === id)!;
    expect(t.rateFxRateId).toBe(REF_ID); // 01B sin tocar
    expect(t.feeAmount).toBe(100_000);
    expect(bal.get(b.ves)).toBe(1_000_000_000 - 876_797_600 - 100_000);
    expect(bal.get(b.bank)).toBe(1_000_000 + 1_000_000);
  });

  it("5 · USDT sin tasa BCV + comisión", async () => {
    const A = await signUp("fee-usdt");
    const b = await basics(A);
    const usdt = uuid();
    expect((await insert(A, "accounts", [{ id: usdt, name: "Billetera USDT", type: "wallet", currency: "USDT", opening_balance: 0 }])).status).toBe(201);
    const id = uuid();
    const r = await save(A, { id, type: "transfer", date: "2026-10-13", amount: 100_000, accountId: b.bank, toAccountId: usdt, toAmount: 100_000, feeAmount: 300 });
    expect(r.status).toBe(200);
    const row = await readTx(A, id);
    expect(row.fee_amount).toBe(300);
    expect(row.to_amount).toBe(100_000);
    const { bal } = await balances(A);
    expect(bal.get(usdt)).toBe(100_000);
    expect(bal.get(b.bank)).toBe(1_000_000 - 100_000 - 300);
  });

  it("6 · cero explícito se guarda; negativa, no entera, fuera de rango, en gasto y como número se rechazan", async () => {
    const A = await signUp("fee-valida");
    const b = await basics(A);
    const id = uuid();
    const ok0 = await raw(A, { id, type: "transfer", date: "2026-10-13", amount: "1000", accountId: b.bank, toAccountId: b.savings, toAmount: "1000", feeAmount: "0" });
    expect(ok0.status).toBe(200);
    expect((await readTx(A, id)).fee_amount).toBe(0); // «0» explícito persiste (equivalente a ausente)
    const casos: Array<[unknown, RegExp]> = [
      ["-1", /comisión|negativ|validation/i], // negativa (texto)
      ["1.5", /validation/i], // no entera
      ["1000000000001", /validation/i], // fuera de rango (MAX_MINOR + 1)
      [250, /validation/i], // número JSON: el contrato exige texto
    ];
    for (const [fee, esperado] of casos) {
      const r = await raw(A, { id: uuid(), type: "transfer", date: "2026-10-13", amount: "1000", accountId: b.bank, toAccountId: b.savings, toAmount: "1000", feeAmount: fee });
      expect(r.status, JSON.stringify(fee)).toBe(400);
      expect(textoError(r), JSON.stringify(fee)).toMatch(esperado);
    }
    // Comisión en un GASTO: rechazada por alcance (trigger y _parse_tx).
    const gasto = await raw(A, { id: uuid(), type: "expense", date: "2026-10-13", amount: "1000", accountId: b.bank, categoryId: b.food, feeAmount: "100" });
    expect(gasto.status).toBe(400);
    expect(textoError(gasto)).toMatch(/comisión solo aplica a transferencias/i);
    // Campo inexistente: la whitelist del servidor lo rechaza.
    const campo = await raw(A, { id: uuid(), type: "transfer", date: "2026-10-13", amount: "1000", accountId: b.bank, toAccountId: b.savings, toAmount: "1000", feeAmountx: "5" });
    expect(campo.status).toBe(400);
    expect(textoError(campo)).toMatch(/no permitido/i);
  });

  it("7 · fondos insuficientes al sumar comisión: el débito refleja principal + comisión", async () => {
    const A = await signUp("fee-fondos");
    const b = await basics(A);
    // Ahorro vacío transfiere más de lo que tiene: el sistema no bloquea saldos
    // negativos (regla vigente) y el saldo resultante es exactamente −(principal+comisión).
    const r = await save(A, { id: uuid(), type: "transfer", date: "2026-10-13", amount: 500_000, accountId: b.savings, toAccountId: b.bank, toAmount: 500_000, feeAmount: 1_000 });
    expect(r.status).toBe(200);
    const { bal } = await balances(A);
    expect(bal.get(b.savings)).toBe(-501_000);
    expect(bal.get(b.bank)).toBe(1_000_000 + 500_000);
  });

  it("8 · edición de comisión con versión exigida; versión obsoleta → conflicto", async () => {
    const A = await signUp("fee-edit");
    const b = await basics(A);
    const id = uuid();
    const creada = await save(A, { id, type: "transfer", date: "2026-10-13", amount: 50_000, accountId: b.bank, toAccountId: b.savings, toAmount: 50_000, feeAmount: 250 });
    expect(creada.status).toBe(200);
    const v1 = String(creada.body?.transaction?.rowVersion);
    const editada = await rpc(A, "save_transaction", {
      p_request_id: uuid(),
      p_tx: { id, type: "transfer", date: "2026-10-13", amount: "50000", accountId: b.bank, toAccountId: b.savings, toAmount: "50000", feeAmount: "500" },
      p_expected_version: v1,
    });
    expect(editada.status).toBe(200);
    const row = await readTx(A, id);
    expect(row.fee_amount).toBe(500); // sin residuos de la comisión anterior
    expect(row.row_version).toBe(Number(v1) + 1);
    const { bal } = await balances(A);
    expect(bal.get(b.bank)).toBe(1_000_000 - 50_000 - 500); // solo la comisión vigente
    // Versión obsoleta: conflicto, nada se aplica.
    const obsoleta = await rpc(A, "save_transaction", {
      p_request_id: uuid(),
      p_tx: { id, type: "transfer", date: "2026-10-13", amount: "50000", accountId: b.bank, toAccountId: b.savings, toAmount: "50000", feeAmount: "900" },
      p_expected_version: v1,
    });
    expect(obsoleta.status).toBe(400);
    expect(textoError(obsoleta)).toMatch(/conflict/i);
    expect((await readTx(A, id)).fee_amount).toBe(500);
  });

  it("9 · eliminación: revierte principal y comisión exactamente", async () => {
    const A = await signUp("fee-borra");
    const b = await basics(A);
    const id = uuid();
    const creada = await save(A, { id, type: "transfer", date: "2026-10-13", amount: 50_000, accountId: b.bank, toAccountId: b.savings, toAmount: 50_000, feeAmount: 250 });
    expect(creada.status).toBe(200);
    const v = String(creada.body?.transaction?.rowVersion);
    const borra = await rpc(A, "delete_transaction", { p_request_id: uuid(), p_id: id, p_expected_version: v });
    expect(borra.status).toBe(200);
    const { data, bal } = await balances(A);
    expect(data.transactions.some((t) => t.id === id)).toBe(false);
    expect(bal.get(b.bank)).toBe(1_000_000); // revertido al saldo de apertura
    expect(bal.get(b.savings)).toBe(0);
  });

  it("10 · idempotencia (replay y reenvío) y ledger sin duplicados", async () => {
    const A = await signUp("fee-idem");
    const b = await basics(A);
    const id = uuid();
    const p_tx = { id, type: "transfer", date: "2026-10-13", amount: "50000", accountId: b.bank, toAccountId: b.savings, toAmount: "50000", feeAmount: "250" };
    const request_id = uuid();
    const primera = await rpc(A, "save_transaction", { p_request_id: request_id, p_tx });
    expect(primera.status).toBe(200);
    // Reenvío del MISMO request_id: devuelve la respuesta registrada, sin reejecutar.
    const replay = await rpc(A, "save_transaction", { p_request_id: request_id, p_tx });
    expect(replay.status).toBe(200);
    expect(replay.body?.transaction?.id).toBe(id);
    // request_id NUEVO con el MISMO alta: idempotente, marcada como duplicada.
    const reenvio = await rpc(A, "save_transaction", { p_request_id: uuid(), p_tx });
    expect(reenvio.status).toBe(200);
    expect(reenvio.body?.duplicate).toBe(true);
    const { data, bal } = await balances(A);
    expect(data.transactions.filter((t) => t.id === id)).toHaveLength(1); // sin doble aplicación
    expect(bal.get(b.bank)).toBe(1_000_000 - 50_000 - 250);
    // Una sola entrada de ledger por operación real (create); ni el replay ni el
    // reenvío añaden nada.
    const ledger = await select(A, "ledger_revisions", `?select=action&entity=eq.transaction&entity_id=eq.${id}`);
    expect(ledger.status).toBe(200);
    expect(ledger.body).toHaveLength(1);
    expect(ledger.body[0].action).toBe("create");
  });

  it("11 · aislamiento: otro usuario no ve ni puede tocar la comisión ajena", async () => {
    const A = await signUp("fee-aisla-a");
    const B = await signUp("fee-aisla-b");
    const b = await basics(A);
    const id = uuid();
    expect((await save(A, { id, type: "transfer", date: "2026-10-13", amount: 50_000, accountId: b.bank, toAccountId: b.savings, toAmount: 50_000, feeAmount: 250 })).status).toBe(200);
    const ajeno = await select(B, "transactions", `?select=id&id=eq.${id}`);
    expect(ajeno.status).toBe(200);
    expect(ajeno.body).toHaveLength(0);
    const borra = await rpc(B, "delete_transaction", { p_request_id: uuid(), p_id: id, p_expected_version: "1" });
    expect(borra.status).toBe(400);
    expect(textoError(borra)).toMatch(/not_found/i);
    const ledger = await select(B, "ledger_revisions", `?select=id&entity_id=eq.${id}`);
    expect(ledger.status).toBe(200);
    expect(ledger.body).toHaveLength(0);
  });

  it("12 · compatibilidad: transferencias anteriores (sin comisión) siguen validas", async () => {
    const A = await signUp("fee-compat");
    const b = await basics(A);
    // Múltiples formas heredadas: sin comisión, y movimiento no transferencia.
    expect((await save(A, { id: uuid(), type: "transfer", date: "2026-10-10", amount: 1_000, accountId: b.bank, toAccountId: b.ves, toAmount: 36_500 })).status).toBe(200);
    expect((await save(A, { id: uuid(), type: "expense", date: "2026-10-10", amount: 2_500, accountId: b.bank, categoryId: b.food })).status).toBe(200);
    const snap = await rpc(A, "get_snapshot");
    expect(snap.status).toBe(200);
    const data = fromSnapshot(snap.body);
    expect(appDataSchema.safeParse(data).success).toBe(true);
    for (const t of data.transactions) expect("feeAmount" in t).toBe(false);
  });

  it("13 · exportación Excel y PDF reflejan la comisión con datos reales de la RPC", async () => {
    const A = await signUp("fee-export");
    const b = await basics(A);
    expect((await save(A, { id: uuid(), type: "transfer", date: "2026-10-13", amount: 50_000, accountId: b.bank, toAccountId: b.savings, toAmount: 50_000, feeAmount: 250 })).status).toBe(200);
    const { data } = await balances(A);
    const META = { userId: "test", generatedAt: "2026-10-15T00:00:00Z" };
    const { buildFinanceSheets } = await import("@/lib/export/finance-sheets");
    const { pdfFromSheets } = await import("@/lib/export/pdf-sections");
    const hoja = buildFinanceSheets(data, META).find((h) => h.name === "Transferencias")!;
    const fila = hoja.rows[0];
    expect(fila[8]).toBe(250); // Comisión (menor)
    expect(fila[10]).toBe(50_250); // Total debitado (menor) = principal + comisión
    expect(fila[9]).toContain("2,50");
    const doc = pdfFromSheets(buildFinanceSheets(data, META), META);
    const legible = doc.sections.find((s) => s.title === "Transferencias")!;
    expect(legible.tables[0].columns.some((c) => c.header === "Comisión (formato)")).toBe(true);
    expect(legible.tables[0].columns.some((c) => c.header === "Total debitado (formato)")).toBe(true);
  });

  it("14 · seguridad de la RPC: auxiliares sin EXECUTE y sin sesión no se escribe", async () => {
    const A = await signUp("fee-seg");
    const b = await basics(A);
    const tx: Transaction = { id: uuid(), type: "transfer", date: "2026-10-13", amount: 50_000, accountId: b.bank, toAccountId: b.savings, toAmount: 50_000, feeAmount: 250 };
    // Sin sesión (token anónimo): la escritura queda vedada.
    const anon = await call(ANON, "POST", "/api/database/rpc/save_transaction", { p_request_id: uuid(), p_tx: { id: tx.id, type: "transfer", date: "2026-10-13", amount: "50000", accountId: b.bank, toAccountId: b.savings, toAmount: "50000", feeAmount: "250" } });
    expect(anon.status).toBeGreaterThanOrEqual(400);
    // Auxiliares con la lógica de la comisión: SIN EXECUTE para el rol cliente
    // (bloque idéntico a 01A/01B; el trigger se dispara como dueño).
    for (const fn of ["_parse_tx", "tg_transaction_rate_check"]) {
      const r = await rpc(A, fn, fn === "_parse_tx" ? { p_uid: A.id, p_tx: {} } : {});
      expect([400, 403, 404, 405], fn).toContain(r.status);
    }
    // `_tx_json` sí es ejecutable por authenticated (catálogo base 02.1, sin
    // cambios): es un serializador puro SIN acceso a datos — no puede filtrar
    // la comisión ni nada del libro mayor.
    const txJson = await rpc(A, "_tx_json", { t: {} });
    expect(txJson.status).toBe(200);
    expect(JSON.stringify(txJson.body ?? "")).not.toContain(b.bank); // ni siquiera el id de una cuenta
    // La transferencia legítima de este usuario sigue guardándose.
    expect((await save(A, tx)).status).toBe(200);
  });
});
