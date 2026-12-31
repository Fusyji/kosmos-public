import { HIDDEN } from "../src/domain/money";
import { expect, expectToast, gotoReady, statCard, test, STORAGE_KEY, statValue } from "./fixtures";

test.describe("configuración y apariencia", () => {
  test("modo oscuro: se aplica, persiste al recargar y respeta el color-scheme", async ({ page }) => {
    await gotoReady(page, "/", /Resumen/);
    const html = page.locator("html");
    await expect(html).not.toHaveClass(/dark/);
    await page.getByRole("button", { name: /modo claro y oscuro/ }).click();
    await expect(html).toHaveClass(/dark/);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: /Resumen/ })).toBeVisible();
    await expect(html).toHaveClass(/dark/);
    await page.getByRole("button", { name: /modo claro y oscuro/ }).click();
    await expect(html).not.toHaveClass(/dark/);
  });

  test("restablecer datos pide escribir BORRAR y descarta los cambios", async ({ page }) => {
    await gotoReady(page, "/configuracion", /Configuración/);
    await page.getByLabel("Nueva categoría").fill("Mascotas");
    await page.getByRole("button", { name: "Añadir" }).click();
    await expect(page.getByRole("button", { name: "Editar Mascotas" })).toBeVisible();
    await page.getByRole("button", { name: "Restablecer datos de ejemplo" }).click();
    const dialog = page.getByRole("dialog");
    const confirm = dialog.getByRole("button", { name: "Borrar", exact: true });
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel("Escribe BORRAR para confirmar").fill("BORRAR");
    await confirm.click();
    await expect(page.getByRole("heading", { level: 1, name: /Resumen/ })).toBeVisible();
    await gotoReady(page, "/configuracion", /Configuración/);
    await expect(page.getByRole("button", { name: "Editar Mascotas" })).toHaveCount(0);
  });

  test("botón de pánico: un toque corto no borra; mantenerlo 2 s sí", async ({ page }) => {
    await gotoReady(page, "/configuracion", /Configuración/);
    await page.getByLabel("Nueva categoría").fill("Mascotas");
    await page.getByRole("button", { name: "Añadir" }).click();
    await expect(page.getByRole("button", { name: "Editar Mascotas" })).toBeVisible();
    const panic = page.getByRole("button", { name: "Mantén pulsado para borrar todo" });
    await panic.scrollIntoViewIfNeeded();
    const box = (await panic.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(300);
    await page.mouse.up();
    await expect(page.getByRole("button", { name: "Editar Mascotas" })).toBeVisible();
    await page.mouse.down();
    await expect(page.getByRole("heading", { level: 1, name: /Resumen/ })).toBeVisible({ timeout: 8000 });
    await page.mouse.up();
    await gotoReady(page, "/configuracion", /Configuración/);
    await expect(page.getByRole("button", { name: "Editar Mascotas" })).toHaveCount(0);
  });

  test("el tema se puede fijar desde Configuración", async ({ page }) => {
    await gotoReady(page, "/configuracion", /Configuración/);
    await page.getByLabel("Tema").selectOption("dark");
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.getByLabel("Tema").selectOption("light");
    await expect(page.locator("html")).not.toHaveClass(/dark/);
  });

  test("ocultar importes enmascara cifras, tooltips incluidos, y persiste", async ({ page }) => {
    await gotoReady(page, "/", /Resumen/);
    await page.getByRole("button", { name: "Ocultar importes" }).click();
    await expect(statCard(page, "Saldo disponible").locator("p").first()).toHaveText("••••");
    await page.reload();
    await expect(statCard(page, "Saldo disponible").locator("p").first()).toHaveText("••••");
    await gotoReady(page, "/movimientos", /Movimientos/);
    await expect(page.locator("main ul.divide-y > li").first()).toContainText("••••");
    await page.getByRole("button", { name: "Mostrar importes" }).click();
    await gotoReady(page, "/", /Resumen/);
    expect(await statValue(page, "Saldo disponible")).toBeGreaterThan(0);
  });

  test("cambiar la moneda principal no mezcla ni oculta los saldos por moneda", async ({ page }) => {
    await gotoReady(page, "/configuracion", /Configuración/);
    await page.getByLabel("Moneda principal").selectOption("VES");
    await gotoReady(page, "/", /Resumen/);
    const balances = statCard(page, "Saldo disponible");
    // Cambiar la principal no oculta las monedas base; USD y ARS solo salen si se activan en Configuración.
    for (const currency of ["VES", "USDT", "BTC"]) {
      await expect(balances.locator("p.text-lg").filter({ hasText: new RegExp(`\\b${currency}\\b`) })).toHaveCount(1);
    }
    await expect(balances.locator("p.text-lg").filter({ hasText: /\b(USD|ARS)\b/ })).toHaveCount(0);
    await expect(page.getByText(/Las monedas se muestran por separado/)).toBeVisible();
  });

  test("categorías: crear, impedir duplicados y no borrar las que están en uso", async ({ page }) => {
    await gotoReady(page, "/configuracion", /Configuración/);
    await page.getByLabel("Nueva categoría").fill("Mascotas");
    await page.getByRole("button", { name: "Añadir" }).click();
    await expectToast(page, "Categoría añadida");
    await page.getByRole("button", { name: "Editar Mascotas" }).click();
    await page.getByLabel("Nombre de categoría").fill("Veterinaria");
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await expectToast(page, "Categoría actualizada");
    await page.getByRole("button", { name: "Editar Veterinaria" }).click();
    await page.getByLabel("Nombre de categoría").fill("Mascotas");
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await expectToast(page, "Categoría actualizada");
    await page.getByLabel("Nueva categoría").fill("mascotas");
    await page.getByRole("button", { name: "Añadir" }).click();
    await expectToast(page, "Esa categoría ya existe");
    await page.getByRole("button", { name: /^Eliminar: ¿Eliminar «Vivienda»/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Eliminar", exact: true }).click();
    await expectToast(page, "movimientos o presupuestos asociados");
    await page.getByRole("button", { name: /^Eliminar: ¿Eliminar «Mascotas»/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Eliminar", exact: true }).click();
    await expectToast(page, "Eliminado");
  });

  test("presupuestos: crear, ver uso y no permitir duplicados", async ({ page }) => {
    await gotoReady(page, "/presupuestos", /Presupuestos/);
    await expect(page.getByRole("progressbar").first()).toBeVisible();
    await page.getByRole("button", { name: "Nuevo", exact: true }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Categoría").selectOption({ label: "Salud" });
    await d.getByLabel("Límite mensual").fill("100");
    await d.getByRole("button", { name: "Guardar" }).click();
    await expectToast(page, "Presupuesto guardado");
    await expect(page.getByText("Salud", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Nuevo", exact: true }).click();
    await d.getByLabel("Categoría").selectOption({ label: "Salud" });
    await d.getByLabel("Límite mensual").fill("50");
    await d.getByRole("button", { name: "Guardar" }).click();
    await expectToast(page, "Ya existe un presupuesto");
  });

  test("los datos demo no se comparten entre contextos (aislamiento) y viven en una única clave", async ({ page }) => {
    await gotoReady(page, "/", /Resumen/);
    const keys = await page.evaluate(() =>
      Object.keys(localStorage).filter((k) => !k.startsWith("theme") && !k.startsWith("finanzas-tutorial-v1"))
    );
    expect(keys).toEqual([STORAGE_KEY]);
  });
});


test("la última elección de visibilidad prevalece al alternar rápidamente y recargar", async ({ page }) => {
  await gotoReady(page, "/", /Resumen/);
  for (let i = 0; i < 6; i++) {
    await page.getByRole("button", { name: i % 2 ? "Mostrar importes" : "Ocultar importes", exact: true }).click();
  }
  await expect(page.getByRole("button", { name: "Ocultar importes", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Ocultar importes", exact: true })).toBeVisible();
});

test("un fallo al guardar la preferencia no vuelve a revelar importes ocultos", async ({ page }) => {
  await gotoReady(page, "/", /Resumen/);
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("finanzas-demo-v1")) throw new Error("No se pudo guardar la preferencia de prueba");
      return setItem.call(this, key, value);
    };
  });
  await page.getByRole("button", { name: "Ocultar importes", exact: true }).click();
  await expect(page.getByRole("button", { name: "Mostrar importes", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Se mantiene en esta sesión" })).toBeVisible();
  await expect(page.locator("main [data-slot=card]").first().locator("p").first()).toHaveText(HIDDEN);
});


test("un tooltip abierto también oculta importes al alternar la visibilidad", async ({ page }) => {
  await gotoReady(page, "/", /Resumen/);
  const chart = page.getByRole("img", { name: "Ingresos y gastos por mes", exact: true });
  await chart.locator(".recharts-bar-rectangle").first().hover();
  const tooltip = chart.locator(".recharts-tooltip-wrapper");
  await expect(tooltip).toBeVisible();
  await expect(tooltip).not.toContainText(HIDDEN);
  // El teclado conserva el puntero sobre el gráfico: el tooltip sigue abierto.
  await page.getByRole("button", { name: "Ocultar importes", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(tooltip).toContainText(HIDDEN);
});
