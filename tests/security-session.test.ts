import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ values: new Map<string, string>(), sessionUser: vi.fn(), cookies: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: mocks.cookies }));
vi.mock("@/lib/security-store", async (original) => ({ ...await original<typeof import("@/lib/security-store")>(), appSessionUser: mocks.sessionUser }));

import { getServerSession } from "@/lib/auth-server";
import { requireFinanceClient } from "@/lib/finance-server";

const user = { id: "34acb2b2-adf2-4b5c-a173-8159939fc844", email: "test@example.com" };
const fetcher = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.resetAllMocks(); mocks.values.clear();
  mocks.cookies.mockResolvedValue({ get: (name: string) => ({ value: mocks.values.get(name) }) });
  vi.stubEnv("AUTH_SECURITY_ENABLED", "true");
  vi.stubEnv("SUPABASE_URL", "https://test.supabase.example");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  mocks.values.set("kosmos_access_token", "sdk-user-token");
  mocks.values.set("kosmos_session", "private-session-proof");
  mocks.sessionUser.mockResolvedValue(user.id);
  fetcher.mockImplementation(async (input) => new Response(JSON.stringify(
    String(input).includes("/rest/v1/") ? [] : { ...user, email_confirmed_at: "2026-01-01T00:00:00Z" },
  ), { headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("propaga errores de acceso a cookies del framework", async () => {
  mocks.cookies.mockRejectedValue(new Error("request context unavailable"));
  await expect(getServerSession()).rejects.toThrow("request context unavailable");
});

it("rechaza tokens nativos sin una sesión activa del mismo usuario", async () => {
  mocks.sessionUser.mockResolvedValue(null);
  expect((await getServerSession()).user).toBeNull();
  mocks.sessionUser.mockResolvedValue("different-user");
  expect((await getServerSession()).user).toBeNull();
  expect((await requireFinanceClient()).client).toBeNull();
});

it("falla cerrado si la consulta de revocación falla", async () => {
  mocks.sessionUser.mockRejectedValue(new Error("database unavailable"));
  expect((await getServerSession()).user).toBeNull();
});

it("envía a PostgreSQL la prueba de sesión desde el cliente financiero compartido", async () => {
  const result = await requireFinanceClient();
  expect(result.user?.id).toBe(user.id);
  await result.client!.from("accounts").select();
  const call = fetcher.mock.calls.find(([input]) => String(input).includes("/rest/v1/accounts"));
  expect(call).toBeDefined();
  const headers = new Headers(call![1]?.headers);
  expect(headers.get("x-kosmos-session")).toBe("private-session-proof");
  expect(headers.get("authorization")).toBe("Bearer sdk-user-token");
});
