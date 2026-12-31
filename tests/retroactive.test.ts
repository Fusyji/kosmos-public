import { describe, expect, it } from "vitest";
import { netWorthByCurrency } from "@/domain/calculations";
import { buildDemoData } from "@/demo/seed";
import { newValuation, positionOf, txsByInvestment } from "@/domain/investments";
import { checkIntegrity } from "@/domain/rules";
import { appDataSchema, valuationSchema } from "@/validation/schemas";
import { base, buy, inv, sell, tx, UNIT, withTx } from "./helpers";

/**
 * Integridad histórica: una valoración es un valor ABSOLUTO a su fecha. Los movimientos fechados antes
 * de esa fecha ya están dentro de ese valor, aunque se registren (o editen / eliminen) después.
 */
const pos = (txs: ReturnType<typeof buy>[], over = {}, upTo?: string) => positionOf(inv(over), txs, upTo);
const b1 = buy("2026-01-10", 1000, UNIT);
const b2 = buy("2026-02-10", 3000, UNIT);
// Valoración manual del 28-feb: toda la posición vale 5000. `netFlow` es el dato heredado de la fase 01.1.
const val = { valuations: [{ date: "2026-02-28", value: 5000, netFlow: 4000 }] };

describe("movimientos retroactivos anteriores a una valoración (la valoración manda)", () => {
  it("compra retroactiva: NO se suma al valor; sube el coste y baja el no realizado", () => {
    const late = buy("2026-02-15", 500, UNIT / 2);
    const p = pos([b1, b2, late], val);
    expect(p).toMatchObject({ value: 5000, contributed: 4500, costBasis: 4500, quantity: 2.5 * UNIT, unrealized: 500, realized: 0 });
  });
  it("venta retroactiva: NO resta del valor; realiza el resultado con el coste medio de ese día", () => {
    const late = sell("2026-02-20", 1500, UNIT / 2); // en cartera 2 u., coste 4000 → libera 1000
    const p = pos([b1, b2, late], val);
    expect(p).toMatchObject({ value: 5000, proceeds: 1500, realized: 500, costBasis: 3000, quantity: 1.5 * UNIT, unrealized: 2000 });
  });
  it("el orden del array (orden de registro) no cambia el resultado", () => {
    const late = buy("2026-02-15", 500, UNIT / 2);
    expect(pos([late, b2, b1], val)).toEqual(pos([b1, b2, late], val));
  });
  it("el patrimonio refleja el dinero que salió de la cuenta, sin crear valor en la inversión", () => {
    const late = buy("2026-02-15", 500, UNIT / 2);
    const d = { ...withTx(b1, b2, late), investments: [inv(val)] };
    expect(netWorthByCurrency(d, "2026-02-28").USD).toBe(100000 - 4500 + 5000);
  });
  it("coste medio de ventas posteriores se recalcula con la compra retroactiva (nada se guarda duplicado)", () => {
    const s = sell("2026-03-10", 1500, UNIT);
    expect(pos([b1, s]).realized).toBe(500); // coste 1000, 1 u. → realizado 500
    const p = pos([b1, buy("2026-02-01", 3000, UNIT), s]); // ahora hay 2 u. a coste medio 2000
    expect(p).toMatchObject({ realized: -500, costBasis: 2000, quantity: UNIT });
  });
  it("realizado + no realizado = valor + cobrado − aportado en todos los escenarios", () => {
    const late = buy("2026-02-15", 500, UNIT / 2);
    const lateSell = sell("2026-02-20", 1500, UNIT / 2);
    for (const list of [[b1, b2], [b1, b2, late], [b1, b2, lateSell], [b1, b2, late, lateSell]]) {
      const p = pos(list, val);
      expect(p.realized! + p.unrealized!).toBe(p.value + p.proceeds - p.contributed);
    }
  });
});

describe("valoraciones nuevas (includedTxIds): lo que existía al valorar nunca se vuelve a sumar", () => {
  const known = { valuations: [{ date: "2026-02-28", value: 5000, includedTxIds: [b1.id, b2.id] }] };
  it("mover la fecha de un movimiento ya incluido, antes o después de la valoración, no cambia el valor", () => {
    expect(pos([b1, { ...b2, date: "2026-03-05" }], known)).toMatchObject({ value: 5000, costBasis: 4000 });
    expect(pos([b1, { ...b2, date: "2026-02-28" }], known).value).toBe(5000);
  });
  it("un movimiento registrado después: fecha anterior a la valoración = incluido; igual o posterior = se suma", () => {
    const retro = buy("2026-02-15", 500, UNIT / 2);
    const sameDay = buy("2026-02-28", 700, UNIT / 2);
    const later = buy("2026-03-05", 1000, UNIT);
    expect(pos([b1, b2, retro], known).value).toBe(5000);
    expect(pos([b1, b2, sameDay], known).value).toBe(5700);
    expect(pos([b1, b2, later], known).value).toBe(6000);
    expect(pos([b1, b2, { ...later, date: "2026-02-20" }], known).value).toBe(5000); // corregir la fecha a una anterior
  });
  it("las ventas posteriores restan una sola vez y las retroactivas no restan", () => {
    expect(pos([b1, b2, sell("2026-03-10", 1500, UNIT / 2)], known).value).toBe(3500);
    expect(pos([b1, b2, sell("2026-02-20", 1500, UNIT / 2)], known).value).toBe(5000);
  });
  it("valorar de nuevo el mismo día no duplica: la nueva valoración sustituye a la anterior", () => {
    const sameDay = buy("2026-02-28", 700, UNIT / 2);
    const v2 = newValuation("2026-02-28", 5900, [b1, b2, sameDay]);
    expect(pos([b1, b2, sameDay], { valuations: [v2] }).value).toBe(5900);
    expect(pos([b1, b2, sameDay, buy("2026-02-28", 100, UNIT / 10)], { valuations: [v2] }).value).toBe(6000);
  });
  it("newValuation guarda los ids de lo ya registrado, ordenados y sin duplicados de otras inversiones", () => {
    expect(newValuation("2026-02-28", 5000, [b2, b1]).includedTxIds).toEqual([b1.id, b2.id].sort());
  });
  it("histórico: la valoración vigente a cada fecha ignora lo posterior a esa fecha", () => {
    const later = buy("2026-03-05", 1000, UNIT);
    expect(pos([b1, b2, later], known, "2026-02-28").value).toBe(5000);
    expect(pos([b1, b2, later], known, "2026-03-31").value).toBe(6000);
  });
});

