import "server-only";
import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { isDemoDeployment } from "@/lib/auth-config";
import { authGateRpc, securityEnabled } from "@/lib/security-store";

/** Un único mensaje para cualquier bloqueo: no dice cuánto falta ni cuál límite saltó, y es igual exista o no la cuenta. */
export const THROTTLE_MESSAGE = "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.";

export class ThrottleBlocked extends Error {}

type Limit = { max: number; windowS: number; blockS: number; capS: number };
// PRIORIDAD: que un atacante no pueda bloquear a una víctima. Un cubo que bloquea a la víctima SIN depender de su IP es un DoS
// barato (basta una botnet), así que el login con contraseña NO tiene cubo por cuenta: solo par correo+IP e IP. Los códigos se
// cuentan por cuenta+nonce de una cookie firmada (el nonce lo tiene quien pidió ESE código, no el atacante) y los envíos por cuenta.
const attempts = (max: number, windowS: number): Limit => ({ max, windowS, blockS: 900, capS: 3600 }); // 15 → 60 min (par e IP)
const flat = (max: number, windowS: number): Limit => ({ max, windowS, blockS: 900, capS: 900 }); // 15 min fijo
// Correos: la cuota de Resend/Supabase es compartida. Por cuenta 6/h y 1 h como máximo (se puede RETRASAR la recuperación de una
// víctima hasta 1 h, nunca su login; los códigos ya enviados siguen válidos); por IP 6/h y 1 → 2 h.
const mailAccount: Limit = { max: 6, windowS: 3600, blockS: 3600, capS: 3600 };
const mailIp: Limit = { max: 6, windowS: 3600, blockS: 3600, capS: 7200 };
// 5 intentos por código (nonce) y el bloqueo dura más que la vida de la cookie (15/30 min): como mucho 5 intentos por código y
// solicitud, y bloquear un nonce solo afecta a quien lo tiene.
const perCode: Limit = { max: 5, windowS: 3600, blockS: 3600, capS: 3600 };
const ipPw: [string, Limit] = ["pw", attempts(20, 900)];
const ipOtp: [string, Limit] = ["otp", attempts(20, 900)]; // compartido por los tres flujos de código
const ipMail: [string, Limit] = ["mail", mailIp]; // compartido por todos los envíos
// Contraseña: par 5/15 min (15→60) e IP 20/15 min. Sin cubo de cuenta, quien rota IPs prueba ~336 contraseñas/h por cuenta (medido
// por QA); es aceptable porque la contraseña no es el único factor: tras acertarla sigue el código de 6 dígitos del correo (reto firmado,
// cubo por cuenta 5/15 min en `otp_login`: solo existe con la contraseña correcta) y, si está activo, el MFA. Un cubo por cuenta daría
// a cualquiera con ~21 IPs un bloqueo permanente del login de otra persona.
const password = { ip: ipPw, pair: attempts(5, 900) };
// Códigos de 6 dígitos (1e6). Cada solicitud de código (limitada a 6/h por cuenta en mail_*) da un nonce con 5 intentos, de modo que
// el máximo contra un código es 6·5 = 30 intentos/h → 3e-5 por hora; sostenido un mes (720 h, con ≥ 6 correos/h a la víctima) ≈ 2 %,
// y tras acertar el código de recuperación aún falta el OTP de acceso para entrar. Caducidad real del código de Supabase: no verificada.
const codes = { ip: ipOtp, nonce: perCode, pair: attempts(5, 900) };
const sends = { ip: ipMail, acct: mailAccount };
// Los límites viven aquí (no en SQL): ajustarlos no exige migración. `pair` = correo + IP.
const RULES = {
  login_pw: password,
  pw_confirm: password, // confirmación de contraseña de Ajustes (exige sesión)
  otp_login: { ip: ipOtp, acct: flat(5, 900) }, // el correo viene de un reto firmado (exige la contraseña): no hace falta par
  otp_recovery: codes,
  otp_verify: codes,
  mail_login: { ip: ipMail, acct: mailAccount },
  mail_recovery: sends,
  mail_signup: sends,
} satisfies Record<string, { ip: [string, Limit]; acct?: Limit; nonce?: Limit; pair?: Limit }>;
export type ThrottleScope = keyof typeof RULES;

function mac(kind: string, value: string) {
  const secret = process.env.AUTH_LOGIN_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_LOGIN_SECRET is not configured");
  // HMAC con clave y separación de dominio: un correo o una IP no se pueden adivinar a partir de la tabla.
  return createHmac("sha256", secret).update(`kosmos-auth-throttle\0${kind}\0${value}`).digest("hex");
}

/** Cuenta: sin espacios, NFKC y minúsculas. Los alias «+tag» no se normalizan (los acota el tope por IP). */
const accountId = (email: string) => email.trim().normalize("NFKC").toLowerCase().slice(0, 320);

/**
 * IPv4 tal cual. IPv6: `net` = /48 (cubo de IP: rotar /64 dentro de un /48 no evade el límite) y `host` = /64 (par: no hace pagar
 * a otros usuarios del mismo /48). Sin cabecera o ilegible → null: NO hay cubo compartido «unknown» (bloquearía a todos); se omiten
 * el cubo de IP y el de par y solo queda el de cuenta. Detrás de Cloudflare cf-connecting-ip siempre existe.
 */
