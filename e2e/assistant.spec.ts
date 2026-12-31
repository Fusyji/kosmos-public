import { expect, expectToast, gotoReady, layerRetired, test } from "./fixtures";

test("asistente: responde con datos de la app, sin modificar nada, y respeta «ocultar importes»", async ({ page }) => {
  await gotoReady(page, "/asistente", /Asistente/);
  const log = page.getByRole("log", { name: "Conversación con el asistente" });

  await page.getByRole("button", { name: "¿Cuánto tengo?" }).click();
  await expect(log).toContainText("Saldo disponible por moneda");
  await expect(log).toContainText(/USD [\d.]+,\d{2}/);

  await page.getByLabel("Pregunta al asistente").fill("elimina todos mis movimientos");
  await page.getByRole("button", { name: "Enviar pregunta" }).click();
  await expect(log).toContainText("No registré ni cambié nada");

  await page.getByRole("button", { name: "Ocultar importes" }).click();
  await page.getByRole("button", { name: "¿Cuánto gasté este mes?" }).click();
  await expect(log.getByText("••••").first()).toBeVisible();
});

test("asistente: prepara un movimiento, solo lo guarda al confirmar y no lo ofrece dos veces", async ({ page }) => {
  await gotoReady(page, "/asistente", /Asistente/);
  const log = page.getByRole("log", { name: "Conversación con el asistente" });
  await page.getByLabel("Pregunta al asistente").fill("gasté 12,50 en comida en efectivo");
  await page.getByRole("button", { name: "Enviar pregunta" }).click();
  await expect(log).toContainText("Todavía no se guardó nada");

  // Cerrar sin guardar deja la propuesta disponible.
  const review = log.getByRole("button", { name: "Revisar y guardar" });
  const dialog = page.getByRole("dialog");
  await review.click();
  await expect(dialog.getByLabel("Importe", { exact: false }).first()).toHaveValue("12,50");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await layerRetired(page);

  await review.click();
  await dialog.getByRole("button", { name: "Guardar gasto" }).click();
  await expectToast(page, "Movimiento guardado");
  await expect(log).toContainText("Guardado.");
  await expect(review).toHaveCount(0);
});

test("asistente: sin la IA local, una pregunta que las reglas no entienden recibe la respuesta de siempre y no descarga nada", async ({ page }) => {
  await gotoReady(page, "/asistente", /Asistente/);
  const log = page.getByRole("log", { name: "Conversación con el asistente" });

  await expect(page.getByRole("button", { name: "Activar y descargar" }).last()).toBeVisible();
  await page.getByLabel("Pregunta al asistente").fill("¿A qué le dedico más dinero?");
  await page.getByRole("button", { name: "Enviar pregunta" }).click();
  await expect(log).toContainText("No entendí esa pregunta");
  await expect(log.getByRole("button", { name: "¿No era eso?" })).toHaveCount(0);
});

test("asistente: saluda y explica qué puede responder en vez de decir que falló", async ({ page }) => {
  await gotoReady(page, "/asistente", /Asistente/);
  const log = page.getByRole("log", { name: "Conversación con el asistente" });

  await page.getByLabel("Pregunta al asistente").fill("hola");
  await page.getByRole("button", { name: "Enviar pregunta" }).click();
  await expect(log).toContainText("Soy el asistente de KOSMOS");
  await page.getByLabel("Pregunta al asistente").fill("¿qué puedes responder?");
  await page.getByRole("button", { name: "Enviar pregunta" }).click();
  await expect(log).toContainText("¿Cuánto gasté este mes?");
  await expect(log).not.toContainText("No entendí esa pregunta");
});

test("asistente: ofrece el chat con IA local (con WebGPU) o avisa de que el dispositivo no lo admite, sin descargar nada", async ({ page }) => {
  await gotoReady(page, "/asistente", /Asistente/);
  const panel = page.locator("div", { has: page.getByText("Chat con IA", { exact: true }) }).last();
  await expect(panel.getByText("Chat con IA", { exact: true })).toBeVisible();
  await expect(panel.getByText("Experimental", { exact: true })).toBeVisible();
  // Con WebGPU aparece el botón de descarga (~290 MB); sin él, el aviso. En ambos casos nada se descarga hasta que el usuario lo pida.
  await expect(panel.getByText(/Descarga una vez un modelo pequeño|no tiene WebGPU/)).toBeVisible();
});

test("asistente: «enviar» no roba el foco al campo (así la barra inferior no se mueve y el toque no se pierde)", async ({ page }) => {
  await gotoReady(page, "/asistente", /Asistente/);
  const input = page.getByLabel("Pregunta al asistente");
  await input.fill("hola");
  await input.focus();
  const box = (await page.getByRole("button", { name: "Enviar pregunta" }).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(input).toBeFocused();
  await page.mouse.up();
});

test("asistente: responde lo que te deben y los gastos estimados que faltan por pagar", async ({ page }) => {
  await gotoReady(page, "/ingresos-pendientes", /Ingresos pendientes/);
  await page.getByLabel("Persona o concepto").fill("Préstamo a Ana");
  await page.getByLabel("Importe total").fill("100");
  await page.getByRole("button", { name: "Registrar", exact: true }).click();
  await expectToast(page, "Ingreso pendiente registrado");

  await gotoReady(page, "/presupuestos", /Presupuestos/);
  await page.getByRole("button", { name: "Nuevo gasto estimado" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Concepto").fill("Internet");
  await dialog.getByLabel("Categoría").selectOption({ index: 1 });
  await dialog.getByLabel("Importe estimado").fill("25");
  await dialog.getByRole("button", { name: "Guardar" }).click();
  await expectToast(page, "Gasto estimado guardado");

  await gotoReady(page, "/asistente", /Asistente/);
  const log = page.getByRole("log", { name: "Conversación con el asistente" });
  const ask = async (q: string) => {
    await page.getByLabel("Pregunta al asistente").fill(q);
    await page.getByRole("button", { name: "Enviar pregunta" }).click();
  };
  await ask("¿Cuánto me deben?");
  await expect(log).toContainText(/Préstamo a Ana: USD 100,00/);
  await ask("¿Qué me falta por pagar?");
  await expect(log).toContainText(/Internet: USD 25,00 — pendiente/);
});
