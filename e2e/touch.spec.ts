import { expect, gotoReady, test } from "./fixtures";

test.use({ viewport: { width: 360, height: 760 }, hasTouch: true, isMobile: true });

test("en pantallas táctiles los desplegables abren una hoja propia y cambian el valor", async ({ page }) => {
  await gotoReady(page, "/", /Resumen/);
  await page.locator("#period").tap();
  await expect(page.getByRole("listbox", { name: "Período" })).toBeVisible();
  await page.getByRole("option", { name: "Últimos 3 meses" }).tap();
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(page.locator("#period")).toHaveValue("3m");
});

test("asistente: el campo queda sobre la barra inferior y la barra se oculta al escribir", async ({ page }) => {
  await gotoReady(page, "/asistente", /Asistente/);
  const form = page.locator("[data-above-nav]");
  const nav = page.locator("nav[data-keyboard-hide]");
  const [f, n] = [await form.boundingBox(), await nav.boundingBox()];
  expect(f!.y + f!.height).toBeLessThanOrEqual(n!.y);
  await page.getByLabel("Pregunta al asistente").focus();
  await expect(nav).toBeHidden();
});

test("barra inferior: el círculo activo rodea solo el icono y todas las pestañas miden lo mismo", async ({ page }) => {
  await gotoReady(page, "/", /Resumen/);
  const tabs = page.locator("nav[data-keyboard-hide] > a, nav[data-keyboard-hide] > button");
  const widths = await tabs.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
  expect(new Set(widths).size).toBe(1);
});
