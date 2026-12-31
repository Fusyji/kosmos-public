import { expect, expectToast, fillTx, gotoReady, test } from "./fixtures";

// Proyecto "mobile" (Pixel 7, 412 px de ancho).
const ROUTES: [string, RegExp][] = [
  ["/", /Resumen/],
  ["/movimientos", /Movimientos/],
  ["/cuentas", /Cuentas/],
  ["/inversiones", /Inversiones/],
  ["/estadisticas", /Estadísticas/],
  ["/presupuestos", /Presupuestos/],
  ["/asistente", /Asistente/],
  ["/configuracion", /Configuración/],
];

test.describe("móvil", () => {
  test("ninguna pantalla tiene scroll horizontal y hay barra inferior en vez de lateral", async ({ page }) => {
    for (const [path, heading] of ROUTES) {
      await gotoReady(page, path, heading);
      await page.waitForTimeout(250); // gráficos
      // En emulación móvil `innerWidth` crece con el contenido: se compara con el ancho REAL del dispositivo.
      const W = page.viewportSize()!.width;
      const { sw, culprits } = await page.evaluate((W) => {
        const culprits: string[] = [];
        document.querySelectorAll("body *").forEach((e) => {
          const b = e.getBoundingClientRect();
          if (b.width > 0 && b.right > W + 1 && getComputedStyle(e).position !== "fixed" && !e.closest(".sr-only")) culprits.push(`${e.tagName.toLowerCase()}.${String(e.getAttribute("class")).split(" ")[0]} (${Math.round(b.right)}px)`);
        });
        return { sw: document.documentElement.scrollWidth, culprits: culprits.slice(0, 5) };
      }, W);
      expect(sw, `${path} es más ancha que el dispositivo`).toBeLessThanOrEqual(W);
      expect(culprits, `${path}: elementos fuera de pantalla`).toEqual([]);
    }
    await expect(page.getByRole("navigation", { name: "Principal (móvil)" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Principal", exact: true })).toBeHidden();
  });

  test("la barra inferior tiene 3 destinos y «Más» abre el resto, con nombres accesibles y destino activo", async ({ page }) => {
    await gotoReady(page, "/", /Resumen/);
    const nav = page.getByRole("navigation", { name: "Principal (móvil)" });
    for (const [path, heading] of ROUTES.slice(1, 3)) {
      await nav.locator(`a[href="${path}"]`).click();
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await expect(nav.locator(`a[href="${path}"]`)).toHaveAttribute("aria-current", "page");
    }
    for (const [path, heading] of ROUTES.slice(3)) {
      await nav.getByRole("button", { name: "Más secciones" }).click();
      await page.getByRole("dialog").locator(`a[href="${path}"]`).click();
      await expect(page).toHaveURL(path);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await expect(nav.getByRole("button", { name: "Más secciones" })).toHaveAttribute("aria-current", "page");
    }
    await page.setViewportSize({ width: 320, height: 740 });
    for (const item of await nav.locator("a, button").all()) {
      await expect(item).toHaveAccessibleName(/.+/);
      await expect(item.locator("span").last()).toBeVisible(); // etiqueta visible de 11 px
      const box = await item.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
    const fab = await page.getByRole("button", { name: "Nuevo movimiento (móvil)" }).boundingBox();
    expect(fab!.width).toBeGreaterThanOrEqual(44);
  });

  test("el contenido reserva espacio bajo la barra y el botón flotante", async ({ page }) => {
    await gotoReady(page, "/cuentas", /Cuentas/);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const nav = await page.getByRole("navigation", { name: "Principal (móvil)" }).boundingBox();
    const last = await page.evaluate(() => document.querySelector("main")!.lastElementChild!.getBoundingClientRect().bottom);
    expect(last).toBeLessThanOrEqual(nav!.y);
  });

  test("el botón flotante abre el formulario y registra un gasto", async ({ page }) => {
    await gotoReady(page, "/cuentas", /Cuentas/);
    await page.getByRole("button", { name: "Nuevo movimiento (móvil)" }).click();
    await expect(page.getByRole("menu")).toBeVisible();
    await page.getByRole("menuitem", { name: /Registrar gasto/ }).click();
    const d = page.getByRole("dialog");
    await expect(d).toBeVisible();
    const box = await d.boundingBox();
    expect(box!.width).toBeLessThanOrEqual(412);
    expect(box!.y + box!.height).toBeGreaterThan(700); // hoja anclada abajo
    await fillTx(d, { amount: "4,2", account: "Efectivo (USD)", category: "Transporte" });
    await d.getByRole("button", { name: "Guardar gasto" }).click();
    await expectToast(page, "Movimiento guardado");
  });

  test("el botón flotante no tapa el formulario en /movimientos (allí no se muestra)", async ({ page }) => {
    await gotoReady(page, "/movimientos", /Movimientos/);
    await expect(page.getByRole("button", { name: "Nuevo movimiento (móvil)" })).toHaveCount(0);
  });
});


test("la cabecera con sesión conserva controles accesibles en 320 px", async ({ page }) => {
  await page.route("**/api/auth/session", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ user: { id: "11111111-1111-4111-8111-111111111111", email: "demo@example.test" } }),
  }));
  await page.setViewportSize({ width: 320, height: 740 });
  await gotoReady(page, "/", /Resumen/);
  const header = page.locator("header");
  await expect(header.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();
  for (const button of await header.getByRole("button").all()) {
    const box = await button.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
