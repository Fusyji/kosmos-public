"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AUTH_COOKIE_NAMES, LOGIN_COOKIE_NAME } from "@/lib/auth-config";
import { getPublicAuth, getServerAuthActions } from "@/lib/auth-server";
import { LOGIN_CHALLENGE_SECONDS, readLoginChallenge, signLoginChallenge, type LoginChallenge } from "@/lib/login-challenge";
import { sanitizeRedirect } from "@/lib/redirect";
import { loginSchema, verifyOtpSchema } from "@/validation/schemas";
import type { ActionState } from "./auth-actions";
import { finishPasswordAndEmailLogin, loginDeviceTrusted, rememberLoginDevice } from "@/lib/security-server";
import { APP_SESSION_COOKIE, MFA_PENDING_COOKIE } from "@/lib/security-store";
import { resetThrottle, throttleError } from "@/lib/auth-throttle";

async function saveChallenge(challenge: LoginChallenge) {
  (await cookies()).set(LOGIN_COOKIE_NAME, signLoginChallenge(challenge), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: Math.max(0, Math.floor((challenge.expiresAt - Date.now()) / 1000)),
  });
}

/** Dispositivo de confianza: la contraseña ya se validó; solo se omite el código de correo. Ante cualquier fallo, devuelve null y se pide el código. */
async function trustedLogin(userId: string, email: string, password: string, redirectTo: string | undefined): Promise<string | null> {
  const store = await cookies();
  try {
    if (!(await loginDeviceTrusted(userId))) return null;
    const again = await (await getServerAuthActions()).signInWithPassword({ email, password });
    if (again.error || again.data?.user?.id !== userId) throw new Error("password");
    const target = sanitizeRedirect(redirectTo);
    const needsMfa = await finishPasswordAndEmailLogin(userId, email, target);
    store.delete(LOGIN_COOKIE_NAME);
    return needsMfa ? "/verificar-mfa" : target;
  } catch {
    for (const name of [AUTH_COOKIE_NAMES.accessToken, AUTH_COOKIE_NAMES.refreshToken, APP_SESSION_COOKIE, MFA_PENDING_COOKIE]) store.delete(name);
    return null;
  }
}

export async function loginAction(_previous: ActionState | undefined, form: FormData): Promise<ActionState> {
  const parsed = loginSchema.safeParse({ email: form.get("email"), password: form.get("password"), redirectTo: form.get("redirectTo") ?? undefined });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  const { email, password, redirectTo } = parsed.data;
  const trust = form.get("trust") === "on";
  let next: string | null = null;
  try {
    // Se cuenta el intento antes de consultar a Supabase: igual para cuentas que existen y que no.
    const limited = await throttleError("login_pw", email, "Credenciales incorrectas o servicio de autenticación no disponible.");
    if (limited) return { error: limited };
    // Validate the password in server memory; never issue browser session cookies here.
    const result = await getPublicAuth().signInWithPassword({ email, password });
    if (result.error || !result.data?.user) {
      return { error: result.error?.statusCode === 403
        ? "Verifica tu correo antes de iniciar sesión."
        : "Credenciales incorrectas o servicio de autenticación no disponible." };
    }
    if (result.data.user.emailVerified === false) return { error: "Verifica tu correo antes de iniciar sesión." };
    await resetThrottle("login_pw", email);
    next = await trustedLogin(result.data.user.id, email, password, redirectTo);
    if (!next) {
      const store = await cookies();
      const pending = readLoginChallenge(store.get(LOGIN_COOKIE_NAME)?.value);
      if (pending && pending.email === email && pending.userId === result.data.user.id && Date.now() - pending.sentAt < 60_000) {
        if (!!pending.trust !== trust) await saveChallenge({ ...pending, trust });
      } else {
        const now = Date.now();
        const challenge = { email, userId: result.data.user.id, redirectTo: sanitizeRedirect(redirectTo), trust, sentAt: now, expiresAt: now + LOGIN_CHALLENGE_SECONDS * 1000 };
        // Fail closed before sending email if the signing secret is unavailable.
        signLoginChallenge(challenge);
        const limited = await throttleError("mail_login", email, "No se pudo enviar el código. Inténtalo de nuevo más tarde.");
        if (limited) return { error: limited };
        const sent = await getPublicAuth().signInWithOtp({ email });
        if (sent.error) return { error: "No se pudo enviar el código. Inténtalo de nuevo más tarde." };
        store.delete(AUTH_COOKIE_NAMES.accessToken);
        store.delete(AUTH_COOKIE_NAMES.refreshToken);
        store.delete(APP_SESSION_COOKIE);
        store.delete(MFA_PENDING_COOKIE);
        await saveChallenge(challenge);
      }
    }
  } catch {
    return { error: "No se pudo iniciar la verificación. Inténtalo de nuevo más tarde." };
  }
  redirect(next ?? "/verificar-acceso");
}

