"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { AUTH_COOKIE_NAMES } from "@/lib/auth-config";
import { getPublicAuth, getServerSession } from "@/lib/auth-server";
import { resetThrottle, throttleError } from "@/lib/auth-throttle";
import { consumeSecondFactor } from "@/lib/security-server";
import { matchTotp, newRecoveryCodes, newTotpSecret, openSecurityValue, recoveryHash, sealSecurityValue, securityHash } from "@/lib/security-crypto";
import { APP_SESSION_COOKIE, LOGIN_DEVICE_COOKIE, TRUSTED_DEVICE_COOKIE, deviceRpc, loginDeviceRpc, pinRpc, securityEnabled, securityRpc, type SecurityProfile } from "@/lib/security-store";

export type SecurityActionState = { error?: string; message?: string; setupSecret?: string; recoveryCodes?: string[] };

const schema = z.object({
  operation: z.enum(["setup", "enable", "disable", "revoke", "revoke_others", "revoke_device", "revoke_login_device", "pin_enable", "pin_disable"]),
  password: z.string().max(256).default(""),
  code: z.string().max(27).default(""),
  id: z.string().uuid().optional(),
});

export async function securityAction(_previous: SecurityActionState, form: FormData): Promise<SecurityActionState> {
  if (!securityEnabled()) return { error: "La seguridad avanzada requiere activación del servidor." };
  const parsed = schema.safeParse({
    operation: form.get("operation"), password: form.get("password") ?? "", code: form.get("code") ?? "", id: form.get("id") ?? undefined,
  });
  if (!parsed.success) return { error: "Solicitud de seguridad inválida." };
  const { user } = await getServerSession();
  if (!user) return { error: "Tu sesión expiró. Vuelve a iniciar sesión." };
  const store = await cookies();
  const token = store.get(APP_SESSION_COOKIE)?.value;
  if (!token) return { error: "Tu sesión expiró. Vuelve a iniciar sesión." };
  const { operation, password, code, id } = parsed.data;
  const setupSecret = operation === "enable" && typeof _previous.setupSecret === "string" && /^[A-Z2-7]{32}$/.test(_previous.setupSecret)
    ? _previous.setupSecret : undefined;
  let closedCurrent = false;
  let result: SecurityActionState = {};
  try {
    if (operation === "setup" || operation === "disable" || operation === "pin_enable" || operation === "pin_disable") {
      if (!password) return { error: "Confirma tu contraseña para cambiar la seguridad." };
      const failure = "No se pudo confirmar tu contraseña.";
      const limited = await throttleError("pw_confirm", user.email ?? "", failure);
      if (limited) return { error: limited };
      const verified = await getPublicAuth().signInWithPassword({ email: user.email ?? "", password });
      if (verified.error || verified.data?.user?.id !== user.id) return { error: failure };
      await resetThrottle("pw_confirm", user.email ?? "");
    }
    if (operation === "pin_enable" || operation === "pin_disable") {
      const pin = form.get("pin");
      if (operation === "pin_enable" && (typeof pin !== "string" || !/^\d{6}$/.test(pin) || pin !== form.get("pinConfirm"))) {
        return { error: "Introduce y confirma un PIN de 6 dígitos." };
      }
      const response = await pinRpc<{ valid: boolean }>(operation === "pin_enable" ? "enable" : "disable", user.id, { token_hash: securityHash(token), ...(operation === "pin_enable" ? { pin } : {}) });
      if (!response.valid) return { error: "No se pudo cambiar el PIN. Vuelve a iniciar sesión." };
      result = { message: operation === "pin_enable" ? "Bloqueo por inactividad activado." : "Bloqueo por inactividad desactivado." };
    } else if (operation === "setup") {
      const secret = newTotpSecret();
      const saved = await securityRpc<boolean>("setup", user.id, { secret: sealSecurityValue(secret, `totp:${user.id}`) });
      if (!saved) return { error: "MFA ya está activado. Recarga la página." };
      result = { setupSecret: secret, message: "Escanea el QR o añade la clave en tu app y confirma un código. La configuración caduca en 10 minutos." };
    } else if (operation === "enable") {
      if (!/^\d{6}$/.test(code)) return { error: "Introduce los 6 dígitos del autenticador.", setupSecret };
      const profile = await securityRpc<SecurityProfile & { blocked: boolean }>("attempt", user.id);
      if (profile.blocked) return { error: "Demasiados intentos. Espera 15 minutos.", setupSecret };
      if (!profile.pending_secret || !profile.pending_expires_at || new Date(profile.pending_expires_at).getTime() <= Date.now()) {
        return { error: "La configuración expiró. Inicia la configuración de nuevo." };
      }
      const step = matchTotp(openSecurityValue(profile.pending_secret, `totp:${user.id}`), code);
      if (step === null) return { error: "Código incorrecto. Comprueba la hora del teléfono e inténtalo de nuevo.", setupSecret };
      const codes = newRecoveryCodes();
      const enabled = await securityRpc<boolean>("enable", user.id, {
        secret: profile.pending_secret, step, recovery_hashes: codes.map(recoveryHash), current_hash: securityHash(token),
      });
      if (!enabled) return { error: "La configuración cambió o expiró. Vuelve a empezar." };
      result = { message: "MFA activado. Cerramos tus otras sesiones. Guarda los códigos de recuperación en un lugar seguro.", recoveryCodes: codes };
    } else if (operation === "disable") {
      if (!/^(\d{6}|[a-fA-F0-9]{6}(?:-[a-fA-F0-9]{6}){3})$/.test(code)) return { error: "Introduce un código del autenticador o de recuperación." };
      const secret = await consumeSecondFactor(user.id, code);
      if (!secret) return { error: "Código incorrecto o ya utilizado." };
      const disabled = await securityRpc<boolean>("disable", user.id, { secret });
      if (!disabled) return { error: "La configuración cambió. Recarga la página." };
      result = { message: "MFA desactivado. Los códigos de recuperación anteriores ya no son válidos." };
    } else if (operation === "revoke_device") {
      if (!id) return { error: "Selecciona un dispositivo." };
      const token = store.get(TRUSTED_DEVICE_COOKIE)?.value;
      const devices = await deviceRpc<{ id: string; current: boolean }[]>("list", user.id, { token_hash: token ? securityHash(token) : "" });
      if (!devices.some((device) => device.id === id)) return { error: "El dispositivo ya no está registrado." };
      await deviceRpc("revoke", user.id, { id });
      if (devices.some((device) => device.id === id && device.current)) store.delete(TRUSTED_DEVICE_COOKIE);
      result = { message: "Dispositivo eliminado. En su próximo acceso deberá usar la app autenticadora." };
    } else if (operation === "revoke_login_device") {
      if (!id) return { error: "Selecciona un dispositivo." };
      const cookie = store.get(LOGIN_DEVICE_COOKIE)?.value;
      const devices = await loginDeviceRpc<{ id: string; current: boolean }[]>("list", user.id, { token_hash: cookie ? securityHash(cookie) : "" });
      if (!devices.some((device) => device.id === id)) return { error: "El dispositivo ya no está registrado." };
      await loginDeviceRpc("revoke", user.id, { id });
      if (devices.some((device) => device.id === id && device.current)) store.delete(LOGIN_DEVICE_COOKIE);
      result = { message: "Dispositivo olvidado. En su próximo acceso pedirá el código de correo." };
    } else {
      if (operation === "revoke" && !id) return { error: "Selecciona una sesión." };
      const sessions = await securityRpc<{ id: string; current: boolean }[]>("sessions", user.id, { current_hash: securityHash(token) });
      if (operation === "revoke" && !sessions.some((session) => session.id === id)) return { error: "La sesión ya no está activa." };
      await securityRpc("revoke", user.id, operation === "revoke" ? { id } : { others: true, current_hash: securityHash(token) });
      closedCurrent = sessions.some((session) => session.id === id && session.current);
      result = { message: "Sesiones cerradas." };
    }
  } catch (error) {
    return { error: error instanceof Error && error.message.startsWith("Demasiados intentos") ? error.message : "No se pudo completar el cambio de seguridad. Inténtalo más tarde.", setupSecret };
  }
  if (closedCurrent) {
    store.delete(APP_SESSION_COOKIE);
    store.delete(AUTH_COOKIE_NAMES.accessToken);
    store.delete(AUTH_COOKIE_NAMES.refreshToken);
    redirect("/login");
  }
  revalidatePath("/configuracion/seguridad");
  return result;
}
