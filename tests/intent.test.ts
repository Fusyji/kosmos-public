import { describe, expect, it } from "vitest";
import { classify } from "@/modules/assistant/intent/embed-router";
import { EXAMPLES } from "@/modules/assistant/intent/train-examples";
import vectors from "@/modules/assistant/intent/train-vectors.json";
import { CASES, EMBED_MODEL, EMBED_PREFIX } from "@/modules/assistant/intent/tools";

// Vector de una dimensión por ejemplo: el ejemplo i se parece solo a sí mismo.
const unit = (i: number) => EXAMPLES.map((_, j) => (i === j ? 1 : 0));

describe("clasificador por embeddings (kNN)", () => {
  it("devuelve la etiqueta del ejemplo más parecido", () => {
    const train = EXAMPLES.map((_, i) => unit(i));
    const i = EXAMPLES.findIndex((e) => e.label === "presupuestos");
    const r = classify(train, unit(i));
    expect(r.label).toBe("presupuestos");
    expect(r.sim).toBe(1);
    expect(r.top).toHaveLength(3);
  });

  it("vota entre los 3 vecinos aunque el primero sea de otra herramienta", () => {
    const a = EXAMPLES.findIndex((e) => e.label === "saldos");
    const b = EXAMPLES.findIndex((e) => e.label === "inversiones");
    const train = EXAMPLES.map(() => new Array(2).fill(0));
    train[a] = [0.8, 0]; // mismo voto sumado de dos «saldos»…
    train[a + 1] = [0.7, 0];
    train[b] = [0.9, 0]; // …supera a un único «inversiones» algo más parecido
    expect(classify(train, [1, 0]).label).toBe("saldos");
  });

  it("los ejemplos de entrenamiento no repiten frases del banco de casos", () => {
    const norm = (s: string) => s.toLowerCase().replace(/[¿?¡!.,]/g, "").trim();
    const cases = new Set(CASES.map((c) => norm(c.q)));
    expect(EXAMPLES.filter((e) => cases.has(norm(e.q)))).toEqual([]);
  });

  it("train-vectors.json está al día con los ejemplos, el modelo y el prefijo (si falla: node scripts/build-train-vectors.mjs)", () => {
    expect(vectors.model).toBe(EMBED_MODEL);
    expect(vectors.prefix).toBe(EMBED_PREFIX);
    expect(vectors.examples).toEqual(EXAMPLES.map((e) => e.q));
    // float32 en base64: 4 bytes por dimensión y ejemplo.
    expect(Buffer.from(vectors.vectors, "base64")).toHaveLength(EXAMPLES.length * vectors.dims * 4);
  });
});

describe("classify: coincidencia casi exacta", () => {
  it("un ejemplo casi idéntico manda aunque dos vecinos de otra etiqueta sumen más", () => {
    const a = EXAMPLES.findIndex((e) => e.label === "ninguna");
    const [b, c] = EXAMPLES.flatMap((e, i) => (e.label === "saldos" ? [i] : []));
    const vecs = EXAMPLES.map(() => [0, 0]);
    vecs[a] = [1, 0];
    vecs[b] = vecs[c] = [0.9, Math.sqrt(1 - 0.81)];
    expect(classify(vecs, [1, 0]).label).toBe("ninguna");
    expect(classify(vecs, [0.95, Math.sqrt(1 - 0.9025)]).label).toBe("saldos"); // sin coincidencia casi exacta, vota el conjunto
  });
});
