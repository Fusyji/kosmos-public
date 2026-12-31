import { expect, test } from "./fixtures";
import { CURRENT_VERSION } from "../src/lib/releases";

test("las notas de versión son públicas y accesibles desde el login", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("link", { name: `Novedades y versiones · ${CURRENT_VERSION}` }).click();
  await expect(page).toHaveURL(/\/releases$/);
  await expect(page.getByRole("heading", { name: "Notas de versión", exact: true })).toBeVisible();
  await expect(page.getByText(`Versión web ${CURRENT_VERSION}`, { exact: false })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Principal", exact: true })).toHaveCount(0);
});

test("anuncia una actualización y espera a que el usuario la aplique", async ({ page }) => {
  let checks = 0;
  await page.route("**/api/version", async (route) => {
    checks++;
    await route.fulfill({ json: { version: "99.0.0" } });
  });
  await page.goto("/login");
  await expect(page.getByRole("status").filter({ hasText: "actualización" })).toBeVisible();
  await page.getByLabel("Correo electrónico").fill("sin-guardar@example.com");
  await expect(page.getByLabel("Correo electrónico")).toHaveValue("sin-guardar@example.com");
  const before = checks;
  await page.getByRole("button", { name: "Actualizar", exact: true }).click();
  await expect.poll(() => checks).toBeGreaterThan(before);
  await expect(page.getByLabel("Correo electrónico")).toHaveValue("");
});

test("no muestra aviso con la versión actual y publica iconos para favoritos", async ({ page, request }) => {
  await page.goto("/login");
  const version = await request.get("/api/version");
  expect(await version.json()).toEqual({ version: CURRENT_VERSION });
  expect(version.headers()["cache-control"]).toContain("no-store");
  await expect(page.getByRole("button", { name: "Actualizar", exact: true })).toHaveCount(0);
  const icon = page.locator('link[rel="icon"][type="image/svg+xml"]');
  await expect(icon).toHaveCount(1);
  expect((await request.get((await icon.getAttribute("href"))!)).ok()).toBe(true);
  const apple = page.locator('link[rel="apple-touch-icon"]');
  await expect(apple).toHaveCount(1);
  expect((await request.get((await apple.getAttribute("href"))!)).ok()).toBe(true);
  expect((await request.get("/favicon.ico")).headers()["content-type"]).toContain("image");
});

test("MFA no concede acceso con una cookie pendiente falsa", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "kosmos_mfa_pending", value: "falso", url: baseURL! }]);
  await page.goto("/verificar-mfa");
  await expect(page).toHaveURL(/\/login$/);
  expect((await context.cookies()).some((cookie) => cookie.name === "kosmos_access_token")).toBe(false);
});
