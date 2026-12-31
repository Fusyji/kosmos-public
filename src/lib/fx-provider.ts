/**
 * Proveedor de tasas USD/VES intercambiable.
 *
 * Procedencias (nunca confundirlas):
 *  - "manual-operador"     → tasa cargada por el operador CON evidencia (captura del BCV).
 *  - "automatico-tercero"  → tasa obtenida automaticamente por un INTERMEDIARIO
 *                            (bcv.today / dolarapi). NO es verificacion directa del BCV:
 *                            puede atrasarse. Se muestra como tal en la app.
 *  - "automatico-verificado" → reservado SOLO para lectura directa y verificada del
 *                            sitio oficial del BCV (hoy bloqueada por TLS). Nunca la
 *                            atribuye un intermediario.
 *
 * La tasa manual jamas se presenta como verificada automaticamente, y una
 * automatica jamas se presenta como verificacion oficial.
 */

export type FxQuoteInput = {
  base: "USD";
  quote: "VES";
  /** Decimal exacto en texto ("36,12345678" o "36.12345678", 1–8 decimales). */
  rateText: string;
  /** Fecha valor (puede ser futura si es la proxima vigencia publicada). */
  effectiveDate: string;
  /** Fecha de publicacion si se conoce; si no, undefined (no inventarla). */
  publishedAt?: string;
  source: string;
  sourceUrl?: string;
  /** Verificacion por operador: OBLIGATORIA en carga manual. En el flujo
   *  automatico no existe verificacion por operador: se omite (nunca se finge). */
  verifiedAt?: string;
};

export type FxRateNormalized = {
  base: "USD";
  quote: "VES";
  rateText: string;
  effectiveDate: string;
  publishedAt?: string;
  source: string;
  sourceUrl?: string;
  verificationMethod: "manual-operador" | "automatico-tercero" | "automatico-verificado";
};

export interface FxProvider {
  readonly id: string;
  readonly verificationMethod: FxRateNormalized["verificationMethod"];
  normalize(input: FxQuoteInput): FxRateNormalized;
}

const RATE_RE = /^(\d+)(?:[.,](\d{1,8}))?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function checkRate(rateText: string): string {
  const m = RATE_RE.exec(rateText.trim().replace(",", "."));
  if (!m) throw new Error("Tasa con formato invalido (se esperan hasta 8 decimales).");
  const digits = BigInt(m[1] + (m[2] ?? ""));
  if (digits <= 0n) throw new Error("La tasa debe ser positiva.");
  const dec = (m[2] ?? "").replace(/0+$/, "");
  return dec ? `${m[1]},${dec}` : m[1];
}

function checkDate(v: string, campo: string): string {
  if (!DATE_RE.test(v)) throw new Error(`${campo} con formato invalido (AAAA-MM-DD).`);
  return v;
}

export const ManualFxProvider: FxProvider = {
  id: "manual",
  verificationMethod: "manual-operador",
  normalize(input: FxQuoteInput): FxRateNormalized {
    if (input.base !== "USD" || input.quote !== "VES") throw new Error("Solo se admite USD/VES en esta fase.");
    if (!input.source.trim()) throw new Error("La fuente oficial es obligatoria.");
    if (!input.verifiedAt?.trim()) throw new Error("La carga manual exige el momento de verificacion del operador.");
    return {
      base: "USD",
      quote: "VES",
      rateText: checkRate(input.rateText),
      effectiveDate: checkDate(input.effectiveDate, "Fecha valor"),
      publishedAt: input.publishedAt ? checkDate(input.publishedAt, "Fecha de publicacion") : undefined,
      source: input.source.trim(),
      sourceUrl: input.sourceUrl?.trim() || undefined,
      verificationMethod: "manual-operador",
    };
  },
};

/**
 * Proveedor AUTOMATICO por intermediario (bcv 02.4).
 * No inventa fecha de publicacion ni momento de verificacion: si el
 * intermediario no declara la publicacion oficial del BCV, publishedAt queda
 * undefined. La procedencia queda registrada como "automatico-tercero".
 */
export const IntermediaryFxProvider: FxProvider = {
  id: "intermediario",
  verificationMethod: "automatico-tercero",
  normalize(input: FxQuoteInput): FxRateNormalized {
    if (input.base !== "USD" || input.quote !== "VES") throw new Error("Solo se admite USD/VES en esta fase.");
    if (!input.source.trim()) throw new Error("El intermediario debe identificarse como fuente.");
    if (!input.sourceUrl?.trim()) throw new Error("El intermediario debe declarar su URL.");
    return {
      base: "USD",
      quote: "VES",
      rateText: checkRate(input.rateText),
      effectiveDate: checkDate(input.effectiveDate, "Fecha valor"),
      publishedAt: input.publishedAt ? checkDate(input.publishedAt, "Fecha de publicacion") : undefined,
      source: input.source.trim(),
      sourceUrl: input.sourceUrl!.trim(),
      verificationMethod: "automatico-tercero",
    };
  },
};

/**
 * Reservado para lectura directa del BCV con HTTPS verificado (hoy bloqueada
 * por TLS del sitio oficial). Se mantiene el stub para no dejar el valor
 * "automatico-verificado" al alcance de un intermediario.
 */
export const BcvDirectProvider: FxProvider = {
  id: "bcv-directo",
  verificationMethod: "automatico-verificado",
  normalize(): FxRateNormalized {
    throw new Error("Proveedor directo no disponible: el sitio oficial no ofrece HTTPS verificado.");
  },
};
