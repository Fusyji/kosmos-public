import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabasePublishableKey, getSupabaseUrl } from "./auth-config";

/** Usuario mínimo que usa la app (Supabase lo llama email_confirmed_at). */
export type AuthUser = { id: string; email?: string; emailVerified: boolean };

export function toAuthUser(user: { id: string; email?: string; email_confirmed_at?: string | null }): AuthUser {
  return { id: user.id, email: user.email, emailVerified: !!user.email_confirmed_at };
}

/**
 * Cliente SIN estado: las cookies HttpOnly las gestiona la app, así que supabase-js no guarda ni refresca sesiones.
 * Con `accessToken` las consultas de datos (PostgREST) corren con la identidad del usuario y su RLS; nunca con la clave secreta.
 */
export function createSupabase(options: { accessToken?: string; headers?: Record<string, string> } = {}): SupabaseClient {
  const headers = { ...options.headers, ...(options.accessToken ? { Authorization: `Bearer ${options.accessToken}` } : {}) };
  return createClient(getSupabaseUrl(), getSupabasePublishableKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers },
  });
}

export type AuthFailure = { statusCode: number; message: string };
export type AuthResult<T> = { data: T | null; error: AuthFailure | null };
export const authFail = (error: { status?: number; message: string }): AuthResult<never> => ({ data: null, error: { statusCode: error.status ?? 500, message: error.message } });
