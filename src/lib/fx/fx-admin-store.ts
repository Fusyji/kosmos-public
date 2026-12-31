/**
 * Escritura administrativa DIRECTA de tasas FX (bcv 02.4, herramienta del
 * OPERADOR).
 *
 * Los usuarios autenticados solo tienen SELECT sobre fx_rates: esta via es la
 * unica que escribe, y solo desde el servidor. NO se expone nunca al cliente
 * (la clave se lee de variables de entorno sin prefijo NEXT_PUBLIC).
 *
 * La usa el operador para la CARGA MANUAL con evidencia (CLI/scripts). El cron
 * automatico NO la usa: emplea fx-sync-store.ts (identidad tecnica de minimo
 * privilegio) para que la clave de administracion general no viva en el hosting.
 *
 * Principio de menor privilegio: este modulo solo conoce fx_rates. No puede
 * tocar cuentas, movimientos ni ninguna otra tabla financiera.
 */

import "server-only";
import type { FxStore, StoredRate } from "./fx-sync";
import { getSupabaseUrl } from "@/lib/auth-config";
import { trimDecimalZeros } from "./intermediary-source";

/** Clave administrativa: NUNCA versionada, nunca en cliente. */
function adminKey(): string {
  const key = process.env.SUPABASE_SECRET_KEY || "";
  if (!key) throw new Error("SUPABASE_SECRET_KEY no configurada en el servidor");
  return key;
}

/** NUMERIC(30,12) en texto -> texto de dominio (recorta ceros, valida 1–8 decimales). */
export function parseStoredRateText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  if (!/^\d+(\.\d{1,12})?$/.test(t)) return null;
  const trimmed = trimDecimalZeros(t);
  if (!/^\d+(\.\d{1,8})?$/.test(trimmed)) return null; // precision fuera del dominio
  if (Number(trimmed) <= 0) return null;
  return trimmed;
}

type RestRow = Record<string, unknown>;

async function restGet(path: string): Promise<{ status: number; body: RestRow[] | null }> {
  const res = await fetch(`${getSupabaseUrl()}${path}`, {
    headers: { apikey: adminKey(), Accept: "application/json" },
    cache: "no-store",
  });
  const text = await res.text();
  let body: RestRow[] | null = null;
  try {
    body = text ? (JSON.parse(text) as RestRow[]) : [];
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

export function createFxAdminStore(): FxStore {
  const PAIR = "base_currency=eq.USD&quote_currency=eq.VES";
  const SELECT = "id,effective_date,rate::text";

  return {
    async latest(): Promise<StoredRate | null> {
      const { body } = await restGet(`/rest/v1/fx_rates?select=${encodeURIComponent(SELECT)}&${PAIR}&order=effective_date.desc&limit=1`);
      const row = body?.[0];
      if (!row || typeof row.effective_date !== "string") return null;
      const rateText = parseStoredRateText(row.rate);
      if (!rateText) return null; // tasa almacenada ilegible: se trata como ausente, nunca se adivina
      return { rateText, effectiveDate: row.effective_date };
    },

    async byDate(effectiveDate: string): Promise<StoredRate | null> {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) return null;
      const { body } = await restGet(`/rest/v1/fx_rates?select=${encodeURIComponent(SELECT)}&${PAIR}&effective_date=eq.${effectiveDate}&limit=1`);
      const row = body?.[0];
      if (!row || typeof row.effective_date !== "string") return null;
      const rateText = parseStoredRateText(row.rate);
      if (!rateText) return null;
      return { rateText, effectiveDate: row.effective_date };
    },

    async insert(quote): Promise<{ created: boolean }> {
      const row = {
        id: crypto.randomUUID(),
        base_currency: "USD",
        quote_currency: "VES",
        rate: quote.rateText, // TEXTO exacto: PostgREST lo castea a NUMERIC sin pasar por float
        effective_date: quote.effectiveDate,
        source: quote.source,
        source_url: quote.sourceUrl,
        verification_method: "automatico-tercero",
      };
      const res = await fetch(`${getSupabaseUrl()}/rest/v1/fx_rates`, {
        method: "POST",
        headers: {
          apikey: adminKey(),
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify([row]),
        cache: "no-store",
      });
      if (res.status === 201 || res.status === 200) return { created: true };
      const text = await res.text().catch(() => "");
      // Duplicado (unique base,quote,fecha) => ya existia: idempotencia, no error.
      if (res.status === 409 || (res.status >= 400 && /duplicate|unique|already exists|fx_rates_base/i.test(text))) {
        return { created: false };
      }
      throw new Error(`escritura administrativa rechazada (HTTP ${res.status})`);
    },
  };
}
