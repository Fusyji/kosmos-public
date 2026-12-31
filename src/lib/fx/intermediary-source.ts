/**
 * Fuentes automaticas de la tasa BCV via INTERMEDIARIOS (bcv 02.4).
 *
 * REGLAS (todas verificables en pruebas):
 *  - HTTPS con validacion ESTRICTA: se usa fetch global con el agente TLS por
 *    defecto de Node. No existe aqui ningun agente, opcion rejectUnauthorized
 *    ni forma de desactivar la verificacion de certificados.
 *  - La tasa se extrae del TEXTO CRUDO de la respuesta (regex), nunca del
 *    float ya parseado: un numero JSON convertido a double puede perder
 *    digitos. El valor valida como decimal de 1–8 decimales (dominio).
 *  - La moneda debe ser explicita (USD) y la fuente debe declararse "oficial".
 *  - La fecha valor se exige; si el intermediario no la declara, la consulta
 *    se descarta (no se infiere).
 *  - Toda respuesta invalida, vacia o con error HTTP/TLS se descarta; nunca se
 *    escribe ante la duda.
 *
 * Un intermediario NO es el BCV: su procedencia se registra como
 * "automatico-tercero" y puede ir por detras de la publicacion oficial
 * (observado el 12/10/2026: ambos devolvian la tasa del 09/10 mientras el BCV
 * ya publicaba la del 13/10).
 */

export type IntermediaryId = "bcv-today" | "ve-dolarapi";

import type { SyncQuote } from "./fx-sync";

/** Forma minima de fetch necesaria: la comunica el entorno (real o de prueba). */
export type Fetcher = (
  url: string,
  init: { signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export type FetchedQuote = {
  /** Decimal exacto en texto, tal como lo declaro el intermediario. */
  rateText: string;
  effectiveDate: string;
};

export type FetchOutcome = {
  providerId: IntermediaryId;
  quote?: FetchedQuote;
  /** Codigo de error estable (sin secretos ni detalle sensible). */
  error?:
    | "http"
    | "tls"
    | "red"
    | "formato"
    | "moneda"
    | "sin-datos"
    | "timeout";
};

type IntermediarySpec = {
  id: IntermediaryId;
  url: string;
  /** Nombre con el que se registra la procedencia. */
  source: string;
};

/** Orden = prioridad: bcv.today declara fecha valor explicita y expone /status. */
export const INTERMEDIARIES: readonly IntermediarySpec[] = [
  { id: "bcv-today", url: "https://bcv.today/api/v1/rate.json", source: "bcv.today" },
  { id: "ve-dolarapi", url: "https://ve.dolarapi.com/v1/dolares/oficial", source: "ve.dolarapi" },
];

export const FETCH_TIMEOUT_MS = 10_000;

/** Clasifica el fallo sin filtrar contenido sensible (solo el tipo). */
export function classifyFetchError(error: unknown): FetchOutcome["error"] {
  const msg = error instanceof Error ? error.message : String(error);
  if (/timed? ?out|abort/i.test(msg)) return "timeout";
  if (/ssl|tls|certificate|self.signed|unable to verify|CERT_/i.test(msg)) return "tls";
  return "red";
}

/** Decimal 1–8 decimales en texto crudo (del cuerpo de respuesta, no de un float). */
const RAW_DECIMAL = /"USD"\s*:\s*"?(\d+(?:\.\d{1,12})?)"?/;
const BCV_EFFECTIVE = /"effective_date"\s*:\s*"(\d{4}-\d{2}-\d{2})"/;
const DOLAPI_AVG = /"promedio"\s*:\s*"?(\d+(?:\.\d{1,12})?)"?/;
const DOLAPI_UPDATED = /"fechaActualizacion"\s*:\s*"(\d{4}-\d{2}-\d{2})T/;
const DOLAPI_USD = /"moneda"\s*:\s*"USD"/;
const DOLAPI_OFICIAL = /"fuente"\s*:\s*"oficial"/;
const DECIMAL_RE = /^\d+(\.\d{1,8})?$/;

/** Recorta ceros finales del texto decimal (827.79760000 -> "827.7976..."). */
export function trimDecimalZeros(text: string): string {
  if (!text.includes(".")) return text;
  return text.replace(/0+$/, "").replace(/\.$/, "");
}

function parseQuote(providerId: IntermediaryId, body: string): FetchedQuote | null {
  if (!body.trim()) return null;
  if (providerId === "bcv-today") {
    const rate = RAW_DECIMAL.exec(body);
    const eff = BCV_EFFECTIVE.exec(body);
    if (!rate || !eff) return null;
    const rateText = trimDecimalZeros(rate[1]);
    if (!DECIMAL_RE.test(rateText)) return null;
    return { rateText, effectiveDate: eff[1] };
  }
  // ve.dolarapi: exige USD explicito y fuente "oficial".
  if (!DOLAPI_USD.test(body) || !DOLAPI_OFICIAL.test(body)) return null;
  const avg = DOLAPI_AVG.exec(body);
  const upd = DOLAPI_UPDATED.exec(body);
  if (!avg || !upd) return null;
  const rateText = trimDecimalZeros(avg[1]);
  if (!DECIMAL_RE.test(rateText)) return null;
  return { rateText, effectiveDate: upd[1] };
}

/** Consulta un intermediario. Nunca lanza: devuelve el motivo del descarte. */
export async function fetchOne(spec: IntermediarySpec, fetcher: Fetcher, signal: AbortSignal): Promise<FetchOutcome> {
  let response: Awaited<ReturnType<Fetcher>>;
  try {
    response = await fetcher(spec.url, { signal });
  } catch (error) {
    return { providerId: spec.id, error: classifyFetchError(error) };
  }
  if (!response.ok) return { providerId: spec.id, error: "http" };
  let body: string;
  try {
    body = await response.text();
  } catch {
    return { providerId: spec.id, error: "formato" };
  }
  const quote = parseQuote(spec.id, body);
  if (!quote) return { providerId: spec.id, error: "formato" };
  if (quote.rateText === "0") return { providerId: spec.id, error: "sin-datos" };
  return { providerId: spec.id, quote };
}

/** Consulta todos los intermediarios configurados (en orden de prioridad). */
export async function fetchIntermediaryQuotes(fetcher: Fetcher = defaultFetcher): Promise<FetchOutcome[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("timeout")), FETCH_TIMEOUT_MS);
  try {
    return await Promise.all(INTERMEDIARIES.map((spec) => fetchOne(spec, fetcher, controller.signal)));
  } finally {
    clearTimeout(timer);
  }
}

