import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, gotoReady, pickType, test } from "./fixtures";

const ROUTES: [string, RegExp][] = [
  ["/", /Resumen/],
  ["/movimientos", /Movimientos/],
  ["/cuentas", /Cuentas/],
  ["/inversiones", /Inversiones/],
  ["/cripto", /Cripto/],
  ["/estadisticas", /Estadísticas/],
  ["/presupuestos", /Presupuestos/],
  ["/asistente", /Asistente/],
  ["/configuracion", /Configuración/],
];

async function violations(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
}

test.describe("accesibilidad básica", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`axe (WCAG A/AA, graves o críticas) en todas las pantallas · ${scheme}`, async ({ page }) => {
      test.setTimeout(90_000); // recorre todas las pantallas: bajo carga en paralelo supera los 30 s por defecto
      await page.emulateMedia({ colorScheme: scheme });
      for (const [path, heading] of ROUTES) {
        await gotoReady(page, path, heading);
        await page.waitForTimeout(300); // animaciones/gráficos
        expect(await violations(page), path).toEqual([]);
      }
      for (const path of ["/login", "/registro", "/recuperar-contrasena"]) {
        await page.goto(path);
        if (path === "/registro") {
          await page.locator("#password").fill("TemporalSeguro123!");
          await page.locator("#confirmPassword").fill("TemporalSeguro123!");
        }
        expect(await violations(page), path).toEqual([]);
      }
    });

    test(`tema del sistema y preferencia persistida · ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await gotoReady(page, "/", /Resumen/);
      const html = page.locator("html");
      const dark = /(?:^|\s)dark(?:\s|$)/;
      if (scheme === "dark") await expect(html).toHaveClass(dark);
      else await expect(html).not.toHaveClass(dark);

      await page.getByRole("button", { name: "Cambiar entre modo claro y oscuro" }).click();
      await page.reload();
      if (scheme === "dark") await expect(html).not.toHaveClass(dark);
      else await expect(html).toHaveClass(dark);

      // Una elección explícita prevalece aunque cambie el tema del sistema.
      await page.emulateMedia({ colorScheme: scheme === "dark" ? "light" : "dark" });
      await page.emulateMedia({ colorScheme: scheme });
      if (scheme === "dark") await expect(html).not.toHaveClass(dark);
      else await expect(html).toHaveClass(dark);
    });

    test(`contraste de errores y acción destructiva · ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await gotoReady(page, "/movimientos", /Movimientos/);
      const form = page.locator("main form").first();
      await form.getByRole("button", { name: "Guardar gasto" }).click();
      await expect(form.getByRole("alert").first()).toBeVisible();
      expect(await violations(page)).toEqual([]);

      await gotoReady(page, "/cuentas", /Cuentas/);
      await page.getByRole("button", { name: /^Eliminar: ¿Eliminar la cuenta «Banco principal»/ }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      expect(await violations(page)).toEqual([]);
    });
  }

  test("axe con el diálogo «Nuevo movimiento» abierto", async ({ page }) => {
    await gotoReady(page, "/movimientos", /Movimientos/); // formulario inline + diálogo: ids únicos
    await page.getByRole("button", { name: "Nuevo movimiento", exact: true }).click();
    await page.getByRole("menuitem", { name: /Registrar gasto/ }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(await violations(page)).toEqual([]);
  });

  test("teclado: abrir el diálogo, el foco queda dentro y Escape lo cierra devolviendo el foco", async ({ page }) => {
    await gotoReady(page, "/", /Resumen/);
    const trigger = page.getByRole("button", { name: "Nuevo movimiento", exact: true });
    await trigger.focus();
    await page.keyboard.press("Enter"); // abre el menú; el foco va a la primera opción
    await expect(page.getByRole("menuitem").first()).toBeFocused();
    await page.keyboard.press("Enter"); // elige la opción y abre el formulario
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press("Tab");
      // Los centinelas de orden de tabulación del portal redirigen el foco de forma asíncrona: se espera a que
      // vuelva dentro del diálogo. Si el foco escapara de verdad al fondo, nunca volvería y el test fallaría.
      await expect.poll(() => dialog.evaluate((d) => d.contains(document.activeElement)), { message: `foco fuera del diálogo en el Tab ${i + 1}`, timeout: 1500 }).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("teclado: los tipos de movimiento son radios navegables con flechas y el formulario se envía con Enter", async ({ page }) => {
    await gotoReady(page, "/movimientos", /Movimientos/);
    const form = page.locator("main form").first();
    const gasto = form.getByRole("radio", { name: "Gasto" });
    await gasto.focus();
    await expect(gasto).toBeChecked();
    await page.keyboard.press("ArrowRight");
    await expect(form.getByRole("radio", { name: "Ingreso" })).toBeChecked();
    await expect(form.getByLabel("Categoría").locator("option", { hasText: "Salario" })).toHaveCount(1);
    await pickType(form, "Gasto");
    await form.getByLabel(/^Importe/).fill("1");
    await page.keyboard.press("Enter");
    await expect(form.getByRole("alert").filter({ hasText: "Elige una categoría" })).toBeVisible(); // envía y valida
  });

  test("los campos con error se anuncian (aria-invalid) y los mensajes tienen role=alert", async ({ page }) => {
    await gotoReady(page, "/movimientos", /Movimientos/);
    const form = page.locator("main form").first();
    await form.getByRole("button", { name: "Guardar gasto" }).click();
    await expect(form.getByLabel(/^Importe/)).toHaveAttribute("aria-invalid", "true");
    await expect(form.getByRole("alert").first()).toBeVisible();
  });

  test("los gráficos exponen una alternativa textual (tabla) y rol de imagen con nombre", async ({ page }) => {
    await gotoReady(page, "/estadisticas", /Estadísticas/);
    await expect(page.getByRole("img", { name: "Gastos por mes", exact: true })).toBeVisible();
    expect(await page.locator(".sr-only table").count()).toBeGreaterThanOrEqual(4);
  });
});
