import { expect, expectToast, gotoReady, test } from "./fixtures";

test("un gasto fijo se repite y su pago genera un solo movimiento", async ({ page }) => {
  await gotoReady(page, "/presupuestos", /Presupuestos/);
  await page.getByRole("button", { name: "Nuevo gasto estimado" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Concepto").fill("Internet de prueba");
  await dialog.getByLabel("Categoría").selectOption({ label: "Vivienda" });
  await dialog.getByLabel("Importe estimado").fill("25");
  await dialog.getByLabel("Día de pago").fill("31");
  await dialog.getByRole("button", { name: "Guardar" }).click();
  await expectToast(page, "Gasto estimado guardado");
  const card = page.locator('[data-slot="card"]').filter({ has: page.getByText("Internet de prueba", { exact: true }) });
  await expect(card).toContainText("2026-10-31");
  await card.getByRole("button", { name: "Pagar", exact: true }).click();
  await expectToast(page, "Pago registrado como gasto");
  await expect(card).toContainText("Pagado");
  await page.reload();
  await expect(card).toContainText("Pagado");
  await page.getByLabel("Mes", { exact: true }).selectOption("2026-11");
  await expect(card).toContainText("2026-11-30");
  await expect(card.getByRole("button", { name: "Pagar", exact: true })).toBeEnabled();
  await gotoReady(page, "/movimientos", /Movimientos/);
  await expect(page.getByText("Internet de prueba")).toHaveCount(1);
});

test("un gasto variable aparece solo en su mes y puede editarse", async ({ page }) => {
  await gotoReady(page, "/presupuestos", /Presupuestos/);
  await page.getByRole("button", { name: "Nuevo gasto estimado" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Concepto").fill("Regalo de prueba");
  await dialog.getByLabel("Tipo").selectOption("variable");
  await dialog.getByLabel("Categoría").selectOption({ label: "Ocio" });
  await dialog.getByLabel("Importe estimado").fill("15");
  await dialog.getByLabel("Día de pago").fill("10");
  await dialog.getByRole("button", { name: "Guardar" }).click();
  await expectToast(page, "Gasto estimado guardado");
  await page.getByRole("button", { name: "Editar Regalo de prueba" }).click();
  await dialog.getByLabel("Importe estimado").fill("20");
  await dialog.getByRole("button", { name: "Guardar" }).click();
  await expect(page.locator('[data-slot="card"]').filter({ has: page.getByText("Regalo de prueba", { exact: true }) })).toContainText("20,00");
  await page.getByLabel("Mes", { exact: true }).selectOption("2026-11");
  await expect(page.getByText("Regalo de prueba", { exact: true })).toHaveCount(0);
});
