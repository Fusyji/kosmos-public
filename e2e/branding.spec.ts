import { expect, gotoReady, test } from "./fixtures";

test("KOSMOS identifica el producto sin detalles de infraestructura", async ({ page }) => {
  await page.goto("/login");
  await expect(page).toHaveTitle("Kosmos · Finanzas personales");
  await expect(page.getByRole("heading", { level: 1, name: "Kosmos" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/InsForge|PostgreSQL|HttpOnly|HTTPS|Fase 02/);
  await gotoReady(page, "/", /Resumen/);
  await expect(page.locator("header, aside").getByText("Kosmos", { exact: true }).first()).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/InsForge|PostgreSQL|Fase 02/);
});
