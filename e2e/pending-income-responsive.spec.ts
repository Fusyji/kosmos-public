import { expect, test } from "./fixtures";

test("ingresos pendientes se puede utilizar en una pantalla estrecha", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/ingresos-pendientes");
  await expect(page.getByRole("heading", { name: "Ingresos pendientes" })).toBeVisible();
  await expect(page.getByLabel("Persona o concepto")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
