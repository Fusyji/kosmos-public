// Integridad financiera contra la instancia local, con el dominio TypeScript como referencia de cálculo.
import { beforeAll, describe, expect, it } from "vitest";
import { accountBalances } from "@/domain/calculations";
import { positionOf, txsByInvestment } from "@/domain/investments";
import { checkIntegrity } from "@/domain/rules";
import type { AppData, Transaction } from "@/domain/types";
import { appDataSchema } from "@/validation/schemas";
import { call, daysAgo, fromSnapshot, patch, remove, rpc, select, signUp, today, uuid, wireTx, type Session } from "./local-env";
import { buy, save, seedBasics, sell, UNIT, valuate, type Basics } from "./seed";

/** Estado del usuario tal como lo verá la app: snapshot → AppData validado por el dominio. */
async function load(s: Session): Promise<AppData> {
  const r = await rpc(s, "get_snapshot");
  expect(r.status).toBe(200);
  const data = appDataSchema.parse(fromSnapshot(r.body));
  expect(checkIntegrity(data), "el estado del servidor cumple checkIntegrity").toBeNull();
  return data;
}
const position = (d: AppData, invId: string) => positionOf(d.investments.find((i) => i.id === invId)!, txsByInvestment(d.transactions).get(invId) ?? []);
const ledgerCounts = async (s: Session) => ({
  tx: (await select(s, "transactions", "?select=id")).body.length,
  rev: (await select(s, "ledger_revisions", "?select=id")).body.length,
});
const expectError = (r: { status: number; body: { message: string } }, code: string) => expect([r.status, r.body.message]).toEqual([400, code]);

describe("ingresos, gastos y transferencias", () => {
  let S: Session, b: Basics;
  beforeAll(async () => {
    S = await signUp("fin-basic");
    b = await seedBasics(S);
  });
  it("ingreso y gasto: importes exactos como texto y saldo coherente con el dominio", async () => {
    expect((await save(S, { id: uuid(), type: "income", date: today(), amount: 250000, accountId: b.bank, categoryId: b.salary })).status).toBe(200);
    expect((await save(S, { id: uuid(), type: "expense", date: daysAgo(3), amount: 1234, accountId: b.bank, categoryId: b.food })).status).toBe(200);
    const raw = (await rpc(S, "get_snapshot")).body;
    expect(raw.transactions.map((t: { amount: string }) => t.amount).sort()).toEqual(["1234", "250000"]);
    expect(accountBalances(await load(S)).get(b.bank)).toBe(100000 + 250000 - 1234);
  });
  it("la categoría debe corresponder al tipo", async () => {
    expectError(await save(S, { id: uuid(), type: "expense", date: today(), amount: 1, accountId: b.bank, categoryId: b.salary }), "validation");
  });
  it("transferencias: misma moneda exige importes iguales; entre monedas exige el recibido; nunca a la misma cuenta", async () => {
    const base = { type: "transfer" as const, date: today(), accountId: b.bank };
    expectError(await save(S, { ...base, id: uuid(), amount: 5000, toAccountId: b.savings, toAmount: 4000 }), "validation");
    expectError(await save(S, { ...base, id: uuid(), amount: 5000, toAccountId: b.ves }), "validation");
    expectError(await save(S, { ...base, id: uuid(), amount: 5000, toAccountId: b.bank, toAmount: 5000 }), "validation");
    expect((await save(S, { ...base, id: uuid(), amount: 5000, toAccountId: b.savings, toAmount: 5000 })).status).toBe(200);
    expect((await save(S, { ...base, id: uuid(), amount: 1000, toAccountId: b.ves, toAmount: 36500 })).status).toBe(200);
    const d = await load(S);
    const bal = accountBalances(d);
    expect([bal.get(b.savings), bal.get(b.ves)]).toEqual([5000, 36500]);
  });
  it("fecha futura rechazada (tolerancia de 1 día por zona horaria)", async () => {
    const future = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    expectError(await save(S, { id: uuid(), type: "income", date: future, amount: 1, accountId: b.bank, categoryId: b.salary }), "validation");
  });
});

