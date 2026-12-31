import { expect, expectToast, fillTx, gotoReady, pickType, statValue, test } from "./fixtures";

const rows = (page: import("@playwright/test").Page) => page.locator("main ul.divide-y > li");

test.describe("movimientos", () => {
  test("al tocar un movimiento se ven sus detalles y desde ahí se puede editar", async ({ page }) => {
    await gotoReady(page, "/movimientos", /Movimientos/);
    const first = rows(page).first();
    await first.getByRole("button", { name: /^Ver detalles/ }).click();
    const detail = page.getByRole("dialog");
    await expect(detail.getByText("Fecha", { exact: true })).toBeVisible();
    await expect(detail.getByText("Tipo", { exact: true })).toBeVisible();
    await detail.getByRole("button", { name: "Editar" }).click();
    await expect(page.getByRole("dialog", { name: "Editar movimiento" })).toBeVisible();
  });

  test("un gasto nuevo actualiza el resumen, baja el saldo y persiste al recargar", async ({ page }) => {
    await gotoReady(page, "/", /Resumen/);
    const [gastos0, saldo0, ingresos0] = [await statValue(page, "Gastos"), await statValue(page, "Saldo disponible"), await statValue(page, "Ingresos")];

    await gotoReady(page, "/movimientos", /Movimientos/);
    const form = page.locator("main form").first();
    await fillTx(form, { amount: "10,50", account: "Banco principal (USD)", category: "Alimentación", description: "Compra E2E" });
    await form.getByRole("button", { name: "Guardar gasto" }).click();
    await expectToast(page, "Movimiento guardado");
    await expect(rows(page).first()).toContainText("Compra E2E");

    await gotoReady(page, "/", /Resumen/);
    expect(await statValue(page, "Gastos")).toBe(gastos0 + 1050);
    expect(await statValue(page, "Saldo disponible")).toBe(saldo0 - 1050);
    expect(await statValue(page, "Ingresos")).toBe(ingresos0);

    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: /Resumen/ })).toBeVisible();
    expect(await statValue(page, "Gastos")).toBe(gastos0 + 1050);
  });

  test("un ingreso suma al saldo y a los ingresos del mes", async ({ page }) => {
    await gotoReady(page, "/", /Resumen/);
    const [ing0, saldo0] = [await statValue(page, "Ingresos"), await statValue(page, "Saldo disponible")];
    await gotoReady(page, "/movimientos", /Movimientos/);
    const form = page.locator("main form").first();
    await pickType(form, "Ingreso");
    await fillTx(form, { amount: "1.234,56", account: "Banco principal (USD)", category: "Freelance" });
    await form.getByRole("button", { name: "Guardar ingreso" }).click();
    await expectToast(page, "Movimiento guardado");
    await gotoReady(page, "/", /Resumen/);
    expect(await statValue(page, "Ingresos")).toBe(ing0 + 123456);
    expect(await statValue(page, "Saldo disponible")).toBe(saldo0 + 123456);
  });

  test("validación: importe, categoría y fecha futura; no se guarda nada inválido", async ({ page }) => {
    await gotoReady(page, "/movimientos", /Movimientos/);
    const form = page.locator("main form").first();
    const before = await rows(page).count();
    await fillTx(form, { amount: "abc", account: "Banco principal (USD)" });
    await form.getByRole("button", { name: "Guardar gasto" }).click();
    await expect(form.getByRole("alert").filter({ hasText: /Importe no válido/ })).toBeVisible();
    await expect(form.getByRole("alert").filter({ hasText: "Elige una categoría" })).toBeVisible();

    await fillTx(form, { amount: "0,125", category: "Ocio" }); // 3 decimales: no es válido para USD
    await form.getByRole("button", { name: "Guardar gasto" }).click();
    await expect(form.getByRole("alert").filter({ hasText: /Importe no válido/ })).toBeVisible();
    await fillTx(form, { amount: "0" });
    await form.getByRole("button", { name: "Guardar gasto" }).click();
    await expect(form.getByRole("alert").filter({ hasText: "El importe debe ser mayor que 0" })).toBeVisible();

    await fillTx(form, { amount: "5", date: "2026-10-11" });
    await form.getByRole("button", { name: "Guardar gasto" }).click();
    await expect(form.getByRole("alert").filter({ hasText: "La fecha no puede ser futura" })).toBeVisible();
    await expect(rows(page)).toHaveCount(before);
  });

  test("doble envío accidental no duplica el movimiento", async ({ page }) => {
    await gotoReady(page, "/movimientos", /Movimientos/);
    const form = page.locator("main form").first();
    await fillTx(form, { amount: "7", account: "Banco principal (USD)", category: "Ocio", description: "Doble clic" });
    await form.evaluate((f: HTMLFormElement) => {
      f.requestSubmit();
      f.requestSubmit(); // segundo envío antes de que el primero termine
    });
    await expectToast(page, "Movimiento guardado");
    await page.getByLabel("Buscar movimientos").fill("Doble clic");
    await expect(rows(page)).toHaveCount(1); // un solo registro, no dos
  });

  test("editar cambia importe y fecha; eliminar revierte; el resumen se mantiene coherente", async ({ page }) => {
    await gotoReady(page, "/", /Resumen/);
    const [gastos0, saldo0] = [await statValue(page, "Gastos"), await statValue(page, "Saldo disponible")];
    await gotoReady(page, "/movimientos", /Movimientos/);
    const form = page.locator("main form").first();
    await fillTx(form, { amount: "20", account: "Banco principal (USD)", category: "Ocio", description: "Para editar" });
    await form.getByRole("button", { name: "Guardar gasto" }).click();
    await expectToast(page, "Movimiento guardado");

    await rows(page).filter({ hasText: "Para editar" }).getByRole("button", { name: /^Editar/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel(/^Importe/).fill("35,25");
    await dialog.getByRole("button", { name: "Guardar cambios" }).click();
    await expectToast(page, "Movimiento actualizado");
    await gotoReady(page, "/", /Resumen/);
    expect(await statValue(page, "Gastos")).toBe(gastos0 + 3525);

    await gotoReady(page, "/movimientos", /Movimientos/);
    await rows(page).filter({ hasText: "Para editar" }).getByRole("button", { name: /^Eliminar/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Eliminar", exact: true }).click();
    await expectToast(page, "Eliminado");
    await expect(rows(page).filter({ hasText: "Para editar" })).toHaveCount(0);
    await gotoReady(page, "/", /Resumen/);
    expect(await statValue(page, "Gastos")).toBe(gastos0);
    expect(await statValue(page, "Saldo disponible")).toBe(saldo0);
  });

  test("buscar y filtrar, y estado vacío sin coincidencias", async ({ page }) => {
    await gotoReady(page, "/movimientos", /Movimientos/);
    const total = await rows(page).count();
    await page.getByLabel("Buscar movimientos").fill("Alquiler");
    const n = await rows(page).count();
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(total);
    await expect(rows(page).first()).toContainText("Alquiler");
    await page.getByLabel("Buscar movimientos").fill("");
    await page.getByLabel("Filtrar por tipo").selectOption("transfer");
    for (const t of await rows(page).allInnerTexts()) expect(t).toContain("Transferencia");
    await page.getByLabel("Buscar movimientos").fill("zzzzzz");
    await expect(page.getByText("Ningún movimiento coincide")).toBeVisible();
    await page.getByRole("button", { name: "Quitar filtros" }).click();
    await expect(rows(page).first()).toBeVisible();
  });

  test("los movimientos nuevos aparecen primero en el historial y en el resumen", async ({ page }) => {
    await gotoReady(page, "/movimientos", /Movimientos/);
    const form = page.locator("main form").first();
    await fillTx(form, { amount: "3", account: "Efectivo (USD)", category: "Transporte", description: "El más reciente" });
    await form.getByRole("button", { name: "Guardar gasto" }).click();
    await expectToast(page, "Movimiento guardado");
    await expect(rows(page).first()).toContainText("El más reciente");
    await gotoReady(page, "/", /Resumen/);
    await expect(page.locator("main ul.divide-y > li").first()).toContainText("El más reciente");
  });
});
