import { expect, test } from "@playwright/test";
import { totp } from "../src/lib/security-crypto";
import { resolveTutorialKey } from "../src/modules/onboarding/onboarding-storage";
import { readFile, writeFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";

test.beforeEach(async ({ context, page, request, baseURL }) => {
  // Cerrar sesiones pide confirmación con window.confirm; Playwright rechaza los diálogos por defecto.
  page.on("dialog", (dialog) => dialog.accept());
  await request.post("http://127.0.0.1:3222/__reset");
  await context.addInitScript((keys) => keys.forEach(key => localStorage.setItem(key, "visto")), [
    resolveTutorialKey("34acb2b2-adf2-4b5c-a173-8159939fc844", false), resolveTutorialKey(null, false),
  ]);
  const payload = Buffer.from(JSON.stringify({ sub: "34acb2b2-adf2-4b5c-a173-8159939fc844", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
  await context.addCookies([
    { name: "kosmos_access_token", value: `e30.${payload}.test`, url: baseURL! },
    { name: "kosmos_session", value: "a".repeat(64), url: baseURL! },
  ]);
});

test("el clic configura, confirma y permite desactivar MFA", async ({ page }) => {
  await page.goto("/configuracion/seguridad");
  await expect(page.locator("#security-password")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("security-ui.png"), fullPage: true });
  await page.locator("#security-password").fill("test-password");
  const setup = page.getByRole("button", { name: "Configurar app autenticadora" });
  await expect(setup).toHaveAttribute("type", "submit");
  await setup.click();
  await expect(page.getByRole("button", { name: "Configurando…" })).toBeDisabled();
  const secret = page.getByLabel("Clave de configuración");
  await expect(secret).toBeVisible();
  const qr = page.getByRole("img", { name: "Código QR para configurar Kosmos en tu app autenticadora" });
  await expect(qr).toBeVisible();
  await expect(qr).toHaveAttribute("width", "240");
  await qr.screenshot({ path: test.info().outputPath("authenticator-qr.png") });
  const key = (await secret.textContent())!;
  await writeFile(test.info().outputPath("authenticator-qr-expected.json"), JSON.stringify({ secret: key, email: "test@example.com" }));
  await page.screenshot({ path: test.info().outputPath("security-qr-ui.png"), fullPage: true });
  const code = totp(key, Math.floor(Date.now() / 30_000));
  await page.getByLabel("Código del autenticador", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Confirmar y activar MFA" }).click();
  await expect(page.getByText("Guarda tus códigos de recuperación", { exact: true })).toBeVisible();
  const recoveryCodes = await page.getByRole("list", { name: "Códigos de recuperación" }).locator("code").allTextContents();
  expect(recoveryCodes).toHaveLength(10);
  await writeFile(test.info().outputPath("recovery-expected.json"), JSON.stringify(recoveryCodes));
  for (const format of ["TXT", "PDF"]) {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: `Descargar ${format}`, exact: true }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(`kosmos-codigos-recuperacion.${format.toLowerCase()}`);
    const file = test.info().outputPath(download.suggestedFilename());
    await download.saveAs(file);
    const bytes = await readFile(file);
    if (format === "TXT") {
      expect(bytes.toString().match(/[a-f0-9]{6}(?:-[a-f0-9]{6}){3}/g)).toEqual(recoveryCodes);
      expect(bytes.toString()).toContain("test@example.com");
    } else {
      const pdf = await PDFDocument.load(bytes);
      expect(pdf.getPageCount()).toBe(1);
      expect(pdf.getTitle()).toBe("Kosmos - Códigos de recuperación");
    }
  }
  await page.screenshot({ path: test.info().outputPath("recovery-downloads-ui.png"), fullPage: true });
  await expect(qr).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Desactivar MFA", exact: true })).toBeVisible();
  await page.locator("#security-password").fill("test-password");
  await page.getByLabel("Código del autenticador o de recuperación", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Desactivar MFA", exact: true }).click();
  await expect(page.getByRole("button", { name: "Configurar app autenticadora" })).toBeVisible();
});

test("muestra el error junto al formulario y los botones de sesiones también envían", async ({ page }) => {
  await page.goto("/configuracion/seguridad");
  await page.locator("#security-password").fill("wrong-password");
  await page.getByRole("button", { name: "Configurar app autenticadora" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "No se pudo confirmar tu contraseña." })).toBeVisible();
  const back = page.getByRole("link", { name: "Volver a configuración" });
  await expect(back).toHaveClass(/border-border/);
  await expect(back).not.toHaveClass(/underline/);
  await page.getByRole("main").getByRole("button", { name: "Cerrar sesión", exact: true }).click();
  await expect(page.getByText("Otro dispositivo", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cerrar todas las demás sesiones" })).toBeDisabled();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});

test("el botón cierra todas las otras sesiones", async ({ page }) => {
  await page.goto("/configuracion/seguridad");
  await page.getByRole("button", { name: "Cerrar todas las demás sesiones" }).click();
  await expect(page.getByText("Otro dispositivo", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Este dispositivo · Sesión actual", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cerrar todas las demás sesiones" })).toBeDisabled();
});
