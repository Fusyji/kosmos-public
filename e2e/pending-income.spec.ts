import { expect, expectToast, gotoReady, test } from "./fixtures";

test("ingresos pendientes admiten abonos parciales sin crear movimientos", async ({ page }) => {
  await gotoReady(page, "/cuentas", /Cuentas/);
  await page.getByRole("link", { name: "Ingresos pendientes" }).click();
  await expect(page.getByRole("heading", { name: "Ingresos pendientes" })).toBeVisible();
  await page.getByLabel("Persona o concepto").fill("Préstamo a Ana");
  await page.getByLabel("Importe total").fill("100");
  await page.getByRole("button", { name: "Registrar", exact: true }).click();
  await expectToast(page, "Ingreso pendiente registrado");
  const card = page.locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Préstamo a Ana" }) });
  await card.getByLabel("Abono", { exact: true }).fill("40");
  await card.getByRole("button", { name: "Añadir abono" }).click();
  await expectToast(page, "Abono registrado");
  await expect(card).toContainText("60,00");
  await card.getByLabel("Abono", { exact: true }).fill("61");
  await card.getByRole("button", { name: "Añadir abono" }).click();
  await expectToast(page, "El abono supera el importe pendiente");
  await card.getByLabel("Abono", { exact: true }).fill("60");
  await card.getByRole("button", { name: "Añadir abono" }).click();
  await expect(card).toContainText("Completado");
  await page.reload();
  await expect(card).toContainText("Completado");
  await card.getByRole("button", { name: /Eliminar: ¿Eliminar este abono/ }).last().click();
  await page.getByRole("dialog").getByRole("button", { name: "Eliminar", exact: true }).click();
  await expect(card).toContainText("60,00");
  await gotoReady(page, "/movimientos", /Movimientos/);
  await expect(page.getByText("Préstamo a Ana")).toHaveCount(0);
});
