import { copyFile, mkdir } from "node:fs/promises";

// WASM de onnxruntime-web para el clasificador por embeddings (transformers.js): se sirve desde /ort
// en vez del CDN externo que usa por defecto. Se usa la variante CPU (14 MB, bajo el límite de 25 MiB
// por archivo de Workers Assets).
const destination = "public/ort";
await mkdir(destination, { recursive: true });
for (const name of ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"])
  await copyFile(`node_modules/onnxruntime-web/dist/${name}`, `${destination}/${name}`);
