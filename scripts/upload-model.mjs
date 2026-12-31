// Copia los pesos del clasificador local de Hugging Face a nuestro bucket R2 (se sirven en /modelos/*).
// Uso: node scripts/upload-model.mjs [--local]   (--local sube al R2 simulado de `wrangler dev`, para probar)
// Requiere `wrangler login` y el bucket creado: `npx wrangler r2 bucket create kosmos-modelos`.
// Los archivos son los que pide transformers.js con dtype q8; la ruta en R2 replica `<modelo>/<archivo>`.
import { spawnSync } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const BUCKET = "kosmos-modelos";
const EMBED_MODEL = "Xenova/multilingual-e5-small"; // el mismo de src/modules/assistant/intent/tools.ts
const FILES = [
  ["config.json", "application/json"],
  ["tokenizer.json", "application/json"],
  ["tokenizer_config.json", "application/json"],
  ["onnx/model_quantized.onnx", "application/octet-stream"],
];
const where = process.argv.includes("--local") ? "--local" : "--remote";
const dir = await mkdtemp(path.join(os.tmpdir(), "kosmos-modelo-"));

for (const [file, type] of FILES) {
  const res = await fetch(`https://huggingface.co/${EMBED_MODEL}/resolve/main/${file}`);
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  const local = path.join(dir, path.basename(file));
  await writeFile(local, Buffer.from(await res.arrayBuffer()));
  const key = `${BUCKET}/${EMBED_MODEL}/${file}`;
  const r = spawnSync("npx", ["wrangler", "r2", "object", "put", key, "--file", local, "--content-type", type, where], { stdio: "inherit" });
  if (r.status !== 0) throw new Error(`wrangler falló subiendo ${file}`);
}
console.log(`Listo: ${FILES.length} archivos en ${BUCKET}/${EMBED_MODEL}/ (${where.slice(2)}).`);
