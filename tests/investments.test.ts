import { describe, expect, it } from "vitest";
import { accountBalances, periodSummary } from "@/domain/calculations";
import { portfolioTotals, positionOf } from "@/domain/investments";
import { checkIntegrity } from "@/domain/rules";
import { base, buy, inv, sell, tx, UNIT, withTx } from "./helpers";

const pos = (txs: ReturnType<typeof buy>[], over = {}, upTo?: string) => positionOf(inv(over), txs, upTo);

describe("compras", () => {
  it("compras parciales: capital, cantidad y coste acumulan; sin valoración el valor es el capital neto", () => {
    const p = pos([buy("2026-01-10", 1000, UNIT), buy("2026-02-10", 3000, UNIT)]);
    expect(p).toMatchObject({ contributed: 4000, proceeds: 0, quantity: 2 * UNIT, costBasis: 4000, realized: 0, value: 4000, valued: false, unrealized: 0 });
  });
  it("sin cantidades: coste conocido pero cantidad y precio no disponibles (null, no inventados)", () => {
    const p = pos([buy("2026-01-10", 1000)]);
    expect(p.quantity).toBeNull();
    expect(p.unitPrice).toBeNull();
    expect(p.costBasis).toBe(1000);
  });
});

describe("actualización de valoraciones", () => {
  const txs = [buy("2026-01-10", 1000, UNIT), buy("2026-02-10", 3000, UNIT)];
  const val = { valuations: [{ date: "2026-02-28", value: 5000, netFlow: 4000 }] };
  it("valor manual, no realizado, rentabilidad y precio unitario implícito", () => {
    const p = pos(txs, val);
    expect(p).toMatchObject({ value: 5000, valued: true, unrealized: 1000, roi: 25, unitPrice: 2500 });
  });
  it("compras posteriores a la valoración suman al valor (sin pérdida ficticia)", () => {
    const p = pos([...txs, buy("2026-03-05", 1000, UNIT)], val);
    expect(p.value).toBe(6000);
    expect(p.unrealized).toBe(1000);
  });
  it("una valoración posterior reemplaza la anterior y respeta la fecha histórica", () => {
    const v2 = { valuations: [...val.valuations, { date: "2026-04-30", value: 7000, netFlow: 4000 }] };
    expect(pos(txs, v2).value).toBe(7000);
    expect(pos(txs, v2, "2026-03-31").value).toBe(5000);
    expect(pos(txs, v2, "2026-01-31")).toMatchObject({ contributed: 1000, value: 1000 }); // antes de la 1.ª valoración
  });
  it("datos antiguos sin netFlow: se infiere por fecha (migración sin pérdida)", () => {
    const legacy = { valuations: [{ date: "2026-02-28", value: 5000 }] };
    expect(pos([...txs, buy("2026-03-05", 1000)], legacy).value).toBe(6000);
    expect(pos(txs, legacy).value).toBe(5000);
  });
  it("no hay valores negativos", () => {
    expect(pos([buy("2026-01-10", 100, UNIT), sell("2026-01-20", 900, UNIT)], { valuations: [{ date: "2026-01-15", value: 100, netFlow: 100 }] }).value).toBe(0);
  });
});

describe("ventas", () => {
  const txs = [buy("2026-01-10", 1000, UNIT), buy("2026-02-10", 3000, UNIT)];
  const val = { valuations: [{ date: "2026-02-28", value: 5000, netFlow: 4000 }] };
  it("venta parcial con cantidad: coste medio, realizado y no realizado", () => {
    const p = pos([...txs, sell("2026-03-10", 2500, UNIT)], val);
    expect(p).toMatchObject({ quantity: UNIT, costBasis: 2000, realized: 500, proceeds: 2500, netFlow: 1500, value: 2500, unrealized: 500 });
  });
  it("venta total: cierra la posición y realiza todo el resultado", () => {
    const p = pos([...txs, sell("2026-03-10", 6000, undefined, true)], val);
    expect(p).toMatchObject({ quantity: 0, costBasis: 0, realized: 2000, value: 0, closed: true, unrealized: 0 });
  });
  it("venta total con pérdida también cierra a 0 (no deja residuo)", () => {
    const p = pos([...txs, sell("2026-03-10", 3000, undefined, true)], val);
    expect(p).toMatchObject({ realized: -1000, value: 0, closed: true });
  });
  it("recomprar tras cerrar reabre la posición; valorar después también", () => {
    const closed = [...txs, sell("2026-03-10", 6000, undefined, true)];
    expect(pos([...closed, buy("2026-04-01", 500, UNIT)], val).closed).toBe(false);
    expect(pos(closed, { valuations: [...val.valuations, { date: "2026-03-20", value: 0, netFlow: -2000 }] }).closed).toBe(false);
  });
  it("venta parcial SIN cantidad: realizado y coste quedan no disponibles (null) pero el valor sigue", () => {
    const p = pos([...txs, sell("2026-03-10", 2500)], val);
    expect(p).toMatchObject({ costBasis: null, realized: null, unrealized: null, roi: null, quantity: null });
    expect(p.value).toBe(2500);
    expect(p.problems).toEqual([]);
  });
  it("sin cantidades en las compras, una venta parcial con cantidad tampoco es calculable; la total sí", () => {
    const noQty = [buy("2026-01-10", 1000), buy("2026-02-10", 3000)];
    expect(pos([...noQty, sell("2026-03-10", 2000, UNIT)], val).realized).toBeNull();
    expect(pos([...noQty, sell("2026-03-10", 6000, undefined, true)], val).realized).toBe(2000);
  });
  it("el null del realizado es permanente (no se 'cura' con ventas posteriores)", () => {
    const p = pos([...txs, sell("2026-03-10", 100), sell("2026-03-11", 100, UNIT)], val);
    expect(p.realized).toBeNull();
  });
  it("redondeo del coste medio: 1/3 de 1000 = 333, resto 667, realizado 67", () => {
    const p = pos([buy("2026-01-10", 1000, 3 * UNIT), sell("2026-01-20", 400, UNIT)]);
    expect(p).toMatchObject({ costBasis: 667, realized: 67, quantity: 2 * UNIT });
  });
  it("cripto fraccionaria: 0,00123456 comprados por 75,43 y vendida la mitad exacta", () => {
    const p = pos([buy("2026-01-10", 7543, 123456), sell("2026-01-20", 4000, 61728)]);
    expect(p).toMatchObject({ costBasis: 3771, realized: 4000 - 3772, quantity: 61728 });
    expect(3772 + p.costBasis!).toBe(7543); // lo liberado + lo que queda = lo aportado: nada se pierde ni se duplica
  });
  it("vender más de lo que hay se marca como problema", () => {
    const p = pos([...txs, sell("2026-03-10", 100, 3 * UNIT)], val);
    expect(p.problems[0]).toMatch(/supera la cantidad/);
  });
});

