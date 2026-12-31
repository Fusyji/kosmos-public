// Concurrencia real: varias sesiones (dispositivos) del mismo usuario lanzando RPC a la vez contra PostgREST.
import { describe, expect, it } from "vitest";
import { positionOf, txsByInvestment } from "@/domain/investments";
import { appDataSchema } from "@/validation/schemas";
import { fromSnapshot, insert, rpc, select, signIn, signUp, today, uuid, type Session } from "./local-env";
import { buy, save, seedBasics, sell, UNIT, valuate } from "./seed";

const qtyOf = async (s: Session, inv: string) => {
  const d = appDataSchema.parse(fromSnapshot((await rpc(s, "get_snapshot")).body));
  return positionOf(d.investments.find((i) => i.id === inv)!, txsByInvestment(d.transactions).get(inv) ?? []);
};

describe("ventas simultáneas por encima de la posición", () => {
  it("dos dispositivos venden 6 de 10 unidades a la vez: exactamente uno gana, sin corrupción (×5 rondas)", async () => {
    const A1 = await signUp("conc-sell");
    const A2 = await signIn(A1);
    const b = await seedBasics(A1);
    for (let round = 0; round < 5; round++) {
      // Inversión nueva por ronda: con todo fechado hoy, el orden del día (compras → parciales → total) mezclaría rondas.
      const inv = uuid();
      expect((await insert(A1, "investments", [{ id: inv, name: `Ronda ${round}`, kind: "etf", currency: "USD" }])).status).toBe(201);
      expect((await save(A1, buy(b, today(), 1000, 10 * UNIT, inv))).status).toBe(200);
      const [r1, r2] = await Promise.all([save(A1, sell(b, today(), 600, 6 * UNIT, false, inv)), save(A2, sell(b, today(), 600, 6 * UNIT, false, inv))]);
      const outcomes = [r1, r2].map((r) => (r.status === 200 ? "ok" : r.body.message)).sort();
      expect(outcomes, `ronda ${round}`).toEqual(["ok", "position_invalid"]);
      const p = await qtyOf(A1, inv);
      expect([p.problems, p.quantity]).toEqual([[], 4 * UNIT]);
    }
  });
  it("cinco ventas de 3 unidades contra 10 en paralelo: exactamente 3 aceptadas, quedan 1 unidad", async () => {
    const A1 = await signUp("conc-five");
    const sessions = [A1, ...(await Promise.all([1, 2, 3, 4].map(() => signIn(A1))))];
    const b = await seedBasics(A1);
    expect((await save(A1, buy(b, today(), 1000, 10 * UNIT))).status).toBe(200);
    const results = await Promise.all(sessions.map((s) => save(s, sell(b, today(), 300, 3 * UNIT))));
    expect(results.filter((r) => r.status === 200)).toHaveLength(3);
    expect(results.filter((r) => r.body.message === "position_invalid")).toHaveLength(2);
    expect((await qtyOf(A1, b.etf)).quantity).toBe(UNIT);
  });
});

describe("valoración concurrente con compras", () => {
  it("add_valuation ‖ save_transaction: la instantánea incluye la compra si y solo si fue anterior; el valor es coherente (×8)", async () => {
    const A1 = await signUp("conc-val");
    const A2 = await signIn(A1);
    const b = await seedBasics(A1);
    expect((await save(A1, buy(b, today(), 1000, UNIT))).status).toBe(200);
    for (let i = 0; i < 8; i++) {
      const t = buy(b, today(), 100, UNIT / 10);
      const V = 5000 + i;
      const [rv, rt] = await Promise.all([valuate(A1, b.etf, today(), V), save(A2, t)]);
      expect([rv.status, rt.status]).toEqual([200, 200]);
      const included: string[] = rv.body.valuation.includedTxIds;
      const p = await qtyOf(A1, b.etf);
      // Si la compra entró en la instantánea, el valor es V; si llegó después, V + 100. Nunca ambos ni ninguno.
      expect(p.value).toBe(included.includes(t.id) ? V : V + 100);
    }
  });
});

describe("ediciones concurrentes e idempotencia bajo carrera", () => {
  it("dos ediciones con la misma versión: una ok, otra conflict", async () => {
    const A1 = await signUp("conc-edit");
    const A2 = await signIn(A1);
    const b = await seedBasics(A1);
    const t = { id: uuid(), type: "expense" as const, date: today(), amount: 100, accountId: b.bank, categoryId: b.food };
    const v = (await save(A1, t)).body.transaction.rowVersion;
    const rs = await Promise.all([save(A1, { ...t, amount: 200 }, { expectedVersion: v }), save(A2, { ...t, amount: 300 }, { expectedVersion: v })]);
    expect(rs.map((r) => (r.status === 200 ? "ok" : r.body.message)).sort()).toEqual(["conflict", "ok"]);
  });
  it("doble clic: el mismo request_id enviado a la vez desde dos sesiones → una sola fila", async () => {
    const A1 = await signUp("conc-dup");
    const A2 = await signIn(A1);
    const b = await seedBasics(A1);
    const t = { id: uuid(), type: "transfer" as const, date: today(), amount: 500, accountId: b.bank, toAccountId: b.savings, toAmount: 500 };
    const requestId = uuid();
    const rs = await Promise.all([save(A1, t, { requestId }), save(A2, t, { requestId })]);
    expect(rs.map((r) => r.status)).toEqual([200, 200]);
    expect(rs.filter((r) => r.body.replayed)).toHaveLength(1);
    expect((await select(A1, "transactions", "?select=id")).body).toHaveLength(1);
  });
  it("mover movimientos entre dos inversiones en sentidos opuestos a la vez no produce deadlock", async () => {
    const A1 = await signUp("conc-swap");
    const A2 = await signIn(A1);
    const b = await seedBasics(A1);
    const t1 = buy(b, today(), 100, UNIT, b.etf);
    const t2 = buy(b, today(), 100, UNIT, b.btc);
    const v1 = (await save(A1, t1)).body.transaction.rowVersion;
    const v2 = (await save(A1, t2)).body.transaction.rowVersion;
    for (let i = 0; i < 5; i++) {
      const [r1, r2] = await Promise.all([
        save(A1, { ...t1, investmentId: i % 2 ? b.etf : b.btc }, { expectedVersion: String(Number(v1) + i) }),
        save(A2, { ...t2, investmentId: i % 2 ? b.btc : b.etf }, { expectedVersion: String(Number(v2) + i) }),
      ]);
      expect([r1.status, r2.status], `iteración ${i}: ${r1.body.message ?? ""} ${r2.body.message ?? ""}`).toEqual([200, 200]);
    }
  });
});
