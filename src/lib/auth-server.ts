import "server-only";
import { cookies } from "next/headers";
import type { Session, User } from "@supabase/supabase-js";
import { APP_SESSION_COOKIE, appSessionUser, securityEnabled } from "./security-store";
import { AUTH_COOKIE_NAMES } from "./auth-config";
import { authFail, createSupabase, toAuthUser, type AuthResult, type AuthUser } from "./supabase";
import { clearAuthCookies, setAuthCookies } from "./session-cookies";

type Credentials = { email: string; password: string };
type SessionData = { user: AuthUser; accessToken: string; refreshToken: string };

function sessionData(session: Session | null, user: User | null): SessionData | null {
  return session && user ? { user: toAuthUser(user), accessToken: session.access_token, refreshToken: session.refresh_token } : null;
}

/**
 * Acciones de autenticación que, al crear sesión, la guardan en las cookies HttpOnly de la app.
 * Devuelven { data, error: { statusCode } } para que las acciones de servidor mapeen el mensaje.
 */
export async function getServerAuthActions() {
  const store = await cookies();
  const supabase = createSupabase();
  const keep = (result: AuthResult<SessionData>) => {
    if (result.data) setAuthCookies(store, result.data);
    return result;
  };
  return {
    async signInWithPassword({ email, password }: Credentials): Promise<AuthResult<SessionData>> {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      return error ? authFail(error) : keep({ data: sessionData(data.session, data.user), error: null });
    },
    /** Con «confirmar correo» activo Supabase no devuelve sesión: solo el usuario sin verificar. */
    async signUp({ email, password }: Credentials): Promise<AuthResult<{ user: AuthUser | null }>> {
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) return authFail(error);
      // Supabase no avisa de correos ya registrados: devuelve un usuario «ofuscado» sin identidades.
      if (data.user && data.user.identities?.length === 0) return { data: null, error: { statusCode: 409, message: "already registered" } };
      return { data: { user: data.user ? toAuthUser(data.user) : null }, error: null };
    },
    /** Código de verificación de correo del registro. */
    async verifyEmail({ email, otp }: { email: string; otp: string }): Promise<AuthResult<SessionData>> {
      const { data, error } = await supabase.auth.verifyOtp({ email, token: otp, type: "email" });
      return error ? authFail(error) : keep({ data: sessionData(data.session, data.user), error: null });
    },
    /** Código de acceso enviado por correo (segundo paso del login). */
    async verifyOtp({ email, otp }: { email: string; otp: string }): Promise<AuthResult<SessionData>> {
      const { data, error } = await supabase.auth.verifyOtp({ email, token: otp, type: "email" });
      return error ? authFail(error) : keep({ data: sessionData(data.session, data.user), error: null });
    },
    /** Cierra SOLO esta sesión (scope local): «global» expulsaría también al usuario de sus otros dispositivos. */
    async signOut() {
      const access = store.get(AUTH_COOKIE_NAMES.accessToken)?.value;
      const refresh = store.get(AUTH_COOKIE_NAMES.refreshToken)?.value;
      clearAuthCookies(store);
      if (!access || !refresh) return;
      // supabase-js solo revoca una sesión que tenga cargada: se carga la de las cookies y se cierra en local.
      const client = createSupabase();
      const loaded = await client.auth.setSession({ access_token: access, refresh_token: refresh });
      if (!loaded.error) await client.auth.signOut({ scope: "local" });
    },
  };
}

/** Cliente sin cookies: valida credenciales en memoria o envía correos; nunca deja sesión en el navegador. */
export function getPublicAuth() {
  const supabase = createSupabase();
  return {
    async signInWithPassword({ email, password }: Credentials): Promise<AuthResult<{ user: AuthUser }>> {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error || !data.user) return authFail(error ?? { message: "sin usuario" });
      // La sesión de comprobación se descarta: solo se quería saber si la contraseña es correcta.
      await supabase.auth.signOut({ scope: "local" }).catch(() => {});
      return { data: { user: toAuthUser(data.user) }, error: null };
    },
    async signInWithOtp({ email }: { email: string }): Promise<AuthResult<null>> {
      const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
      return error ? authFail(error) : { data: null, error: null };
    },
    async sendResetPasswordEmail({ email }: { email: string }): Promise<AuthResult<null>> {
      const { error } = await supabase.auth.resetPasswordForEmail(email);
      return error ? authFail(error) : { data: null, error: null };
    },
    /** Canjea el código de recuperación por una sesión efímera: se devuelve como «token» opaco para la cookie de restablecimiento. */
    async exchangeResetPasswordToken({ email, code }: { email: string; code: string }): Promise<AuthResult<{ token: string }>> {
      const { data, error } = await supabase.auth.verifyOtp({ email, token: code, type: "recovery" });
      if (error || !data.session) return authFail(error ?? { message: "sin sesión" });
      return { data: { token: JSON.stringify({ a: data.session.access_token, r: data.session.refresh_token }) }, error: null };
    },
    async resetPassword({ newPassword, token }: { newPassword: string; token: string }): Promise<AuthResult<null>> {
      let tokens: { a?: unknown; r?: unknown };
      try { tokens = JSON.parse(token); } catch { return { data: null, error: { statusCode: 400, message: "token" } }; }
      if (typeof tokens.a !== "string" || typeof tokens.r !== "string") return { data: null, error: { statusCode: 400, message: "token" } };
      const set = await supabase.auth.setSession({ access_token: tokens.a, refresh_token: tokens.r });
      if (set.error) return authFail(set.error);
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) return authFail(error);
      // Cambiar la contraseña cierra TODAS las sesiones (también la efímera de recuperación).
      await supabase.auth.signOut({ scope: "global" }).catch(() => {});
      return { data: null, error: null };
    },
    async resendVerificationEmail({ email }: { email: string }): Promise<AuthResult<null>> {
      const { error } = await supabase.auth.resend({ type: "signup", email });
      return error ? authFail(error) : { data: null, error: null };
    },
  };
}

/** Usuario dueño de un access token, validado por Auth (no solo decodificado). */
export async function getUserByToken(accessToken: string, strict = false): Promise<AuthUser | null> {
  try {
    const { data, error } = await createSupabase().auth.getUser(accessToken);
    // Con `strict`, un fallo temporal lanza en vez de parecer "sin usuario".
    if (strict && error && (!error.status || error.status === 429 || error.status >= 500) && error.name !== "AuthSessionMissingError") throw error;
    return error || !data.user ? null : toAuthUser(data.user);
  } catch (error) {
    if (strict) throw error;
    return null;
  }
}

export async function getProviderUser(strict = false): Promise<AuthUser | null> {
  const token = (await cookies()).get(AUTH_COOKIE_NAMES.accessToken)?.value;
  return token ? getUserByToken(token, strict) : null;
}

export async function getServerSession(): Promise<{ user: AuthUser | null }> {
  const secure = securityEnabled();
  // Los errores del framework al leer cookies se propagan (no son fallos de red).
  const token = secure ? (await cookies()).get(APP_SESSION_COOKIE)?.value : undefined;
  // Las dos comprobaciones son independientes: en paralelo cuestan una ida y vuelta, no dos.
  const [user, appUser] = await Promise.all([getProviderUser(), secure ? appSessionUser(token).catch(() => null) : null]);
  if (!user || (secure && appUser !== user.id)) return { user: null };
  return { user };
}
