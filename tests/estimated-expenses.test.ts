import { describe, expect, it } from "vitest";
import { appliesInMonth, estimatedDueDate, estimatedExpenseSchema, estimatedPaymentId } from "@/domain/estimated-expenses";
import { buildDemoData } from "@/demo/seed";
import { buildFinanceSheets } from "@/lib/export/finance-sheets";
import { pdfFromSheets } from "@/lib/export/pdf-sections";
import { createLocalStorageRepository } from "@/repositories/local-storage-repository";

const expense = { id: "60000000-0000-4000-8000-000000000001", name: "Internet", kind: "fixed" as const, month: "2026-10", day: 31, amount: 1000, currency: "USD" as const, categoryId: "cat-e0" };

describe("gastos estimados", () => {
  it("muestra los fijos desde su primer mes y los variables solo en su mes", () => {
    expect(appliesInMonth(expense, "2026-09")).toBe(false);
    expect(appliesInMonth(expense, "2026-11")).toBe(true);
    expect(appliesInMonth({ ...expense, kind: "variable" }, "2026-11")).toBe(false);
    expect(estimatedExpenseSchema.safeParse({ ...expense, day: 32 }).success).toBe(false);
  });
  it("ajusta el día al último del mes, incluidos años bisiestos", () => {
    expect(estimatedDueDate("2026-02", 31)).toBe("2026-02-28");
    expect(estimatedDueDate("2028-02", 31)).toBe("2028-02-29");
  });
  it("usa el mismo identificador al reintentar y uno distinto en otro mes", async () => {
    const first = await estimatedPaymentId(expense.id, "2026-10");
    expect(await estimatedPaymentId(expense.id, "2026-10")).toBe(first);
    expect(await estimatedPaymentId(expense.id, "2026-11")).not.toBe(first);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(await estimatedPaymentId(expense.id, "2026-11")).toBe("eca00988-7e67-599b-b46f-219c8b9c1133");
  });
  it("incluye los gastos estimados en la copia Excel y PDF", () => {
    const meta = { userId: "demo", generatedAt: "2026-11-05T12:00:00Z" };
    const sheets = buildFinanceSheets(buildDemoData(), meta, undefined, [expense]);
    expect(sheets.find((sheet) => sheet.name === "Gastos estimados")?.rows[0]).toContain("Internet");
    expect(pdfFromSheets(sheets, meta).sections.some((section) => section.title === "Gastos estimados")).toBe(true);
  });
  it("protege en demo la categoría usada por un gasto y restablece el seguimiento", async () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) };
    const repo = createLocalStorageRepository(storage);
    await repo.loadAll();
    await repo.categories.create({ id: "cat-new", name: "Servicios", kind: "expense" });
    storage.setItem("kosmos-estimated-expenses-demo:anon", JSON.stringify([{ ...expense, categoryId: "cat-new" }]));
    await expect(repo.categories.remove("cat-new")).rejects.toThrow("gastos estimados");
    await expect(repo.categories.update({ id: "cat-new", name: "Servicios", kind: "income" })).rejects.toThrow("categoría en uso");
    await repo.resetData();
    expect(storage.getItem("kosmos-estimated-expenses-demo:anon")).toBe("[]");
  });
});
