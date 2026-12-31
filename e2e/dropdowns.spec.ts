import { expect, gotoReady, test } from "./fixtures";

test("en escritorio los desplegables abren una lista propia bajo el campo y cambian el valor", async ({ page }) => {
  await gotoReady(page, "/", /Resumen/);
  await page.locator("#period").click();
  const lista = page.getByRole("listbox", { name: "Período" });
  await expect(lista).toBeVisible();
  await lista.getByRole("option", { name: "Últimos 3 meses" }).click();
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(page.locator("#period")).toHaveValue("3m");
});
