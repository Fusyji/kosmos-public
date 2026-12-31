import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOGIN_COOKIE_NAME, RECOVERY_COOKIE_NAME, VERIFY_COOKIE_NAME } from "@/lib/auth-config";
import { signLoginChallenge } from "@/lib/login-challenge";
import { readFlowState, signFlowState, type FlowKind } from "@/lib/flow-state";

type Row = { hits: number; start: number; strikes: number; blockedUntil: number };
type Bucket = { key: string; max: number; window_s: number; block_s: number; cap_s: number };
const mocks = vi.hoisted(() => ({
  values: new Map<string, string>(),
  headers: {} as Record<string, string>,
  rpc: vi.fn(),
  password: vi.fn(), sendOtp: vi.fn(), verifyOtp: vi.fn(), signOut: vi.fn(),
  sendReset: vi.fn(), exchange: vi.fn(), resend: vi.fn(), signUp: vi.fn(), verifyEmail: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => mocks.values.has(name) ? { value: mocks.values.get(name) } : undefined,
    set: (name: string, value: string) => mocks.values.set(name, value),
    delete: (name: string) => mocks.values.delete(name),
  }),
  headers: async () => new Headers(mocks.headers),
}));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); } }));
vi.mock("@/lib/auth-server", () => ({
  getPublicAuth: () => ({
    signInWithPassword: mocks.password, signInWithOtp: mocks.sendOtp, sendResetPasswordEmail: mocks.sendReset,
    exchangeResetPasswordToken: mocks.exchange, resendVerificationEmail: mocks.resend,
  }),
  getServerAuthActions: async () => ({ verifyOtp: mocks.verifyOtp, signOut: mocks.signOut, signUp: mocks.signUp, verifyEmail: mocks.verifyEmail, signInWithPassword: mocks.password }),
  getProviderUser: async () => null,
}));
vi.mock("@/lib/security-server", () => ({
  finishPasswordAndEmailLogin: async () => false, loginDeviceTrusted: async () => false, rememberLoginDevice: async () => {},
}));
vi.mock("@/lib/security-store", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/security-store")>(), authGateRpc: mocks.rpc }));

import { clientIp, gate, THROTTLE_MESSAGE, type ThrottleScope } from "@/lib/auth-throttle";
import { resendVerificationAction, sendRecoveryOtpAction, signUpAction, verifyEmailAction, verifyRecoveryOtpAction } from "@/modules/auth/auth-actions";
import { loginAction, resendLoginOtpAction, verifyLoginOtpAction } from "@/modules/auth/login-actions";

// Fake en memoria con la misma semántica que kosmos_auth_gate (la verdad está en backend/supabase/tests/auth-throttle.sql).
const store = new Map<string, Row>();
function fakeGate(operation: string, payload: { buckets?: Bucket[]; keys?: string[]; force?: boolean }) {
  const now = Date.now();
  if (operation === "reset") {
    for (const key of payload.keys!) if (payload.force || (store.get(key)?.blockedUntil ?? 0) <= now) store.delete(key);
    return true;
  }
  const buckets = payload.buckets!;
  if (buckets.some((b) => (store.get(b.key)?.blockedUntil ?? 0) > now)) return { blocked: true };
  let blocked = false;
  for (const b of buckets) {
    const row = store.get(b.key) ?? { hits: 0, start: now, strikes: 0, blockedUntil: 0 };
    if (now >= row.start + b.window_s * 1000) { row.hits = 0; row.start = now; }
    if (++row.hits > b.max) {
      blocked = true;
      row.blockedUntil = now + Math.min(b.block_s * 2 ** row.strikes, b.cap_s) * 1000;
      row.strikes++; row.hits = 0; row.start = now;
    }
    store.set(b.key, row);
  }
  return { blocked };
}

const EMAIL = "usuario@example.com";
const OTHER = "otra@example.com";
const user = { id: "34acb2b2-adf2-4b5c-a173-8159939fc844", email: EMAIL, emailVerified: true };
const form = (fields: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v); return f; };
const loginForm = (email = EMAIL, password = "Clave-de-prueba-123!") => form({ email, password, redirectTo: "/cuentas" });
const code = () => form({ code: "123456" });
const fromIp = (ip: string, forwarded?: string) => { mocks.headers = { "cf-connecting-ip": ip, ...(forwarded ? { "x-forwarded-for": forwarded } : {}) }; };
function setChallenge(email = EMAIL, sentAt = Date.now() - 120_000) {
  mocks.values.set(LOGIN_COOKIE_NAME, signLoginChallenge({ email, userId: user.id, redirectTo: "/cuentas", sentAt, expiresAt: sentAt + 300_000 }));
}
const wrong = { data: null, error: { statusCode: 400 } };
/** Cookie de estado FIRMADA como la emite el servidor (por defecto «enviada hace 2 min», fuera del enfriamiento de 60 s). */
const flow = (kind: FlowKind, email: string, ageMs = 120_000) => signFlowState(kind, email, Date.now() - ageMs);
const nonceOf = (kind: FlowKind, value: string) => readFlowState(kind, value)!.nonce;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-27T12:00:00Z"));
  vi.resetAllMocks(); store.clear(); mocks.values.clear();
  vi.stubEnv("AUTH_SECURITY_ENABLED", "true");
  vi.stubEnv("AUTH_LOGIN_SECRET", "test-only-login-signing-secret-at-least-32-characters");
  fromIp("203.0.113.7");
  mocks.rpc.mockImplementation(async (operation: string, payload) => fakeGate(operation, payload));
  mocks.password.mockResolvedValue({ data: { user }, error: null });
  mocks.sendOtp.mockResolvedValue({ data: {}, error: null });
  mocks.verifyOtp.mockResolvedValue({ data: { user }, error: null });
  mocks.sendReset.mockResolvedValue({ data: null, error: null });
  mocks.resend.mockResolvedValue({ data: null, error: null });
  mocks.exchange.mockResolvedValue({ data: { token: "reset-token" }, error: null });
  mocks.verifyEmail.mockResolvedValue({ data: { user }, error: null });
  mocks.signUp.mockResolvedValue({ data: { user: { ...user, emailVerified: false } }, error: null });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe("login con contraseña (login_pw)", () => {
  it("positiva: dos fallos y luego acierto entra, y el acierto reinicia el par pero no la IP", async () => {
    mocks.password.mockResolvedValueOnce(wrong).mockResolvedValueOnce(wrong);
    expect((await loginAction({}, loginForm())).error).toContain("Credenciales");
    expect((await loginAction({}, loginForm())).error).toContain("Credenciales");
    await expect(loginAction({}, loginForm())).rejects.toThrow("REDIRECT:/verificar-acceso");
    // Quedan la IP de contraseña y la del correo enviado; el par de login_pw se reinició.
    expect([...store.keys()].filter((key) => key.startsWith("login_pw:"))).toEqual([]);
    expect([...store.keys()].some((key) => key.startsWith("ip:pw:"))).toBe(true);
  });

  it("negativa: el intento 6 se bloquea sin llamar a Supabase y el mensaje es idéntico exista o no la cuenta", async () => {
    const wrongPassword = async (email: string) => loginAction({}, loginForm(email, "mala"));
    mocks.password.mockResolvedValue(wrong);
    const results: Record<string, unknown[]> = { [EMAIL]: [], [OTHER]: [] };
    for (const email of [EMAIL, OTHER]) {
      for (let i = 0; i < 5; i++) await wrongPassword(email);
      expect(mocks.password).toHaveBeenCalledTimes(email === EMAIL ? 5 : 10);
      results[email].push(await wrongPassword(email));
    }
    expect(mocks.password).toHaveBeenCalledTimes(10); // el 6.º de cada correo no llegó a Supabase
    expect(results[EMAIL][0]).toEqual({ error: THROTTLE_MESSAGE });
    expect(JSON.stringify(results[EMAIL])).toBe(JSON.stringify(results[OTHER]));
  });

  it("cambiar x-forwarded-for no evade el límite del par", async () => {
    mocks.password.mockResolvedValue(wrong);
    for (let i = 0; i < 5; i++) await loginAction({}, loginForm());
    fromIp("203.0.113.7", "198.51.100.99, 1.1.1.1");
    expect(await loginAction({}, loginForm())).toEqual({ error: THROTTLE_MESSAGE });
    expect(mocks.password).toHaveBeenCalledTimes(5);
  });

  it.each([5, 21, 100, 200])("DoS: %i IPs ajenas, 5 peticiones cada una, NO bloquean el login de la víctima desde su IP habitual", async (ips) => {
    mocks.password.mockResolvedValue(wrong);
    for (let ip = 1; ip <= ips; ip++) {
      fromIp(`198.${51 + Math.floor(ip / 250)}.100.${ip % 250 + 1}`, `10.0.0.${ip}`);
      for (let i = 0; i < 5; i++) await loginAction({}, loginForm());
    }
    expect(mocks.password).toHaveBeenCalledTimes(ips * 5); // ninguna llegó a bloquearse por cuenta
    mocks.password.mockResolvedValue({ data: { user }, error: null });
    fromIp("203.0.113.7");
    await expect(loginAction({}, loginForm())).rejects.toThrow("REDIRECT:/verificar-acceso");
    expect([...store.keys()].some((key) => key.startsWith("login_pw:acct:"))).toBe(false); // no existe cubo por cuenta
  });

  it("un bloqueo del par de la víctima no sobrevive a que demuestre que controla el correo (código de recuperación o de acceso)", async () => {
    mocks.password.mockResolvedValue(wrong);
    for (let i = 0; i < 6; i++) await loginAction({}, loginForm()); // su propio par (correo + IP) agotado
    expect(await loginAction({}, loginForm())).toEqual({ error: THROTTLE_MESSAGE });
    mocks.values.set(RECOVERY_COOKIE_NAME, flow("recovery", EMAIL));
    expect(await verifyRecoveryOtpAction({}, code())).toEqual({ success: true });
    mocks.password.mockResolvedValue({ data: { user }, error: null });
    await expect(loginAction({}, loginForm())).rejects.toThrow("REDIRECT:/verificar-acceso");

    mocks.password.mockResolvedValue(wrong);
    for (let i = 0; i < 6; i++) await loginAction({}, loginForm());
    setChallenge();
    await expect(verifyLoginOtpAction({}, code())).rejects.toThrow("REDIRECT:/cuentas");
    mocks.password.mockResolvedValue({ data: { user }, error: null });
    await expect(loginAction({}, loginForm())).rejects.toThrow("REDIRECT:/verificar-acceso");
  });

  it("fuerza bruta de la contraseña sin cubo de cuenta: el tope real es par (5/15 min) e IP (20/15 min)", async () => {
    mocks.password.mockResolvedValue(wrong);
    for (let i = 0; i < 12; i++) { // 12 IPs × 5 = 60 intentos a la misma cuenta: pasan (sin cubo de cuenta)
      fromIp(`198.51.100.${i + 1}`);
      for (let j = 0; j < 5; j++) await loginAction({}, loginForm());
    }
    expect(mocks.password).toHaveBeenCalledTimes(60);
    fromIp("198.51.100.1"); // cada IP, por separado, sí queda bloqueada
    expect(await loginAction({}, loginForm())).toEqual({ error: THROTTLE_MESSAGE });
  });

  it("anti-DoS: quien agota su par no impide entrar a la víctima desde otra IP, y el bloqueo caduca", async () => {
    mocks.password.mockResolvedValue(wrong);
    fromIp("198.51.100.66");
    for (let i = 0; i < 6; i++) await loginAction({}, loginForm());
    expect(await loginAction({}, loginForm())).toEqual({ error: THROTTLE_MESSAGE });

    mocks.password.mockResolvedValue({ data: { user }, error: null });
    fromIp("203.0.113.7");
    await expect(loginAction({}, loginForm())).rejects.toThrow("REDIRECT:/verificar-acceso");

    fromIp("198.51.100.66");
    expect(await loginAction({}, loginForm())).toEqual({ error: THROTTLE_MESSAGE });
    vi.setSystemTime(Date.now() + 16 * 60_000); // el bloqueo base es de 15 min
    mocks.values.clear();
    await expect(loginAction({}, loginForm())).rejects.toThrow("REDIRECT:/verificar-acceso");
  });

  it("falla cerrado: si el almacén falla no se consulta a Supabase y el error es genérico para cualquier correo", async () => {
    mocks.rpc.mockRejectedValue(new Error("Security backend unavailable"));
    const first = await loginAction({}, loginForm());
    const second = await loginAction({}, loginForm(OTHER));
    expect(first.error).toContain("Credenciales incorrectas");
    expect(second).toEqual(first);
    expect(mocks.password).not.toHaveBeenCalled();
    expect(mocks.sendOtp).not.toHaveBeenCalled();
  });

  it("falla cerrado si el almacén devuelve algo inesperado", async () => {
    mocks.rpc.mockResolvedValue(null);
    expect((await loginAction({}, loginForm())).error).toContain("Credenciales incorrectas");
    expect(mocks.password).not.toHaveBeenCalled();
  });
});

