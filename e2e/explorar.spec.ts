import { expect, test } from "./fixtures";

test("la vista previa funciona sin cuenta y sin llamar al servidor", async ({ page }) => {
  const api: string[] = [];
  page.on("request", (r) => { const p = new URL(r.url()).pathname; if (/^\/api\/(auth|finance)\//.test(p)) api.push(p); });

  await page.goto("/explorar");
  await expect(page.getByRole("status").filter({ hasText: "VISTA PREVIA" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: /Resumen/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Crear cuenta" })).toHaveAttribute("href", "/registro");

  // Cambiar de sección no sale de la página, y un enlace a una ruta privada tampoco.
  await page.getByRole("radio", { name: "Cuentas" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Cuentas/ })).toBeVisible();
  await page.getByRole("radio", { name: "Resumen" }).click();
  await page.locator("main a[href='/movimientos']").first().click();
  await expect(page.getByRole("heading", { level: 1, name: /Movimientos/ })).toBeVisible();
  await expect(page).toHaveURL(/\/explorar$/);

  expect(api, "la vista previa no usa sesión ni datos del servidor").toEqual([]);
});

test("el inicio de sesión y la landing ofrecen la vista previa", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("link", { name: "Prueba Kosmos sin cuenta" }).click();
  await expect(page).toHaveURL(/\/explorar$/);
});
