import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOGIN_COOKIE_NAME } from "@/lib/auth-config";
import { readLoginChallenge, signLoginChallenge } from "@/lib/login-challenge";

const mocks = vi.hoisted(() => ({
  values: new Map<string, string>(),
  set: vi.fn(),
  password: vi.fn(),
  send: vi.fn(),
  verify: vi.fn(),
  signOut: vi.fn(),
  serverActions: vi.fn(),
  finishLogin: vi.fn(),
  trusted: vi.fn(),
  remember: vi.fn(),
  serverPassword: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: async () => ({
  get: (name: string) => mocks.values.has(name) ? { value: mocks.values.get(name) } : undefined,
  set: mocks.set,
  delete: (name: string) => mocks.values.delete(name),
}) }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); } }));
vi.mock("@/lib/auth-server", () => ({
  getPublicAuth: () => ({ signInWithPassword: mocks.password, signInWithOtp: mocks.send }),
  getServerAuthActions: mocks.serverActions,
}));
vi.mock("@/lib/security-server", () => ({ finishPasswordAndEmailLogin: mocks.finishLogin, loginDeviceTrusted: mocks.trusted, rememberLoginDevice: mocks.remember }));

import { loginAction, resendLoginOtpAction, verifyLoginOtpAction } from "@/modules/auth/login-actions";

const user = { id: "34acb2b2-adf2-4b5c-a173-8159939fc844", email: "usuario@example.com", emailVerified: true };
function loginForm(redirectTo = "/cuentas", trust = false) {
  const form = new FormData();
  if (trust) form.set("trust", "on");
  form.set("email", user.email);
  form.set("password", "Clave-de-prueba-123!");
  form.set("redirectTo", redirectTo);
  return form;
}
function codeForm(code = "123456") {
  const form = new FormData();
  form.set("code", code);
  return form;
}
function pending(sentAt = Date.now()) {
  return { email: user.email, userId: user.id, redirectTo: "/cuentas", sentAt, expiresAt: sentAt + 300_000 };
}
function setPending(sentAt = Date.now()) {
  mocks.values.set(LOGIN_COOKIE_NAME, signLoginChallenge(pending(sentAt)));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("AUTH_LOGIN_SECRET", "test-only-login-signing-secret-at-least-32-characters");
  mocks.values.clear();
  mocks.set.mockImplementation((name: string, value: string) => mocks.values.set(name, value));
  mocks.password.mockResolvedValue({ data: { user }, error: null });
  mocks.send.mockResolvedValue({ data: {}, error: null });
  mocks.verify.mockImplementation(async () => {
    mocks.values.set("kosmos_access_token", "verified-session");
    return { data: { user }, error: null };
  });
  mocks.serverActions.mockResolvedValue({ verifyOtp: mocks.verify, signOut: mocks.signOut, signInWithPassword: mocks.serverPassword });
  mocks.finishLogin.mockResolvedValue(false);
  mocks.trusted.mockResolvedValue(false);
  mocks.remember.mockResolvedValue(undefined);
  mocks.serverPassword.mockResolvedValue({ data: { user }, error: null });
});
afterEach(() => vi.unstubAllEnvs());

