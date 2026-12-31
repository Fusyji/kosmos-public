import { expect, gotoReady, NOW, test } from "./fixtures";

test("la interfaz bloquea los datos tras la inactividad indicada por el servidor", async ({ page }) => {
  await page.route("**/api/auth/session", async (route) => {
    // Como el servidor real: una vez en la pantalla del PIN, la sesión figura bloqueada.
    if (new URL(page.url()).pathname === "/desbloquear") return route.fulfill({ json: { user: null, locked: true } });
    await route.fulfill({ json: { user: { id: "demo-user", email: "demo@example.com" }, pinEnabled: true, pinRemainingMs: 1500 } });
  });
  await gotoReady(page, "/cuentas", /Cuentas/);
  await page.clock.setFixedTime(new Date(NOW.getTime() + 2000));
  await expect(page).toHaveURL(/\/desbloquear/, { timeout: 10_000 });
  await expect(page.getByLabel("PIN de 6 dígitos")).toBeVisible();
});

test("el candado sin PIN lleva a Seguridad para activarlo", async ({ page }) => {
  await page.route("**/api/auth/session", async (route) => {
    await route.fulfill({ json: { user: { id: "demo-user", email: "demo@example.com" }, pinEnabled: false, pinRemainingMs: null } });
  });
  await gotoReady(page, "/cuentas", /Cuentas/);
  await page.getByRole("button", { name: "Bloquear ahora" }).click();
  await expect(page).toHaveURL(/\/configuracion\/seguridad/);
});

test("la pantalla del PIN no se queda si la sesión ya está desbloqueada (p. ej. al volver con «atrás»)", async ({ page }) => {
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { user: { id: "demo-user", email: "demo@example.com" }, pinEnabled: true, pinRemainingMs: 200_000 } }),
  );
  await page.goto("/desbloquear");
  await expect(page).toHaveURL(/\/$/);
});