describe("heredadas (sin includedTxIds) y eliminación de historia", () => {
  it("compra posterior a la fecha de la valoración se suma; mover una anterior detrás de ella también (sin identidad no hay otra pista)", () => {
    expect(pos([b1, b2, buy("2026-03-05", 1000, UNIT)], val).value).toBe(6000);
    expect(pos([b1, { ...b2, date: "2026-03-05" }], val).value).toBe(8000);
  });
  it("eliminar un movimiento histórico no altera la valoración: cambia solo el coste", () => {
    expect(pos([b2], val)).toMatchObject({ value: 5000, costBasis: 3000, unrealized: 2000 });
  });
});

describe("integridad al registrar movimientos retroactivos", () => {
  it("una venta anterior a la primera compra se rechaza (cronológicamente no hay nada que vender)", () => {
    expect(checkIntegrity(withTx(b1, sell("2026-01-05", 100, UNIT / 2)))).toMatch(/supera la cantidad/);
  });
  it("una compra retroactiva que cubre una venta ya registrada la hace válida", () => {
    const s = sell("2026-02-01", 100, UNIT / 2);
    expect(checkIntegrity(withTx(buy("2026-03-01", 1000, UNIT), s))).toMatch(/supera la cantidad/);
    expect(checkIntegrity(withTx(buy("2026-03-01", 1000, UNIT), buy("2026-01-15", 1000, UNIT), s))).toBeNull();
  });
});

describe("regresión: transferencias y gastos ordinarios no tocan las posiciones", () => {
  it("un gasto o una transferencia retroactivos mueven cuentas pero no el valor de la inversión", () => {
    const expense = tx({ type: "expense", amount: 700, accountId: "a", categoryId: "food", date: "2026-02-12" });
    const transfer = tx({ type: "transfer", amount: 900, toAmount: 900, accountId: "a", toAccountId: "b", date: "2026-02-14" });
    const d = { ...withTx(b1, b2, expense, transfer), investments: [inv(val)] };
    expect(positionOf(d.investments[0], [b1, b2], "2026-02-28").value).toBe(5000);
    expect(netWorthByCurrency(d, "2026-02-28").USD).toBe(100000 - 4000 - 700 + 5000); // la transferencia es neutra
    expect(checkIntegrity(d)).toBeNull();
  });
  it("base de pruebas intacta", () => expect(base.transactions).toEqual([]));
});

describe("compatibilidad con datos guardados y datos demo", () => {
  const demo = buildDemoData(new Date("2026-06-15T12:00:00"));
  const by = txsByInvestment(demo.transactions);
  it("demo: cada valoración lista sus movimientos y el valor de cada posición es su última valoración (sin flujos fantasma)", () => {
    for (const i of demo.investments) {
      expect(i.valuations.every((v) => Array.isArray(v.includedTxIds))).toBe(true);
      expect(positionOf(i, by.get(i.id) ?? []).value).toBe(i.currentValue);
    }
  });
  it("migración sin escritura: quitar includedTxIds (formato 01.1) da el mismo valor en toda la serie histórica", () => {
    for (const i of demo.investments) {
      const legacy = { ...i, valuations: i.valuations.map(({ date, value }) => ({ date, value })) };
      for (const v of i.valuations) expect(positionOf(legacy, by.get(i.id) ?? [], v.date).value).toBe(positionOf(i, by.get(i.id) ?? [], v.date).value);
    }
  });
  it("el esquema acepta valoraciones heredadas (netFlow) y nuevas (includedTxIds)", () => {
    expect(valuationSchema.safeParse({ date: "2026-02-28", value: 5000, netFlow: 4000 }).success).toBe(true);
    expect(valuationSchema.safeParse({ date: "2026-02-28", value: 5000, includedTxIds: ["a"] }).success).toBe(true);
    expect(appDataSchema.safeParse(demo).success).toBe(true);
  });
  it("una compra retroactiva sobre los datos demo no cambia el valor ni crea valor en el patrimonio de la inversión", () => {
    const etf = demo.investments.find((i) => i.id === "inv-etf")!;
    const late = { ...buy("2026-03-02", 2500, UNIT / 100, "inv-etf"), accountId: "acc-bank" };
    const before = positionOf(etf, by.get("inv-etf") ?? []);
    const after = positionOf(etf, [...(by.get("inv-etf") ?? []), late]);
    expect(after.value).toBe(before.value);
    expect(after.contributed - before.contributed).toBe(2500); // el coste medio de la venta posterior se recalcula, el aportado sube exactamente lo comprado
    expect(checkIntegrity({ ...demo, transactions: [...demo.transactions, late] })).toBeNull();
  });
});
