import { describe, expect, it } from "vitest";
import { pendingIncomeSchema, pendingPaymentSchema, pendingRemaining } from "@/domain/pending-income";
import { buildDemoData } from "@/demo/seed";
import { buildFinanceSheets } from "@/lib/export/finance-sheets";
import { pdfFromSheets } from "@/lib/export/pdf-sections";

const income = { id: "10000000-0000-4000-8000-000000000001", name: "Ana", currency: "USD" as const, amount: 10000 };

describe("seguimiento de ingresos pendientes", () => {
  it("descuenta solo abonos de la cuenta por cobrar correspondiente", () => {
    const payment = { id: "20000000-0000-4000-8000-000000000001", pendingIncomeId: income.id, date: "2026-11-05", amount: 4000 };
    expect(pendingRemaining(income, [payment, { ...payment, pendingIncomeId: "10000000-0000-4000-8000-000000000002" }])).toBe(6000);
  });
  it("rechaza importes inválidos y fechas inexistentes", () => {
    expect(pendingIncomeSchema.safeParse({ ...income, amount: 0 }).success).toBe(false);
    expect(pendingPaymentSchema.safeParse({ id: income.id, pendingIncomeId: income.id, date: "2026-02-30", amount: 1 }).success).toBe(false);
  });
  it("incluye los importes pendientes y sus abonos en las hojas y el PDF", () => {
    const payment = { id: "20000000-0000-4000-8000-000000000001", pendingIncomeId: income.id, date: "2026-11-05", amount: 4000 };
    const meta = { userId: "demo", generatedAt: "2026-11-05T12:00:00Z" };
    const sheets = buildFinanceSheets(buildDemoData(), meta, { incomes: [income], payments: [payment] });
    expect(sheets.find((sheet) => sheet.name === "Ingresos pendientes")?.rows[0]).toContain(6000);
    expect(sheets.find((sheet) => sheet.name === "Abonos pendientes")?.rows[0]).toContain(4000);
    const pdf = pdfFromSheets(sheets, meta);
    expect(pdf.sections.some((section) => section.title === "Ingresos pendientes")).toBe(true);
    expect(pdf.sections.some((section) => section.title === "Abonos pendientes")).toBe(true);
  });
});
