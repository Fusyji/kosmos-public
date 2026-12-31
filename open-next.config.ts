import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

// Caché incremental de solo lectura sobre los assets del Worker: sirve las páginas
// prerenderizadas (○ en el build) sin volver a renderizarlas en cada petición.
// La app no usa ISR, revalidate ni 'use cache'; si eso cambia, pasar a r2IncrementalCache.
const config = {
  ...defineCloudflareConfig({ incrementalCache: staticAssetsIncrementalCache }),
  // Con bun.lock presente OpenNext invoca `bun run build`; en el entorno de
  // compilación se usa npm.
  buildCommand: "npm run build",
};

export default config;