describe("duplicados e idempotencia", () => {
  let S: Session, b: Basics;
  beforeAll(async () => {
    S = await signUp("fin-idem");
    b = await seedBasics(S);
  });
  it("mismo request_id: se devuelve el resultado guardado y no se duplica nada", async () => {
    const t: Transaction = { id: uuid(), type: "transfer", date: today(), amount: 700, accountId: b.bank, toAccountId: b.savings, toAmount: 700 };
    const requestId = uuid();
    const r1 = await save(S, t, { requestId });
    const r2 = await save(S, t, { requestId });
    expect([r1.status, r2.status, r2.body.replayed]).toEqual([200, 200, true]);
    expect(r2.body.transaction).toEqual(r1.body.transaction);
    expect((await ledgerCounts(S)).tx).toBe(1);
  });
  it("mismo id con otra petición: idéntico = duplicado inocuo; distinto = id_conflict", async () => {
    const t: Transaction = { id: uuid(), type: "transfer", date: today(), amount: 300, accountId: b.bank, toAccountId: b.savings, toAmount: 300 };
    expect((await save(S, t)).status).toBe(200);
    const again = await save(S, t);
    expect([again.status, again.body.duplicate]).toEqual([200, true]);
    expectError(await save(S, { ...t, amount: 301, toAmount: 301 }), "id_conflict");
    expect((await ledgerCounts(S)).tx).toBe(2);
  });
  it("reutilizar un request_id con otra petición → request_reused", async () => {
    const requestId = uuid();
    expect((await save(S, { id: uuid(), type: "income", date: today(), amount: 1, accountId: b.bank, categoryId: b.salary }, { requestId })).status).toBe(200);
    expectError(await save(S, { id: uuid(), type: "income", date: today(), amount: 2, accountId: b.bank, categoryId: b.salary }, { requestId }), "request_reused");
  });
});

describe("inversiones: compra → valoración → venta parcial → revaloración → venta total", () => {
  let S: Session, b: Basics;
  beforeAll(async () => {
    S = await signUp("fin-inv");
    b = await seedBasics(S);
  });
  it("coste medio, realizado y no realizado exactos (mismo escenario que el E2E)", async () => {
    expect((await save(S, buy(b, today(), 100000, 10 * UNIT))).status).toBe(200);
    expect((await valuate(S, b.etf, today(), 120000)).status).toBe(200);
    expect(position(await load(S), b.etf)).toMatchObject({ value: 120000, unrealized: 20000, costBasis: 100000 });
    expect((await save(S, sell(b, today(), 60000, 4 * UNIT))).status).toBe(200);
    expect(position(await load(S), b.etf)).toMatchObject({ realized: 20000, costBasis: 60000, quantity: 6 * UNIT, value: 60000 });
    expect((await valuate(S, b.etf, today(), 72000)).status).toBe(200); // misma fecha: sustituye la anterior
    expect(position(await load(S), b.etf)).toMatchObject({ value: 72000, unrealized: 12000 });
    const revs = (await select(S, "ledger_revisions", "?entity=eq.valuation&select=action&order=id")).body.map((r: { action: string }) => r.action);
    expect(revs).toEqual(["create", "replace"]); // la valoración sustituida queda en el historial
  });
  it("vender más de lo que hay se rechaza sin escrituras parciales", async () => {
    const before = await ledgerCounts(S);
    expectError(await save(S, sell(b, today(), 1, 7 * UNIT)), "position_invalid");
    expectError(await save(S, sell(b, today(), 1, 5 * UNIT, true)), "position_invalid"); // venta total con cantidad distinta
    expect(await ledgerCounts(S)).toEqual(before);
  });
  it("venta total cierra la posición", async () => {
    expect((await save(S, sell(b, today(), 80000, undefined, true))).status).toBe(200);
    expect(position(await load(S), b.etf)).toMatchObject({ realized: 40000, value: 0, closed: true, costBasis: 0 });
  });
  it("redondeo del coste medio idéntico al dominio: 1/3 de 1000 → coste 667, realizado 67", async () => {
    expect((await save(S, buy(b, daysAgo(10), 1000, 3 * UNIT, b.btc))).status).toBe(200);
    expect((await save(S, sell(b, daysAgo(9), 400, UNIT, false, b.btc))).status).toBe(200);
    expect(position(await load(S), b.btc)).toMatchObject({ costBasis: 667, realized: 67, quantity: 2 * UNIT });
  });
});

