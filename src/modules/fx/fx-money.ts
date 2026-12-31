import { MAX_MINOR, parseDecimal } from "@/domain/money";

/** Dinero de entrada como BigInt de unidades menores (nunca float). */
function minorBigInt(input: string): bigint | null {
  const n = parseDecimal(input, 2, MAX_MINOR);
  if (n === null) return null;
  return BigInt(Math.round(n));
}

/**
 * Recorta los ceros a la derecha de la parte decimal ("876.797600000000" →
 * "876.7976"). PostgreSQL devuelve NUMERIC(30,12) con SIEMPRE 12 decimales: esos
 * ceros no son precisión añadida y el dominio de entrada sigue siendo 1–8
 * decimales significativos. Sin separador decimal no se toca nada ("1000" es
 * "1000", no "1").
 */
export function trimRateZeros(rateText: string): string {
  const t = rateText.trim();
  const m = /^(\d+)\.(\d+)$/.exec(t);
  if (!m) return t; // sin parte decimal (o incompleta): nada que recortar
  const frac = m[2].replace(/0+$/, "");
  return frac === "" ? m[1] : `${m[1]}.${frac}`;
}

/**
 * Tasa en texto ("36,12345678" o "36.12345678") → { dígitos, escala }.
 * Acepta 1–8 decimales SIGNIFICATIVOS (RATE_DECIMALS), solo dígitos, valor > 0.
 * Los ceros a la derecha que añade NUMERIC(30,12) no cuentan como decimales.
 */
export function parseRateText(input: string): { digits: bigint; scale: number } | null {
  const t = trimRateZeros(input.replace(",", "."));
  const m = /^(\d+)(?:\.(\d{1,8}))?$/.exec(t);
  if (!m) return null;
  const scale = m[2]?.length ?? 0;
  const digits = BigInt(m[1] + (m[2] ?? ""));
  if (digits <= 0n) return null;
  return { digits, scale };
}

const HALF_AWAY = (num: bigint, den: bigint): bigint => {
  const q = num / den;
  const r = num % den;
  const neg = (num < 0n) !== (den < 0n);
  const twice = (r < 0n ? -r : r) * 2n;
  const d = den < 0n ? -den : den;
  if (twice < d) return q;
  if (twice > d) return q + (neg ? -1n : 1n);
  return q + (neg ? -1n : 1n);
};

/** USD (texto) × tasa → céntimos VES exactos. null si la entrada es inválida. */
export function convertUsdToVesMinor(usdInput: string, rateText: string): bigint | null {
  const usd = minorBigInt(usdInput);
  const rate = parseRateText(rateText);
  if (usd === null || rate === null) return null;
  // centimos VES = centavos USD × tasa (mitad fuera de cero).
  const out = HALF_AWAY(usd * rate.digits, 10n ** BigInt(rate.scale));
  if (out > BigInt(MAX_MINOR) || out < -BigInt(MAX_MINOR)) return null;
  return out;
}

/** VES (texto) ÷ tasa → centavos USD exactos. null si inválida. */
export function convertVesToUsdMinor(vesInput: string, rateText: string): bigint | null {
  const ves = minorBigInt(vesInput);
  const rate = parseRateText(rateText);
  if (ves === null || rate === null) return null;
  // usdCents = (vesMinor/100) / rate × 100 = vesMinor / rate
  const exact = HALF_AWAY(ves * 10n ** BigInt(rate.scale), rate.digits);
  if (exact > BigInt(MAX_MINOR) || exact < -BigInt(MAX_MINOR)) return null;
  return exact;
}

/** Tasa para mostrar (recorta ceros, conserva hasta 8 decimales). */
export function formatRate(rateText: string): string | null {
  const r = parseRateText(rateText);
  if (!r) return null;
  const s = r.digits.toString().padStart(r.scale + 1, "0");
  const int = s.slice(0, s.length - r.scale) || "0";
  const dec = (s.slice(s.length - r.scale) || "").replace(/0+$/, "");
  return dec ? `${int},${dec}` : int;
}

// ---------- MULTIMONEDA 01A: conversión con tasa canónica (VES por 1 USD) ----------

/** Redondeo «mitad hacia fuera de cero» sobre BigInt. */
function halfAway(num: bigint, den: bigint): bigint {
  const neg = (num < 0n) !== (den < 0n);
  const n = num < 0n ? -num : num;
  const d = den < 0n ? -den : den;
  const q = n / d;
  return (n % d) * 2n >= d ? (neg ? -q - 1n : q + 1n) : (neg ? -q : q);
}

/**
 * Céntimos USD × tasa (VES por 1 USD) → céntimos VES EXACTOS (BigInt).
 * La orientación es siempre la canónica: tasa = VES por 1 USD.
 */
export function convertUsdMinorToVesMinor(usdMinor: bigint, rateText: string): bigint | null {
  const r = parseRateText(rateText);
  if (!r) return null;
  return halfAway(usdMinor * r.digits, 10n ** BigInt(r.scale));
}

/**
 * Céntimos VES ÷ tasa (VES por 1 USD) → céntimos USD EXACTOS (BigInt).
 * Divide por la tasa canónica: NUNCA multiplica por su inversa.
 */
export function convertVesMinorToUsdMinor(vesMinor: bigint, rateText: string): bigint | null {
  const r = parseRateText(rateText);
  if (!r) return null;
  return halfAway(vesMinor * 10n ** BigInt(r.scale), r.digits);
}

/**
 * Tasa implícita de una transferencia, en la orientación CANÓNICA
 * (VES por 1 USD), independientemente del sentido de la transferencia.
 * Devuelve texto con hasta 8 decimales, o null si los importes no son positivos.
 */
export function impliedCanonicalRate(from: "USD" | "VES", amountMinor: bigint, toAmountMinor: bigint): string | null {
  if (amountMinor <= 0n || toAmountMinor <= 0n) return null;
  const scaled = 10n ** 8n;
  const value = from === "USD"
    ? halfAway(toAmountMinor * scaled, amountMinor) // VES por USD
    : halfAway(amountMinor * scaled, toAmountMinor); // VES por USD (dividiendo)
  if (value <= 0n) return null;
  return formatBigIntRate(value);
}

/** BigInt escalado por 10^8 → texto decimal (recorta ceros, máx. 8 decimales). */
export function formatBigIntRate(value: bigint): string {
  const int = value / 10n ** 8n;
  const frac = value % 10n ** 8n;
  if (frac === 0n) return int.toString();
  const fracStr = frac.toString().padStart(8, "0").replace(/0+$/, "");
  return `${int},${fracStr}`;
}
