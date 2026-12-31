/**
 * Escritura FX con IDENTIDAD TECNICA de minimo privilegio (bcv 02.4.2).
 *
 * Sustituye, en la ruta del cron, al store administrativo (SUPABASE_SECRET_KEY,
 * service_role + BYPASSRLS). Aqui:
 *   - La credencial es un usuario autenticado normal (FX_SYNC_EMAIL /
 *     FX_SYNC_PASSWORD) que firma sesion como cualquier cliente: su JWT lleva
 *     rol `authenticated`, sujeto a RLS y a los GRANTs de tabla.
 *   - La escritura NO es un INSERT directo: es la RPC public.fx_insert_rate,
 *     cuya autorizacion por identidad la decide PostgreSQL (lista
 *     public.fx_sync_identity + auth.uid() del JWT verificado).
 *   - La clave secreta queda fuera del proceso: este modulo no la lee.
 * Si las credenciales no estan configuradas, falla cerrado (nunca escribe).
 */

import "server-only";
import type { FxStore, StoredRate } from "./fx-sync";
import { getSupabasePublishableKey, getSupabaseUrl } from "@/lib/auth-config";
import { trimDecimalZeros } from "./intermediary-source";

const SYNC_EMAIL = () => process.env.FX_SYNC_EMAIL || "";
const SYNC_PASSWORD = () => process.env.FX_SYNC_PASSWORD || "";

/** Sesion cacheada brevemente: un cron diario no necesita re-firmar por lectura. */
const TOKEN_TTL_MS = 5 * 60 * 1000;
let cached: { token: string; expiresAt: number } | null = null;

/** Inicio de sesion de la identidad tecnica (mismo flujo que cualquier cliente). */
export async function signInSyncIdentity(): Promise<string> {
  const email = SYNC_EMAIL();
  const password = SYNC_PASSWORD();
  if (!email || !password) throw new Error("FX_SYNC_EMAIL/FX_SYNC_PASSWORD no configuradas en el servidor");
  if (cached && cached.expiresAt > Date.now()) return cached.token;
  const res = await fetch(`${getSupabaseUrl()}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: getSupabasePublishableKey(),
    },
    body: JSON.stringify({ email, password }),
    cache: "no-store",
  });
  if (!res.ok) {
    cached = null;
    throw new Error(`identidad tecnica rechazada (HTTP ${res.status})`);
  }
  const body = (await res.json()) as { access_token?: string };
  if (!body.access_token) {
    cached = null;
    throw new Error("identidad tecnica sin token");
  }
  cached = { token: body.access_token, expiresAt: Date.now() + TOKEN_TTL_MS };
  return cached.token;
}

/** Lecturas autenticadas con la identidad tecnica (SELECT de fx_rates, permitido a authenticated). */
async function restGet(path: string): Promise<{ status: number; body: Record<string, unknown>[] | null }> {
  const res = await fetch(`${getSupabaseUrl()}${path}`, {
    headers: { apikey: getSupabasePublishableKey(), Authorization: `Bearer ${await signInSyncIdentity()}`, Accept: "application/json" },
    cache: "no-store",
  });
  const text = await res.text();
  let body: Record<string, unknown>[] | null = null;
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>[]) : [];
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

/** NUMERIC(30,12) en texto -> texto de dominio (misma normalizacion que el store admin). */
export function parseStoredRateText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  if (!/^\d+(\.\d{1,12})?$/.test(t)) return null;
  const trimmed = trimDecimalZeros(t);
  if (!/^\d+(\.\d{1,8})?$/.test(trimmed)) return null;
  if (Number(trimmed) <= 0) return null;
  return trimmed;
}

export function createFxSyncStore(): FxStore {
  const PAIR = "base_currency=eq.USD&quote_currency=eq.VES";
  const SELECT = "id,effective_date,rate::text";

  return {
    async latest(): Promise<StoredRate | null> {
      const { body } = await restGet(`/rest/v1/fx_rates?select=${encodeURIComponent(SELECT)}&${PAIR}&order=effective_date.desc&limit=1`);
      const row = body?.[0];
      if (!row || typeof row.effective_date !== "string") return null;
      const rateText = parseStoredRateText(row.rate);
      return rateText ? { rateText, effectiveDate: row.effective_date } : null;
    },

    async byDate(effectiveDate: string): Promise<StoredRate | null> {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) return null;
      const { body } = await restGet(`/rest/v1/fx_rates?select=${encodeURIComponent(SELECT)}&${PAIR}&effective_date=eq.${effectiveDate}&limit=1`);
      const row = body?.[0];
      if (!row || typeof row.effective_date !== "string") return null;
      const rateText = parseStoredRateText(row.rate);
      return rateText ? { rateText, effectiveDate: row.effective_date } : null;
    },

    async insert(quote): Promise<{ created: boolean }> {
      const res = await fetch(`${getSupabaseUrl()}/rest/v1/rpc/fx_insert_rate`, {
        method: "POST",
        headers: {
          apikey: getSupabasePublishableKey(),
          Authorization: `Bearer ${await signInSyncIdentity()}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          p_rate_text: quote.rateText,
          p_effective_date: quote.effectiveDate,
          p_source: quote.source,
          p_source_url: quote.sourceUrl ?? null,
        }),
        cache: "no-store",
      });
      const text = await res.text();
      if (res.ok) {
        // La RPC devuelve "insertada" o "sin-cambios" (idempotencia).
        const value = text.trim().replace(/^"|"$/g, "");
        return { created: value === "insertada" };
      }
      // Errores estables de la funcion (P0001/42501): se propagan sin filtrar datos.
      let code = "desconocido";
      try {
        const parsed = JSON.parse(text) as { code?: string; message?: string };
        // La funcion devuelve el codigo estable en `message` (P0001/42501); `code`
        // trae el SQLSTATE. Para el registro, manda el estable.
        code = parsed.message ?? parsed.code ?? "desconocido";
      } catch {
        /* texto plano */
      }
      throw new Error(`fx_insert_rate rechazada (${res.status}, ${code})`);
    },
  };
}
