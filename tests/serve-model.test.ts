import { describe, expect, it } from "vitest";
import { serveModel, type ModelBucket } from "@/lib/serve-model";

const meta = { size: 5, httpEtag: '"abc"', writeHttpMetadata: (h: Headers) => h.set("content-type", "application/octet-stream") };
const bucket: ModelBucket = {
  get: async (k) => (k === "Xenova/m/onnx/model.onnx" ? { ...meta, body: new Response("12345").body! } : null),
  head: async (k) => (k === "Xenova/m/onnx/model.onnx" ? meta : null),
};
const req = (path: string, method = "GET") => new Request(`https://kosmos.test/modelos/${path}`, { method });

describe("serveModel (pesos del clasificador desde R2)", () => {
  it("sirve el archivo con caché inmutable y tamaño para el porcentaje de descarga", async () => {
    const r = await serveModel(req("Xenova/m/onnx/model.onnx"), bucket);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("12345");
    expect(r.headers.get("content-length")).toBe("5");
    expect(r.headers.get("cache-control")).toContain("immutable");
    expect(r.headers.get("content-type")).toBe("application/octet-stream");
  });
  it("HEAD no devuelve cuerpo", async () => {
    const r = await serveModel(req("Xenova/m/onnx/model.onnx", "HEAD"), bucket);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("");
  });
  it("404 si no existe, la ruta está vacía o intenta salir con «..»; sin bucket también", async () => {
    expect((await serveModel(req("Xenova/m/otro.bin"), bucket)).status).toBe(404);
    expect((await serveModel(req(""), bucket)).status).toBe(404);
    expect((await serveModel(req("Xenova/../secreto"), bucket)).status).toBe(404);
    expect((await serveModel(req("Xenova/m/onnx/model.onnx"), undefined)).status).toBe(404);
  });
  it("solo GET y HEAD", async () => {
    expect((await serveModel(req("Xenova/m/onnx/model.onnx", "POST"), bucket)).status).toBe(405);
  });
});
