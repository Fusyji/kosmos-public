import { expect, expectToast, gotoReady, test } from "./fixtures";

// Binance está simulado en fixtures.ts; aquí se sustituye por datos concretos para comprobar las cifras.

test("Cripto: el BTC de tus cuentas se cruza con el precio del mercado en USDT", async ({ page }) => {
  await page.routeWebSocket(/data-stream\.binance\.vision/, (ws) => {
    ws.send(JSON.stringify({ e: "24hrMiniTicker", c: "67123.45000000", o: "66000.00000000" }));
  });

  // Velas simuladas: solo se pide el intervalo, y 1.000 -> 2.000 cuenta como +100 %.
  const klines: string[] = [];
  await page.route(/data-api\.binance\.vision\/api\/v3\/klines/, (route) => {
    klines.push(new URL(route.request().url()).searchParams.get("interval")!);
    const vela = (t: number, h: string, l: string, c: string) => [t, "0", h, l, c, "1", t + 1, "0", 1, "0", "0", "0"];
    return route.fulfill({
      json: [vela(1_790_000_000_000, "1100.0", "900.0", "1000.0"), vela(1_790_000_300_000, "2100.0", "950.0", "2000.0")],
      headers: { "access-control-allow-origin": "*" },
    });
  });

  await gotoReady(page, "/cripto", /Cripto/);
  await expect(page.getByText("Aún no tienes cuentas en Bitcoin")).toBeVisible();
  await expect(page.getByText("Variación (día)")).toBeVisible();
  await expect(page.getByText("+100,00 %")).toBeVisible();
  await expect(page.getByText("USDT 2.100,00")).toBeVisible(); // máximo del rango
  for (const [nombre, intervalo] of [["Semana", "1h"], ["Mes", "4h"], ["Año", "1d"]]) {
    await page.getByRole("button", { name: nombre, exact: true }).click();
    await expect.poll(() => klines.at(-1)).toBe(intervalo);
  }
  await page.getByRole("button", { name: "Día", exact: true }).click();
  await expect(page.getByText("USDT 67.123,45")).toBeVisible();
  await expect(page.getByText("En vivo")).toBeVisible();
  await expect(page.getByText(/\+1,70 % en 24 h/)).toBeVisible();

  await gotoReady(page, "/cuentas", /Cuentas/);
  await page.getByRole("button", { name: "Nueva cuenta" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nombre").fill("Bitcoin");
  await dialog.getByLabel("Moneda").selectOption("BTC");
  await dialog.getByLabel("Saldo inicial").fill("0,5");
  await dialog.getByRole("button", { name: "Guardar" }).click();
  await expectToast(page, "Cuenta creada");

  await gotoReady(page, "/cripto", /Cripto/);
  await expect(page.getByText("BTC 0,50000000").first()).toBeVisible();
  // 0,5 BTC × 67.123,45 = 33.561,725 -> 33.561,73 (redondeo una sola vez)
  await expect(page.getByText("USDT 33.561,73").first()).toBeVisible();

  // «Mis BTC»: el gráfico pasa a valorar el saldo actual a cada precio histórico.
  await page.getByRole("button", { name: "Ver valor de mis BTC" }).click();
  await expect(page.getByText("Valor de tus BTC", { exact: true })).toBeVisible();
});
