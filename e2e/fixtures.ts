import { expect, test as base, type Locator, type Page } from "@playwright/test";
import { resolveTutorialKey } from "../src/modules/onboarding/onboarding-storage";

export const STORAGE_KEY = "finanzas-demo-v1";
/** "Hoy" para todos los tests: el generador demo y las fechas por defecto dependen de él. */
/** Mercado de Binance (sección Cripto): único tercero permitido, y siempre simulado. */
const BINANCE_ORIGINS = ["https://data-api.binance.vision", "https://data-stream.binance.vision"];
export const NOW = new Date("2026-10-10T12:00:00-04:00");

/**
 * Cada test: reloj fijo, y falla si hay errores de consola/hidratación, excepciones de página o
 * peticiones fuera de localhost (la app no debe llamar a terceros).
 */
export const test = base.extend<{ guard: void }>({
  guard: [
    async ({ page, baseURL }, use) => {
      const problems: string[] = [];
      page.on("console", (m) => m.type() === "error" && problems.push(`console.error: ${m.text()}`));
      page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
      page.on("request", (r) => {
        const u = new URL(r.url());
        if (!["data:", "blob:"].includes(u.protocol) && u.origin !== new URL(baseURL!).origin && !BINANCE_ORIGINS.includes(u.origin)) problems.push(`petición externa: ${r.url()}`);
      });
      await page.clock.setFixedTime(NOW);
      // Binance simulado: ningún test depende de la red. cripto.spec.ts registra sus propias rutas después.
      await page.route("https://data-api.binance.vision/**", (route) =>
        route.fulfill({
          json: route.request().url().includes("/klines")
            ? []
            : { lastPrice: "67123.45000000", openPrice: "66000.00000000", highPrice: "68000.00000000", lowPrice: "65000.00000000", volume: "1234.50000000" },
          headers: { "access-control-allow-origin": "*" },
        }),
      );
      await page.routeWebSocket(/data-stream\.binance\.vision/, (ws) => {
        ws.send(JSON.stringify({ e: "24hrMiniTicker", c: "67123.45000000", o: "66000.00000000", h: "68000.00000000", l: "65000.00000000", v: "1234.50000000" }));
      });
      // El tutorial de bienvenida no debe interferir con el resto de la suite:
      // se marca como visto para el alcance demo-anónimo antes de cada test,
      // salvo que el test gestione el tutorial manualmente (tour.spec.ts).
      await page.addInitScript((key) => {
        if (sessionStorage.getItem("tour-manual")) return;
        localStorage.setItem(key, "visto");
      }, resolveTutorialKey(null, true));
      await use();
      expect(problems, "errores de consola / peticiones externas").toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/** "USD 1.234,56" · "−VES 675,84" · "−USDT 0,05" · "ARS 125.000,50" -> unidades menores (enteros). */
export function cents(text: string): number {
  const negative = /[-−]/.test(text);
  const n = text.replace(/[^\d,]/g, "").replace(",", ".");
  const v = Math.round(Number(n) * 100);
  return negative ? -v : v;
}

export const statCard = (page: Page, title: string) => page.locator("[data-slot=card]", { has: page.locator("span", { hasText: new RegExp(`^${title}$`) }) });
export const statValue = async (page: Page, title: string) => cents(await statCard(page, title).locator("p").first().innerText());

/** Al cerrarse una ventana, su entrada del historial se retira 120 ms después (src/lib/back-layer.ts) y ese
 *  `history.back()` cancelaba un `goto`/`reload` lanzado antes (ERR_ABORTED). */
export const layerRetired = (page: Page) => page.waitForFunction(() => !history.state?.kosmosLayer || !!document.querySelector("[role=dialog]"));

export async function gotoReady(page: Page, path: string, heading: string | RegExp) {
  await layerRetired(page);
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "MODO DEMO" })).toBeVisible();
}

/** Selecciona el tipo de movimiento haciendo clic en su etiqueta (el input radio es solo para lectores). */
export const pickType = (form: Locator, label: string) => form.locator("label", { hasText: new RegExp(`^${label}$`) }).click();

export async function expectToast(page: Page, text: string | RegExp) {
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: text }).first()).toBeVisible();
  await layerRetired(page); // tras un aviso suele venir un `reload`
}

/** Saldo de una cuenta en /cuentas. */
export const accountBalance = async (page: Page, name: string) =>
  cents(await page.locator("[data-slot=card]", { has: page.getByText(name, { exact: true }) }).locator("p.font-heading").innerText());

/** Rellena el formulario de movimientos (dentro de `form`). */
export async function fillTx(
  form: Locator,
  v: { amount: string; account?: string; to?: string; toAmount?: string; category?: string; investment?: string; quantity?: string; date?: string; description?: string },
) {
  await form.getByLabel(/^Importe/).first().fill(v.amount);
  if (v.account) await form.getByLabel(/^(Cuenta|Desde la cuenta|Cuenta que recibe)$/).selectOption({ label: v.account });
  if (v.to) await form.getByLabel("Hacia la cuenta").selectOption({ label: v.to });
  if (v.toAmount) await form.getByLabel(/^Importe recibido/).fill(v.toAmount);
  if (v.category) await form.getByLabel("Categoría").selectOption({ label: v.category });
  if (v.investment) await form.getByLabel("Inversión", { exact: true }).selectOption({ label: v.investment });
  if (v.quantity) await form.getByLabel(/^Cantidad/).fill(v.quantity);
  if (v.date) await form.getByLabel("Fecha").fill(v.date);
  if (v.description) await form.getByLabel(/^Descripción/).fill(v.description);
}
