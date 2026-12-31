import type { NextConfig } from "next";
import { SECURITY_HEADERS } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  // cacheComponents (y partialPrefetching) desactivados: con OpenNext en Cloudflare
  // Workers el runtime cuelga todas las peticiones renderizadas (ver
  // docs/MIGRACION-CLOUDFLARE.md). Reactivar solo si el adaptador lo soporta.
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      {
        source: "/.well-known/assetlinks.json",
        headers: [{ key: "Content-Type", value: "application/json" }],
      },
    ];
  },
  // transformers.js referencia el WASM «asyncify» de onnxruntime-web (25,6 MiB) y webpack lo copiaría a los assets,
  // pero Workers Assets rechaza archivos de más de 25 MiB (el despliegue falla). El clasificador local nunca lo
  // pide: local-intent.ts fuerza la variante CPU de 14 MB desde /ort. `emit: false` evita copiarlo.
  //
  // WebLLM (chat generativo local) solo se importa desde el navegador, pero el render del servidor también recorre ese import
  // y OpenNext lo metería en el Worker (+2,1 MB gzip; el límite es 3072 KiB). En el servidor se resuelve a un módulo vacío.
  webpack(config, { isServer }) {
    config.module.rules.push({ test: /ort-wasm-simd-threaded\.asyncify\.wasm$/, type: "asset/resource", generator: { emit: false } });
    if (isServer) config.resolve.alias = { ...config.resolve.alias, "@mlc-ai/web-llm": false };
    return config;
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