describe("valoraciones históricas, retroactivos y mismo día", () => {
  let S: Session, b: Basics;
  let valId: string;
  let oldBuy: Transaction;
  let oldBuyVersion: string;
  beforeAll(async () => {
    S = await signUp("fin-val");
    b = await seedBasics(S);
    oldBuy = buy(b, daysAgo(20), 1000, UNIT);
    oldBuyVersion = (await save(S, oldBuy)).body.transaction.rowVersion;
    expect((await save(S, buy(b, daysAgo(15), 3000, UNIT))).status).toBe(200);
    const v = await valuate(S, b.etf, today(), 5000);
    expect(v.body.valuation.includedTxIds).toHaveLength(2);
    valId = v.body.valuation.id;
  });
  it("compra retroactiva: pide confirmación sin escribir; confirmada, el valor absoluto NO cambia", async () => {
    const t = buy(b, daysAgo(5), 500, UNIT / 2);
    const before = await ledgerCounts(S);
    const r1 = await save(S, t);
    expect(r1.body).toMatchObject({ status: "needs_confirmation", affectedValuations: [{ id: valId, value: "5000" }] });
    expect(await ledgerCounts(S)).toEqual(before);
    const r2 = await save(S, t, { ack: [valId] });
    expect(r2.body.status).toBe("ok");
    expect(position(await load(S), b.etf)).toMatchObject({ value: 5000, contributed: 4500, costBasis: 4500, unrealized: 500 });
    const val = (await select(S, "valuations", `?id=eq.${valId}&select=review_needed_at`)).body[0];
    expect(val.review_needed_at).not.toBeNull();
  });
  it("mismo día sin marcar: se suma al valor; marcado como anterior: queda incluido (y pide confirmación)", async () => {
    expect((await save(S, buy(b, today(), 700, UNIT / 2))).body.status).toBe("ok");
    expect(position(await load(S), b.etf).value).toBe(5700);
    const t = buy(b, today(), 300, UNIT / 4);
    expect((await save(S, t, { sameDay: true })).body.status).toBe("needs_confirmation");
    expect((await save(S, t, { sameDay: true, ack: [valId] })).body.status).toBe("ok");
    const d = await load(S);
    expect(d.investments.find((i) => i.id === b.etf)!.valuations.at(-1)!.includedTxIds).toContain(t.id);
    expect(position(d, b.etf).value).toBe(5700); // el de 300 ya estaba dentro de la valoración
  });
  it("editar un movimiento ya valorado: confirmación exigida para TODAS las valoraciones afectadas; cambiar solo la descripción no avisa", async () => {
    const edited = { ...oldBuy, amount: 1200 };
    expect((await save(S, edited, { expectedVersion: oldBuyVersion })).body.status).toBe("needs_confirmation");
    expect((await save(S, edited, { expectedVersion: oldBuyVersion, ack: [uuid()] })).body.status).toBe("needs_confirmation");
    const ok = await save(S, edited, { expectedVersion: oldBuyVersion, ack: [valId] });
    expect(ok.body.status).toBe("ok");
    expect(position(await load(S), b.etf).value).toBe(5700); // el valor absoluto no se recalcula
    const desc = await save(S, { ...edited, description: "nota" }, { expectedVersion: ok.body.transaction.rowVersion });
    expect(desc.body.status).toBe("ok");
    oldBuyVersion = desc.body.transaction.rowVersion;
  });
  it("borrar un movimiento incluido pide confirmación; borrar una compra que deja en descubierto una venta se rechaza", async () => {
    // A la fecha −1 hay 2,5 u. (las compras de hoy son posteriores): vender 3 se rechazaría por orden cronológico.
    expectError(await save(S, sell(b, daysAgo(1), 100, 3 * UNIT), { ack: [valId] }), "position_invalid");
    expect((await save(S, sell(b, daysAgo(1), 100, 2 * UNIT), { ack: [valId] })).body.status).toBe("ok");
    const del = { p_request_id: uuid(), p_id: oldBuy.id, p_expected_version: oldBuyVersion };
    expect((await rpc(S, "delete_transaction", del)).body.status).toBe("needs_confirmation");
    expectError(await rpc(S, "delete_transaction", { ...del, p_request_id: uuid(), p_ack: [valId] }), "position_invalid"); // quedarían 1,5 u. para una venta de 2
    expect((await select(S, "transactions", `?id=eq.${oldBuy.id}&select=id`)).body).toHaveLength(1); // nada se borró
  });
  it("valoración fuera de hoy ±1 día → validation", async () => {
    expectError(await valuate(S, b.etf, daysAgo(5), 1), "validation");
  });
});

