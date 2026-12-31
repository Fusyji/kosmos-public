import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const LOGIN_CHALLENGE_SECONDS = 5 * 60;

const challengeSchema = z.object({
  email: z.string().email(),
  userId: z.string().uuid(),
  redirectTo: z.string(),
  /** El usuario marcó «Confiar en este dispositivo»: se registra al verificar el código. */
  trust: z.boolean().optional(),
  sentAt: z.number().int(),
  expiresAt: z.number().int(),
});

export type LoginChallenge = z.infer<typeof challengeSchema>;

function signature(payload: string) {
  const secret = process.env.AUTH_LOGIN_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_LOGIN_SECRET is not configured");
  return createHmac("sha256", secret).update(payload).digest();
}

export function signLoginChallenge(challenge: LoginChallenge): string {
  const payload = Buffer.from(JSON.stringify(challengeSchema.parse(challenge))).toString("base64url");
  return `${payload}.${signature(payload).toString("base64url")}`;
}

export function readLoginChallenge(value?: string): LoginChallenge | null {
  if (!value || value.length > 4096) return null;
  try {
    const parts = value.split(".");
    if (parts.length !== 2) return null;
    const [payload, mac] = parts;
    const expected = signature(payload);
    const actual = Buffer.from(mac, "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const parsed = challengeSchema.safeParse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
    if (!parsed.success) return null;
    const now = Date.now();
    const challenge = parsed.data;
    if (challenge.sentAt > now || challenge.expiresAt <= now ||
      challenge.expiresAt > challenge.sentAt + LOGIN_CHALLENGE_SECONDS * 1000) return null;
    return challenge;
  } catch {
    return null;
  }
}