export async function verifyLoginOtpAction(_previous: ActionState | undefined, form: FormData): Promise<ActionState> {
  const parsed = verifyOtpSchema.safeParse({ code: form.get("code") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Código inválido" };
  const store = await cookies();
  const challenge = readLoginChallenge(store.get(LOGIN_COOKIE_NAME)?.value);
  if (!challenge) return { error: "La verificación expiró. Vuelve a iniciar sesión con tu contraseña." };
  let needsMfa = false;
  let otpVerified = false;
  const limited = await throttleError("otp_login", challenge.email, "No se pudo verificar el código. Inténtalo de nuevo.");
  if (limited) return { error: limited };
  try {
    const auth = await getServerAuthActions();
    const result = await auth.verifyOtp({ email: challenge.email, otp: parsed.data.code });
    if (result.error || !result.data?.user) return { error: "Código incorrecto, expirado o agotado tras varios intentos. Solicita uno nuevo." };
    if (result.data.user.id !== challenge.userId || result.data.user.emailVerified === false) {
      await auth.signOut();
      store.delete(AUTH_COOKIE_NAMES.accessToken);
      store.delete(AUTH_COOKIE_NAMES.refreshToken);
      return { error: "No se pudo verificar la cuenta. Vuelve a iniciar sesión." };
    }
    otpVerified = true;
    // El dueño acaba de demostrar que controla el correo: ningún bloqueo de su cuenta (ni el de contraseña) debe sobrevivir.
    await resetThrottle("otp_login", challenge.email, true);
    await resetThrottle("login_pw", challenge.email, true);
    needsMfa = await finishPasswordAndEmailLogin(result.data.user.id, challenge.email, sanitizeRedirect(challenge.redirectTo));
    // Si no se puede registrar el dispositivo, el acceso sigue siendo válido y volverá a pedir el código.
    if (challenge.trust) await rememberLoginDevice(result.data.user.id).catch(() => {});
    store.delete(LOGIN_COOKIE_NAME);
  } catch {
    store.delete(AUTH_COOKIE_NAMES.accessToken);
    store.delete(AUTH_COOKIE_NAMES.refreshToken);
    store.delete(APP_SESSION_COOKIE);
    console.error(otpVerified ? "[login] No se pudo crear la sesión después del OTP" : "[login] Falló el servicio de verificación OTP");
    return { error: otpVerified
      ? "No se pudo crear la sesión. Solicita un nuevo código e inténtalo de nuevo."
      : "No se pudo verificar el código. Inténtalo de nuevo." };
  }
  redirect(needsMfa ? "/verificar-mfa" : sanitizeRedirect(challenge.redirectTo));
}

export async function resendLoginOtpAction(): Promise<ActionState> {
  const store = await cookies();
  const challenge = readLoginChallenge(store.get(LOGIN_COOKIE_NAME)?.value);
  if (!challenge) return { error: "La verificación expiró. Vuelve a iniciar sesión con tu contraseña." };
  if (Date.now() - challenge.sentAt < 60_000) return { error: "Espera un minuto antes de reenviar el código." };
  const limited = await throttleError("mail_login", challenge.email, "No se pudo reenviar el código. Inténtalo más tarde.");
  if (limited) return { error: limited };
  try {
    const sent = await getPublicAuth().signInWithOtp({ email: challenge.email });
    if (sent.error) return { error: "No se pudo reenviar el código. Inténtalo más tarde." };
    // Resending must not extend proof of the password indefinitely.
    await saveChallenge({ ...challenge, sentAt: Date.now() });
    return { success: true, message: "Te enviamos un nuevo código. Revisa tu correo." };
  } catch {
    return { error: "No se pudo reenviar el código. Inténtalo más tarde." };
  }
}