describe("precisión monetaria (sin pasar por number en el transporte)", () => {
  let S: Session, b: Basics;
  beforeAll(async () => {
    S = await signUp("fin-prec");
    b = await seedBasics(S);
  });
  const tx = (amount: unknown) => ({ id: uuid(), type: "income", date: today(), amount, accountId: b.bank, categoryId: b.salary });
  const raw = (p_tx: unknown) => rpc(S, "save_transaction", { p_request_id: uuid(), p_tx });
  it("máximo exacto 10^12 aceptado y devuelto como texto idéntico", async () => {
    const r = await raw(tx("1000000000000"));
    expect([r.status, r.body.transaction.amount]).toEqual([200, "1000000000000"]);
  });
  it("rechaza: por encima del máximo, número JSON, decimales, 2^53+1, notación científica, negativos", async () => {
    for (const bad of ["1000000000001", 100, "12.5", "9007199254740993", "1e3", "-5", "0"]) expectError(await raw(tx(bad)), "validation");
  });
  it("cantidades: 10^15 unidades atómicas aceptadas exactas; 10^15+1 rechazadas", async () => {
    const ok = await raw({ ...wireTx(buy(b, today(), 1, 1)), quantity: "1000000000000000" });
    expect([ok.status, ok.body.transaction.quantity]).toEqual([200, "1000000000000000"]);
    expectError(await raw({ ...wireTx(buy(b, today(), 1, 1)), quantity: "1000000000000001" }), "validation");
  });
  it("el snapshot completo se convierte al dominio sin pérdida", async () => {
    const d = await load(S);
    expect(d.transactions.find((t) => t.amount === 1_000_000_000_000)).toBeDefined();
    expect(d.transactions.find((t) => t.quantity === 1_000_000_000_000_000)).toBeDefined();
  });
});