/** Procedencia registrada de cada intermediario: jamas se llama "BCV" a secas. */
export const SOURCE_REGISTRY: Record<IntermediaryId, { source: string; sourceUrl: string }> = {
  "bcv-today": { source: "bcv.today", sourceUrl: "https://bcv.today/api/v1/rate.json" },
  "ve-dolarapi": { source: "ve.dolarapi", sourceUrl: "https://ve.dolarapi.com/v1/dolares/oficial" },
};

/** Resultados de los adaptadores -> cotizaciones validas para el servicio (descarta fallos). */
export function outcomesToSyncQuotes(outcomes: FetchOutcome[], quotes: SyncQuote[] = []): SyncQuote[] {
  for (const outcome of outcomes) {
    const meta = SOURCE_REGISTRY[outcome.providerId];
    if (outcome.quote && meta) {
      quotes.push({
        providerId: outcome.providerId,
        source: meta.source,
        sourceUrl: meta.sourceUrl,
        rateText: outcome.quote.rateText,
        effectiveDate: outcome.quote.effectiveDate,
      });
    }
  }
  return quotes;
}

/** Fetch real: valida TLS por defecto (sin agentes ni opciones inseguras). */
export const defaultFetcher: Fetcher = (url, { signal }) =>
  fetch(url, {
    signal,
    headers: { Accept: "application/json", "User-Agent": "KOSMOS-fx-sync/1" },
    cache: "no-store",
    // "error" no existe en Cloudflare Workers (lanza al instante). Con "manual"
    // una redireccion llega como 3xx, response.ok es false y fetchOne la descarta.
    redirect: "manual",
  }) as Promise<{ ok: boolean; status: number; text(): Promise<string> }>;