describe("contraseña + OTP de acceso", () => {
  it("la contraseña correcta solo crea un reto firmado, nunca una sesión de navegador", async () => {
    await expect(loginAction({}, loginForm())).rejects.toThrow("REDIRECT:/verificar-acceso");
    expect(mocks.send).toHaveBeenCalledWith({ email: user.email });
    expect(mocks.serverActions).not.toHaveBeenCalled();
    expect([...mocks.values.keys()]).toEqual([LOGIN_COOKIE_NAME]);
    expect(readLoginChallenge(mocks.values.get(LOGIN_COOKIE_NAME))).toMatchObject({ email: user.email, userId: user.id, redirectTo: "/cuentas" });
    expect(mocks.set).toHaveBeenCalledWith(LOGIN_COOKIE_NAME, expect.any(String), expect.objectContaining({ httpOnly: true, sameSite: "lax", maxAge: expect.any(Number) }));
  });

  it("rechaza contraseña incorrecta sin enviar correo ni crear estado", async () => {
    mocks.password.mockResolvedValue({ data: null, error: { statusCode: 401 } });
    expect((await loginAction({}, loginForm())).error).toBeTruthy();
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.values.size).toBe(0);
  });

  it("reanuda un reto reciente tras confirmar otra vez la contraseña sin reenviar ni extender su plazo", async () => {
    setPending();
    const challenge = mocks.values.get(LOGIN_COOKIE_NAME);
    await expect(loginAction({}, loginForm())).rejects.toThrow("REDIRECT:/verificar-acceso");
    expect(mocks.password).toHaveBeenCalledOnce();
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.values.get(LOGIN_COOKIE_NAME)).toBe(challenge);
  });

  it("no crea el reto si el envío de correo falla", async () => {
    mocks.send.mockResolvedValue({ error: { statusCode: 503 } });
    expect((await loginAction({}, loginForm())).error).toContain("enviar");
    expect(mocks.values.size).toBe(0);
  });

  it("falla cerrado sin secreto de firma y no envía correo", async () => {
    vi.stubEnv("AUTH_LOGIN_SECRET", "");
    expect((await loginAction({}, loginForm())).error).toBeTruthy();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("no permite saltar contraseña invocando la acción OTP directamente", async () => {
    expect((await verifyLoginOtpAction({}, codeForm())).error).toContain("expiró");
    expect(mocks.serverActions).not.toHaveBeenCalled();
  });

  it("rechaza un reto manipulado o expirado antes de llamar al backend", async () => {
    const signed = signLoginChallenge(pending());
    const [payload, mac] = signed.split(".");
    const changed = JSON.parse(Buffer.from(payload, "base64url").toString());
    changed.email = "otro@example.com";
    mocks.values.set(LOGIN_COOKIE_NAME, `${Buffer.from(JSON.stringify(changed)).toString("base64url")}.${mac}`);
    expect((await verifyLoginOtpAction({}, codeForm())).error).toBeTruthy();
    setPending(Date.now() - 301_000);
    expect((await verifyLoginOtpAction({}, codeForm())).error).toBeTruthy();
    expect(mocks.serverActions).not.toHaveBeenCalled();
  });

  it("rechaza códigos inválidos antes del backend", async () => {
    setPending();
    expect((await verifyLoginOtpAction({}, codeForm("abc"))).error).toBeTruthy();
    expect(mocks.verify).not.toHaveBeenCalled();
  });

  it("un OTP incorrecto conserva el reto pero no concede acceso", async () => {
    setPending();
    mocks.verify.mockResolvedValue({ data: null, error: { statusCode: 400 } });
    expect((await verifyLoginOtpAction({}, codeForm())).error).toContain("incorrecto");
    expect(mocks.values.has(LOGIN_COOKIE_NAME)).toBe(true);
    expect(mocks.values.has("kosmos_access_token")).toBe(false);
  });

  it("solo un OTP correcto para el mismo usuario completa el acceso y elimina el reto", async () => {
    setPending();
    await expect(verifyLoginOtpAction({}, codeForm())).rejects.toThrow("REDIRECT:/cuentas");
    expect(mocks.verify).toHaveBeenCalledWith({ email: user.email, otp: "123456" });
    expect(mocks.values.has(LOGIN_COOKIE_NAME)).toBe(false);
    expect(mocks.values.get("kosmos_access_token")).toBe("verified-session");
    expect((await verifyLoginOtpAction({}, codeForm())).error).toBeTruthy();
    expect(mocks.verify).toHaveBeenCalledOnce();
  });

  it("si falla la creación de sesión tras consumir el OTP, pide otro código y limpia las credenciales", async () => {
    setPending();
    mocks.finishLogin.mockRejectedValue(new Error("backend unavailable"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await verifyLoginOtpAction({}, codeForm())).error).toContain("Solicita un nuevo código");
    expect(mocks.values.has("kosmos_access_token")).toBe(false);
    expect(mocks.values.has(LOGIN_COOKIE_NAME)).toBe(true);
    expect(log).toHaveBeenCalledWith("[login] No se pudo crear la sesión después del OTP");
    log.mockRestore();
  });

  it("limpia una sesión si el backend devuelve otro usuario", async () => {
    setPending();
    mocks.values.set("kosmos_access_token", "unexpected-token");
    mocks.verify.mockResolvedValue({ data: { user: { ...user, id: "otro" } }, error: null });
    expect((await verifyLoginOtpAction({}, codeForm())).error).toBeTruthy();
    expect(mocks.signOut).toHaveBeenCalledOnce();
    expect(mocks.values.has("kosmos_access_token")).toBe(false);
  });

  it("limita reenvíos y no amplía la vigencia de la contraseña", async () => {
    setPending();
    expect((await resendLoginOtpAction()).error).toContain("minuto");
    expect(mocks.send).not.toHaveBeenCalled();
    setPending(Date.now() - 61_000);
    const before = readLoginChallenge(mocks.values.get(LOGIN_COOKIE_NAME))!;
    expect((await resendLoginOtpAction()).success).toBe(true);
    expect(readLoginChallenge(mocks.values.get(LOGIN_COOKIE_NAME))?.expiresAt).toBe(before.expiresAt);
  });

  it("sanea redirecciones externas antes de firmar el reto", async () => {
    await expect(loginAction({}, loginForm("https://attacker.example"))).rejects.toThrow("REDIRECT:/verificar-acceso");
    expect(readLoginChallenge(mocks.values.get(LOGIN_COOKIE_NAME))?.redirectTo).toBe("/");
  });
});

