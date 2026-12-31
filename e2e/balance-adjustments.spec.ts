import { accountBalance, expect, expectToast, gotoReady, STORAGE_KEY, test } from "./fixtures";

test("ajustar el saldo no crea movimientos y persiste", async ({ page }) => {
  await gotoReady(page, "/cuentas", /Cuentas/);
  const before = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).transactions.length, STORAGE_KEY);
  await page.getByRole("button", { name: "Ajustar saldo de Efectivo" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Saldo actual (USD)").fill("-12,34");
  await dialog.getByRole("button", { name: "Guardar saldo" }).click();
  await expectToast(page, "Saldo ajustado");
  expect(await accountBalance(page, "Efectivo")).toBe(-1234);
  await page.reload();
  await expect.poll(() => accountBalance(page, "Efectivo")).toBe(-1234);
  const after = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).transactions.length, STORAGE_KEY);
  expect(after).toBe(before);
});
