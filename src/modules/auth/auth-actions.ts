"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { APP_SESSION_COOKIE, MFA_PENDING_COOKIE, appSessionStatus, securityEnabled, securityRpc } from "@/lib/security-store";
import { securityHash } from "@/lib/security-crypto";
import { resetThrottle, throttleError } from "@/lib/auth-throttle";
import { FLOW_SECONDS, readFlowState, signFlowState } from "@/lib/flow-state";
import {
  AUTH_COOKIE_NAMES,
  LOGIN_COOKIE_NAME,
  RECOVERY_COOKIE_NAME,
  RESET_TOKEN_COOKIE_NAME,
  VERIFY_COOKIE_NAME,
} from "@/lib/auth-config";
import {
  getPublicAuth,
  getProviderUser,
  getServerAuthActions,
} from "@/lib/auth-server";
import {
  forgotPasswordSchema,
  newPasswordSchema,
  registerSchema,
  verifyOtpSchema,
} from "@/validation/schemas";

export type ActionState = {
  success?: boolean;
  error?: string | null;
  message?: string | null;
  /** La cuenta existe pero el correo aún no está verificado. */
  needsVerification?: boolean;
};

export async function logoutAction(): Promise<void> {
  if (securityEnabled()) {
    try {
      const user = await getProviderUser();
      const token = (await cookies()).get(APP_SESSION_COOKIE)?.value;
      const session = await appSessionStatus(token);
      if (user && token && session.valid && session.user_id === user.id) {
        const sessions = await securityRpc<{ id: string; current: boolean }[]>("sessions", user.id, { current_hash: securityHash(token) });
        const current = sessions.find((session) => session.current);
        if (current) await securityRpc("revoke", user.id, { id: current.id });
      }
    } catch { /* La limpieza de cookies sigue siendo posible sin el backend. */ }
  }
  try {
    const authActions = await getServerAuthActions();
    await authActions.signOut();
  } catch {
    // Garantiza limpieza local aunque el backend falle
    const cookieStore = await cookies();
    cookieStore.delete(AUTH_COOKIE_NAMES.accessToken);
    cookieStore.delete(AUTH_COOKIE_NAMES.refreshToken);
  }

  const cookieStore = await cookies();
  cookieStore.delete(LOGIN_COOKIE_NAME);
  cookieStore.delete(APP_SESSION_COOKIE);
  cookieStore.delete(MFA_PENDING_COOKIE);
  cookieStore.delete(RECOVERY_COOKIE_NAME);
  cookieStore.delete(RESET_TOKEN_COOKIE_NAME);

  redirect("/login");
}

export async function sendRecoveryOtpAction(
  _prevState: ActionState | undefined,
  formData: FormData
): Promise<ActionState> {
  const rawEmail = formData.get("email");
  const parsed = forgotPasswordSchema.safeParse({
    email: typeof rawEmail === "string" ? rawEmail : "",
  });

  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Correo no válido",
    };
  }

  const { email } = parsed.data;
  const cookieStore = await cookies();

  // Prevención de envíos repetitivos / Rate limit del lado del servidor (cooldown de 60s)
  const existing = readFlowState("recovery", cookieStore.get(RECOVERY_COOKIE_NAME)?.value); // firmada: una cookie forjada o corrupta se ignora
  if (existing) {
    const elapsed = Date.now() - existing.sentAt;
    if (elapsed < 60_000) {
      const remaining = Math.ceil((60_000 - elapsed) / 1000);
      return {
        success: false,
        error: `Debes esperar ${remaining} segundos antes de solicitar un nuevo código.`,
      };
    }
  }

  const failure = "No se pudo enviar el código en este momento. Inténtalo de nuevo más tarde.";
  const limited = await throttleError("mail_recovery", email, failure);
  if (limited) return { success: false, error: limited };

  try {
    // Falla cerrado antes de enviar el correo si no se puede firmar el estado (falta AUTH_LOGIN_SECRET).
    const state = signFlowState("recovery", email);
    // Un correo no registrado no es un error (no se revela). El 429 de Supabase solo aparece si la cuenta existe y se pidió
    // un código hace poco: tratarlo como error delataría que existe, así que se responde igual que un éxito. Los 5xx no dependen del correo.
    const sent = await getPublicAuth().sendResetPasswordEmail({ email });
    if (sent.error && sent.error.statusCode >= 500) throw new Error("envío");

    // Guardar estado temporal en cookie segura HttpOnly (15 min)
    cookieStore.set(RECOVERY_COOKIE_NAME, state, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: FLOW_SECONDS.recovery,
    });

    return {
      success: true,
      message:
        "Si la dirección está registrada, te hemos enviado un código de recuperación. Revisa tu bandeja de entrada.",
    };
  } catch {
    return {
      success: false,
      error:
        "No se pudo enviar el código en este momento. Inténtalo de nuevo más tarde.",
    };
  }
}

