import { AUTH_COOKIE_NAMES } from "./auth-config";
import { createSupabase } from "./supabase";
import { clearAuthCookies, jwtExpiry, setAuthCookies } from "./session-cookies";

type Jar = Parameters<typeof setAuthCookies>[0];
type RequestJar = {
  get: (name: string) => { value: string } | undefined;
  set: (name: string, value: string) => unknown;
  delete: (name: string) => unknown;
};

/**
 * Proxy: devuelve el access token vigente, refrescándolo con la cookie de refresco si caduca en `leewaySeconds`.
 * Solo un refresco rechazado borra las cookies; un fallo de red, 429 o 5xx lanza y las conserva. Escribe en la petición (la ve el resto del pipeline) y en la respuesta (el navegador).
 */
export async function updateSession(requestCookies: RequestJar, responseCookies: Jar, leewaySeconds = 60): Promise<string | null> {
  const access = requestCookies.get(AUTH_COOKIE_NAMES.accessToken)?.value;
  const expiry = access ? jwtExpiry(access) : undefined;
  if (access && expiry && expiry.getTime() - Date.now() > leewaySeconds * 1000) return access;
  const refresh = requestCookies.get(AUTH_COOKIE_NAMES.refreshToken)?.value;
  const clear = () => { clearAuthCookies(requestCookies); clearAuthCookies(responseCookies); };
  if (!refresh) {
    if (access) clear();
    return null;
  }
  const { data, error } = await createSupabase().auth.refreshSession({ refresh_token: refresh });
  if (error && (!error.status || error.status === 429 || error.status >= 500)) {
    if (access && expiry && expiry.getTime() > Date.now()) return access; // aún sirve: se reintenta en la próxima petición
    throw error;
  }
  if (error || !data.session) {
    clear();
    return null;
  }
  const tokens = { accessToken: data.session.access_token, refreshToken: data.session.refresh_token };
  requestCookies.set(AUTH_COOKIE_NAMES.accessToken, tokens.accessToken);
  requestCookies.set(AUTH_COOKIE_NAMES.refreshToken, tokens.refreshToken);
  setAuthCookies(responseCookies, tokens);
  return tokens.accessToken;
}
