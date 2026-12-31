import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ values: new Map<string, string>() }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (key: string) => (mocks.values.has(key) ? { value: mocks.values.get(key) } : undefined),
    set: (key: string, value: string) => mocks.values.set(key, value),
    delete: (key: string) => mocks.values.delete(key),
  }),
}));

import { getPublicAuth, getServerAuthActions } from "@/lib/auth-server";
import { updateSession } from "@/lib/session-refresh";

const USER = { id: "34acb2b2-adf2-4b5c-a173-8159939fc844", email: "usuario@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" };
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const jwt = (exp: number) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ exp, sub: "34acb2b2-adf2-4b5c-a173-8159939fc844", role: "authenticated" })}.c2ln`;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const session = (access: string) => ({ access_token: access, refresh_token: "refresh-nuevo", expires_in: 3600, token_type: "bearer", user: USER });
let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;
const urls = () => fetcher.mock.calls.map((call) => String(call[0]));

beforeEach(() => {
  mocks.values.clear();
  vi.stubEnv("SUPABASE_URL", "https://test.supabase.example");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  fetcher = vi.fn<typeof fetch>(async () => json({}));
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("signUp: un correo ya registrado (usuario sin identidades) se informa como 409", async () => {
  fetcher.mockResolvedValue(json({ id: USER.id, email: USER.email, identities: [] }));
  const result = await (await getServerAuthActions()).signUp({ email: USER.email, password: "Segura-123" });
  expect(result.error?.statusCode).toBe(409);
});

it("signUp: una cuenta nueva sin confirmar queda sin verificar y sin cookies de sesión", async () => {
  fetcher.mockResolvedValue(json({ id: USER.id, email: USER.email, identities: [{ id: "i" }], email_confirmed_at: null }));
  const result = await (await getServerAuthActions()).signUp({ email: USER.email, password: "Segura-123" });
  expect(result.data?.user).toEqual({ id: USER.id, email: USER.email, emailVerified: false });
  expect(mocks.values.size).toBe(0);
});

it("verifyOtp: guarda la sesión en cookies HttpOnly de la app", async () => {
  fetcher.mockResolvedValue(json(session(jwt(Math.floor(Date.now() / 1000) + 3600))));
  const result = await (await getServerAuthActions()).verifyOtp({ email: USER.email, otp: "123456" });
  expect(result.data?.user.emailVerified).toBe(true);
  expect(mocks.values.get("kosmos_refresh_token")).toBe("refresh-nuevo");
  expect(mocks.values.get("kosmos_access_token")).toContain(".");
});

it("signOut: borra cookies y revoca SOLO esa sesión (scope local)", async () => {
  mocks.values.set("kosmos_access_token", jwt(Math.floor(Date.now() / 1000) + 3600));
  mocks.values.set("kosmos_refresh_token", "refresh-viejo");
  fetcher.mockImplementation(async () => json(session(jwt(Math.floor(Date.now() / 1000) + 3600))));
  await (await getServerAuthActions()).signOut();
  expect(mocks.values.size).toBe(0);
  expect(urls().some((url) => url.includes("/logout") && url.includes("scope=local"))).toBe(true);
  expect(urls().some((url) => url.includes("scope=global"))).toBe(false);
});

it("recuperación: el código da una sesión efímera y cambiar la contraseña cierra TODAS las sesiones", async () => {
  const auth = getPublicAuth();
  fetcher.mockResolvedValue(json(session(jwt(Math.floor(Date.now() / 1000) + 3600))));
  const exchanged = await auth.exchangeResetPasswordToken({ email: USER.email, code: "123456" });
  expect(exchanged.data?.token).toBeDefined();
  fetcher.mockClear();
  fetcher.mockImplementation(async (input) => json(String(input).includes("/auth/v1/user") ? USER : session(jwt(Math.floor(Date.now() / 1000) + 3600))));
  const reset = await auth.resetPassword({ newPassword: "Nueva-segura-123", token: exchanged.data!.token });
  expect(reset.error).toBeNull();
  expect(urls().some((url) => url.includes("/auth/v1/user"))).toBe(true);
  expect(urls().some((url) => url.includes("/logout") && url.includes("scope=global"))).toBe(true);
});

it("recuperación: un token que no es nuestro JSON se rechaza sin llamar a Supabase", async () => {
  const result = await getPublicAuth().resetPassword({ newPassword: "Nueva-segura-123", token: "no-es-json" });
  expect(result.error?.statusCode).toBe(400);
  expect(fetcher).not.toHaveBeenCalled();
});

function jar(initial: Record<string, string>) {
  const map = new Map(Object.entries(initial));
  return { map, get: (k: string) => (map.has(k) ? { value: map.get(k)! } : undefined), set: (k: string, v: string) => map.set(k, v), delete: (k: string) => map.delete(k) };
}

it("proxy: un access token vigente se usa sin tocar la red", async () => {
  const token = jwt(Math.floor(Date.now() / 1000) + 3600);
  expect(await updateSession(jar({ kosmos_access_token: token, kosmos_refresh_token: "r" }), jar({}))).toBe(token);
  expect(fetcher).not.toHaveBeenCalled();
});

it("proxy: un token a punto de caducar se refresca y se escribe en petición y respuesta", async () => {
  const fresh = jwt(Math.floor(Date.now() / 1000) + 3600);
  fetcher.mockResolvedValue(json(session(fresh)));
  const request = jar({ kosmos_access_token: jwt(Math.floor(Date.now() / 1000) + 10), kosmos_refresh_token: "refresh-viejo" });
  const response = jar({});
  expect(await updateSession(request, response)).toBe(fresh);
  expect(request.map.get("kosmos_access_token")).toBe(fresh);
  expect(response.map.get("kosmos_refresh_token")).toBe("refresh-nuevo");
});

it("proxy: si el refresco falla se borran las cookies y no hay sesión", async () => {
  fetcher.mockResolvedValue(json({ error_code: "refresh_token_not_found", msg: "no" }, 400));
  const request = jar({ kosmos_access_token: jwt(1), kosmos_refresh_token: "revocado" });
  const response = jar({});
  expect(await updateSession(request, response)).toBeNull();
  expect(request.map.size).toBe(0);
});

it("proxy: un fallo temporal del refresco conserva las cookies", async () => {
  fetcher.mockResolvedValue(json({ msg: "demasiadas peticiones" }, 429));
  const request = jar({ kosmos_access_token: jwt(1), kosmos_refresh_token: "r" });
  await expect(updateSession(request, jar({}))).rejects.toBeTruthy();
  expect(request.map.size).toBe(2);
});
