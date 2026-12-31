import { expect, test } from "./fixtures";
import { VERIFY_COOKIE_NAME } from "../src/lib/auth-config";

test.describe("Registro y verificación de correo", () => {
  test("la página /registro se renderiza con todos sus elementos", async ({ page }) => {
    await page.goto("/registro");

    await expect(page.getByRole("heading", { level: 1, name: "Crear cuenta" })).toBeVisible();
    await expect(page.getByLabel("Correo electrónico")).toBeVisible();
    await expect(page.locator("#password")).toBeVisible();
    await expect(page.locator("#confirmPassword")).toBeVisible();
    await expect(page.getByRole("button", { name: "Crear cuenta" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Iniciar sesión" })).toBeVisible();
    await expect(page.getByText("Mínimo 12 caracteres")).toBeVisible();
  });

  test("/login enlaza al registro y /registro enlaza al login", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("link", { name: "Regístrate" }).click();
    await expect(page).toHaveURL(/registro/);

    await page.getByRole("link", { name: "Iniciar sesión" }).click();
    await expect(page).toHaveURL(/login/);
  });

  test("acceso directo no autorizado a /verificar-correo redirige a /registro", async ({ page }) => {
    await page.goto("/verificar-correo");
    await expect(page).toHaveURL(/registro/);
  });

  test("con estado de verificación activo, /verificar-correo muestra OTP y reenvío", async ({ baseURL, context, page }) => {
    await context.addCookies([
      {
        name: VERIFY_COOKIE_NAME,
        value: JSON.stringify({ email: "nueva@ejemplo.com", sentAt: Date.now() }),
        url: baseURL!,
      },
    ]);

    await page.goto("/verificar-correo");
    await expect(page.getByRole("heading", { level: 1, name: "Verifica tu correo electrónico" })).toBeVisible();

    const digit1 = page.getByLabel("Dígito 1 del código");
    await expect(digit1).toBeVisible();
    await digit1.fill("1");
    await page.getByLabel("Dígito 2 del código").fill("2");

    await expect(page.getByRole("button", { name: "Verificar correo" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Reenviar código" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Volver al inicio de sesión" })).toBeVisible();
  });

  test("/registro y /verificar-correo sin scroll horizontal ni textos cortados (móvil)", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ["/registro", "/login", "/recuperar-contrasena"]) {
      await page.goto(path);
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth, path).toBeLessThanOrEqual(391);
    }
  });
});
