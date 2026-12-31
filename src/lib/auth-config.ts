export const AUTH_COOKIE_NAMES = {
  accessToken: "kosmos_access_token",
  refreshToken: "kosmos_refresh_token",
} as const;

export const RECOVERY_COOKIE_NAME = "finanzas_recovery_state";
export const RESET_TOKEN_COOKIE_NAME = "finanzas_reset_token";
export const VERIFY_COOKIE_NAME = "finanzas_verify_state";
export const LOGIN_COOKIE_NAME = "kosmos_login_challenge";

export function getSupabaseUrl(): string {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) throw new Error("Falta SUPABASE_URL");
  return url;
}

/** Clave publicable (sb_publishable_…): pública por diseño, solo identifica el proyecto; los permisos los dan RLS y el JWT del usuario. */
export function getSupabasePublishableKey(): string {
  return process.env.SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
}

/**
 * Modo de ejecución decidido SOLO por configuración de despliegue.
 * Únicamente el valor exacto "demo" habilita el despliegue de demostración;
 * cualquier otro valor (incluido indefinido o desconocido) falla de forma
 * segura hacia modo real con autenticación obligatoria.
 * Nunca leer cookies, parámetros URL, localStorage ni cabeceras para esto:
 * son entradas controlables por el cliente y permitirían bypass de auth.
 */
export function getAppMode(): string {
  return process.env.NEXT_PUBLIC_APP_MODE ?? "real";
}

export function isDemoDeployment(): boolean {
  return getAppMode() === "demo";
}

export const AUTH_COOKIE_OPTIONS = {
  accessToken: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
  },
  refreshToken: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
  },
} as const;
