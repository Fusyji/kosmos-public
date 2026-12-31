import AxeBuilder from "@axe-core/playwright";
import { expect, gotoReady, test } from "./fixtures";

const PALETTES = ["azul", "rojo", "verde", "morado"] as const;

test("elegir una paleta la aplica, persiste al recargar y «Predeterminada» la quita", async ({ page }) => {
  await gotoReady(page, "/configuracion", /Configuración/);
  const group = page.getByRole("radiogroup", { name: "Paleta de color" });
  await group.getByText("Azul", { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-palette", "azul");
  const primary = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--primary").trim());
  expect(primary).toBe("#1b3a6b");

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-palette", "azul");
  await expect(group.getByRole("radio", { name: "Azul" })).toBeChecked();

  await group.getByText("Predeterminada", { exact: true }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-palette", /.+/);
});

test("un valor guardado inválido se ignora", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("kosmos:palette", "<script>"));
  await gotoReady(page, "/", /Resumen/);
  await expect(page.locator("html")).not.toHaveAttribute("data-palette", /.+/);
});

for (const palette of PALETTES) {
  for (const scheme of ["light", "dark"] as const) {
    test(`contraste axe · ${palette} · ${scheme}`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.emulateMedia({ colorScheme: scheme });
      await page.addInitScript((p) => localStorage.setItem("kosmos:palette", p), palette);
      for (const [path, heading] of [["/", /Resumen/], ["/movimientos", /Movimientos/], ["/cuentas", /Cuentas/], ["/configuracion", /Configuración/]] as const) {
        await gotoReady(page, path, heading);
        await page.waitForTimeout(300);
        await expect(page.locator("html")).toHaveAttribute("data-palette", palette);
        const r = await new AxeBuilder({ page }).withTags(["wcag2aa"]).analyze();
        const bad = r.violations.filter((v) => v.id === "color-contrast" && (v.impact === "serious" || v.impact === "critical"));
        expect(bad.map((v) => v.nodes.slice(0, 3).map((n) => n.target.join(" "))), path).toEqual([]);
      }
    });
  }
}