describe("confiar en este dispositivo", () => {
  it("un dispositivo de confianza omite el código de correo pero no la contraseña", async () => {
    mocks.trusted.mockResolvedValue(true);
    await expect(loginAction({}, loginForm())).rejects.toThrow("REDIRECT:/cuentas");
    expect(mocks.password).toHaveBeenCalledOnce();
    expect(mocks.serverPassword).toHaveBeenCalledWith({ email: user.email, password: "Clave-de-prueba-123!" });
    expect(mocks.trusted).toHaveBeenCalledWith(user.id);
    expect(mocks.finishLogin).toHaveBeenCalledWith(user.id, user.email, "/cuentas");
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("con contraseña incorrecta no consulta el dispositivo ni omite nada", async () => {
    mocks.trusted.mockResolvedValue(true);
    mocks.password.mockResolvedValue({ data: null, error: { statusCode: 401 } });
    expect((await loginAction({}, loginForm())).error).toBeTruthy();
    expect(mocks.trusted).not.toHaveBeenCalled();
    expect(mocks.serverPassword).not.toHaveBeenCalled();
  });

  it("si el dispositivo de confianza exige MFA, sigue a la app autenticadora", async () => {
    mocks.trusted.mockResolvedValue(true);
    mocks.finishLogin.mockResolvedValue(true);
    await expect(loginAction({}, loginForm())).rejects.toThrow("REDIRECT:/verificar-mfa");
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("un dispositivo no registrado o caducado pide el código de correo", async () => {
    mocks.trusted.mockResolvedValue(false);
    await expect(loginAction({}, loginForm())).rejects.toThrow("REDIRECT:/verificar-acceso");
    expect(mocks.send).toHaveBeenCalledOnce();
    expect(mocks.serverPassword).not.toHaveBeenCalled();
  });

  it("si falla la comprobación o la sesión, vuelve al código de correo y limpia credenciales", async () => {
    mocks.trusted.mockResolvedValue(true);
    mocks.serverPassword.mockImplementation(async () => { mocks.values.set("kosmos_access_token", "a medias"); return { data: { user }, error: null }; });
    mocks.finishLogin.mockRejectedValue(new Error("backend unavailable"));
    await expect(loginAction({}, loginForm())).rejects.toThrow("REDIRECT:/verificar-acceso");
    expect(mocks.send).toHaveBeenCalledOnce();
    expect(mocks.values.has("kosmos_access_token")).toBe(false);
    mocks.trusted.mockRejectedValue(new Error("backend unavailable"));
    mocks.finishLogin.mockResolvedValue(false);
    await expect(loginAction({}, loginForm())).rejects.toThrow("REDIRECT:/verificar-acceso");
  });

  it("la casilla viaja en el reto firmado y el dispositivo se registra solo tras un OTP correcto", async () => {
    await expect(loginAction({}, loginForm("/cuentas", true))).rejects.toThrow("REDIRECT:/verificar-acceso");
    expect(readLoginChallenge(mocks.values.get(LOGIN_COOKIE_NAME))?.trust).toBe(true);
    expect(mocks.remember).not.toHaveBeenCalled();
    await expect(verifyLoginOtpAction({}, codeForm())).rejects.toThrow("REDIRECT:/cuentas");
    expect(mocks.remember).toHaveBeenCalledWith(user.id);
  });

  it("sin casilla no se registra el dispositivo, y si el registro falla el acceso sigue", async () => {
    setPending();
    await expect(verifyLoginOtpAction({}, codeForm())).rejects.toThrow("REDIRECT:/cuentas");
    expect(mocks.remember).not.toHaveBeenCalled();
    mocks.values.set(LOGIN_COOKIE_NAME, signLoginChallenge({ ...pending(), trust: true }));
    mocks.remember.mockRejectedValue(new Error("backend unavailable"));
    await expect(verifyLoginOtpAction({}, codeForm())).rejects.toThrow("REDIRECT:/cuentas");
  });

  it("un OTP incorrecto no registra el dispositivo", async () => {
    mocks.values.set(LOGIN_COOKIE_NAME, signLoginChallenge({ ...pending(), trust: true }));
    mocks.verify.mockResolvedValue({ data: null, error: { statusCode: 400 } });
    expect((await verifyLoginOtpAction({}, codeForm())).error).toContain("incorrecto");
    expect(mocks.remember).not.toHaveBeenCalled();
  });

  it("al reanudar un reto reciente actualiza la casilla sin reenviar el código", async () => {
    setPending();
    await expect(loginAction({}, loginForm("/cuentas", true))).rejects.toThrow("REDIRECT:/verificar-acceso");
    expect(mocks.send).not.toHaveBeenCalled();
    expect(readLoginChallenge(mocks.values.get(LOGIN_COOKIE_NAME))?.trust).toBe(true);
  });
});
