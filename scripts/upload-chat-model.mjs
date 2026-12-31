// Copia los pesos del chat generativo local (WebLLM/MLC) y su librería WebGPU a nuestro bucket R2 (se sirven en /modelos/*).
// Uso: node scripts/upload-chat-model.mjs [--local] [--download-only DIR]
//   --local              sube al R2 simulado de `wrangler dev`
//   --download-only DIR  solo descarga a DIR (para probar con un proxy local), sin subir
// Los ids y rutas deben coincidir con src/modules/assistant/chat/model.ts. Archivos inmutables: otra versión = otra ruta.
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const BUCKET = "kosmos-modelos";
const MODEL = "Qwen2.5-0.5B-Instruct-q4f16_1-MLC";
const LIB = "Qwen2-0.5B-Instruct-q4f16_1_cs1k-webgpu.wasm";
const LIB_VERSION = "v0_2_87/base"; // de la versión de @mlc-ai/web-llm instalada (modelVersion)
const SHARDS = 8;
const type = (f) => (f.endsWith(".json") ? "application/json" : f.endsWith(".txt") ? "text/plain" : "application/octet-stream");

const files = [
  ...["mlc-chat-config.json", "ndarray-cache.json", "tensor-cache.json", "tokenizer.json", "tokenizer_config.json", "vocab.json", "merges.txt", ...Array.from({ length: SHARDS }, (_, i) => `params_shard_${i}.bin`)].map((f) => ({
    from: `https://huggingface.co/mlc-ai/${MODEL}/resolve/main/${f}`,
    key: `mlc/${MODEL}/resolve/main/${f}`,
    type: type(f),
  })),
  { from: `https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/main/web-llm-models/${LIB_VERSION}/${LIB}`, key: `mlc/lib/${LIB_VERSION}/${LIB}`, type: "application/wasm" },
];

const only = process.argv.indexOf("--download-only");
const out = only >= 0 ? process.argv[only + 1] : await mkdtemp(path.join(os.tmpdir(), "kosmos-chat-"));
const where = process.argv.includes("--local") ? "--local" : "--remote";
for (const f of files) {
  const res = await fetch(f.from);
  if (!res.ok) throw new Error(`${f.key}: HTTP ${res.status}`);
  const local = path.join(out, f.key);
  await mkdir(path.dirname(local), { recursive: true });
  await writeFile(local, Buffer.from(await res.arrayBuffer()));
  if (only >= 0) continue;
  const r = spawnSync("npx", ["wrangler", "r2", "object", "put", `${BUCKET}/${f.key}`, "--file", local, "--content-type", f.type, where], { stdio: "inherit" });
  if (r.status !== 0) throw new Error(`wrangler falló subiendo ${f.key}`);
}
console.log(only >= 0 ? `Descargado en ${out}` : `Listo: ${files.length} archivos en ${BUCKET}/mlc/ (${where.slice(2)}).`);
