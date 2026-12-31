import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";

/**
 * Estado firmado de los flujos de recuperación y de verificación de registro (antes JSON sin firma). Una cookie forjada con el
 * correo de otra persona se rechaza sin tocar ningún contador de esa cuenta. Misma clave que el reto de login (AUTH_LOGIN_SECRET),
 * con separación de dominio, caducidad y un nonce aleatorio por solicitud: los intentos de código se cuentan por cuenta+nonce, así
 * que quien pidió un código para el correo de otro gasta SU nonce y no el de la víctima.
 */
export type FlowKind = "recovery" | "verify";
export const FLOW_SECONDS: Record<FlowKind, number> = { recovery: 15 * 60, verify: 30 * 60 };

const schema = z.object({
  k: z.enum(["recovery", "verify"]),
  e: z.string().min(3).max(320),
  s: z.number().int(),
  n: z.string().regex(/^[a-f0-9]{32}$/),
  x: z.number().int(),
});
export type FlowState = { email: string; sentAt: number; nonce: string };

function signature(payload: string) {
  const secret = process.env.AUTH_LOGIN_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_LOGIN_SECRET is not configured");
  return createHmac("sha256", secret).update(`kosmos-flow-state\0${payload}`).digest();
}

/** Lanza si falta el secreto: firmar ANTES de enviar el correo para fallar cerrado sin haberlo enviado. */
export function signFlowState(kind: FlowKind, email: string, sentAt = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ k: kind, e: email, s: sentAt, n: randomBytes(16).toString("hex"), x: sentAt + FLOW_SECONDS[kind] * 1000 })).toString("base64url");
  return `${payload}.${signature(payload).toString("base64url")}`;
}

/** null si falta, está mal formada, no es de este flujo, la firma no coincide o caducó. */
export function readFlowState(kind: FlowKind, value?: string): FlowState | null {
  if (!value || value.length > 2048) return null;
  try {
    const parts = value.split(".");
    if (parts.length !== 2) return null;
    const expected = signature(parts[0]);
    const actual = Buffer.from(parts[1], "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const parsed = schema.safeParse(JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")));
    if (!parsed.success || parsed.data.k !== kind) return null;
    const now = Date.now();
    const { e, s, n, x } = parsed.data;
    if (s > now || x <= now || x > s + FLOW_SECONDS[kind] * 1000) return null;
    return { email: e, sentAt: s, nonce: n };
  } catch {
    return null;
  }
}
