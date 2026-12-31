import { expect, gotoReady, test } from "./fixtures";

test("las sugerencias del resumen se pueden descartar y no reaparecen al recargar", async ({ page }) => {
  await gotoReady(page, "/", /Resumen/);
  const card = page.getByLabel("Sugerencias");
  await expect(card).toBeVisible();
  const before = await card.getByRole("listitem").count();
  await card.getByRole("button", { name: /^Descartar/ }).first().click();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: /Resumen/ })).toBeVisible();
  if (before > 1) await expect(card.getByRole("listitem")).toHaveCount(before - 1);
  else await expect(card).toBeHidden();
});

test("la pantalla de bloqueo muestra solo el formulario del PIN", async ({ page }) => {
  await page.goto("/desbloquear");
  await expect(page.getByLabel("PIN de 6 dígitos")).toBeVisible();
  await expect(page.getByLabel("Presentación de Kosmos")).toHaveCount(0);
});