describe("código de acceso, envíos y recuperación", () => {
  it("otp_login: 5 códigos incorrectos pasan, el 6.º se bloquea sin llamar a Supabase; un acierto reinicia", async () => {
    setChallenge();
    mocks.verifyOtp.mockResolvedValue(wrong);
    for (let i = 0; i < 5; i++) expect((await verifyLoginOtpAction({}, code())).error).toContain("Código incorrecto");
    expect(await verifyLoginOtpAction({}, code())).toEqual({ error: THROTTLE_MESSAGE });
    expect(mocks.verifyOtp).toHaveBeenCalledTimes(5);

    store.clear();
    mocks.verifyOtp.mockResolvedValueOnce(wrong).mockResolvedValue({ data: { user }, error: null });
    await verifyLoginOtpAction({}, code());
    await expect(verifyLoginOtpAction({}, code())).rejects.toThrow("REDIRECT:/cuentas");
    expect([...store.keys()].filter((key) => key.startsWith("otp_login:"))).toEqual([]);
  });

  it("otp_recovery: 5 códigos por par y el 6.º bloquea, igual con cuenta o sin ella", async () => {
    const run = async (email: string) => {
      mocks.values.set(RECOVERY_COOKIE_NAME, flow("recovery", email));
      mocks.exchange.mockResolvedValue({ data: null, error: { statusCode: 400 } });
      for (let i = 0; i < 5; i++) await verifyRecoveryOtpAction({}, code());
      return verifyRecoveryOtpAction({}, code());
    };
    const real = await run(EMAIL);
    const ghost = await run("no-existe@example.com");
    expect(real).toEqual({ success: false, error: THROTTLE_MESSAGE });
    expect(JSON.stringify(ghost)).toBe(JSON.stringify(real));
    expect(mocks.exchange).toHaveBeenCalledTimes(10);
  });

  it("otp_recovery: un acierto reinicia cuenta y par pero deja la IP", async () => {
    mocks.values.set(RECOVERY_COOKIE_NAME, flow("recovery", EMAIL));
    expect(await verifyRecoveryOtpAction({}, code())).toEqual({ success: true });
    expect([...store.keys()].filter((key) => key.startsWith("otp_recovery:"))).toEqual([]);
    expect([...store.keys()]).toEqual([expect.stringMatching(/^ip:otp:/)]);
  });

  it("otp_verify: 5 códigos y el 6.º bloquea", async () => {
    mocks.values.set(VERIFY_COOKIE_NAME, flow("verify", EMAIL));
    mocks.verifyEmail.mockResolvedValue({ data: null, error: { statusCode: 400 } });
    for (let i = 0; i < 5; i++) await verifyEmailAction({}, code());
    expect(await verifyEmailAction({}, code())).toEqual({ success: false, error: THROTTLE_MESSAGE });
    expect(mocks.verifyEmail).toHaveBeenCalledTimes(5);
  });

  it("los tres flujos de código comparten el tope de 20 por IP", async () => {
    mocks.verifyOtp.mockResolvedValue(wrong);
    mocks.exchange.mockResolvedValue({ data: null, error: { statusCode: 400 } });
    mocks.values.set(RECOVERY_COOKIE_NAME, flow("recovery", EMAIL));
    setChallenge();
    for (let i = 0; i < 5; i++) await verifyLoginOtpAction({}, code());
    for (let i = 0; i < 15; i++) { // cuentas distintas para no tropezar con los límites por cuenta
      mocks.values.set(RECOVERY_COOKIE_NAME, flow("recovery", `c${i}@example.com`));
      await verifyRecoveryOtpAction({}, code());
    }
    expect(await verifyRecoveryOtpAction({}, code())).toEqual({ success: false, error: THROTTLE_MESSAGE });
  });

  it.each<[string, ThrottleScope, number, () => Promise<unknown>, () => unknown]>([
    ["reenvío del código de acceso", "mail_login", 6, () => { setChallenge(); return resendLoginOtpAction(); }, () => mocks.sendOtp],
    ["pedir recuperación", "mail_recovery", 6, () => sendRecoveryOtpAction({}, form({ email: EMAIL })), () => mocks.sendReset],
    ["reenviar verificación", "mail_signup", 6, () => { mocks.values.set(VERIFY_COOKIE_NAME, flow("verify", EMAIL)); return resendVerificationAction(); }, () => mocks.resend],
    ["registro", "mail_signup", 6, () => signUpAction({}, form({ email: EMAIL, password: "ClaveSegura2026!", confirmPassword: "ClaveSegura2026!" })), () => mocks.signUp],
  ])("%s (%s): tras %i envíos el siguiente se bloquea con el mensaje genérico y sin enviar correo", async (_name, scope, max, run, sender) => {
    for (let i = 0; i < max; i++) await gate(scope, EMAIL);
    const result = await run();
    expect(result).toMatchObject({ error: THROTTLE_MESSAGE });
    expect(sender()).not.toHaveBeenCalled();
  });

  it("DoS de recuperación acotado: desde IPs distintas se retrasa la recuperación de la víctima (riesgo residual), nunca su LOGIN, y el bloqueo es de 1 h aunque se repita", async () => {
    let ipCounter = 0;
    const send = async () => { fromIp(`198.51.100.${++ipCounter}`); mocks.values.delete(RECOVERY_COOKIE_NAME); return sendRecoveryOtpAction({}, form({ email: EMAIL })); };
    for (const cycle of [1, 2, 3]) { // el 2.º y 3.º bloqueo no escalan a 2 h
      let result = await send();
      for (let i = 0; i < 10 && result.success; i++) result = await send();
      expect(result).toEqual({ success: false, error: THROTTLE_MESSAGE });
      fromIp("203.0.113.7");
      mocks.password.mockResolvedValue({ data: { user }, error: null });
      await expect(loginAction({}, loginForm())).rejects.toThrow("REDIRECT:/verificar-acceso");
      mocks.values.clear();
      vi.setSystemTime(Date.now() + 61 * 60_000);
      expect(await send(), `ciclo ${cycle}`).toMatchObject({ success: true });
    }
  });

  it("cookie de recuperación o de verificación FORJADA (sin firma, firma ajena, de otro flujo, caducada) se rechaza con el mensaje genérico y sin tocar ningún cubo", async () => {
    const forged = [
      JSON.stringify({ email: EMAIL, sentAt: 0 }), // el formato anterior, sin firma
      // carga útil perfecta (vigente, mismo flujo) pero con una firma que no es la del servidor
      `${Buffer.from(JSON.stringify({ k: "recovery", e: EMAIL, s: Date.now() - 120_000, n: "a".repeat(32), x: Date.now() - 120_000 + 15 * 60_000 })).toString("base64url")}.${"A".repeat(43)}`,
      flow("verify", EMAIL), // firmada de verdad, pero de otro flujo
    ];
    const old = flow("recovery", EMAIL, 16 * 60_000); // firmada de verdad pero caducada (15 min)
    for (const value of [...forged, old]) {
      mocks.values.set(RECOVERY_COOKIE_NAME, value);
      expect(await verifyRecoveryOtpAction({}, code())).toMatchObject({ success: false, error: expect.stringContaining("Sesión de recuperación") });
    }
    for (const value of [forged[0], forged[1], flow("recovery", EMAIL), flow("verify", EMAIL, 31 * 60_000)]) {
      mocks.values.set(VERIFY_COOKIE_NAME, value);
      expect(await verifyEmailAction({}, code())).toMatchObject({ success: false, error: expect.stringContaining("Sesión de verificación") });
      expect(await resendVerificationAction()).toMatchObject({ success: false, error: expect.stringContaining("No hay ninguna verificación") });
    }
    expect(mocks.exchange).not.toHaveBeenCalled();
    expect(mocks.verifyEmail).not.toHaveBeenCalled();
    expect(mocks.resend).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled(); // ni un solo cubo consumido
    expect(store.size).toBe(0);
  });

  it("DoS de códigos: ni 200 intentos con cookie forjada ni la cookie LEGÍTIMA del atacante (su propio nonce) bloquean el código correcto de la víctima", async () => {
    mocks.exchange.mockImplementation(async ({ code: sent }: { code: string }) => sent === "654321" ? { data: { token: "t" }, error: null } : { data: null, error: { statusCode: 400 } });
    for (let i = 0; i < 200; i++) { // forjada: rechazada sin consumir nada
      fromIp(`198.51.100.${(i % 250) + 1}`);
      mocks.values.set(RECOVERY_COOKIE_NAME, JSON.stringify({ email: EMAIL, sentAt: 0 }));
      await verifyRecoveryOtpAction({}, code());
    }
    expect(store.size).toBe(0);
    // El atacante pide un código para el correo de la víctima: su cookie es legítima, con SU nonce, y gasta solo ese nonce.
    fromIp("198.51.100.250");
    mocks.values.delete(RECOVERY_COOKIE_NAME);
    expect(await sendRecoveryOtpAction({}, form({ email: EMAIL }))).toMatchObject({ success: true });
    const attacker = mocks.values.get(RECOVERY_COOKIE_NAME)!;
    for (let i = 0; i < 5; i++) {
      fromIp(`198.51.101.${i + 1}`);
      mocks.values.set(RECOVERY_COOKIE_NAME, attacker);
      await verifyRecoveryOtpAction({}, code());
    }
    fromIp("198.51.101.99");
    mocks.values.set(RECOVERY_COOKIE_NAME, attacker);
    expect(await verifyRecoveryOtpAction({}, code())).toEqual({ success: false, error: THROTTLE_MESSAGE }); // su nonce, agotado
    // La víctima, con su propia solicitud (otro nonce) y desde su IP, entra con el código correcto.
    fromIp("203.0.113.7");
    const mine = flow("recovery", EMAIL);
    expect(nonceOf("recovery", mine)).not.toBe(nonceOf("recovery", attacker));
    mocks.values.set(RECOVERY_COOKIE_NAME, mine);
    expect(await verifyRecoveryOtpAction({}, form({ code: "654321" }))).toEqual({ success: true });
  });

  it("máximo de fuerza bruta contra un código: 6 envíos/h × 5 intentos por nonce = 30 intentos/h, aunque se usen cientos de IPs", async () => {
    mocks.exchange.mockResolvedValue({ data: null, error: { statusCode: 400 } });
    let accepted = 0;
    for (let n = 1; n <= 10; n++) {
      fromIp(`198.51.100.${n}`);
      mocks.values.delete(RECOVERY_COOKIE_NAME);
      const sent = await sendRecoveryOtpAction({}, form({ email: EMAIL }));
      if (!sent.success) continue; // sin envío no hay cookie nueva ni nonce nuevo
      accepted++;
      const cookie = mocks.values.get(RECOVERY_COOKIE_NAME)!;
      for (let i = 0; i < 12; i++) { // 12 IPs distintas intentando con el mismo nonce
        fromIp(`198.52.${n}.${i + 1}`);
        mocks.values.set(RECOVERY_COOKIE_NAME, cookie);
        await verifyRecoveryOtpAction({}, code());
      }
    }
    expect(accepted).toBe(6);
    expect(mocks.exchange).toHaveBeenCalledTimes(30);
  });

  it("el tope de correos por IP (6) frena cuentas distintas desde la misma IP", async () => {
    for (let i = 0; i < 6; i++) {
      mocks.values.delete(RECOVERY_COOKIE_NAME); // sin el enfriamiento de 60 s de la cookie
      expect(await sendRecoveryOtpAction({}, form({ email: `v${i}@example.com` }))).toMatchObject({ success: true });
    }
    mocks.values.delete(RECOVERY_COOKIE_NAME);
    expect(await sendRecoveryOtpAction({}, form({ email: "v7@example.com" }))).toEqual({ success: false, error: THROTTLE_MESSAGE });
    expect(mocks.sendReset).toHaveBeenCalledTimes(6);
  });

  it("anti-enumeración: el 429 de Supabase se responde igual que un éxito (recuperación y reenvío)", async () => {
    const ok = await sendRecoveryOtpAction({}, form({ email: EMAIL }));
    mocks.values.clear(); store.clear();
    mocks.sendReset.mockResolvedValue({ data: null, error: { statusCode: 429 } });
    const limited = await sendRecoveryOtpAction({}, form({ email: EMAIL }));
    expect(limited).toEqual(ok);
    expect(limited.success).toBe(true);

    mocks.values.set(VERIFY_COOKIE_NAME, flow("verify", EMAIL));
    mocks.resend.mockResolvedValue({ data: null, error: { statusCode: 429 } });
    expect(await resendVerificationAction()).toMatchObject({ success: true });
    mocks.resend.mockResolvedValue({ data: null, error: { statusCode: 503 } });
    expect(await resendVerificationAction()).toMatchObject({ success: false });
  });

  it("falla cerrado: sin almacén no se envía correo ni se verifica nada, con el error genérico de cada acción", async () => {
    mocks.rpc.mockRejectedValue(new Error("down"));
    mocks.values.set(RECOVERY_COOKIE_NAME, flow("recovery", EMAIL));
    mocks.values.set(VERIFY_COOKIE_NAME, flow("verify", EMAIL));
    setChallenge();
    const send = await sendRecoveryOtpAction({}, form({ email: EMAIL }));
    mocks.values.set(RECOVERY_COOKIE_NAME, flow("recovery", EMAIL));
    expect(send).toMatchObject({ success: false });
    expect(await verifyRecoveryOtpAction({}, code())).toMatchObject({ success: false });
    expect(await verifyEmailAction({}, code())).toMatchObject({ success: false });
    expect(await resendVerificationAction()).toMatchObject({ success: false });
    expect(await signUpAction({}, form({ email: EMAIL, password: "ClaveSegura2026!", confirmPassword: "ClaveSegura2026!" }))).toMatchObject({ success: false });
    expect(await verifyLoginOtpAction({}, code())).toHaveProperty("error");
    expect(await resendLoginOtpAction()).toHaveProperty("error");
    for (const fn of [mocks.sendReset, mocks.exchange, mocks.verifyEmail, mocks.resend, mocks.signUp, mocks.verifyOtp, mocks.sendOtp]) expect(fn).not.toHaveBeenCalled();
  });
});

