import { AUTH_COOKIE_NAMES, AUTH_COOKIE_OPTIONS } from "./auth-config";

export const REFRESH_COOKIE_SECONDS = 30 * 24 * 3600;
export type SessionTokens = { accessToken: string; refreshToken: string };
type CookieJar = {
  set: (name: string, value: string, options?: Record<string, unknown>) => unknown;
  delete: (name: string) => unknown;
  get?: (name: string) => { value: string } | undefined;
};

/** Caducidad (exp) de un JWT sin verificar la firma: solo sirve para decidir cuándo refrescar; la validez la comprueba Auth. */
export function jwtExpiry(token: string): Date | undefined {
  try {
    const exp = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")).exp;
    return typeof exp === "number" ? new Date(exp * 1000) : undefined;
  } catch {
    return undefined;
  }
}

export function setAuthCookies(jar: CookieJar, tokens: SessionTokens) {
  jar.set(AUTH_COOKIE_NAMES.accessToken, tokens.accessToken, { ...AUTH_COOKIE_OPTIONS.accessToken, expires: jwtExpiry(tokens.accessToken) });
  jar.set(AUTH_COOKIE_NAMES.refreshToken, tokens.refreshToken, { ...AUTH_COOKIE_OPTIONS.refreshToken, maxAge: REFRESH_COOKIE_SECONDS });
}

export function clearAuthCookies(jar: CookieJar) {
  jar.delete(AUTH_COOKIE_NAMES.accessToken);
  jar.delete(AUTH_COOKIE_NAMES.refreshToken);
}
