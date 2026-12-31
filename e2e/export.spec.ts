import { expect, gotoReady, test } from "./fixtures";

test.describe("exportar mis datos (EXPORT E01)", () => {
  test("descarga un .xlsx con los datos propios desde Configuración", async ({ page }) => {
    await gotoReady(page, "/configuracion", /Configuración/);
    await expect(page.getByText("Exportar mis datos")).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Descargar Excel" }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^KOSMOS_Exportacion_\d{4}-\d{2}-\d{2}\.xlsx$/);

    // El archivo generado es un ZIP/XLSX real (firma PK).
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    const bytes = Buffer.concat(chunks);
    expect(bytes.byteLength).toBeGreaterThan(1000);
    expect(bytes.subarray(0, 4).toString("latin1")).toBe("PK\u0003\u0004");
    // Contenido de un libro Excel.
    expect(bytes.toString("latin1")).toContain("xl/workbook.xml");
    expect(bytes.toString("latin1")).toContain("Resumen");
  });

  test("descarga un PDF válido con los datos propios desde Configuración", async ({ page }) => {
    await gotoReady(page, "/configuracion", /Configuración/);
    await expect(page.getByRole("button", { name: "Descargar PDF" })).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Descargar PDF" }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^KOSMOS_Exportacion_\d{4}-\d{2}-\d{2}\.pdf$/);

    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    const bytes = Buffer.concat(chunks);
    expect(bytes.byteLength).toBeGreaterThan(1000);
    expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(bytes.toString("latin1")).toContain("%%EOF");
  });

  test("la sección es discreta y la interfaz sigue operativa tras exportar", async ({ page }) => {
    await gotoReady(page, "/configuracion", /Configuración/);
    await page.getByRole("button", { name: "Descargar Excel" }).click();
    await expect(page.getByRole("button", { name: "Descargar Excel" })).toBeEnabled();
    // El resto de Configuración sigue funcionando.
    await page.getByLabel("Tema").selectOption("dark");
    await expect(page.locator("html")).toHaveClass(/dark/);
  });
});
