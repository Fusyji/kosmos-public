import "server-only";
import { getSupabaseUrl } from "@/lib/auth-config";
import { securityHash } from "@/lib/security-crypto";

export const APP_SESSION_COOKIE = "kosmos_session";
export const MFA_PENDING_COOKIE = "kosmos_mfa_pending";
export const TRUSTED_DEVICE_COOKIE = "kosmos_trusted_device";
/** «Confiar en este dispositivo»: omite el código de correo (no la contraseña ni el TOTP). */
export const LOGIN_DEVICE_COOKIE = "kosmos_login_device";
export const LOGIN_DEVICE_SECONDS = 30 * 24 * 60 * 60;
export const APP_SESSION_SECONDS = 30 * 24 * 60 * 60;
export const SECURITY_COOKIE_OPTIONS = {
  httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/",
};

export function securityEnabled() {
  return process.env.AUTH_SECURITY_ENABLED === "true";
}

export type SecurityProfile = {
  secret: string | null;
  pin_hash?: string | null;
  pending_secret: string | null;
  pending_expires_at: string | null;
  locked_until: string | null;
};

export type SecuritySession = {
  id: string; user_agent: string; created_at: string; last_seen_at: string; expires_at: string;
};
export type TrustedDevice = {
  id: string; user_agent: string; last_ip: string | null; created_at: string; last_seen_at: string; expires_at: string; current: boolean;
};

// La RPC y sus tablas solo aceptan service_role (clave secreta del servidor); nunca tokens de usuario.
export async function securityRpc<T>(operation: string, userId: string | null, payload: Record<string, unknown> = {}): Promise<T> {
  return callSecurityRpc<T>("kosmos_security", operation, userId, payload);
}

export async function deviceRpc<T>(operation: string, userId: string, payload: Record<string, unknown> = {}): Promise<T> {
  return callSecurityRpc<T>("kosmos_device", operation, userId, payload);
}

export async function pinRpc<T>(operation: string, userId: string | null, payload: Record<string, unknown> = {}): Promise<T> {
  return callSecurityRpc<T>("kosmos_pin", operation, userId, payload);
}

export async function loginDeviceRpc<T>(operation: string, userId: string, payload: Record<string, unknown> = {}): Promise<T> {
  return callSecurityRpc<T>("kosmos_login_device", operation, userId, payload);
}

/** Límite de intentos del acceso y la recuperación (kosmos_auth_gate). Sin usuario: se identifica por claves HMAC. */
export async function authGateRpc<T>(operation: string, payload: Record<string, unknown>): Promise<T> {
  return callSecurityRpc<T>("kosmos_auth_gate", operation, null, payload);
}

async function callSecurityRpc<T>(name: "kosmos_security" | "kosmos_device" | "kosmos_pin" | "kosmos_login_device" | "kosmos_auth_gate", operation: string, userId: string | null, payload: Record<string, unknown>): Promise<T> {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error("Security backend is not configured");
  const response = await fetch(`${getSupabaseUrl()}/rest/v1/rpc/${name}`, {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(10_000),
    // Las claves sb_secret_… no son JWT: van solo en `apikey` y el gateway pone el rol service_role.
    headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ operation, subject: userId, payload }),
  });
  if (!response.ok) throw new Error("Security backend unavailable");
  return response.json() as Promise<T>;
}

export type AppSessionStatus = { valid: boolean; user_id?: string; enabled?: boolean; locked?: boolean; remaining_ms?: number };
export async function appSessionStatus(token?: string): Promise<AppSessionStatus> {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return { valid: false };
  return pinRpc<AppSessionStatus>("status", null, { token_hash: securityHash(token) });
}
export async function appSessionUser(token?: string): Promise<string | null> {
  const status = await appSessionStatus(token);
  return status.valid && !status.locked ? status.user_id ?? null : null;
}
