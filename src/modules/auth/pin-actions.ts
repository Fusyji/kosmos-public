"use server";

import { cookies } from "next/headers";
import { redirect, RedirectType } from "next/navigation";
import { getProviderUser } from "@/lib/auth-server";
import { securityHash } from "@/lib/security-crypto";
import { APP_SESSION_COOKIE, pinRpc, securityEnabled } from "@/lib/security-store";
import type { ActionState } from "./auth-actions";

export async function unlockPinAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  const pin = form.get("pin");
  if (typeof pin !== "string" || !/^\d{6}$/.test(pin)) return { error: "Introduce tu PIN de 6 dígitos." };
  if (!securityEnabled()) return { error: "El bloqueo no está disponible." };
  try {
    const user = await getProviderUser();
    const token = (await cookies()).get(APP_SESSION_COOKIE)?.value;
    if (!user || !token || !/^[a-f0-9]{64}$/.test(token)) return { error: "Tu sesión expiró. Vuelve a iniciar sesión." };
    const result = await pinRpc<{ valid: boolean; blocked?: boolean }>("unlock", user.id, { token_hash: securityHash(token), pin });
    if (result.blocked) return { error: "Demasiados intentos. Espera 15 minutos o vuelve a iniciar sesión." };
    if (!result.valid) return { error: "PIN incorrecto o sesión no válida." };
  } catch { return { error: "No se pudo desbloquear. Inténtalo más tarde." }; }
  // `replace`: en una Server Action `redirect` empuja por defecto; «atrás» volvía a la pantalla del PIN.
  redirect("/", RedirectType.replace);
}

/** Candado manual: la sesión queda bloqueada en el servidor (no solo en la interfaz). `enabled: false` = no hay PIN. */
export async function lockNowAction(): Promise<{ ok: boolean; enabled?: boolean }> {
  if (!securityEnabled()) return { ok: false };
  try {
    const user = await getProviderUser();
    const token = (await cookies()).get(APP_SESSION_COOKIE)?.value;
    if (!user || !token || !/^[a-f0-9]{64}$/.test(token)) return { ok: false };
    const result = await pinRpc<{ valid: boolean; enabled?: boolean }>("lock", user.id, { token_hash: securityHash(token) });
    return { ok: result.valid, enabled: !!result.enabled };
  } catch { return { ok: false }; }
}