describe("determinismo", () => {
  it("mismo resultado sin importar el orden del array; en el mismo día la compra va antes que la venta", () => {
    const list = [buy("2026-01-10", 1000, UNIT), sell("2026-01-10", 500, UNIT / 2), buy("2026-01-12", 1000, UNIT)];
    const a = pos(list);
    const b = pos([...list].reverse());
    const c = pos([list[2], list[0], list[1]]);
    expect(b).toEqual(a);
    expect(c).toEqual(a);
    expect(a.problems).toEqual([]);
  });
});

describe("mismo día: orden estable aunque los ids se ordenen al revés", () => {
  it("compra + venta parcial + venta total el mismo día es siempre válida (regresión: dependía del id aleatorio)", () => {
    const b = { ...buy("2026-03-10", 1000, 10 * UNIT), id: "m" };
    const partial = { ...sell("2026-03-10", 600, 4 * UNIT), id: "z" }; // id mayor que el de la venta total
    const total = { ...sell("2026-03-10", 800, undefined, true), id: "a" };
    for (const order of [[b, partial, total], [total, partial, b], [partial, total, b]]) {
      const p = pos(order);
      expect(p.problems).toEqual([]);
      expect(p).toMatchObject({ realized: 400, quantity: 0, costBasis: 0, closed: true, value: 0 });
    }
    expect(checkIntegrity(withTx(b, partial, total))).toBeNull();
  });
});

describe("efecto en cuentas y estadísticas", () => {
  const d = withTx(buy("2026-03-01", 20000, UNIT), sell("2026-03-15", 5000, UNIT / 4));
  it("la compra baja el saldo y la venta lo sube; ninguna es gasto ni ingreso", () => {
    expect(accountBalances(d).get("a")).toBe(100000 - 20000 + 5000);
    const s = periodSummary(d, "2026-03", "2026-03");
    expect(s.expense).toEqual({});
    expect(s.income).toEqual({});
    expect(s.result).toEqual({});
    expect(s.invested.USD).toBe(20000);
    expect(s.divested.USD).toBe(5000);
  });
  it("totales por moneda: un indicador es null si falta en alguna posición", () => {
    const two = {
      ...d,
      investments: [inv({ id: "i" }), inv({ id: "j", name: "Otra" })],
      transactions: [...d.transactions, buy("2026-03-02", 100, UNIT, "j"), sell("2026-03-03", 50, undefined, false, "j")],
    };
    const t = portfolioTotals(two.investments, two.transactions).get("USD")!;
    expect(t.realized).toBeNull();
    expect(t.contributed).toBe(20100);
  });
});

describe("integridad", () => {
  const ok = withTx(buy("2026-01-10", 1000, UNIT), sell("2026-01-20", 500, UNIT / 2));
  it("estado coherente", () => expect(checkIntegrity(ok)).toBeNull());
  it("eliminar la compra de la que depende una venta deja un estado inválido (se rechaza)", () => {
    const next = { ...ok, transactions: ok.transactions.filter((t) => t.type !== "investment") };
    expect(checkIntegrity(next)).toMatch(/supera la cantidad/);
  });
  it("venta en cuenta de otra moneda", () => {
    const bad = withTx(buy("2026-01-10", 1000, UNIT), tx({ type: "divestment", amount: 10, accountId: "c", investmentId: "i", date: "2026-01-12" }));
    expect(checkIntegrity(bad)).toMatch(/misma moneda/);
  });
  it("referencias huérfanas e ids duplicados", () => {
    expect(checkIntegrity(withTx(tx({ type: "expense", amount: 1, accountId: "NOPE", categoryId: "food" })))).toMatch(/cuenta no existe/);
    const t = tx({ type: "expense", amount: 1, accountId: "a", categoryId: "food" });
    expect(checkIntegrity(withTx(t, t))).toMatch(/duplicado/);
    expect(checkIntegrity({ ...base, budgets: [{ id: "b", categoryId: "zzz", currency: "USD", limit: 1 }] })).toMatch(/categoría inexistente/);
  });
});
