import { expect, gotoReady, statValue, test, STORAGE_KEY } from "./fixtures";

const EMPTY = { accounts: [], categories: [], transactions: [], investments: [], budgets: [], settings: { mainCurrency: "USD", hideAmounts: false } };
const seedStorage = (data: unknown) => ({ key: STORAGE_KEY, value: typeof data === "string" ? data : JSON.stringify(data) });

test.describe("estados vacíos, errores y datos dañados", () => {
  test("sin datos: cada pantalla muestra un estado vacío útil y los gráficos no se rompen", async ({ page }) => {
    await page.addInitScript(({ key, value }) => localStorage.getItem(key) === null && localStorage.setItem(key, value), seedStorage(EMPTY));
    await gotoReady(page, "/", /Resumen/);
    await expect(page.getByText("Aún no tienes cuentas")).toBeVisible();
    await gotoReady(page, "/movimientos", /Movimientos/);
    await expect(page.getByText("Necesitas una cuenta")).toBeVisible();
    await expect(page.getByText("Todavía no hay movimientos")).toBeVisible();
    await gotoReady(page, "/cuentas", /Cuentas/);
    await expect(page.getByText("No tienes cuentas")).toBeVisible();
    await gotoReady(page, "/inversiones", /Inversiones/);
    await expect(page.getByText("Aún no tienes inversiones")).toBeVisible();
    await gotoReady(page, "/estadisticas", /Estadísticas/);
    await expect(page.getByText("Sin datos para mostrar")).toBeVisible();
    await gotoReady(page, "/presupuestos", /Presupuestos/);
    await expect(page.getByText("Aún no tienes presupuestos")).toBeVisible();
  });

  test("con una cuenta y sin movimientos: cifras en cero (no NaN) y gráficos vacíos con mensaje", async ({ page }) => {
    const data = { ...EMPTY, accounts: [{ id: "a", name: "Caja", type: "cash", currency: "USD", openingBalance: 0 }], categories: [{ id: "c", name: "Comida", kind: "expense" }] };
    await page.addInitScript(({ key, value }) => localStorage.getItem(key) === null && localStorage.setItem(key, value), seedStorage(data));
    await gotoReady(page, "/", /Resumen/);
    expect(await statValue(page, "Saldo disponible")).toBe(0);
    expect(await statValue(page, "Gastos")).toBe(0);
    await expect(page.getByText("Sin gastos en este período")).toBeVisible();
    await expect(page.getByText(/\bNaN\b/)).toHaveCount(0);
    await gotoReady(page, "/estadisticas", /Estadísticas/);
    await expect(page.getByText("Aún no hay historial")).toBeVisible();
    await expect(page.getByText(/\bNaN\b/)).toHaveCount(0);
  });

  for (const [name, bad] of [
    ["JSON dañado", "{no json"],
    ["referencia huérfana", { ...EMPTY, transactions: [{ id: "t", type: "expense", date: "2026-01-01", amount: 1, accountId: "NOPE", categoryId: "x" }] }],
    ["esquema inválido", { accounts: "mal" }],
  ] as const) {
    test(`datos locales inválidos (${name}): estado de error con recuperación`, async ({ page }) => {
      // Daña los datos solo en la primera carga de la pestaña (sessionStorage sobrevive a recargas).
      await page.addInitScript(({ key, value }) => {
        if (sessionStorage.getItem("armed")) return;
        sessionStorage.setItem("armed", "1");
        localStorage.setItem(key, value);
      }, seedStorage(bad));
      await page.goto("/");
      await expect(page.getByText("No se pudieron cargar los datos")).toBeVisible();
      await expect(page.getByRole("button", { name: "Reintentar" })).toBeVisible();
      // Sin botón de restablecido: se limpia el almacenamiento dañado y se recarga.
      await page.evaluate(() => localStorage.clear());
      await page.reload();
      await expect(page.getByRole("heading", { level: 1, name: /Resumen/ })).toBeVisible();
      expect(await statValue(page, "Saldo disponible")).toBeGreaterThan(0);
    });
  }

  test("dos pestañas: un cambio en una se refleja en la otra sin recargar", async ({ page, context }) => {
    await gotoReady(page, "/", /Resumen/);
    const other = await context.newPage();
    await other.clock.setFixedTime(new Date("2026-10-10T12:00:00-04:00"));
    await gotoReady(other, "/movimientos", /Movimientos/);
    const before = await statValue(page, "Gastos");
    const form = other.locator("main form").first();
    await form.getByLabel(/^Importe/).fill("12");
    await form.getByLabel("Categoría").selectOption({ label: "Ocio" });
    await form.getByLabel("Cuenta", { exact: true }).selectOption({ label: "Banco principal (USD)" });
    await form.getByRole("button", { name: "Guardar gasto" }).click();
    await expect.poll(() => statValue(page, "Gastos")).toBe(before + 1200);
  });

  test("ruta inexistente: responde 404 y la app sigue funcionando", async ({ page }) => {
    expect((await page.request.get("/no-existe")).status()).toBe(404);
    await gotoReady(page, "/", /Resumen/);
  });
});
