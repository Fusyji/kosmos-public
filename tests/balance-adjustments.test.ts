import { describe, expect, it } from "vitest";
import { accountBalances, periodSummary } from "@/domain/calculations";
import { accountHasMovements, checkIntegrity } from "@/domain/rules";
import { buildFinanceSheets } from "@/lib/export/finance-sheets";
import { pdfFromSheets } from "@/lib/export/pdf-sections";
import { createLocalStorageRepository } from "@/repositories/local-storage-repository";
import { base, tx } from "./helpers";

describe("ajustes de saldo", () => {
  it("respeta la fecha histórica y no modifica el resumen de ingresos y gastos", () => {
    const data = { ...base, transactions: [tx({ type: "expense", accountId: "a", categoryId: "food", amount: 10000, date: "2026-03-10" })],
      balanceAdjustments: [{ id: "adjustment", accountId: "a", date: "2026-03-15", amount: -20000, target: 70000 }] };
    expect(accountBalances(data, "2026-03-14").get("a")).toBe(90000);
    expect(accountBalances(data, "2026-03-15").get("a")).toBe(70000);
    expect(periodSummary(data, "2026-03", "2026-03").expense.USD).toBe(10000);
    expect(accountHasMovements({ ...base, balanceAdjustments: data.balanceAdjustments }, "a")).toBe(true);
    expect(checkIntegrity({ ...data, accounts: [] })).toBeTruthy();
    const meta = { userId: "demo", generatedAt: "2026-11-05T12:00:00Z" };
    const sheets = buildFinanceSheets(data, meta);
    expect(sheets.find((sheet) => sheet.name === "Ajustes de saldo")?.rows[0]).toContain(-20000);
    expect(pdfFromSheets(sheets, meta).sections.some((section) => section.title === "Ajustes de saldo")).toBe(true);
  });

  it("en demo fija el saldo y no duplica una solicitud repetida", async () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) };
    const repo = createLocalStorageRepository(storage);
    const data = await repo.loadAll();
    const id = data.accounts[0].id;
    await repo.setAccountBalance(id, -1234, "request-1");
    await repo.setAccountBalance(id, -1234, "request-1");
    const updated = await repo.loadAll();
    expect(accountBalances(updated).get(id)).toBe(-1234);
    expect(updated.balanceAdjustments).toHaveLength(1);
    await expect(repo.setAccountBalance(id, 5, "request-1")).rejects.toThrow("ya fue utilizada");
  });
});
