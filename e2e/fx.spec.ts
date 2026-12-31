import { expect, test } from "./fixtures";

test.describe("Tasa USD/VES (sin sesion ni datos)", () => {
  test("la tarjeta muestra estado neutral sin errores", async ({ page }) => {
    await page.goto("/configuracion");
    await expect(page.getByText("Tasa de cambio USD/VES")).toBeVisible();
    // Sin sesion el BFF responde 401: estado neutral, sin consola de error.
    await expect(page.getByText("No se pudo obtener la tasa de referencia.")).toBeVisible();
    // Sin tasa no hay conversor que pueda inventar cifras.
    await expect(page.getByLabel("Importe en USD")).toHaveCount(0);
  });
});
