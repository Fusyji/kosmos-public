import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTH_COOKIE_NAMES } from "@/lib/auth-config";
import { sealSecurityValue, securityHash, totp } from "@/lib/security-crypto";

const mocks = vi.hoisted(() => ({ values: new Map<string, string>(), rpc: vi.fn(), device: vi.fn(), user: vi.fn(), loginDevice: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (key: string) => mocks.values.has(key) ? { value: mocks.values.get(key) } : undefined,
    set: (key: string, value: string) => mocks.values.set(key, value), delete: (key: string) => mocks.values.delete(key),
  }),
  headers: async () => new Headers({ "user-agent": "Test browser", "cf-connecting-ip": "203.0.113.7" }),
}));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`REDIRECT:${path}`); } }));
vi.mock("@/lib/auth-server", () => ({ getUserByToken: mocks.user }));
vi.mock("@/lib/security-store", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/security-store")>(), securityRpc: mocks.rpc, deviceRpc: mocks.device, loginDeviceRpc: mocks.loginDevice }));

import { consumeSecondFactor, finishPasswordAndEmailLogin, loginDeviceTrusted, readPendingMfa, rememberLoginDevice } from "@/lib/security-server";
import { verifyMfaAction } from "@/modules/auth/mfa-actions";
import { APP_SESSION_COOKIE, LOGIN_DEVICE_COOKIE, MFA_PENDING_COOKIE, TRUSTED_DEVICE_COOKIE } from "@/lib/security-store";

const user = { id: "34acb2b2-adf2-4b5c-a173-8159939fc844", email: "test@example.com", emailVerified: true };
const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
afterEach(() => vi.unstubAllEnvs());

beforeEach(() => {
  vi.resetAllMocks(); mocks.values.clear();
  vi.stubEnv("AUTH_SECURITY_ENABLED", "true");
  vi.stubEnv("AUTH_SECURITY_ENCRYPTION_KEY", Buffer.alloc(32, 4).toString("base64"));
  mocks.user.mockResolvedValue({ ...user, emailVerified: true });
  mocks.device.mockResolvedValue(true);
});

describe("acceso protegido por MFA", () => {
  async function pending() {
    mocks.values.set(AUTH_COOKIE_NAMES.accessToken, "private-access");
    mocks.values.set(AUTH_COOKIE_NAMES.refreshToken, "private-refresh");
    mocks.rpc.mockResolvedValue({ secret: sealSecurityValue(secret, `totp:${user.id}`) });
    expect(await finishPasswordAndEmailLogin(user.id, user.email, "/cuentas")).toBe(true);
  }
  it("aparta los tokens hasta terminar el segundo factor y no devuelve credenciales al cliente", async () => {
    await pending();
    expect(mocks.values.has(AUTH_COOKIE_NAMES.accessToken)).toBe(false);
    expect(mocks.values.has(AUTH_COOKIE_NAMES.refreshToken)).toBe(false);
    expect(mocks.values.has(APP_SESSION_COOKIE)).toBe(false);
    expect(mocks.values.get(MFA_PENDING_COOKIE)).not.toContain("private-access");
    expect(await readPendingMfa()).toMatchObject({ userId: user.id, redirectTo: "/cuentas" });
  });
  it("rechaza MFA sin estado pendiente o con estado manipulado", async () => {
    const form = new FormData(); form.set("code", "123456");
    expect((await verifyMfaAction({}, form)).error).toContain("expiró");
    mocks.values.set(MFA_PENDING_COOKIE, "tampered");
    expect((await verifyMfaAction({}, form)).error).toContain("expiró");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("un código válido crea una sesión revocable y restaura las cookies solo al final", async () => {
    await pending();
    const encryptedSecret = sealSecurityValue(secret, `totp:${user.id}`);
    mocks.rpc.mockImplementation(async (operation: string) => operation === "attempt" ? { secret: encryptedSecret, blocked: false } : true);
    const form = new FormData(); form.set("code", totp(secret, Math.floor(Date.now() / 30_000)));
    await expect(verifyMfaAction({}, form)).rejects.toThrow("REDIRECT:/cuentas");
    expect(mocks.rpc).toHaveBeenCalledWith("consume", user.id, expect.objectContaining({ secret: encryptedSecret, step: expect.any(Number) }));
    expect(mocks.values.get(AUTH_COOKIE_NAMES.accessToken)).toBe("private-access");
    const token = mocks.values.get(APP_SESSION_COOKIE)!;
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(mocks.rpc).toHaveBeenCalledWith("create_session", user.id, expect.objectContaining({ token_hash: securityHash(token), factor_secret: encryptedSecret }));
    expect(mocks.values.has(MFA_PENDING_COOKIE)).toBe(false);
    expect(mocks.values.get(TRUSTED_DEVICE_COOKIE)).toMatch(/^[a-f0-9]{64}$/);
    expect(mocks.device).toHaveBeenCalledWith("enroll", user.id, expect.objectContaining({ factor_secret: encryptedSecret }));
  });
  it("un dispositivo recordado solo omite MFA después de validar la credencial en el servidor", async () => {
    const encryptedSecret = sealSecurityValue(secret, `totp:${user.id}`);
    mocks.rpc.mockResolvedValue({ secret: encryptedSecret });
    mocks.values.set(TRUSTED_DEVICE_COOKIE, "a".repeat(64));
    expect(await finishPasswordAndEmailLogin(user.id, user.email, "/")).toBe(false);
    expect(mocks.device).toHaveBeenCalledWith("login", user.id, expect.objectContaining({ token_hash: securityHash("a".repeat(64)), factor_secret: encryptedSecret }));
    expect(mocks.values.get(APP_SESSION_COOKIE)).toMatch(/^[a-f0-9]{64}$/);
  });
  it("un dispositivo desconocido o no verificable exige MFA", async () => {
    mocks.values.set(TRUSTED_DEVICE_COOKIE, "a".repeat(64));
    mocks.values.set(AUTH_COOKIE_NAMES.accessToken, "private-access");
    mocks.values.set(AUTH_COOKIE_NAMES.refreshToken, "private-refresh");
    mocks.rpc.mockResolvedValue({ secret: sealSecurityValue(secret, `totp:${user.id}`) });
    mocks.device.mockResolvedValue(false);
    expect(await finishPasswordAndEmailLogin(user.id, user.email, "/")).toBe(true);
    expect(mocks.values.has(APP_SESSION_COOKIE)).toBe(false);
  });
  it("falla cerrado si la sesión pendiente pertenece a otro usuario o falla la base", async () => {
    await pending();
    mocks.rpc.mockImplementation(async (operation: string) => operation === "attempt" ? { secret: sealSecurityValue(secret, `totp:${user.id}`), blocked: false } : true);
    mocks.user.mockResolvedValue({ ...user, id: "otro", emailVerified: true });
    const form = new FormData(); form.set("code", totp(secret, Math.floor(Date.now() / 30_000)));
    expect((await verifyMfaAction({}, form)).error).toContain("válida");
    expect(mocks.values.has(AUTH_COOKIE_NAMES.accessToken)).toBe(false);
    mocks.rpc.mockRejectedValue(new Error("database unavailable"));
    expect((await verifyMfaAction({}, form)).error).toContain("verificar");
    expect(mocks.values.has(APP_SESSION_COOKIE)).toBe(false);
  });
  it("respeta el bloqueo y el rechazo atómico de códigos repetidos", async () => {
    mocks.rpc.mockResolvedValue({ blocked: true });
    await expect(consumeSecondFactor(user.id, "123456")).rejects.toThrow("15 minutos");
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    mocks.rpc.mockImplementation(async (operation: string) => operation === "attempt" ? { secret: sealSecurityValue(secret, `totp:${user.id}`), blocked: false } : false);
    expect(await consumeSecondFactor(user.id, totp(secret, Math.floor(Date.now() / 30_000)))).toBeNull();
  });
  it("con la clave de cifrado cambiada: el TOTP da un mensaje claro y la recuperación sigue funcionando", async () => {
    vi.stubEnv("AUTH_SECURITY_ENCRYPTION_KEY", Buffer.alloc(32, 9).toString("base64"));
    const sealedOld = sealSecurityValue(secret, `totp:${user.id}`);
    vi.stubEnv("AUTH_SECURITY_ENCRYPTION_KEY", Buffer.alloc(32, 4).toString("base64"));
    mocks.rpc.mockImplementation(async (operation: string) => operation === "attempt" ? { secret: sealedOld, blocked: false } : true);
    const { MfaUserError } = await import("@/lib/security-server");
    await expect(consumeSecondFactor(user.id, "123456")).rejects.toBeInstanceOf(MfaUserError);
    await expect(consumeSecondFactor(user.id, "123456")).rejects.toThrow("código de recuperación");
    const recovery = "aaaaaa-bbbbbb-cccccc-dddddd";
    expect(await consumeSecondFactor(user.id, recovery)).toBe(sealedOld);
    const consume = mocks.rpc.mock.calls.find((call) => call[0] === "consume")!;
    expect(consume[2]).toMatchObject({ recovery_hash: expect.any(String) });
  });
  it("no crea acceso si el factor se activa mientras se completa un login sin MFA", async () => {
    mocks.rpc.mockImplementation(async (operation: string) => operation === "profile" ? { secret: null } : false);
    await expect(finishPasswordAndEmailLogin(user.id, user.email, "/")).rejects.toThrow("changed");
    expect(mocks.values.has(APP_SESSION_COOKIE)).toBe(false);
  });
});

describe("dispositivo que omite el código de correo", () => {
  const token = "a".repeat(64);
  it("solo consulta al backend con una credencial bien formada y envía su hash, no el valor", async () => {
    expect(await loginDeviceTrusted(user.id)).toBe(false);
    mocks.values.set(LOGIN_DEVICE_COOKIE, "no-es-hex");
    expect(await loginDeviceTrusted(user.id)).toBe(false);
    expect(mocks.loginDevice).not.toHaveBeenCalled();
    mocks.values.set(LOGIN_DEVICE_COOKIE, token);
    mocks.loginDevice.mockResolvedValue(true);
    expect(await loginDeviceTrusted(user.id)).toBe(true);
    expect(mocks.loginDevice).toHaveBeenCalledWith("verify", user.id, { token_hash: securityHash(token), ip: "203.0.113.7" });
    mocks.loginDevice.mockResolvedValue(false);
    expect(await loginDeviceTrusted(user.id)).toBe(false);
  });
  it("no hace nada si la seguridad avanzada está apagada", async () => {
    vi.stubEnv("AUTH_SECURITY_ENABLED", "false");
    mocks.values.set(LOGIN_DEVICE_COOKIE, token);
    expect(await loginDeviceTrusted(user.id)).toBe(false);
    await rememberLoginDevice(user.id);
    expect(mocks.loginDevice).not.toHaveBeenCalled();
  });
  it("registra una credencial aleatoria nueva por 30 días, sustituye la anterior y solo guarda su hash", async () => {
    mocks.values.set(LOGIN_DEVICE_COOKIE, token);
    mocks.loginDevice.mockResolvedValue(true);
    await rememberLoginDevice(user.id);
    const issued = mocks.values.get(LOGIN_DEVICE_COOKIE)!;
    expect(issued).toMatch(/^[a-f0-9]{64}$/);
    expect(issued).not.toBe(token);
    expect(mocks.loginDevice).toHaveBeenCalledWith("enroll", user.id, {
      user_agent: "Test browser", ip: "203.0.113.7", token_hash: securityHash(issued), replace_hash: securityHash(token),
    });
  });
  it("si el backend no lo guarda, no entrega la cookie", async () => {
    mocks.loginDevice.mockResolvedValue(false);
    await rememberLoginDevice(user.id);
    expect(mocks.values.has(LOGIN_DEVICE_COOKIE)).toBe(false);
  });
});