export async function verifyRecoveryOtpAction(
  _prevState: ActionState | undefined,
  formData: FormData
): Promise<ActionState> {
  const rawCode = formData.get("code");
  const parsed = verifyOtpSchema.safeParse({
    code: typeof rawCode === "string" ? rawCode : "",
  });

  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Código inválido",
    };
  }

  const { code } = parsed.data;
  const cookieStore = await cookies();
  // Estado firmado: una cookie forjada con el correo de otra persona se rechaza aquí, antes de tocar ningún contador de esa cuenta.
  const state = readFlowState("recovery", cookieStore.get(RECOVERY_COOKIE_NAME)?.value);
  if (!state) {
    return {
      success: false,
      error:
        "Sesión de recuperación no encontrada o expirada. Por favor solicita un nuevo código.",
    };
  }
  const { email, nonce } = state;

  const limited = await throttleError("otp_recovery", email, "Error inesperado al verificar el código. Inténtalo de nuevo.", nonce);
  if (limited) return { success: false, error: limited };

  try {
    const result = await getPublicAuth().exchangeResetPasswordToken({
      email,
      code,
    });

    if (result.error || !result.data?.token) {
      return {
        success: false,
        error:
          "El código es incorrecto o ya ha expirado. Por favor verifica el número o solicita un nuevo código.",
      };
    }

    // El código de recuperación solo lo tiene quien controla el correo: se levantan también los bloqueos de acceso de esa cuenta
    // (resetPasswordAction no conoce el correo, por eso se hace aquí y no al cambiar la contraseña).
    await resetThrottle("otp_recovery", email, true, nonce);
    await resetThrottle("login_pw", email, true);
    // Guardar el token temporal de restablecimiento en cookie HttpOnly exclusiva del servidor (10 min)
    cookieStore.set(RESET_TOKEN_COOKIE_NAME, result.data.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 10 * 60,
    });

    // Limpiar estado de solicitud OTP
    cookieStore.delete(RECOVERY_COOKIE_NAME);

    return { success: true };
  } catch {
    return {
      success: false,
      error: "Error inesperado al verificar el código. Inténtalo de nuevo.",
    };
  }
}

export async function resetPasswordAction(
  _prevState: ActionState | undefined,
  formData: FormData
): Promise<ActionState> {
  const rawPassword = formData.get("newPassword");
  const rawConfirm = formData.get("confirmPassword");

  const parsed = newPasswordSchema.safeParse({
    newPassword: typeof rawPassword === "string" ? rawPassword : "",
    confirmPassword: typeof rawConfirm === "string" ? rawConfirm : "",
  });

  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Datos inválidos",
    };
  }

  const { newPassword } = parsed.data;
  const cookieStore = await cookies();
  const resetToken = cookieStore.get(RESET_TOKEN_COOKIE_NAME)?.value;

  if (!resetToken) {
    return {
      success: false,
      error:
        "La sesión para establecer una nueva contraseña ha expirado o no es válida. Inicia el proceso de recuperación nuevamente.",
    };
  }

  try {
    const result = await getPublicAuth().resetPassword({
      newPassword,
      token: resetToken,
    });

    if (result.error) {
      return {
        success: false,
        error: "No se pudo actualizar la contraseña. Verifica que cumpla con los requisitos mínimos.",
      };
    }

    // Invalida el estado temporal para evitar reutilizaciones
    cookieStore.delete(RESET_TOKEN_COOKIE_NAME);

    return {
      success: true,
      message: "Contraseña actualizada exitosamente.",
    };
  } catch {
    return {
      success: false,
      error: "Error al actualizar la contraseña. Inténtalo de nuevo.",
    };
  }
}

export async function signUpAction(
  _prevState: ActionState | undefined,
  formData: FormData
): Promise<ActionState> {
  const rawEmail = formData.get("email");
  const rawPassword = formData.get("password");
  const rawConfirm = formData.get("confirmPassword");

  const parsed = registerSchema.safeParse({
    email: typeof rawEmail === "string" ? rawEmail : "",
    password: typeof rawPassword === "string" ? rawPassword : "",
    confirmPassword: typeof rawConfirm === "string" ? rawConfirm : "",
  });

  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Datos inválidos",
    };
  }

  const { email, password } = parsed.data;

  const limited = await throttleError("mail_signup", email, "Error inesperado al conectar con el servidor.");
  if (limited) return { success: false, error: limited };

  let verified = false;
  let verifyState = "";
  try {
    verifyState = signFlowState("verify", email); // falla cerrado antes de crear la cuenta si falta el secreto
    const authActions = await getServerAuthActions();
    const result = await authActions.signUp({ email, password });

    if (result.error) {
      const code = result.error.statusCode;
      if (code === 409) {
        return {
          success: false,
          error:
            "Ya existe una cuenta con ese correo. Inicia sesión o recupera tu contraseña.",
        };
      }
      if (code === 400) {
        return {
          success: false,
          error:
            "No se pudo crear la cuenta. Comprueba el correo y la contraseña.",
        };
      }
      if (code >= 500) {
        return {
          success: false,
          error: "El servicio de registro no está disponible. Inténtalo más tarde.",
        };
      }
      return {
        success: false,
        error: "No se pudo crear la cuenta. Inténtalo de nuevo.",
      };
    }

    const cookieStore = await cookies();

    verified = !!result.data?.user && result.data.user.emailVerified !== false;

    // El registro crea sesión, pero SIN verificación no concede acceso:
    // se invalida de inmediato y solo queda el estado de verificación,
    // que únicamente abre /verificar-correo (ver proxy.ts).
    try { await authActions.signOut(); } catch { /* La limpieza de cookies sigue siendo obligatoria. */ } finally {
      cookieStore.delete(AUTH_COOKIE_NAMES.accessToken);
      cookieStore.delete(AUTH_COOKIE_NAMES.refreshToken);
    }
    if (!verified) cookieStore.set(VERIFY_COOKIE_NAME, verifyState, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: FLOW_SECONDS.verify,
    });
  } catch {
    return {
      success: false,
      error: "Error inesperado al conectar con el servidor.",
    };
  }

  redirect(verified ? "/login?message=cuenta-creada" : "/verificar-correo");
}

