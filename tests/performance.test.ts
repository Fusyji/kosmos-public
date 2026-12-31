import { describe, expect, it } from "vitest";
import { accountBalances, monthlySeries } from "@/domain/calculations";
import { addMonths, monthRange } from "@/domain/dates";
import { checkIntegrity } from "@/domain/rules";
import { buildDemoData } from "@/demo/seed";
import { appDataSchema } from "@/validation/schemas";

// Presupuesto generoso (evita flakiness) pero detecta regresiones algorítmicas (p. ej. O(n²) accidental).
describe("rendimiento con ~26 000 movimientos", () => {
  const d = buildDemoData(new Date(2026, 9, 10));
  const big = { ...d, transactions: Array.from({ length: 80 }, (_, k) => d.transactions.map((t) => ({ ...t, id: `${t.id}-${k}` }))).flat() };
  const months = monthRange(addMonths("2026-10", -11), "2026-10");
  const time = (fn: () => void) => {
    const t0 = performance.now();
    fn();
    return performance.now() - t0;
  };
  it("series, saldos, esquema e integridad", () => {
    expect(big.transactions.length).toBeGreaterThan(20000);
    expect(time(() => monthlySeries(big, months, "USD"))).toBeLessThan(1500);
    expect(time(() => accountBalances(big))).toBeLessThan(200);
    expect(time(() => appDataSchema.parse(big))).toBeLessThan(1500);
    // checkIntegrity conserva el tope de réplicas porque las ventas duplicadas superarían la cantidad: se mide sobre datos sin ventas.
    const noSales = { ...big, transactions: big.transactions.filter((t) => t.type !== "divestment") };
    expect(time(() => checkIntegrity(noSales))).toBeLessThan(1500);
  });
});
