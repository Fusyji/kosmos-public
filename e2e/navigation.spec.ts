import { expect, gotoReady, test } from "./fixtures";

const ROUTES: [string, RegExp][] = [
  ["/", /Resumen/],
  ["/movimientos", /Movimientos/],
  ["/cuentas", /Cuentas/],
  ["/inversiones", /Inversiones/],
  ["/estadisticas", /Estadísticas/],
  ["/presupuestos", /Presupuestos/],
  ["/asistente", /Asistente/],
  ["/configuracion", /Configuración/],
];

test.describe("navegación", () => {
  test("todas las rutas cargan, muestran MODO DEMO y no hacen peticiones externas ni dan errores de consola", async ({ page }) => {
    for (const [path, heading] of ROUTES) await gotoReady(page, path, heading);
  });

  test("la navegación principal navega y marca la página actual", async ({ page }) => {
    await gotoReady(page, "/", /Resumen/);
    const nav = page.getByRole("navigation", { name: "Principal", exact: true });
    for (const [path, heading] of ROUTES.slice(1)) {
      await nav.locator(`a[href="${path}"]`).click();
      await expect(page).toHaveURL(path);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await expect(nav.locator(`a[href="${path}"]`)).toHaveAttribute("aria-current", "page");
    }
  });

  test("teclado: el enlace «Saltar al contenido» es el primer foco y funciona", async ({ page }) => {
    await gotoReady(page, "/", /Resumen/);
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Saltar al contenido" });
    await expect(skip).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#contenido$/);
  });

  test("el período del resumen cambia las cifras", async ({ page }) => {
    await gotoReady(page, "/", /Resumen/);
    const gastos = page.locator("[data-slot=card]", { has: page.locator("span", { hasText: /^Gastos$/ }) }).locator("p").first();
    const mes = await gastos.innerText();
    await page.getByLabel("Período").selectOption("12m");
    await expect(gastos).not.toHaveText(mes);
  });
});
