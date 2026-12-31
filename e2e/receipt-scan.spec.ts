import { expect, gotoReady, test } from "./fixtures";

test("leer una factura en el navegador y usar el total solo al confirmarlo", async ({ page }) => {
  test.setTimeout(90_000);
  await gotoReady(page, "/movimientos", /Movimientos/);
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1100; canvas.height = 400;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "white"; context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "black"; context.font = "bold 72px sans-serif";
    context.fillText("FACTURA", 70, 120);
    context.fillText("TOTAL 123,45", 70, 240);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByLabel("Escanear factura").setInputFiles({ name: "factura.png", mimeType: "image/png", buffer: Buffer.from(image, "base64") });
  const useTotal = page.getByRole("button", { name: /Usar total detectado: 123\.45/ });
  await expect(useTotal).toBeVisible({ timeout: 75_000 });
  await expect(page.getByLabel(/Importe \(/).first()).toHaveValue("");
  await useTotal.click();
  await expect(page.getByLabel(/Importe \(/).first()).toHaveValue("123.45");
});
