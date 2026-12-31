import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));

import { getPublicAuth } from "@/lib/auth-server";

const USER = { id: "34acb2b2-adf2-4b5c-a173-8159939fc844", email: "usuario@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" };

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://test.supabase.example");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("la validación temporal de contraseña descarga su sesión: solo cierra ESA sesión (scope local), nunca las demás del usuario", async () => {
  const fetcher = vi.fn<typeof fetch>(async (input) => new Response(
    String(input).includes("/auth/v1/token")
      ? JSON.stringify({ access_token: "server-only-access-token", refresh_token: "server-only-refresh-token", expires_in: 3600, token_type: "bearer", user: USER })
      : "{}",
    { headers: { "content-type": "application/json" } },
  ));
  vi.stubGlobal("fetch", fetcher);
  const result = await getPublicAuth().signInWithPassword({ email: USER.email, password: "password-only-for-test" });
  expect(result.error).toBeNull();
  expect(result.data?.user).toEqual({ id: USER.id, email: USER.email, emailVerified: true });
  const urls = fetcher.mock.calls.map((call) => String(call[0]));
  expect(urls.some((url) => url.includes("/auth/v1/token?grant_type=password"))).toBe(true);
  expect(urls.some((url) => url.includes("/auth/v1/logout") && url.includes("scope=local"))).toBe(true);
  expect(urls.some((url) => url.includes("scope=global"))).toBe(false);
});

it("credenciales rechazadas devuelven el código HTTP sin sesión ni cierre", async () => {
  const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ error_code: "invalid_credentials", msg: "Invalid login credentials" }), { status: 400, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetcher);
  const result = await getPublicAuth().signInWithPassword({ email: USER.email, password: "mala" });
  expect(result.data).toBeNull();
  expect(result.error?.statusCode).toBe(400);
  expect(fetcher.mock.calls.some((call) => String(call[0]).includes("/logout"))).toBe(false);
});
