import { defineConfig, devices } from "@playwright/test";

// El navegador y las Server Actions son reales; solo Supabase se sustituye por un servidor local.
export default defineConfig({
  testDir: "./e2e-security",
  outputDir: "./test-results/security",
  workers: 1,
  use: { baseURL: "http://127.0.0.1:3221", locale: "es-ES", trace: "retain-on-failure" },
  webServer: [
    { command: "node e2e-security/backend.mjs", url: "http://127.0.0.1:3222", timeout: 10_000 },
    {
      command: "npm run build && npx next start -H 127.0.0.1 -p 3221",
      url: "http://127.0.0.1:3221/login",
      timeout: 300_000,
      env: {
        NEXT_PUBLIC_APP_MODE: "real",
        SUPABASE_URL: "http://127.0.0.1:3222",
        SUPABASE_PUBLISHABLE_KEY: "sb_publishable_local-test",
        SUPABASE_SECRET_KEY: "sb_secret_local-test",
        AUTH_SECURITY_ENABLED: "true",
        AUTH_SECURITY_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
      },
    },
  ],
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], colorScheme: "dark" } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
});
