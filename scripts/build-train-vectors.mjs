// Precalcula los vectores de los ejemplos del clasificador local (train-examples.ts) para que el navegador no tenga
// que calcularlos en cada carga. Genera src/modules/assistant/intent/train-vectors.json. Volver a ejecutarlo al editar
// los ejemplos, el modelo o el prefijo (tests/intent.test.ts falla si el archivo quedó viejo):
//   node scripts/build-train-vectors.mjs
// Usa onnxruntime-node (CPU, mismo modelo q8 que el navegador); descarga el modelo de Hugging Face a la caché de Node.
import { writeFile } from "node:fs/promises";
import { pipeline } from "@huggingface/transformers";
import { CASES, EMBED_MODEL, EMBED_PREFIX } from "../src/modules/assistant/intent/tools.ts";
import { EXAMPLES } from "../src/modules/assistant/intent/train-examples.ts";

const extractor = await pipeline("feature-extraction", EMBED_MODEL, { dtype: "q8" });
// Una frase por llamada: con lotes el relleno cambia el resultado (igual que en el navegador).
const embed = async (t) => Float32Array.from((await extractor(EMBED_PREFIX + t, { pooling: "mean", normalize: true })).data);

const vectors = [];
for (const e of EXAMPLES) vectors.push(await embed(e.q));
const dims = vectors[0].length;
const flat = new Float32Array(vectors.length * dims);
vectors.forEach((v, i) => flat.set(v, i * dims));

const out = new URL("../src/modules/assistant/intent/train-vectors.json", import.meta.url);
await writeFile(out, JSON.stringify({ model: EMBED_MODEL, prefix: EMBED_PREFIX, dims, examples: EXAMPLES.map((e) => e.q), vectors: Buffer.from(flat.buffer).toString("base64") }) + "\n");
console.log(`${vectors.length} vectores de ${dims} dimensiones → ${out.pathname}`);

// Comprobación rápida (misma regla que classify() en embed-router.ts: kNN de 3 vecinos, y un ejemplo casi idéntico, NEAR_EXACT, manda solo) con el banco de frases.
const NEAR_EXACT = 0.97;
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const acc = {};
for (const c of CASES) {
  const q = await embed(c.q);
  const top = vectors.map((v, i) => ({ l: EXAMPLES[i].label, s: dot(v, q) })).sort((a, b) => b.s - a.s).slice(0, 3);
  const w = new Map();
  for (const h of top) w.set(h.l, (w.get(h.l) ?? 0) + h.s);
  const got = top[0].s >= NEAR_EXACT ? top[0].l : [...w.entries()].sort((a, b) => b[1] - a[1])[0][0];
  (acc[c.split] ??= { ok: 0, n: 0 }).n++;
  if (got === c.want) acc[c.split].ok++;
}
console.log(Object.entries(acc).map(([k, x]) => `${k} ${x.ok}/${x.n}`).join(" · "), "(referencia en el PC: dev 38/40 · test 27/31)");
