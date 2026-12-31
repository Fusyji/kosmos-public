import { expect, test } from "./fixtures";
import { LOGIN_COOKIE_NAME, RECOVERY_COOKIE_NAME, RESET_TOKEN_COOKIE_NAME } from "../src/lib/auth-config";

test.describe("Vistas y flujos de autenticación", () => {
  test("el OTP de acceso exige un paso previo de contraseña", async ({ page }) => {
    await page.goto("/verificar-acceso");
    await expect(page).toHaveURL(/\/login$/);
  });

  test("la pantalla OTP rechaza un reto falso sin crear una sesión", async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: LOGIN_COOKIE_NAME, value: "not-a-signed-challenge", url: baseURL! }]);
    await page.goto("/verificar-acceso");
    await expect(page.getByRole("heading", { name: "Verifica tu acceso" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Resumen", exact: true })).toHaveCount(0);
    for (let digit = 1; digit <= 6; digit++) await page.getByLabel(`Dígito ${digit} del código`).fill(String(digit));
    await page.getByRole("button", { name: "Verificar e iniciar sesión" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "La verificación expiró" })).toBeVisible();
    expect((await context.cookies()).some(cookie => cookie.name === "kosmos_access_token")).toBe(false);
  });

  test("pegar un OTP completo inicia la verificación", async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: LOGIN_COOKIE_NAME, value: "not-a-signed-challenge", url: baseURL! }]);
    await page.goto("/verificar-acceso");
    await page.getByLabel("Dígito 1 del código").evaluate((input) => {
      const data = new DataTransfer();
      data.setData("text", "123456");
      input.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, clipboardData: data }));
    });
    await expect(page.getByRole("alert").filter({ hasText: "La verificación expiró" })).toBeVisible();
  });

  test("el código permite borrar varios dígitos y pegar uno nuevo", async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: LOGIN_COOKIE_NAME, value: "not-a-signed-challenge", url: baseURL! }]);
    await page.goto("/verificar-acceso");
    for (let digit = 1; digit <= 6; digit++) await page.getByLabel(`Dígito ${digit} del código`).fill(String(digit));
    await page.getByLabel("Dígito 6 del código").press("Backspace");
    await page.getByLabel("Dígito 6 del código").press("Backspace");
    await expect(page.getByLabel("Dígito 5 del código")).toHaveValue("");
    await page.getByLabel("Dígito 5 del código").evaluate((input) => {
      const data = new DataTransfer();
      data.setData("text", "987");
      input.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, clipboardData: data }));
    });
    await expect(page.locator('input[name="code"]')).toHaveValue("987");
  });

  test("la página /login se renderiza correctamente con todos sus elementos", async ({ page }) => {
    await page.goto("/login");

    await expect(page.getByRole("heading", { level: 1, name: "Kosmos" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Iniciar sesión" })).toBeVisible();
    await expect(page.getByLabel("Correo electrónico")).toBeVisible();
    await expect(page.locator("#password")).toBeVisible();
    await expect(page.getByRole("button", { name: "Iniciar sesión" })).toBeVisible();
    await expect(page.getByRole("link", { name: "¿Olvidaste tu contraseña?" })).toBeVisible();
  });

  test("el botón de mostrar/ocultar contraseña conmuta el tipo de input", async ({ page }) => {
    await page.goto("/login");

    const passwordInput = page.locator("#password");
    await expect(passwordInput).toHaveAttribute("type", "password");

    const toggleBtn = page.getByRole("button", { name: "Ver contraseña" });
    await toggleBtn.click();
    await expect(passwordInput).toHaveAttribute("type", "text");

    const hideBtn = page.getByRole("button", { name: "Ocultar contraseña" });
    await hideBtn.click();
    await expect(passwordInput).toHaveAttribute("type", "password");
  });

  test("navegación entre login y recuperación de contraseña", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("link", { name: "¿Olvidaste tu contraseña?" }).click();

    await expect(page).toHaveURL(/recuperar-contrasena/);
    await expect(page.getByRole("heading", { name: "¿Olvidaste tu contraseña?" })).toBeVisible();
    await expect(page.getByLabel("Correo electrónico registrado")).toBeVisible();

    // Regresar al login
    await page.getByRole("link", { name: "Volver a iniciar sesión" }).click();
    await expect(page).toHaveURL(/login/);
  });

  test("acceso directo no autorizado a /verificar-recuperacion redirige a /recuperar-contrasena", async ({ page }) => {
    await page.goto("/verificar-recuperacion");
    await expect(page).toHaveURL(/recuperar-contrasena/);
  });

  test("acceso directo no autorizado a /nueva-contrasena redirige a /recuperar-contrasena", async ({ page }) => {
    await page.goto("/nueva-contrasena");
    await expect(page).toHaveURL(/recuperar-contrasena/);
  });

  test("con cookie de recuperación activa, /verificar-recuperacion permite ingresar los 6 dígitos", async ({ baseURL, context, page }) => {
    await context.addCookies([
      {
        name: RECOVERY_COOKIE_NAME,
        value: JSON.stringify({ email: "propietario@empresa.org", sentAt: Date.now() }),
        url: baseURL!,
      },
    ]);

    await page.goto("/verificar-recuperacion");
    await expect(page.getByRole("heading", { level: 2, name: "Código de recuperación" })).toBeVisible();

    const digit1 = page.getByLabel("Dígito 1 del código");
    await expect(digit1).toBeVisible();

    await digit1.fill("1");
    await page.getByLabel("Dígito 2 del código").fill("2");
    await page.getByLabel("Dígito 3 del código").fill("3");
    await page.getByLabel("Dígito 4 del código").fill("4");
    await page.getByLabel("Dígito 5 del código").fill("5");
    await page.getByLabel("Dígito 6 del código").fill("6");

    const submitBtn = page.getByRole("button", { name: "Verificar código" });
    await expect(submitBtn).toBeEnabled();
  });

  test("con token verificado activo, /nueva-contrasena valida un mínimo de 12 caracteres", async ({ baseURL, context, page }) => {
    await context.addCookies([
      {
        name: RESET_TOKEN_COOKIE_NAME,
        value: "mock-reset-token-123456",
        url: baseURL!,
      },
    ]);

    await page.goto("/nueva-contrasena");
    await expect(page.getByRole("heading", { level: 2, name: "Nueva contraseña" })).toBeVisible();

    const newPass = page.locator("#newPassword");
    const confirmPass = page.locator("#confirmPassword");

    await expect(newPass).toBeVisible();
    await expect(confirmPass).toBeVisible();

    // Menos de 12 caracteres mantiene el botón deshabilitado
    await newPass.fill("Corta123");
    await confirmPass.fill("Corta123");

    const submitBtn = page.getByRole("button", { name: "Guardar nueva contraseña" });
    await expect(submitBtn).toBeDisabled();

    // 12 o más caracteres coincidentes habilita el botón
    await newPass.fill("ClaveLargaDeMasDe12!");
    await confirmPass.fill("ClaveLargaDeMasDe12!");
    await expect(submitBtn).toBeEnabled();
  });
});


test("el CTA de registro recupera su contraste inmediatamente al habilitarse", async ({ page }) => {
  await page.goto("/registro");
  await page.locator("#password").fill("TemporalSeguro123!");
  await page.locator("#confirmPassword").fill("TemporalSeguro123!");
  const submit = page.getByRole("button", { name: "Crear cuenta", exact: true });
  await expect(submit).toBeEnabled();
  expect(await submit.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
});
