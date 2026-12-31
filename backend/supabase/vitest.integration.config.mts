// Pruebas de integración RLS/RPC contra Postgres (imagen de Supabase) + PostgREST locales y desechables (no forman parte de `npm test`).
// Uso: npm run test:backend   (necesita docker; ver backend/supabase/README.md)
import { defineConfig } from "vitest/config";
import { mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// Vitest/Vite escriben temporales y caché; /tmp puede ser tmpfs en RAM y un SIGKILL deja restos. Se redirigen (KOSMOS_IT_TMPDIR) a un directorio de usuario.
const tmp = process.env.KOSMOS_IT_TMPDIR ?? path.join(os.homedir(), ".cache", "kosmos-it-tmp");
mkdirSync(tmp, { recursive: true });
process.env.TMPDIR = tmp;

export default defineConfig({
  cacheDir: path.join(tmp, "vite"),
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "../../src") } },
  test: {
    include: ["backend/supabase/tests/integration/**/*.integration.test.ts"],
    root: path.resolve(import.meta.dirname, "../.."),
    globalSetup: ["backend/supabase/tests/integration/global-setup.ts"],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    // Una sola base compartida: ficheros en serie (comparten fx_rates, etc.).
    fileParallelism: false,
  },
});
