import { expect, gotoReady, statCard, test } from "./fixtures";

test("resumen muestra solo VES, USDT, BTC y la principal, y ARS se activa desde Configuración y mantiene separado el portafolio demo", async ({ page }) => {
  let fxRequests = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/finance/fx/latest") fxRequests += 1;
  });

  await gotoReady(page, "/", /Resumen/);
  const balances = statCard(page, "Saldo disponible");
  // En demo la moneda principal es USD: se muestra aunque no sea de las base.
  for (const currency of ["USD", "VES", "USDT", "BTC"]) {
    await expect(balances.locator("p.text-lg").filter({ hasText: new RegExp(`\\b${currency}\\b`) })).toHaveCount(1);
  }
  await expect(balances.locator("p.text-lg").filter({ hasText: /\bARS\b/ })).toHaveCount(0);
  await gotoReady(page, "/configuracion", /Configuración/);
  await page.getByRole("button", { name: /Monedas del resumen/ }).click();
  await page.getByRole("menuitemcheckbox", { name: /ARS/ }).click();
  await page.keyboard.press("Escape");
  await gotoReady(page, "/", /Resumen/);
  await expect(balances.locator("p.text-lg").filter({ hasText: /\bARS\b/ })).toHaveCount(1);
  await expect(page.getByText("Portafolio (estimado)", { exact: true })).toBeVisible();
  await expect(statCard(page, "Patrimonio estimado")).toBeVisible();
  await expect(page.getByText("La referencia real no se consulta en modo demo.")).toBeVisible();
  expect(fxRequests).toBe(0);
});
