import { expect, test } from "@playwright/test";
import { resolveTutorialKey } from "../src/modules/onboarding/onboarding-storage";

test("la portada pública y las rutas privadas distinguen a un visitante", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Tus finanzas, en perspectiva." })).toBeVisible();
  await page.goto("/cuentas");
  await expect(page).toHaveURL(/\/login\?redirect=%2Fcuentas/);
});

test("la app instalada sin sesión abre el acceso", async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      const media = original(query);
      if (query.includes("display-mode: standalone")) Object.defineProperty(media, "matches", { value: true });
      return media;
    };
  });
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator("#email")).toBeEditable();
});

test("el referente Android sin sesión abre el acceso", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(document, "referrer", { value: "android-app://dev.kosmos.local" }));
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator("#email")).toBeEditable();
});

test("una sesión válida abre el dashboard desde la raíz", async ({ context, page, baseURL }) => {
  const payload = Buffer.from(JSON.stringify({ sub: "34acb2b2-adf2-4b5c-a173-8159939fc844", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
  await context.addCookies([
    { name: "kosmos_access_token", value: `e30.${payload}.test`, url: baseURL! },
    { name: "kosmos_session", value: "a".repeat(64), url: baseURL! },
  ]);
  await context.addInitScript(() => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      const media = original(query);
      if (query.includes("display-mode: standalone")) Object.defineProperty(media, "matches", { value: true });
      return media;
    };
  });
  await context.addInitScript((key) => localStorage.setItem(key, "visto"), resolveTutorialKey("34acb2b2-adf2-4b5c-a173-8159939fc844", false));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Resumen", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Tus finanzas, en perspectiva." })).toHaveCount(0);
});
