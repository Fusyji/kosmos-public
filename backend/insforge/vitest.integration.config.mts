// Pruebas de integración contra una instancia LOCAL de InsForge (no forman parte de `npm test`).
// Uso: INSFORGE_LOCAL_DIR=/ruta/instancia-local npx vitest run --config backend/insforge/vitest.integration.config.mts
import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "../../src") } },
  test: {
    include: ["backend/insforge/tests/**/*.integration.test.ts"],
    root: path.resolve(import.meta.dirname, "../.."),
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Las suites comparten UNA instancia local: ejecutarlas en serie evita
    // carreras entre ficheros que siembran/leen las mismas tablas (p. ej. fx_rates).
    fileParallelism: false,
  },
});
