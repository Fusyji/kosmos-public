import { expect, gotoReady, layerRetired, test } from "./fixtures";

// Proyecto "mobile" (Pixel 7): el botón «atrás» del teléfono y las interrupciones con el formulario a medias.
test.describe("móvil: atrás y borradores", () => {
  const abrirGasto = async (page: import("@playwright/test").Page) => {
    await page.getByRole("button", { name: "Nuevo movimiento (móvil)" }).click();
    await page.getByRole("menuitem", { name: /Registrar gasto/ }).click();
    const dialog = page.getByRole("dialog", { name: "Nuevo movimiento" });
    await expect(dialog).toBeVisible();
    return dialog;
  };

  test("«atrás» cierra la ventana flotante sin salir de la pantalla", async ({ page }) => {
    await gotoReady(page, "/cuentas", /Cuentas/);
    const dialog = await abrirGasto(page);
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/cuentas$/);
    await expect(page.getByRole("heading", { level: 1, name: /Cuentas/ })).toBeVisible();
  });

  test("cerrar con la X retira la entrada del historial: un «atrás» posterior sí navega", async ({ page }) => {
    await gotoReady(page, "/", /Resumen/);
    await page.getByRole("link", { name: "Cuentas" }).first().click();
    await expect(page).toHaveURL(/\/cuentas$/);
    const dialog = await abrirGasto(page);
    await dialog.getByRole("button", { name: "Cerrar" }).first().click();
    await expect(dialog).toBeHidden();
    await page.waitForTimeout(300); // la entrada de la ventana se retira tras una breve espera
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
  });

  test("una recarga (pestaña descartada o bloqueo) con el formulario a medias lo reabre con sus datos; cerrar lo descarta", async ({ page }) => {
    await gotoReady(page, "/", /Resumen/);
    let dialog = await abrirGasto(page);
    await dialog.getByLabel(/^Importe/).fill("35,25");
    await page.reload();
    dialog = page.getByRole("dialog", { name: "Nuevo movimiento" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel(/^Importe/)).toHaveValue("35,25");

    await dialog.getByRole("button", { name: "Cerrar" }).first().click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await layerRetired(page);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: /Resumen/ })).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Nuevo movimiento" })).toHaveCount(0);
  });

  test("navegar desde la hoja «Más» deja el historial limpio: «atrás» vuelve a la pantalla anterior", async ({ page }) => {
    await gotoReady(page, "/cuentas", /Cuentas/);
    await page.getByRole("button", { name: "Más" }).click();
    await page.getByRole("dialog").getByRole("link", { name: /Presupuestos/ }).click();
    await expect(page).toHaveURL(/\/presupuestos$/);
    await expect(page.getByRole("heading", { level: 1, name: /Presupuestos/ })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/cuentas$/);
    await expect(page.getByRole("heading", { level: 1, name: /Cuentas/ })).toBeVisible();
  });

  test("con red lenta, un enlace de «Más» llega a su pantalla (cerrar la hoja no cancela la navegación)", async ({ page }) => {
    await page.route("**/*", async (route) => {
      if (route.request().headers()["rsc"]) await new Promise((r) => setTimeout(r, 600));
      await route.continue();
    });
    await gotoReady(page, "/cuentas", /Cuentas/);
    for (const [name, path] of [["Presupuestos", "/presupuestos"], ["Estadísticas", "/estadisticas"]]) {
      await page.getByRole("button", { name: "Más" }).click();
      await page.getByRole("dialog").getByRole("link", { name: new RegExp(name) }).click();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByRole("heading", { level: 1, name: new RegExp(name) })).toBeVisible();
    }
    await page.goBack();
    await expect(page).toHaveURL(/\/presupuestos$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/cuentas$/);
  });
});