export async function verifyEmailAction(
  _prevState: ActionState | undefined,
  formData: FormData
): Promise<ActionState> {
  const rawCode = formData.get("code");
  const parsed = verifyOtpSchema.safeParse({
    code: typeof rawCode === "string" ? rawCode : "",
  });

  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Código inválido",
    };
  }

  const { code } = parsed.data;
  const cookieStore = await cookies();
  const state = readFlowState("verify", cookieStore.get(VERIFY_COOKIE_NAME)?.value); // firmada: una forjada se rechaza sin tocar contadores
  if (!state) {
    return {
      success: false,
      error:
        "Sesión de verificación no encontrada o expirada. Regístrate de nuevo o inicia sesión para reenviar el código.",
    };
  }
  const { email, nonce } = state;

  const limited = await throttleError("otp_verify", email, "Error inesperado al verificar el código. Inténtalo de nuevo.", nonce);
  if (limited) return { success: false, error: limited };

  try {
    const authActions = await getServerAuthActions();
    const result = await authActions.verifyEmail({ email, otp: code });

    if (result.error) {
      return {
        success: false,
        error:
          "El código es incorrecto o ya ha expirado. Verifica el número o solicita uno nuevo.",
      };
    }

    cookieStore.delete(VERIFY_COOKIE_NAME);
    await resetThrottle("otp_verify", email, false, nonce);
  } catch {
    return {
      success: false,
      error: "Error inesperado al verificar el código. Inténtalo de nuevo.",
    };
  }

  if (securityEnabled()) {
    // La verificación de correo no sustituye contraseña + MFA del acceso.
    try { await (await getServerAuthActions()).signOut(); } finally {
      cookieStore.delete(AUTH_COOKIE_NAMES.accessToken);
      cookieStore.delete(AUTH_COOKIE_NAMES.refreshToken);
    }
    redirect("/login?message=correo-verificado");
  }
  // La sesión creada por la verificación pertenece a un correo ya verificado.
  redirect("/");
}

export async function resendVerificationAction(): Promise<ActionState> {
  const cookieStore = await cookies();
  const state = readFlowState("verify", cookieStore.get(VERIFY_COOKIE_NAME)?.value);

  if (!state) {
    return {
      success: false,
      error: "No hay ninguna verificación en curso. Regístrate de nuevo.",
    };
  }
  const { email, sentAt } = state;

  const elapsed = Date.now() - sentAt;
  if (elapsed < 60_000) {
    const remaining = Math.ceil((60_000 - elapsed) / 1000);
    return {
      success: false,
      error: `Debes esperar ${remaining} segundos antes de solicitar un nuevo código.`,
    };
  }

  const failure = "No se pudo enviar el código en este momento. Inténtalo de nuevo más tarde.";
  const limited = await throttleError("mail_signup", email, failure);
  if (limited) return { success: false, error: limited };

  try {
    const renewed = signFlowState("verify", email); // nonce nuevo por solicitud; falla cerrado antes de enviar si falta el secreto
    // Mismo criterio que en la recuperación: el 429 de Supabase se trata como éxito para no delatar si la cuenta existe.
    const sent = await getPublicAuth().resendVerificationEmail({ email });
    if (sent.error && sent.error.statusCode >= 500) throw new Error("envío");

    cookieStore.set(VERIFY_COOKIE_NAME, renewed, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: FLOW_SECONDS.verify,
    });

    return {
      success: true,
      message:
        "Si la dirección está registrada, te hemos enviado un nuevo código. Revisa tu bandeja de entrada.",
    };
  } catch {
    return {
      success: false,
      error:
        "No se pudo enviar el código en este momento. Inténtalo de nuevo más tarde.",
    };
  }
}