describe("claves y alcance", () => {
  it("sin AUTH_SECURITY_ENABLED (demo) no se usa el almacén", async () => {
    vi.stubEnv("AUTH_SECURITY_ENABLED", "false");
    await gate("login_pw", EMAIL);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("las claves del almacén son HMAC: no contienen el correo ni la IP, y no cambian por mayúsculas o espacios", async () => {
    await gate("login_pw", EMAIL);
    const keys = [...store.keys()];
    expect(keys).toHaveLength(2); // IP y par: el login no tiene cubo de cuenta
    for (const key of keys) {
      expect(key).toMatch(/^(ip:pw|login_pw:pair):[a-f0-9]{64}$/);
      expect(key).not.toContain("usuario");
      expect(key).not.toContain("203.0.113");
    }
    store.clear();
    await gate("login_pw", `  ${EMAIL.toUpperCase()} `);
    expect([...store.keys()]).toEqual(keys);
  });

  it("falla cerrado sin AUTH_LOGIN_SECRET", async () => {
    vi.stubEnv("AUTH_LOGIN_SECRET", "");
    await expect(gate("login_pw", EMAIL)).rejects.toThrow();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("clientIp: IPv4 tal cual; IPv6 con cubo /48 y par /64; ilegible o ausente → null (sin cubo compartido)", () => {
    expect(clientIp("203.0.113.7")).toEqual({ net: "203.0.113.7", host: "203.0.113.7" });
    const a = clientIp("2001:db8:abcd:12::1");
    expect(a).toEqual({ net: "2001:0db8:abcd", host: "2001:0db8:abcd:0012" });
    expect(clientIp("2001:0DB8:ABCD:0012:ffff:ffff:ffff:ffff")).toEqual(a);
    expect(clientIp("2001:db8:abcd:99::1")).toEqual({ net: a!.net, host: "2001:0db8:abcd:0099" }); // rotar /64 no cambia el cubo de IP
    expect(clientIp("2001:db8:abce:12::1")!.net).not.toBe(a!.net);
    expect(clientIp("::1")).toEqual({ net: "0000:0000:0000", host: "0000:0000:0000:0000" });
    for (const bad of [null, "", "no-es-ip", "1::2::3", "1:2:3", "::ffff:1.2.3.4", "g::1", "1.2.3"]) expect(clientIp(bad)).toBeNull();
  });

  it("rotar /64 dentro de un /48 no evade el tope por IP", async () => {
    mocks.password.mockResolvedValue(wrong);
    for (let i = 1; i <= 20; i++) {
      fromIp(`2001:db8:abcd:${i}::1`);
      await loginAction({}, loginForm(`u${i}@example.com`));
    }
    fromIp("2001:db8:abcd:99::1");
    expect(await loginAction({}, loginForm("otro@example.com"))).toEqual({ error: THROTTLE_MESSAGE });
    fromIp("2001:db8:abce:1::1"); // otro /48
    expect((await loginAction({}, loginForm("otro@example.com"))).error).toContain("Credenciales");
  });

  it("sin cf-connecting-ip no hay cubo de IP ni de par: el login no cuenta nada (nunca bloquea a todos) y los envíos solo por cuenta", async () => {
    mocks.headers = {};
    mocks.password.mockResolvedValue(wrong);
    for (let i = 0; i < 30; i++) await loginAction({}, loginForm("atacante@example.com"));
    expect(mocks.password).toHaveBeenCalledTimes(30);
    expect(store.size).toBe(0);
    for (let i = 0; i < 3; i++) { mocks.values.delete(RECOVERY_COOKIE_NAME); await sendRecoveryOtpAction({}, form({ email: "atacante@example.com" })); }
    expect([...store.keys()].every((key) => key.startsWith("mail_recovery:acct:"))).toBe(true);
    mocks.values.delete(RECOVERY_COOKIE_NAME);
    expect((await sendRecoveryOtpAction({}, form({ email: "otra-persona@example.com" }))).success).toBe(true); // otra cuenta, no bloqueada
  });

  it("aviso único en producción cuando AUTH_SECURITY_ENABLED no es «true» (y nada en demo ni con el límite activo)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const load = async () => { vi.resetModules(); return (await import("@/lib/auth-throttle")).gate; };
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_SECURITY_ENABLED", "false");
    const first = await load();
    await first("login_pw", EMAIL); await first("login_pw", EMAIL);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("DESACTIVADO");
    expect(mocks.rpc).not.toHaveBeenCalled();
    vi.stubEnv("NEXT_PUBLIC_APP_MODE", "demo");
    await (await load())("login_pw", EMAIL);
    expect(warn).toHaveBeenCalledTimes(1);
    vi.stubEnv("NEXT_PUBLIC_APP_MODE", "real");
    vi.stubEnv("AUTH_SECURITY_ENABLED", "true");
    await (await load())("login_pw", EMAIL);
    expect(warn).toHaveBeenCalledTimes(1);
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("AUTH_SECURITY_ENABLED", "false");
    await (await load())("login_pw", EMAIL);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
