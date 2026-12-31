/** MULTIMONEDA ARS 01 · persistencia y reglas del peso argentino (solo InsForge local). */
import { describe, expect, it } from "vitest";
import { accountBalances, availableByCurrency, budgetUsage, periodSummary } from "@/domain/calculations";
import { appDataSchema } from "@/validation/schemas";
import { fromSnapshot, insert, patch, rpc, select, signUp, today, uuid } from "./local-env";
import { save } from "./seed";

describe("MULTIMONEDA ARS 01 · backend local", () => {
  it("persiste ARS, separa monedas, mantiene comisiones y exige importes cruzados declarados", async () => {
    const user = await signUp("ars-01");
    const ids = { source: uuid(), savings: uuid(), usd: uuid(), income: uuid(), expense: uuid(), investment: uuid(), budget: uuid() };
    expect((await rpc(user, "app_bootstrap")).status).toBe(200);
    expect((await patch(user, "user_settings", `?user_id=eq.${user.id}`, { main_currency: "ARS" })).status).toBe(200);

    expect((await insert(user, "accounts", [
      { id: ids.source, name: "Cuenta ARS", type: "bank", currency: "ARS", opening_balance: 0 },
      { id: ids.savings, name: "Ahorro ARS", type: "savings", currency: "ARS", opening_balance: 0 },
      { id: ids.usd, name: "Cuenta USD", type: "bank", currency: "USD", opening_balance: 0 },
    ])).status).toBe(201);
    expect((await insert(user, "categories", [
      { id: ids.income, name: "Ingreso ARS", kind: "income" },
      { id: ids.expense, name: "Gasto ARS", kind: "expense" },
    ])).status).toBe(201);
    expect((await insert(user, "investments", [
      { id: ids.investment, name: "Bonos argentinos", kind: "other", currency: "ARS" },
    ])).status).toBe(201);
    expect((await insert(user, "budgets", [
      { id: ids.budget, category_id: ids.expense, currency: "ARS", limit: 100_000 },
    ])).status).toBe(201);
    expect((await insert(user, "accounts", [
      { id: uuid(), name: "Moneda inválida", type: "bank", currency: "EUR", opening_balance: 0 },
    ])).status).toBe(400);

    const date = today();
    expect((await save(user, { id: uuid(), type: "income", date, amount: 12_500_050, accountId: ids.source, categoryId: ids.income })).status).toBe(200);
    expect((await save(user, { id: uuid(), type: "expense", date, amount: 10_000, accountId: ids.source, categoryId: ids.expense })).status).toBe(200);

    const sameId = uuid();
    const sameRequest = uuid();
    const same = { id: sameId, type: "transfer" as const, date, amount: 5_000, accountId: ids.source, toAccountId: ids.savings, toAmount: 5_000, feeAmount: 125 };
    expect((await save(user, same, { requestId: sameRequest })).status).toBe(200);
    expect((await save(user, same, { requestId: sameRequest })).status).toBe(200); // idempotencia sin duplicar el movimiento

    const cross = {
      id: uuid(), type: "transfer" as const, date, amount: 1_000, accountId: ids.source,
      toAccountId: ids.usd, toAmount: 450, feeAmount: 50,
    };
    const crossRequest = uuid();
    expect((await save(user, cross, { requestId: crossRequest })).status).toBe(200);
    expect((await save(user, cross, { requestId: crossRequest })).status).toBe(200);
    const reverse = {
      id: uuid(), type: "transfer" as const, date, amount: 100, accountId: ids.usd,
      toAccountId: ids.source, toAmount: 20_000, feeAmount: 1,
    };
    expect((await save(user, reverse)).status).toBe(200);
    const snapshot = await rpc(user, "get_snapshot");
    expect(snapshot.status).toBe(200);
    const data = fromSnapshot(snapshot.body);
    expect(appDataSchema.safeParse(data).success).toBe(true);
    expect(data.settings.mainCurrency).toBe("ARS");
    expect(data.investments.find((i) => i.id === ids.investment)?.currency).toBe("ARS");
    expect(data.budgets.find((b) => b.id === ids.budget)?.currency).toBe("ARS");
    const crossSaved = data.transactions.find((t) => t.id === cross.id)!;
    expect(crossSaved).toMatchObject({ amount: 1_000, toAmount: 450, feeAmount: 50 });
    expect(crossSaved.rate).toBeUndefined(); // no conversion or FX reference invented
    const reverseSaved = data.transactions.find((t) => t.id === reverse.id)!;
    expect(reverseSaved).toMatchObject({ amount: 100, toAmount: 20_000, feeAmount: 1 });
    expect(reverseSaved.rate).toBeUndefined();
    expect(availableByCurrency(data)).toMatchObject({ ARS: 12_508_875, USD: 349 });
    expect(periodSummary(data, date.slice(0, 7), date.slice(0, 7)).income).toEqual({ ARS: 12_500_050 });
    expect(periodSummary(data, date.slice(0, 7), date.slice(0, 7)).expense).toEqual({ ARS: 10_000 });
    expect(budgetUsage(data.budgets[0], data, date.slice(0, 7)).spent).toBe(10_000);

    const version = await select(user, "transactions", `?select=row_version&id=eq.${sameId}`);
    expect(version.status).toBe(200);
    const edit = await save(user, { ...same, feeAmount: 200 }, { expectedVersion: String(version.body[0].row_version) });
    expect(edit.status).toBe(200);
    const editedVersion = await select(user, "transactions", `?select=row_version&id=eq.${sameId}`);
    const deleted = await rpc(user, "delete_transaction", { p_request_id: uuid(), p_id: sameId, p_expected_version: String(editedVersion.body[0].row_version) });
    expect(deleted.status).toBe(200);
    expect(deleted.body.status).toBe("ok");
    const afterDelete = fromSnapshot((await rpc(user, "get_snapshot")).body);
    expect(accountBalances(afterDelete).get(ids.source)).toBe(12_509_000);
    expect(accountBalances(afterDelete).get(ids.savings)).toBe(0);
    expect(availableByCurrency(afterDelete)).toMatchObject({ ARS: 12_509_000, USD: 349 });

    const fakeRate = await save(user, {
      id: uuid(), type: "transfer", date, amount: 1_000, accountId: ids.source, toAccountId: ids.usd, toAmount: 450,
      rate: "36.5", rateEffectiveDate: date, rateSource: "usuario", rateVerificationMethod: "declarada-usuario",
    });
    expect(fakeRate.status).toBe(400);
    expect(`${fakeRate.body?.message ?? ""} ${fakeRate.body?.details ?? ""}`).toMatch(/tasa solo aplica entre USD y VES/i);
  });
});
