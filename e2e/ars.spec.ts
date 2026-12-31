import { accountBalance, expect, expectToast, fillTx, gotoReady, pickType, test } from "./fixtures";

test("ARS: moneda visible, ingresos/gastos, transferencias manuales y selección en presupuestos/inversiones", async ({ page }) => {
  await gotoReady(page, "/configuracion", /Configuración/);
  await page.getByLabel("Moneda principal").selectOption("ARS");
  await gotoReady(page, "/cuentas", /Cuentas/);

  const addAccount = async (name: string) => {
    await page.getByRole("button", { name: "Nueva cuenta" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Nombre").fill(name);
    await dialog.getByLabel("Moneda").selectOption("ARS");
    await expect(dialog.locator("#acc-currency option[value=ARS]")).toHaveText("ARS — Peso argentino");
    await dialog.getByLabel("Saldo inicial").fill("0");
    await dialog.getByRole("button", { name: "Guardar" }).click();
    await expectToast(page, "Cuenta creada");
  };
  await addAccount("Cuenta ARS");
  await addAccount("Ahorro ARS");

  await gotoReady(page, "/movimientos", /Movimientos/);
  const form = page.locator("main form").first();
  await pickType(form, "Ingreso");
  await fillTx(form, { amount: "125000,50", account: "Cuenta ARS (ARS)", category: "Salario", description: "Ingreso en pesos" });
  await form.getByRole("button", { name: "Guardar ingreso" }).click();
  await expectToast(page, "Movimiento guardado");

  await pickType(form, "Gasto");
  await fillTx(form, { amount: "25,10", account: "Cuenta ARS (ARS)", category: "Alimentación", description: "Gasto en pesos" });
  await form.getByRole("button", { name: "Guardar gasto" }).click();
  await expectToast(page, "Movimiento guardado");

  await pickType(form, "Transferencia");
  await fillTx(form, { amount: "100", account: "Cuenta ARS (ARS)", to: "Ahorro ARS (ARS)" });
  await form.getByLabel(/Comisión/).fill("1,25");
  await form.getByRole("button", { name: "Guardar transferencia" }).click();
  await expectToast(page, "Movimiento guardado");

  await fillTx(form, { amount: "25", account: "Cuenta ARS (ARS)", to: "Banco principal (USD)", toAmount: "1,50" });
  await expect(form.getByText(/No se aplica ninguna tasa automática/)).toBeVisible();
  await expect(form.getByLabel(/Tasa aplicada/)).toHaveCount(0);
  await form.getByLabel(/Comisión/).fill("0,50");
  await form.getByRole("button", { name: "Guardar transferencia" }).click();
  await expectToast(page, "Movimiento guardado");

  await gotoReady(page, "/cuentas", /Cuentas/);
  await expect(page.locator("[data-slot=card]").filter({ hasText: "Cuenta ARS" })).toContainText("ARS 124.848,65");
  await expect(page.locator("[data-slot=card]").filter({ hasText: "Ahorro ARS" })).toContainText("ARS 100,00");
  expect(await accountBalance(page, "Cuenta ARS")).toBe(12_484_865);

  await gotoReady(page, "/presupuestos", /Presupuestos/);
  await page.getByRole("button", { name: "Nuevo", exact: true }).click();
  const budget = page.getByRole("dialog");
  await budget.getByLabel("Categoría").selectOption({ label: "Alimentación" });
  await budget.getByLabel("Moneda").selectOption("ARS");
  await budget.getByLabel("Límite mensual").fill("100,00");
  await budget.getByRole("button", { name: "Guardar" }).click();
  await expectToast(page, "Presupuesto guardado");
  await expect(page.locator("[data-slot=card]").filter({ hasText: "Límite ARS 100,00" })).toContainText("ARS 100,00");

  await gotoReady(page, "/inversiones", /Inversiones/);
  await page.getByRole("button", { name: "Nueva inversión" }).click();
  const investment = page.getByRole("dialog");
  await investment.getByLabel("Nombre").fill("Bonos argentinos");
  await investment.getByLabel("Tipo de activo").selectOption("other");
  await investment.getByLabel("Moneda").selectOption("ARS");
  await investment.getByRole("button", { name: "Guardar" }).click();
  await expectToast(page, "Inversión creada");
  await expect(page.locator("[data-slot=card]").filter({ hasText: "Bonos argentinos" })).toContainText("ARS 0,00");
});