describe("guardas de integridad en CRUD directo", () => {
  let S: Session, b: Basics;
  beforeAll(async () => {
    S = await signUp("fin-guard");
    b = await seedBasics(S);
    expect((await save(S, { id: uuid(), type: "expense", date: today(), amount: 10, accountId: b.bank, categoryId: b.food })).status).toBe(200);
    expect((await save(S, buy(b, today(), 10, UNIT))).status).toBe(200);
  });
  it("no se borra una cuenta, categoría o inversión con movimientos (FK RESTRICT)", async () => {
    for (const [t, id] of [["accounts", b.bank], ["categories", b.food], ["investments", b.etf]]) {
      const r = await remove(S, t, `?id=eq.${id}`);
      expect([r.status, r.body.code], t).toEqual([409, "23503"]);
    }
  });
  it("moneda de cuenta/inversión con movimientos y tipo de categoría en uso: inmutables", async () => {
    expect((await patch(S, "accounts", `?id=eq.${b.bank}`, { currency: "VES" })).body.message).toBe("account_has_movements");
    expect((await patch(S, "investments", `?id=eq.${b.etf}`, { currency: "VES" })).body.message).toBe("investment_has_movements");
    expect((await patch(S, "categories", `?id=eq.${b.food}`, { kind: "income" })).body.message).toBe("category_in_use");
  });
  it("categoría duplicada (sin distinguir mayúsculas) y presupuesto duplicado → 23505", async () => {
    expect((await call(S.token, "POST", "/categories", [{ id: uuid(), name: "COMIDA", kind: "expense" }])).body.code).toBe("23505");
    expect((await call(S.token, "POST", "/budgets", [{ id: uuid(), category_id: b.food, currency: "USD", limit: 100 }])).status).toBe(201);
    expect((await call(S.token, "POST", "/budgets", [{ id: uuid(), category_id: b.food, currency: "USD", limit: 200 }])).body.code).toBe("23505");
  });
  it("inversión sin movimientos pero con valoración: se borra y la valoración cae en cascada", async () => {
    expect((await valuate(S, b.btc, today(), 1)).status).toBe(200);
    expect((await remove(S, "investments", `?id=eq.${b.btc}`)).status).toBe(200);
    expect((await select(S, "valuations", `?investment_id=eq.${b.btc}&select=id`)).body).toEqual([]);
  });
  it("app_bootstrap es idempotente y la fila de ajustes no se puede borrar", async () => {
    expect((await rpc(S, "app_bootstrap")).body).toEqual({ mainCurrency: "USD", hideAmounts: false });
    expect((await rpc(S, "app_bootstrap")).status).toBe(200);
    expect((await remove(S, "user_settings", `?user_id=eq.${S.id}`)).status).toBe(403);
  });
});

describe("paridad SQL ↔ dominio: secuencias pseudoaleatorias de compras y ventas", () => {
  it("cada operación es aceptada o rechazada igual que checkIntegrity, y el resultado final coincide", async () => {
    const S = await signUp("fin-parity");
    const b = await seedBasics(S);
    let seed = 20261011;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const local: Transaction[] = [];
    const domainData = (): AppData => ({
      accounts: [{ id: b.bank, name: "Banco", type: "bank", currency: "USD", openingBalance: 100000 }],
      categories: [],
      transactions: local,
      investments: [{ id: b.etf, name: "ETF", kind: "etf", currency: "USD", currentValue: 0, valuations: [] }],
      budgets: [],
      settings: { mainCurrency: "USD", hideAmounts: false },
    });
    let rejected = 0;
    for (let i = 0; i < 40; i++) {
      const date = daysAgo(Math.floor(rnd() * 30));
      const qty = rnd() < 0.15 ? undefined : (1 + Math.floor(rnd() * 5)) * (UNIT / 2);
      const t = rnd() < 0.55 ? buy(b, date, 100 + Math.floor(rnd() * 900), qty) : sell(b, date, 100 + Math.floor(rnd() * 900), qty, rnd() < 0.15);
      const domainOk = checkIntegrity({ ...domainData(), transactions: [...local, t] }) === null;
      const r = await save(S, t);
      const serverOk = r.status === 200;
      expect(serverOk, `op ${i}: dominio=${domainOk} servidor=${r.body.message ?? "ok"}`).toBe(domainOk);
      if (domainOk) local.push(t);
      else rejected++;
    }
    expect(rejected, "la secuencia debe incluir operaciones inválidas").toBeGreaterThan(0);
    const remote = await load(S);
    // El servidor guardó exactamente las operaciones que el dominio aceptó (ni una más, ni una menos).
    expect(local.length).toBeGreaterThan(0);
    expect(remote.transactions.map((t) => t.id).sort()).toEqual(local.map((t) => t.id).sort());
    const p = (txs: Transaction[]) => positionOf(domainData().investments[0], txs);
    expect(position(remote, b.etf)).toEqual(p(local));
  });
});
