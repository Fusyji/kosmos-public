import { accountBalance, expect, expectToast, fillTx, gotoReady, statValue, test } from "./fixtures";
import type { Locator, Page } from "@playwright/test";

const card = (page: Page, name: string) => page.locator("[data-slot=card]", { has: page.getByText(name, { exact: true }) }).last();
const metric = (c: Locator, label: string) => c.locator("dt", { hasText: label }).locator("xpath=following-sibling::dd[1]");

async function createInvestment(page: Page, name: string) {
  await page.getByRole("button", { name: "Nueva inversión" }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Nombre").fill(name);
  await d.getByRole("button", { name: "Guardar" }).click();
  await expectToast(page, "Inversión creada");
  await expect(card(page, name)).toBeVisible();
}
async function trade(page: Page, name: string, action: "Comprar" | "Vender", v: Parameters<typeof fillTx>[1], closes = false) {
  await card(page, name).getByRole("button", { name: action }).click();
  const d = page.getByRole("dialog");
  await fillTx(d, { account: "Banco principal (USD)", ...v });
  if (closes) await d.getByLabel(/Vendo toda la posición/).check();
  await d.getByRole("button", { name: action === "Comprar" ? "Guardar compra de inversión" : "Guardar venta de inversión" }).click();
}

test.describe("inversiones", () => {
  test("compra → valoración → venta parcial → revaloración → venta total, con realizado/no realizado exactos", async ({ page }) => {
    await gotoReady(page, "/", /Resumen/);
    const [gastos0, ingresos0, saldo0] = [await statValue(page, "Gastos"), await statValue(page, "Ingresos"), await statValue(page, "Saldo disponible")];

    await gotoReady(page, "/inversiones", /Inversiones/);
    const N = "Fondo E2E";
    await createInvestment(page, N);

    // 1) Compra de 10 unidades por 1.000
    await trade(page, N, "Comprar", { amount: "1000", quantity: "10" });
    await expectToast(page, "Movimiento guardado");
    const c = card(page, N);
    await expect(metric(c, "Capital aportado")).toHaveText("USD 1.000,00");
    await expect(metric(c, "Cantidad")).toHaveText("10");
    await expect(c).toContainText("sin valoración");
    await expect(metric(c, "Resultado no realizado")).toHaveText("USD 0,00");

    // 2) Valoración manual: 1.200 en total
    await c.getByRole("button", { name: "Valoración" }).click();
    await page.getByLabel(/^Valor total de la posición/).fill("1200");
    await page.getByRole("button", { name: "Guardar valoración" }).click();
    await expectToast(page, "Valoración guardada");
    await expect(c.getByText("valor estimado (manual)")).toBeVisible();
    await expect(metric(c, "Resultado no realizado")).toHaveText("USD 200,00");
    await expect(metric(c, "Rentabilidad")).toHaveText("+20.0%");
    await expect(metric(c, "Precio unitario implícito")).toHaveText("USD 120,00");

    // 3) Venta parcial: 4 unidades por 600 → realizado = 600 − 400 = 200
    await trade(page, N, "Vender", { amount: "600", quantity: "4" });
    await expectToast(page, "Movimiento guardado");
    await expect(metric(c, "Resultado realizado")).toHaveText("USD 200,00");
    await expect(metric(c, "Coste de lo que mantienes")).toHaveText("USD 600,00");
    await expect(metric(c, "Cantidad")).toHaveText("6");
    await expect(metric(c, "Cobrado por ventas")).toHaveText("USD 600,00");

    // 4) Revaloración por precio unitario: 6 × 120 = 720 → no realizado 120
    await c.getByRole("button", { name: "Valoración" }).click();
    await page.getByLabel(/^…o precio por unidad/).fill("120");
    await page.getByRole("button", { name: "Guardar valoración" }).click();
    await expectToast(page, "Valoración guardada");
    await expect(metric(c, "Resultado no realizado")).toHaveText("USD 120,00");
    await expect(c.locator("p.text-xl")).toHaveText("USD 720,00");

    // 5) Venta total por 800 → realizado acumulado = 200 + (800 − 600) = 400; posición cerrada
    await trade(page, N, "Vender", { amount: "800" }, true);
    await expectToast(page, "Movimiento guardado");
    await expect(c.getByText("Posición cerrada")).toBeVisible();
    await expect(metric(c, "Resultado realizado")).toHaveText("USD 400,00");
    await expect(c.locator("p.text-xl")).toHaveText("USD 0,00");
    await expect(c.getByRole("button", { name: "Vender" })).toBeDisabled();

    // Compras y ventas NO son gasto ni ingreso; sí mueven el saldo: −1000 + 600 + 800
    await gotoReady(page, "/", /Resumen/);
    expect(await statValue(page, "Gastos")).toBe(gastos0);
    expect(await statValue(page, "Ingresos")).toBe(ingresos0);
    expect(await statValue(page, "Saldo disponible")).toBe(saldo0 + 40000);
  });

  test("una compra no genera pérdida ficticia: el valor estimado sube con el capital aportado", async ({ page }) => {
    await gotoReady(page, "/inversiones", /Inversiones/);
    const etf = card(page, "ETF indexado mundial");
    const [valor0, aportado0] = [await etf.locator("p.text-xl").innerText(), await metric(etf, "Capital aportado").innerText()];
    const no0 = await metric(etf, "Resultado no realizado").innerText();
    await trade(page, "ETF indexado mundial", "Comprar", { amount: "100" });
    await expectToast(page, "Movimiento guardado");
    await expect(metric(etf, "Capital aportado")).not.toHaveText(aportado0);
    await expect(etf.locator("p.text-xl")).not.toHaveText(valor0);
    await expect(metric(etf, "Resultado no realizado")).toHaveText(no0); // el resultado no cambia al aportar
  });

  test("compra retroactiva anterior a la valoración: sube el capital, NO el valor; baja el no realizado", async ({ page }) => {
    await gotoReady(page, "/inversiones", /Inversiones/);
    const N = "Fondo retroactivo";
    await createInvestment(page, N);
    await trade(page, N, "Comprar", { amount: "1000", quantity: "10", date: "2026-10-05" });
    const c = card(page, N);
    await c.getByRole("button", { name: "Valoración" }).click();
    await page.getByLabel(/^Valor total de la posición/).fill("1200");
    await page.getByRole("button", { name: "Guardar valoración" }).click();
    await expectToast(page, "Valoración guardada");
    await expect(metric(c, "Resultado no realizado")).toHaveText("USD 200,00");

    // Compra olvidada, registrada ahora pero fechada ANTES de la valoración (hoy es 2026-10-10)
    await trade(page, N, "Comprar", { amount: "500", quantity: "5", date: "2026-10-02" });
    await expectToast(page, "Movimiento guardado");
    await expect(metric(c, "Capital aportado (compras)")).toHaveText("USD 1.500,00");
    await expect(c.locator("p.text-xl")).toHaveText("USD 1.200,00"); // la valoración manda: no se suma como dinero nuevo
    await expect(metric(c, "Resultado no realizado")).toHaveText("−USD 300,00");

    // Una compra de hoy, registrada después de valorar, sí es capital nuevo
    await trade(page, N, "Comprar", { amount: "100", quantity: "1" });
    await expectToast(page, "Movimiento guardado");
    await expect(c.locator("p.text-xl")).toHaveText("USD 1.300,00");
    await expect(metric(c, "Resultado no realizado")).toHaveText("−USD 300,00");
  });

  test("venta parcial sin cantidad: indicadores no calculables se muestran como «No disponible»", async ({ page }) => {
    await gotoReady(page, "/inversiones", /Inversiones/);
    const N = "Sin cantidades";
    await createInvestment(page, N);
    await trade(page, N, "Comprar", { amount: "500" });
    await trade(page, N, "Vender", { amount: "100" });
    await expectToast(page, "Movimiento guardado");
    const c = card(page, N);
    for (const l of ["Resultado realizado", "Resultado no realizado", "Coste de lo que mantienes"]) await expect(metric(c, l)).toContainText("No disponible");
    await expect(c.locator("p.text-xl")).toHaveText("USD 400,00");
  });

  test("no se puede vender más de lo que hay, ni eliminar una compra de la que depende una venta", async ({ page }) => {
    await gotoReady(page, "/inversiones", /Inversiones/);
    const N = "Control";
    await createInvestment(page, N);
    await trade(page, N, "Comprar", { amount: "300", quantity: "3" });
    await expectToast(page, "Movimiento guardado");
    await gotoReady(page, "/cuentas", /Cuentas/);
    const saldo = await accountBalance(page, "Banco principal");
    await gotoReady(page, "/inversiones", /Inversiones/);

    await trade(page, N, "Vender", { amount: "50", quantity: "5" });
    await expectToast(page, /supera la cantidad/);
    await page.keyboard.press("Escape");
    await gotoReady(page, "/cuentas", /Cuentas/);
    expect(await accountBalance(page, "Banco principal")).toBe(saldo); // nada se aplicó

    await gotoReady(page, "/inversiones", /Inversiones/);
    await trade(page, N, "Vender", { amount: "100", quantity: "1" });
    await expectToast(page, "Movimiento guardado");
    await gotoReady(page, "/movimientos", /Movimientos/);
    await page.getByLabel("Filtrar por tipo").selectOption("investment");
    await page.locator("main ul.divide-y > li").filter({ hasText: "Control" }).getByRole("button", { name: /^Eliminar/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Eliminar", exact: true }).click();
    await expectToast(page, /No se puede eliminar/);
    await expect(page.locator("main ul.divide-y > li").filter({ hasText: "Control" })).toHaveCount(1);
  });

  test("una inversión con movimientos no se puede borrar; una vacía sí", async ({ page }) => {
    await gotoReady(page, "/inversiones", /Inversiones/);
    await createInvestment(page, "Vacía");
    await card(page, "Vacía").getByRole("button", { name: /^Eliminar/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Eliminar", exact: true }).click();
    await expectToast(page, "Eliminado");
    await expect(page.getByText("Vacía", { exact: true })).toHaveCount(0);
    await card(page, "Bitcoin").getByRole("button", { name: /^Eliminar/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Eliminar", exact: true }).click();
    await expectToast(page, "tiene movimientos registrados");
  });

  test("datos demo: el ETF muestra venta parcial con resultado realizado y los totales por moneda no se mezclan", async ({ page }) => {
    await gotoReady(page, "/inversiones", /Inversiones/);
    const etf = card(page, "ETF indexado mundial");
    await expect(metric(etf, "Resultado realizado")).not.toContainText("No disponible");
    await expect(metric(etf, "Cobrado por ventas")).not.toHaveText("USD 0,00");
    await expect(page.getByText("Portafolio en USD · estimado")).toBeVisible();
    await expect(page.getByText("Portafolio en USDT · estimado")).toBeVisible();
  });
});
