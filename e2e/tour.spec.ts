import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";
import { resolveTutorialKey } from "../src/modules/onboarding/onboarding-storage";
import { TOUR_STEPS } from "../src/modules/onboarding/tour-steps";

const KEY = resolveTutorialKey(null, true);

async function showTour(page: Page) {
  await page.goto("/");
  await page.evaluate((key) => {
    sessionStorage.setItem("tour-manual", "1");
    localStorage.removeItem(key);
  }, KEY);
  await page.reload();
  await expect(page.getByRole("dialog")).toBeVisible();
}

test.describe("Tutorial de bienvenida", () => {
  test("primera visita muestra el tutorial y finalizar lo recuerda tras recargar", async ({ page }) => {
    await showTour(page);
    await expect(page.getByRole("heading", { name: "Te damos la bienvenida a KOSMOS" })).toBeVisible();

    await page.getByRole("button", { name: "Siguiente" }).click();
    await expect(page.getByRole("heading", { name: "Tu menú de navegación" })).toBeVisible();
    await page.getByRole("button", { name: "Atrás" }).click();
    await expect(page.getByRole("heading", { name: "Te damos la bienvenida a KOSMOS" })).toBeVisible();

    for (let i = 1; i < TOUR_STEPS.length; i++) await page.getByRole("button", { name: "Siguiente" }).click();
    await expect(page.getByRole("heading", { name: "¡Listo!" })).toBeVisible();
    await page.getByRole("button", { name: "Finalizar" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();

    await page.reload();
    await expect(page.getByRole("dialog")).toBeHidden();
    expect(await page.evaluate((key) => localStorage.getItem(key), KEY)).toBe("visto");
  });

  test("omitir lo recuerda y no bloquea la navegacion", async ({ page }) => {
    await showTour(page);
    await page.getByRole("button", { name: "Omitir tutorial" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    expect(await page.evaluate((key) => localStorage.getItem(key), KEY)).toBe("omitido");
    await page.getByRole("link", { name: "Movimientos", exact: true }).first().click();
    await expect(page).toHaveURL(/movimientos/);
  });

  test("se reabre desde Configuracion", async ({ page }) => {
    await page.goto("/configuracion");
    await page.getByRole("button", { name: "Realizar tutorial" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Te damos la bienvenida a KOSMOS" })).toBeVisible();
  });

  test("resalta el elemento de cada paso y navega a su pantalla", async ({ page }) => {
    await showTour(page);
    const resaltado = page.locator("div.ring-primary");
    const hasta = (titulo: string) => TOUR_STEPS.findIndex((t) => t.title === titulo);
    for (let i = 0; i < hasta("Resumen: tu situación de un vistazo"); i++) await page.getByRole("button", { name: "Siguiente" }).click();
    await expect(resaltado).toBeVisible();
    for (let i = hasta("Resumen: tu situación de un vistazo"); i < hasta("Cuentas: dónde está tu dinero"); i++) await page.getByRole("button", { name: "Siguiente" }).click();
    await expect(page).toHaveURL(/\/cuentas/);
    await expect(page.getByRole("heading", { name: "Cuentas: dónde está tu dinero" })).toBeVisible();
    await expect(resaltado).toBeVisible();
  });

  test("en movil no hay scroll horizontal dentro del dialogo", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await showTour(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= 391);
    expect(overflow).toBe(true);
  });

  test("el dialogo no introduce Barreras graves de accesibilidad", async ({ page }) => {
    await showTour(page);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    const graves = r.violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .map((v) => `${v.id} (${v.impact})`);
    expect(graves).toEqual([]);
  });
});
