// Entiende preguntas que las reglas no reconocen, en este dispositivo: embeddings multilingües (transformers.js,
// WASM en CPU) + kNN sobre los ejemplos de train-examples.ts. Solo elige la herramienta; los números los calcula
// el código. El modelo (~118 MB) se descarga una vez de nuestro R2 (/modelos, ver docs/MODELO-LOCAL.md) y queda en la caché del navegador.
import { classify, type Result } from "./embed-router";
import { EMBED_MODEL, EMBED_PREFIX } from "./tools";
import { EXAMPLES } from "./train-examples";

type Classify = (question: string) => Promise<Result>;

let loading: Promise<Classify> | undefined;

// Vectores de los ejemplos: precalculados (scripts/build-train-vectors.mjs). Si el archivo quedó viejo respecto a los
// ejemplos, el modelo o el prefijo, se calculan aquí (~1,5 s en el PC) para no clasificar con datos desfasados.
async function trainVectors(embed: (t: string) => Promise<Float32Array>): Promise<Float32Array[]> {
  const pre = (await import("./train-vectors.json")).default;
  const fresh = pre.model === EMBED_MODEL && pre.prefix === EMBED_PREFIX && pre.examples.length === EXAMPLES.length && pre.examples.every((q, i) => q === EXAMPLES[i].q);
  if (!fresh) {
    const own: Float32Array[] = [];
    for (const e of EXAMPLES) own.push(await embed(e.q));
    return own;
  }
  const flat = new Float32Array(Uint8Array.from(atob(pre.vectors), (c) => c.charCodeAt(0)).buffer);
  return EXAMPLES.map((_, i) => flat.subarray(i * pre.dims, (i + 1) * pre.dims));
}

export function loadIntent(onProgress?: (percent: number) => void): Promise<Classify> {
  loading ??= (async () => {
    const { pipeline, env } = await import("@huggingface/transformers");
    // WASM servido desde /ort (scripts/prepare-ort.mjs): la variante por defecto (asyncify, 25,6 MiB) no cabe en Workers Assets.
    // useWasmCache (por defecto) carga el módulo de onnxruntime desde un blob:, que la CSP (script-src 'self') bloquea: se desactiva y lo importa de /ort.
    env.useWasmCache = false;
    // Pesos desde nuestro R2, mismo origen (/modelos/…, src/lib/serve-model.ts): la CSP solo permite 'self'. Solo existe
    // en el Worker (`npm run preview` + scripts/upload-model.mjs --local); en `next dev` falla y el asistente sigue con reglas.
    env.remoteHost = `${location.origin}/`;
    env.remotePathTemplate = "modelos/{model}/";
    env.backends.onnx.wasm!.wasmPaths = { mjs: "/ort/ort-wasm-simd-threaded.mjs", wasm: "/ort/ort-wasm-simd-threaded.wasm" };
    const extractor = await pipeline("feature-extraction", EMBED_MODEL, {
      dtype: "q8",
      device: "wasm",
      progress_callback: (p: { status: string; file?: string; progress?: number }) => {
        if (p.status === "progress" && p.file?.endsWith(".onnx")) onProgress?.(Math.round(p.progress ?? 0));
      },
    });
    // Una frase por llamada: con lotes el relleno cambia el resultado.
    const embed = async (t: string) => Float32Array.from((await extractor(EMBED_PREFIX + t, { pooling: "mean", normalize: true })).data as Float32Array);
    const train = await trainVectors(embed);
    const run: Classify = async (question) => classify(train, await embed(question));
    return run;
  })().catch((e) => {
    loading = undefined; // permite reintentar tras un fallo de red
    throw e;
  });
  return loading;
}
