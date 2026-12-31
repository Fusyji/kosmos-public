import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["**/*.cjs"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".open-next/**",
    ".wrangler/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "android/.gradle/**",
    "android/build/**",
    "android/app/build/**",
    "test-results/**",
    "playwright-report/**",
    "public/ocr/**",
    "public/ort/**", // WASM y módulo de onnxruntime copiados por scripts/prepare-ort.mjs
  ]),
]);

export default eslintConfig;