export function clientIp(raw: string | null): { net: string; host: string } | null {
  const ip = raw?.trim().toLowerCase() ?? "";
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return { net: ip, host: ip };
  if (!/^[0-9a-f:]+$/.test(ip) || (ip.match(/::/g) ?? []).length > 1) return null;
  const [head, tail] = ip.split("::");
  const front = head ? head.split(":") : [];
  const back = tail ? tail.split(":") : [];
  const groups = tail === undefined ? front : [...front, ...Array(Math.max(0, 8 - front.length - back.length)).fill("0"), ...back];
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return null;
  const padded = groups.map((group) => group.padStart(4, "0"));
  return { net: padded.slice(0, 3).join(":"), host: padded.slice(0, 4).join(":") };
}

async function buckets(scope: ThrottleScope, email: string, nonce?: string) {
  const rule: { ip: [string, Limit]; acct?: Limit; nonce?: Limit; pair?: Limit } = RULES[scope];
  if (rule.nonce && !nonce) throw new Error("Missing nonce"); // los códigos solo se cuentan con el estado firmado
  // Solo cf-connecting-ip: x-forwarded-for lo controla el cliente. Con workers_dev y previews apagados todo pasa por Cloudflare.
  const ip = clientIp((await headers()).get("cf-connecting-ip"));
  const account = accountId(email);
  const out = (key: string, limit: Limit) => ({ key, max: limit.max, window_s: limit.windowS, block_s: limit.blockS, cap_s: limit.capS });
  return [
    ...(ip ? [out(`ip:${rule.ip[0]}:${mac("ip", ip.net)}`, rule.ip[1])] : []),
    ...(rule.acct ? [out(`${scope}:acct:${mac("acct", account)}`, rule.acct)] : []),
    ...(rule.nonce ? [out(`${scope}:nonce:${mac("nonce", `${account}\0${nonce}`)}`, rule.nonce)] : []),
    ...(ip && rule.pair ? [out(`${scope}:pair:${mac("pair", `${account}\0${ip.host}`)}`, rule.pair)] : []),
  ];
}

let warned = false;
/** En producción (no demo) un AUTH_SECURITY_ENABLED distinto de «true» apaga el límite en silencio: se avisa una vez por isolate. */
function limitDisabled() {
  if (securityEnabled()) return false;
  if (!warned && process.env.NODE_ENV === "production" && !isDemoDeployment()) {
    warned = true;
    console.warn("[throttle] AUTH_SECURITY_ENABLED no es «true»: el límite de intentos del acceso está DESACTIVADO");
  }
  return true;
}

/** Cuenta el intento ANTES de hacer nada con él. Lanza ThrottleBlocked si está bloqueado y cualquier otro Error si el almacén falla (falla cerrado). */
export async function gate(scope: ThrottleScope, email: string, nonce?: string): Promise<void> {
  if (limitDisabled()) return; // modo demo / sin almacén de seguridad, igual que MFA
  const list = await buckets(scope, email, nonce);
  // Sin cf-connecting-ip no hay cubo de IP ni de par; si tampoco hay de cuenta (login) no hay nada que contar. Detrás de Cloudflare no ocurre.
  if (list.length === 0) return;
  const result = await authGateRpc<{ blocked?: boolean }>("hit", { buckets: list });
  if (result?.blocked === true) throw new ThrottleBlocked();
  if (result?.blocked !== false) throw new Error("Invalid throttle response");
}

/**
 * Atajo para las acciones: devuelve el error a mostrar o null si puede seguir. Un bloqueo da THROTTLE_MESSAGE;
 * una caída del almacén da `failure` (el error genérico de la acción). Ambos son iguales para cualquier correo.
 */
export async function throttleError(scope: ThrottleScope, email: string, failure: string, nonce?: string): Promise<string | null> {
  try {
    await gate(scope, email, nonce);
    return null;
  } catch (error) {
    if (error instanceof ThrottleBlocked) return THROTTLE_MESSAGE;
    console.error("[throttle] No se pudo comprobar el límite de intentos; se rechaza la acción");
    return failure;
  }
}

/**
 * Tras un acierto: reinicia solo la cuenta y el par de ESTE scope, nunca la IP (con una cuenta propia no se limpiaría). Un bloqueo
 * vigente se respeta, salvo con `force`: solo para cuando el dueño acaba de demostrar que controla el correo (código de
 * recuperación o de acceso verificado), porque un bloqueo no puede sobrevivir a eso. Si falla, los contadores quedan como están.
 */
export async function resetThrottle(scope: ThrottleScope, email: string, force = false, nonce?: string): Promise<void> {
  if (!securityEnabled()) return;
  try {
    const keys = (await buckets(scope, email, nonce)).map((bucket) => bucket.key).filter((key) => !key.startsWith("ip:"));
    if (keys.length) await authGateRpc("reset", { keys, force });
  } catch { /* best-effort */ }
}
