import { describe, expect, it } from "vitest";
import { suggestions } from "@/domain/suggestions";
import { base, tx, withTx } from "./helpers";

const today = "2026-03-20";
const ids = (d = base) => suggestions(d, today).map((s) => s.id);
const spend = (amount: number, date = "2026-03-18") => tx({ type: "expense", amount, accountId: "a", categoryId: "food", date });

describe("sugerencias", () => {
  it("sin cuentas no sugiere nada (el resumen ya tiene su propio vacío)", () => {
    expect(suggestions({ ...base, accounts: [] }, today)).toEqual([]);
  });
  it("sin movimientos invita a registrar el primero", () => {
    expect(ids()).toEqual(["first-movement"]);
  });
  it("avisa tras 7 días sin movimientos, no antes", () => {
    expect(ids(withTx(tx({ type: "income", amount: 100, accountId: "a", categoryId: "pay", date: "2026-03-13" })))).toContain("inactive-2026-03");
    expect(ids(withTx(tx({ type: "income", amount: 100, accountId: "a", categoryId: "pay", date: "2026-03-14" })))).not.toContain("inactive-2026-03");
  });
  it("presupuesto al 80 % avisa y al pasarse lo dice; por debajo calla", () => {
    const d = (limit: number) => ({ ...withTx(spend(8000)), budgets: [{ id: "b1", categoryId: "food", currency: "USD" as const, limit }] });
    expect(suggestions(d(10000), today)[0].text).toContain("80 %");
    expect(suggestions(d(7000), today)[0].text).toContain("Superaste");
    expect(ids(d(100000))).not.toContain("budget-b1-2026-03");
  });
  it("gastar más de lo que se ingresa en la moneda principal", () => {
    expect(ids(withTx(spend(500), tx({ type: "income", amount: 100, accountId: "a", categoryId: "pay", date: "2026-03-18" })))).toContain("overspend-2026-03");
  });
  it("sugiere crear presupuesto con 5 gastos y ninguno creado", () => {
    expect(ids(withTx(...Array.from({ length: 5 }, () => spend(1))))).toContain("create-budget");
    expect(ids(withTx(spend(1)))).not.toContain("create-budget");
  });
});
