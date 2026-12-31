import { accountBalance, expect, expectToast, fillTx, gotoReady, pickType, statValue, test } from "./fixtures";

test.describe("transferencias", () => {
  test("misma moneda: mueve saldo entre cuentas sin tocar ingresos, gastos ni el total", async ({ page }) => {
    await gotoReady(page, "/", /Resumen/);
    const [ing0, gas0, saldo0] = [await statValue(page, "Ingresos"), await statValue(page, "Gastos"), await statValue(page, "Saldo disponible")];
    await gotoReady(page, "/cuentas", /Cuentas/);
    const [banco0, efectivo0] = [await accountBalance(page, "Banco principal"), await accountBalance(page, "Efectivo")];

    await page.getByRole("button", { name: "Transferir" }).click();
    const dialog = page.getByRole("dialog");
    await fillTx(dialog, { amount: "50", account: "Banco principal (USD)", to: "Efectivo (USD)" });
    await dialog.getByRole("button", { name: "Guardar transferencia" }).click();
    await expectToast(page, "Movimiento guardado");

    await expect.poll(() => accountBalance(page, "Banco principal")).toBe(banco0 - 5000);
    expect(await accountBalance(page, "Efectivo")).toBe(efectivo0 + 5000);
    await gotoReady(page, "/", /Resumen/);
    expect(await statValue(page, "Saldo disponible")).toBe(saldo0);
    expect(await statValue(page, "Ingresos")).toBe(ing0);
    expect(await statValue(page, "Gastos")).toBe(gas0);
  });

  test("entre monedas: exige el importe recibido, acredita cada moneda por separado y muestra la tasa usada", async ({ page }) => {
    await gotoReady(page, "/cuentas", /Cuentas/);
    const [usd0, ves0] = [await accountBalance(page, "Banco principal"), await accountBalance(page, "Cuenta en bolívares")];
    await page.getByRole("button", { name: "Transferir" }).click();
    const dialog = page.getByRole("dialog");
    await fillTx(dialog, { amount: "10", account: "Banco principal (USD)", to: "Cuenta en bolívares (VES)" });
    await expect(dialog.getByText(/No se aplica ninguna tasa automática/)).toBeVisible();
    await dialog.getByRole("button", { name: "Guardar transferencia" }).click();
    await expect(dialog.getByRole("alert").filter({ hasText: "Indica cuánto recibe la cuenta en VES" })).toBeVisible();

    await dialog.getByLabel(/^Importe recibido/).fill("365");
    await dialog.getByRole("button", { name: "Guardar transferencia" }).click();
    await expectToast(page, "Movimiento guardado");
    await expect.poll(() => accountBalance(page, "Banco principal")).toBe(usd0 - 1000);
    expect(await accountBalance(page, "Cuenta en bolívares")).toBe(ves0 + 36500);

    await gotoReady(page, "/movimientos", /Movimientos/);
    await expect(page.locator("main ul.divide-y > li").first()).toContainText("tasa usada 36,5");
  });

  test("editar y eliminar una transferencia recalcula ambas cuentas sin residuos", async ({ page }) => {
    await gotoReady(page, "/cuentas", /Cuentas/);
    const [banco0, ahorro0] = [await accountBalance(page, "Banco principal"), await accountBalance(page, "Cuenta de ahorro")];
    await gotoReady(page, "/movimientos", /Movimientos/);
    const form = page.locator("main form").first();
    await pickType(form, "Transferencia");
    await fillTx(form, { amount: "100", account: "Banco principal (USD)", to: "Cuenta de ahorro (USD)", description: "Transf E2E" });
    await form.getByRole("button", { name: "Guardar transferencia" }).click();
    await expectToast(page, "Movimiento guardado");

    const row = page.locator("main ul.divide-y > li").filter({ hasText: "Transf E2E" });
    await row.getByRole("button", { name: /^Editar/ }).click();
    await page.getByRole("dialog").getByLabel(/^Importe/).fill("40");
    await page.getByRole("dialog").getByRole("button", { name: "Guardar cambios" }).click();
    await expectToast(page, "Movimiento actualizado");
    await gotoReady(page, "/cuentas", /Cuentas/);
    expect(await accountBalance(page, "Banco principal")).toBe(banco0 - 4000);
    expect(await accountBalance(page, "Cuenta de ahorro")).toBe(ahorro0 + 4000);

    await gotoReady(page, "/movimientos", /Movimientos/);
    await row.getByRole("button", { name: /^Eliminar/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Eliminar", exact: true }).click();
    await expectToast(page, "Eliminado");
    await gotoReady(page, "/cuentas", /Cuentas/);
    expect(await accountBalance(page, "Banco principal")).toBe(banco0);
    expect(await accountBalance(page, "Cuenta de ahorro")).toBe(ahorro0);
  });

  test("con tasa declarada: deriva el recibido, muestra procedencia y permite volver a «Sin tasa»", async ({ page }) => {
    await gotoReady(page, "/cuentas", /Cuentas/);
    const [usd0, ves0] = [await accountBalance(page, "Banco principal"), await accountBalance(page, "Cuenta en bolívares")];
    await page.getByRole("button", { name: "Transferir" }).click();
    const dialog = page.getByRole("dialog");
    await fillTx(dialog, { amount: "10", account: "Banco principal (USD)", to: "Cuenta en bolívares (VES)", description: "Tasa E2E" });

    // Con tasa explícita el recibido se DERIVA:10 USD × 36,5 = 365,00 VES.
    await pickType(dialog, "Tasa manual");
    await dialog.getByLabel(/^Tasa aplicada/).fill("36,5");
    await dialog.getByLabel("Fecha de la tasa").fill("2026-10-10");
    await expect(dialog.getByLabel(/^Importe recibido/)).toHaveValue("365.00");
    // La caja identifica nominal/efectiva y la procedencia única (sin opciones automáticas).
    await expect(dialog.getByText("Tasa declarada (nominal)")).toBeVisible();
    await expect(dialog.getByText(/Procedencia: usuario/)).toBeVisible();
    await expect(dialog.getByText(/Verificación: declarada-usuario/)).toBeVisible();

    const bounds = await dialog.boundingBox();
    expect(bounds!.y).toBeGreaterThanOrEqual(16);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(page.viewportSize()!.height - 16);
    await dialog.getByRole("button", { name: "Guardar transferencia" }).click();
    await expectToast(page, "Movimiento guardado");
    await expect.poll(() => accountBalance(page, "Banco principal")).toBe(usd0 - 1000);
    expect(await accountBalance(page, "Cuenta en bolívares")).toBe(ves0 + 36500);

    // Al editar, la tasa vuelve desde el servidor (normalizada) con su procedencia.
    await gotoReady(page, "/movimientos", /Movimientos/);
    const row = page.locator("main ul.divide-y > li").filter({ hasText: "Tasa E2E" });
    await row.getByRole("button", { name: /^Editar/ }).click();
    const edit = page.getByRole("dialog");
    await expect(edit.getByLabel(/^Tasa aplicada/)).toHaveValue("36.5");
    await expect(edit.getByText(/Procedencia: usuario/)).toBeVisible();

    // Volver a modo «Sin tasa» (borrarla) conserva el importe recibido y limpia la caja.
    await edit.getByLabel(/^Tasa aplicada/).fill("");
    await expect(edit.getByLabel(/^Importe recibido/)).toHaveValue("365.00");
    await expect(edit.getByText("Tasa declarada (nominal)")).toHaveCount(0);
    await expect(edit.getByText(/Tasa implícita de estos importes: 36,5/)).toBeVisible();
    await edit.getByRole("button", { name: "Guardar cambios" }).click();
    await expectToast(page, "Movimiento actualizado");

    // Los importes no cambiaron y la tasa IMPLÍCITA sigue mostrándose en la fila.
    await gotoReady(page, "/cuentas", /Cuentas/);
    expect(await accountBalance(page, "Banco principal")).toBe(usd0 - 1000);
    expect(await accountBalance(page, "Cuenta en bolívares")).toBe(ves0 + 36500);
    await gotoReady(page, "/movimientos", /Movimientos/);
    await expect(row).toContainText("tasa usada 36,5");
  });

  test("par USDT: no se ofrece tasa y cambiar de par incompatible limpia la tasa sin tocar importes", async ({ page }) => {
    await gotoReady(page, "/cuentas", /Cuentas/);
    await page.getByRole("button", { name: "Transferir" }).click();
    const dialog = page.getByRole("dialog");
    await fillTx(dialog, { amount: "10", account: "Banco principal (USD)", to: "Cuenta en bolívares (VES)" });

    // En USD→VES la tasa SÍ está disponible.
    await pickType(dialog, "Tasa manual");
    await dialog.getByLabel(/^Tasa aplicada/).fill("36,5");
    await dialog.getByLabel("Fecha de la tasa").fill("2026-10-10");
    await expect(dialog.getByLabel(/^Importe recibido/)).toHaveValue("365.00");

    // Al pasar a USDT la tasa deja de existir: sin campo, sin preview y sin
    // metadatos; el importe recibido queda a mano y NO se toca ningún importe.
    await dialog.getByLabel("Hacia la cuenta").selectOption({ label: "Billetera USDT (USDT)" });
    await expect(dialog.getByLabel(/^Tasa aplicada/)).toHaveCount(0);
    await expect(dialog.getByText(/VES por 1 USD/)).toHaveCount(0);
    await expect(dialog.getByLabel(/^Importe recibido/)).toHaveValue("365.00");
    await dialog.getByLabel(/^Importe recibido/).fill("9.90");
    await dialog.getByRole("button", { name: "Guardar transferencia" }).click();
    await expectToast(page, "Movimiento guardado");

    // Y la transferencia manual USDT quedó con sus importes (la «tasa usada»
    // que lista el listado es la IMPLÍCITA de los importes, que 01A muestra
    // siempre; la tasa declarada no existe: el par USDT no es tasable).
    await gotoReady(page, "/movimientos", /Movimientos/);
    const row = page.locator("main ul.divide-y > li").first();
    await expect(row).toContainText("Billetera USDT");
    await expect(row).toContainText("USDT 9,90");
  });

  test("origen y destino iguales no se pueden elegir", async ({ page }) => {
    await gotoReady(page, "/cuentas", /Cuentas/);
    await page.getByRole("button", { name: "Transferir" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Desde la cuenta").selectOption({ label: "Banco principal (USD)" });
    await expect(dialog.getByLabel("Hacia la cuenta").locator("option", { hasText: "Banco principal" })).toHaveCount(0);
  });

  test("no se puede eliminar una cuenta con movimientos", async ({ page }) => {
    await gotoReady(page, "/cuentas", /Cuentas/);
    await page.getByRole("button", { name: /^Eliminar: ¿Eliminar la cuenta «Banco principal»/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Eliminar", exact: true }).click();
    await expectToast(page, "La cuenta tiene movimientos");
    await expect(page.getByText("Banco principal", { exact: true })).toBeVisible();
  });
});
