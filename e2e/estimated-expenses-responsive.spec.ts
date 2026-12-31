import { expect, test } from "./fixtures";

test("los gastos estimados se pueden configurar en un móvil estrecho", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/presupuestos");
  await page.getByRole("button", { name: "Nuevo gasto estimado" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Concepto")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
