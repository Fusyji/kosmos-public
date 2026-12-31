"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getUserByToken } from "@/lib/auth-server";
import { clearAuthCookies, setAuthCookies } from "@/lib/session-cookies";
import { MfaUserError, consumeSecondFactor, createAppSession, readPendingMfa, rememberDevice } from "@/lib/security-server";
import { APP_SESSION_COOKIE, MFA_PENDING_COOKIE, securityEnabled } from "@/lib/security-store";
import { sanitizeRedirect } from "@/lib/redirect";
import type { ActionState } from "./auth-actions";

export async function verifyMfaAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  if (!securityEnabled()) return { error: "La seguridad avanzada no está activa en este servidor." };
  const pending = await readPendingMfa();
  if (!pending) return { error: "El acceso pendiente expiró. Vuelve a iniciar sesión." };
  const code = form.get("code");
  if (typeof code !== "string" || !/^(\d{6}|[a-fA-F0-9]{6}(?:-[a-fA-F0-9]{6}){3})$/.test(code)) {
    return { error: "Introduce los 6 dígitos de tu app o un código de recuperación completo." };
  }
  const store = await cookies();
  try {
    const factorSecret = await consumeSecondFactor(pending.userId, code);
    if (!factorSecret) return { error: "Código incorrecto o ya utilizado. Espera al siguiente código o usa uno de recuperación." };
    const user = await getUserByToken(pending.accessToken);
    if (!user || user.id !== pending.userId || !user.emailVerified) {
      return { error: "La sesión pendiente ya no es válida. Vuelve a iniciar sesión." };
    }
    await createAppSession(pending.userId, factorSecret);
    // Si no se puede recordar, el acceso sigue siendo válido y volverá a pedir MFA.
    try { await rememberDevice(pending.userId, factorSecret); } catch { /* MFA seguirá siendo obligatorio. */ }
    setAuthCookies(store, { accessToken: pending.accessToken, refreshToken: pending.refreshToken });
    store.delete(MFA_PENDING_COOKIE);
  } catch (error) {
    store.delete(APP_SESSION_COOKIE);
    clearAuthCookies(store);
    return { error: error instanceof MfaUserError ? error.message : "No se pudo verificar el acceso. Inténtalo más tarde." };
  }
  redirect(sanitizeRedirect(pending.redirectTo));
}
