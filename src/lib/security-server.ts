import "server-only";
import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { AUTH_COOKIE_NAMES } from "@/lib/auth-config";
import { matchTotp, openSecurityValue, recoveryHash, sealSecurityValue, securityHash } from "@/lib/security-crypto";
import {
  APP_SESSION_COOKIE, APP_SESSION_SECONDS, MFA_PENDING_COOKIE, TRUSTED_DEVICE_COOKIE, LOGIN_DEVICE_COOKIE, LOGIN_DEVICE_SECONDS,
  SECURITY_COOKIE_OPTIONS, securityEnabled, securityRpc, deviceRpc, loginDeviceRpc, type SecurityProfile,
} from "@/lib/security-store";

export async function createAppSession(userId: string, factorSecret: string | null) {
  const token = randomBytes(32).toString("hex");
  const created = await securityRpc<boolean>("create_session", userId, {
    token_hash: securityHash(token), factor_secret: factorSecret,
    user_agent: (await headers()).get("user-agent")?.slice(0, 512) || "Navegador desconocido",
  });
  if (!created) throw new Error("Security settings changed; sign in again");
  (await cookies()).set(APP_SESSION_COOKIE, token, { ...SECURITY_COOKIE_OPTIONS, maxAge: APP_SESSION_SECONDS });
}

async function deviceDetails() {
  const h = await headers();
  return { user_agent: h.get("user-agent")?.slice(0, 512) || "Navegador desconocido", ip: h.get("cf-connecting-ip")?.slice(0, 64) ?? null };
}

export async function rememberDevice(userId: string, factorSecret: string) {
  const token = randomBytes(32).toString("hex");
  const saved = await deviceRpc<boolean>("enroll", userId, { ...await deviceDetails(), token_hash: securityHash(token), factor_secret: factorSecret });
  if (saved) (await cookies()).set(TRUSTED_DEVICE_COOKIE, token, { ...SECURITY_COOKIE_OPTIONS, maxAge: 90 * 24 * 60 * 60 });
}

async function trustedDeviceSession(userId: string, factorSecret: string) {
  const store = await cookies();
  const device = store.get(TRUSTED_DEVICE_COOKIE)?.value;
  if (!device || !/^[a-f0-9]{64}$/.test(device)) return false;
  const token = randomBytes(32).toString("hex");
  const ok = await deviceRpc<boolean>("login", userId, { ...await deviceDetails(), token_hash: securityHash(device), session_hash: securityHash(token), factor_secret: factorSecret });
  if (ok) store.set(APP_SESSION_COOKIE, token, { ...SECURITY_COOKIE_OPTIONS, maxAge: APP_SESSION_SECONDS });
  return ok;
}

/** ¿Este navegador está registrado como de confianza (30 días) para omitir el código de correo? */
export async function loginDeviceTrusted(userId: string) {
  if (!securityEnabled()) return false;
  const device = (await cookies()).get(LOGIN_DEVICE_COOKIE)?.value;
  if (!device || !/^[a-f0-9]{64}$/.test(device)) return false;
  // La IP solo se registra: las IP móviles cambian y exigirla pediría el código a cada rato.
  const { ip } = await deviceDetails();
  return (await loginDeviceRpc<boolean>("verify", userId, { token_hash: securityHash(device), ip })) === true;
}

/** Registra este navegador tras verificar el código de correo. Sustituye su registro anterior si lo había. */
export async function rememberLoginDevice(userId: string) {
  if (!securityEnabled()) return;
  const store = await cookies();
  const previous = store.get(LOGIN_DEVICE_COOKIE)?.value;
  const token = randomBytes(32).toString("hex");
  const saved = await loginDeviceRpc<boolean>("enroll", userId, {
    ...await deviceDetails(), token_hash: securityHash(token),
    replace_hash: previous && /^[a-f0-9]{64}$/.test(previous) ? securityHash(previous) : null,
  });
  if (saved) store.set(LOGIN_DEVICE_COOKIE, token, { ...SECURITY_COOKIE_OPTIONS, maxAge: LOGIN_DEVICE_SECONDS });
}

const pendingSchema = z.object({
  userId: z.string().uuid(), email: z.string().email(), redirectTo: z.string(),
  accessToken: z.string().min(1), refreshToken: z.string().min(1), expiresAt: z.number().int(),
});

export async function readPendingMfa() {
  try {
    const value = (await cookies()).get(MFA_PENDING_COOKIE)?.value;
    if (!value || value.length > 4096) return null;
    const pending = pendingSchema.parse(JSON.parse(openSecurityValue(value, "pending-login")));
    if (pending.expiresAt <= Date.now() || pending.expiresAt > Date.now() + 300_000) return null;
    return pending;
  } catch { return null; }
}

/** Aparta las credenciales del SDK hasta terminar MFA; nunca las devuelve al navegador como datos. */
export async function finishPasswordAndEmailLogin(userId: string, email: string, redirectTo: string) {
  if (!securityEnabled()) return false;
  const store = await cookies();
  const profile = await securityRpc<SecurityProfile>("profile", userId);
  if (!profile.secret) {
    await createAppSession(userId, null);
    return false;
  }
  try { if (await trustedDeviceSession(userId, profile.secret)) return false; } catch { /* Ante un fallo se exige MFA. */ }
  const pending = pendingSchema.parse({
    userId, email, redirectTo, expiresAt: Date.now() + 300_000,
    accessToken: store.get(AUTH_COOKIE_NAMES.accessToken)?.value,
    refreshToken: store.get(AUTH_COOKIE_NAMES.refreshToken)?.value,
  });
  store.set(MFA_PENDING_COOKIE, sealSecurityValue(JSON.stringify(pending), "pending-login"), {
    ...SECURITY_COOKIE_OPTIONS, maxAge: 300,
  });
  store.delete(AUTH_COOKIE_NAMES.accessToken);
  store.delete(AUTH_COOKIE_NAMES.refreshToken);
  store.delete(APP_SESSION_COOKIE);
  return true;
}

/** Error con texto apto para mostrar al usuario (el resto se reporta como genérico). */
export class MfaUserError extends Error {}

export async function consumeSecondFactor(userId: string, code: string): Promise<string | null> {
  const profile = await securityRpc<SecurityProfile & { blocked: boolean }>("attempt", userId);
  if (profile.blocked) throw new MfaUserError("Demasiados intentos. Espera 15 minutos antes de volver a intentarlo.");
  if (!profile.secret) return null;
  // Si la clave de cifrado cambió (p. ej. al migrar de hosting) el TOTP sellado ya no se abre,
  // pero los códigos de recuperación se guardan como hash y siguen siendo válidos.
  let totpSecret: string | null = null;
  try { totpSecret = openSecurityValue(profile.secret, `totp:${userId}`); } catch { /* ilegible */ }
  if (!totpSecret && !code.includes("-")) {
    throw new MfaUserError("Este servidor no puede leer tu app autenticadora. Usa un código de recuperación.");
  }
  const step = totpSecret ? matchTotp(totpSecret, code) : null;
  const consumed = await securityRpc<boolean>("consume", userId, {
    secret: profile.secret,
    ...(step === null ? { recovery_hash: recoveryHash(code) } : { step }),
  });
  return consumed ? profile.secret : null;
}
