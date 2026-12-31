import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sealSecurityValue, totp } from "@/lib/security-crypto";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), pin: vi.fn(), device: vi.fn(), session: vi.fn(), password: vi.fn(), signOut: vi.fn(), gate: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "current-session" }) }), headers: async () => new Headers({ "cf-connecting-ip": "203.0.113.7" }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`REDIRECT:${path}`); } }));
vi.mock("@/lib/security-store", async (original) => ({ ...await original<typeof import("@/lib/security-store")>(), securityRpc: mocks.rpc, pinRpc: mocks.pin, deviceRpc: mocks.device, authGateRpc: mocks.gate }));
vi.mock("@/lib/auth-server", () => ({ getServerSession: mocks.session, getPublicAuth: () => ({ signInWithPassword: mocks.password }) }));

import { securityAction } from "@/modules/settings/security-actions";

const user = { id: "34acb2b2-adf2-4b5c-a173-8159939fc844", email: "test@example.com" };
const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
function form(values: Record<string, string>) { const data = new FormData(); Object.entries(values).forEach(([key, value]) => data.set(key, value)); return data; }
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("AUTH_SECURITY_ENABLED", "true");
  vi.stubEnv("AUTH_SECURITY_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));
  vi.stubEnv("AUTH_LOGIN_SECRET", "test-only-login-signing-secret-at-least-32-characters");
  mocks.gate.mockImplementation(async (operation: string) => operation === "hit" ? { blocked: false } : true);
  mocks.session.mockResolvedValue({ user });
  mocks.password.mockResolvedValue({ data: { user }, error: null });
});
afterEach(() => vi.unstubAllEnvs());

it("rechaza cambios sin sesión o sin confirmación de contraseña", async () => {
  mocks.session.mockResolvedValue({ user: null });
  expect((await securityAction({}, form({ operation: "setup", password: "test" }))).error).toContain("expiró");
  mocks.session.mockResolvedValue({ user });
  mocks.password.mockResolvedValue({ data: null, error: {} });
  expect((await securityAction({}, form({ operation: "setup", password: "wrong" }))).error).toContain("contraseña");
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("la confirmación de contraseña pasa por la compuerta: bloqueada o sin almacén, no se verifica la contraseña", async () => {
  mocks.gate.mockResolvedValue({ blocked: true });
  expect((await securityAction({}, form({ operation: "disable", password: "x", code: "123456" }))).error).toContain("Demasiados intentos");
  mocks.gate.mockRejectedValue(new Error("down"));
  expect((await securityAction({}, form({ operation: "setup", password: "x" }))).error).toBe("No se pudo confirmar tu contraseña.");
  expect(mocks.password).not.toHaveBeenCalled();
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("configurar MFA persiste solo la clave cifrada y exige confirmar un código", async () => {
  mocks.rpc.mockResolvedValue(true);
  const result = await securityAction({}, form({ operation: "setup", password: "test" }));
  expect(result.setupSecret).toMatch(/^[A-Z2-7]{32}$/);
  expect(mocks.rpc).toHaveBeenCalledWith("setup", user.id, { secret: expect.any(String) });
  expect(mocks.rpc.mock.calls[0][2].secret).not.toContain(result.setupSecret);
  expect(mocks.rpc.mock.calls.map(([op]) => op)).not.toContain("enable");
});

it("activar MFA entrega los códigos una vez y guarda solo hashes", async () => {
  const encrypted = sealSecurityValue(secret, `totp:${user.id}`);
  mocks.rpc.mockImplementation(async (op: string) => op === "attempt" ? {
    blocked: false, pending_secret: encrypted, pending_expires_at: new Date(Date.now() + 60_000).toISOString(),
  } : true);
  const result = await securityAction({}, form({ operation: "enable", code: totp(secret, Math.floor(Date.now() / 30_000)) }));
  expect(result.recoveryCodes).toHaveLength(10);
  const payload = mocks.rpc.mock.calls.find(([op]) => op === "enable")![2];
  expect(payload.recovery_hashes).toHaveLength(10);
  expect(payload.recovery_hashes.every((value: string) => /^[a-f0-9]{64}$/.test(value))).toBe(true);
  expect(JSON.stringify(payload)).not.toContain(result.recoveryCodes![0]);
});

it("no permite cerrar sesiones de otra cuenta ni enviar un ID arbitrario", async () => {
  mocks.rpc.mockResolvedValue([]);
  expect((await securityAction({}, form({ operation: "revoke", id: "00000000-0000-4000-8000-000000000001" }))).error).toContain("no está activa");
  expect(mocks.rpc.mock.calls.map(([op]) => op)).not.toContain("revoke");
  expect((await securityAction({}, form({ operation: "revoke", id: "x' or true" }))).error).toContain("inválida");
});

it("requiere contraseña y confirmación para activar el PIN", async () => {
  expect((await securityAction({}, form({ operation: "pin_enable", password: "test", pin: "123456", pinConfirm: "654321" }))).error).toContain("confirma");
  expect(mocks.pin).not.toHaveBeenCalled();
  mocks.password.mockResolvedValue({ data: null, error: {} });
  expect((await securityAction({}, form({ operation: "pin_enable", password: "wrong", pin: "123456", pinConfirm: "123456" }))).error).toContain("contraseña");
  expect(mocks.pin).not.toHaveBeenCalled();
  mocks.password.mockResolvedValue({ data: { user }, error: null });
  mocks.pin.mockResolvedValue({ valid: true });
  expect((await securityAction({}, form({ operation: "pin_enable", password: "test", pin: "123456", pinConfirm: "123456" }))).message).toContain("activado");
  expect(mocks.pin).toHaveBeenCalledWith("enable", user.id, expect.objectContaining({ pin: "123456", token_hash: expect.any(String) }));
});
