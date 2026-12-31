import { expect, gotoReady, test } from "./fixtures";

test("movimiento reducido: no hay giros decorativos pero el indicador de carga sigue girando", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await gotoReady(page, "/", /Resumen/);
  const read = (cls: string) =>
    page.evaluate((c) => {
      const el = document.body.appendChild(document.createElement("span"));
      el.className = c;
      const cs = getComputedStyle(el);
      const r = { count: cs.animationIterationCount, prop: cs.transitionProperty };
      el.remove();
      return r;
    }, cls);
  expect((await read("animate-spin")).count).toBe("infinite");
  expect((await read("animate-pulse")).count).toBe("1");
  expect((await read("transition-all duration-200")).prop).not.toContain("transform");
});
