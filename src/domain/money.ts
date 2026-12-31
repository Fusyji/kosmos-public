import type { Currency, MoneyMap } from "./types";

// ---- Conceptos (no se mezclan) ------------------------------------------------
// Importe monetario ........ entero en unidades menores de UNA moneda (CURRENCY_DECIMALS).
// Cantidad de un activo .... entero en unidades atómicas de 10^-QTY_DECIMALS (no es dinero).
// Precio unitario .......... importe monetario por 1 unidad entera del activo.
// Tasa de conversión ....... decimal en texto (hasta RATE_DECIMALS); solo la introduce el usuario.
// Valor de una posición .... importe monetario = cantidad × precio, redondeado una sola vez.

/** Decimales por moneda. Añadir una moneda = una línea aquí + su código en types.ts. */
export const CURRENCY_DECIMALS: Record<Currency, number> = { USD: 2, VES: 2, USDT: 2, ARS: 2, BTC: 8 };
export const QTY_DECIMALS = 8;
export const RATE_DECIMALS = 8;

/** Tope por importe (10^12 unidades menores): la suma de miles de importes sigue siendo segura. */
export const MAX_MINOR = 1_000_000_000_000;
/** Tope de cantidad: 10^15 atómicas = 10 millones de unidades con 8 decimales. */
export const MAX_QTY = 1_000_000_000_000_000;

const pow10 = (n: number) => 10n ** BigInt(n);

/**
 * Texto del usuario -> entero escalado por 10^decimals, sin floating point.
 * Acepta "12", "12,5", "1.234,56", "1,234.56". Rechaza negativos, exceso de decimales y valores > max.
 */
export function parseDecimal(input: string, decimals: number, max: number): number | null {
  let s = input.trim().replace(/\s/g, "");
  if (!s) return null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) {
    // El último separador es el decimal; el otro, de miles.
    const dec = lastComma > lastDot ? "," : ".";
    const thousands = dec === "," ? "." : ",";
    s = s.split(thousands).join("").replace(dec, ".");
  } else if (lastComma >= 0) {
    s = s.replace(",", ".");
    if (s.split(".").length > 2) return null;
  } else if (decimals < 3 && /^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, ""); // "1.234" => miles (3 decimales no caben); "0.125" NO es miles
  }
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m || (m[2] ?? "").length > decimals) return null;
  const big = BigInt(m[1]) * pow10(decimals) + BigInt((m[2] ?? "").padEnd(decimals, "0") || "0");
  return big > BigInt(max) ? null : Number(big);
}

export const parseMoney = (input: string, currency: Currency) => parseDecimal(input, CURRENCY_DECIMALS[currency], MAX_MINOR);
export const parseQuantity = (input: string) => parseDecimal(input, QTY_DECIMALS, MAX_QTY);
/** Compatibilidad: importes de 2 decimales. */
export const parseAmount = (input: string, decimals = 2) => parseDecimal(input, decimals, MAX_MINOR);

/** Entero escalado -> "12.50" (editable, sin separadores de miles). */
export function scaledToInput(value: number, decimals: number, trim = false): string {
  const abs = Math.abs(value);
  const s = String(abs).padStart(decimals + 1, "0");
  const int = decimals ? s.slice(0, -decimals) : s;
  let frac = decimals ? s.slice(-decimals) : "";
  if (trim) frac = frac.replace(/0+$/, "");
  return `${value < 0 ? "-" : ""}${int}${frac ? `.${frac}` : ""}`;
}
export const minorToInput = (minor: number, currency: Currency = "USD") => scaledToInput(minor, CURRENCY_DECIMALS[currency]);
export const quantityToInput = (q: number) => scaledToInput(q, QTY_DECIMALS, true);

const SYMBOL: Record<Currency, string> = { USD: "$", VES: "Bs. ", USDT: "USDT ", ARS: "ARS ", BTC: "₿ " };
const nfCache = new Map<string, Intl.NumberFormat>();
function nf(min: number, max: number, locale = "es-ES") {
  const key = `${locale}-${min}-${max}`;
  let f = nfCache.get(key);
  if (!f) nfCache.set(key, (f = new Intl.NumberFormat(locale, { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: "always" })));
  return f;
}
// Intl acepta decimales como string: sin división en coma flotante.
const fmtScaled = (abs: number, decimals: number, trim: boolean, locale = "es-ES") =>
  nf(trim ? 0 : decimals, decimals, locale).format(scaledToInput(abs, decimals) as `${number}`);

export type MoneyFormatOptions = { locale?: string; currencyDisplay?: "symbol" | "code" };

/** Formato de UI con código ISO; el modo símbolo queda para compatibilidad de exportaciones. */
export function formatMoney(minor: number, currency: Currency, options: MoneyFormatOptions = {}): string {
  const { locale = "es-ES", currencyDisplay = "symbol" } = options;
  const sign = minor < 0 ? (currencyDisplay === "code" ? "−" : "-") : "";
  const amount = fmtScaled(Math.abs(minor), CURRENCY_DECIMALS[currency], false, locale);
  return currencyDisplay === "code"
    ? `${sign}${currency} ${amount}`
    : `${sign}${SYMBOL[currency]}${amount}`;
}
/** Cantidad de un activo, sin ceros finales ("0,05234"). */
export const formatQuantity = (q: number) => fmtScaled(q, QTY_DECIMALS, true);

/** Solo para ejes de gráficos (presentación, no cálculo). */
export function formatCompact(minor: number, currency: Currency = "USD"): string {
  return new Intl.NumberFormat("es-ES", { notation: "compact", maximumFractionDigits: 1 }).format(minor / 10 ** CURRENCY_DECIMALS[currency]);
}

/** round(a × b ÷ c) exacto (BigInt), mitad hacia fuera de cero. Lanza si el resultado no es entero seguro. */
export function mulDiv(a: number, b: number, c: number): number {
  if (c === 0) throw new RangeError("División por cero");
  const num = BigInt(a) * BigInt(b);
  const den = BigInt(c);
  const neg = num < 0n !== den < 0n;
  const n = num < 0n ? -num : num;
  const d = den < 0n ? -den : den;
  let q = n / d;
  if ((n % d) * 2n >= d) q += 1n;
  const res = neg ? -q : q;
  if (res > BigInt(Number.MAX_SAFE_INTEGER) || res < -BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError("Resultado fuera de rango seguro");
  return Number(res);
}

/** Valor de una posición: cantidad atómica × precio unitario (minor por unidad entera). */
export const positionValue = (quantity: number, unitPrice: number) => mulDiv(quantity, unitPrice, 10 ** QTY_DECIMALS);
/** Precio unitario implícito de una posición: valor ÷ cantidad. */
export const impliedUnitPrice = (value: number, quantity: number) => mulDiv(value, 10 ** QTY_DECIMALS, quantity);

const parseRate = (rate: string): bigint | null => {
  const v = parseDecimal(rate, RATE_DECIMALS, Number.MAX_SAFE_INTEGER);
  return v && v > 0 ? BigInt(v) : null;
};

/**
 * Convierte con una tasa EXPLÍCITA (unidades de `to` por 1 unidad de `from`, p. ej. "36,5").
 * La app nunca decide una tasa por su cuenta; solo aplica la que se le entrega.
 */
export function convertMinor(amount: number, from: Currency, to: Currency, rate: string): number | null {
  const r = parseRate(rate);
  if (r === null) return null;
  const num = BigInt(amount) * r * pow10(CURRENCY_DECIMALS[to]);
  const den = pow10(RATE_DECIMALS + CURRENCY_DECIMALS[from]);
  return Number((num * 2n + den) / (den * 2n));
}

/** Tasa implícita de un movimiento ya hecho: lo recibido ÷ lo enviado (texto, hasta 8 decimales). Informativa. */
export function impliedRate(amount: number, from: Currency, toAmount: number, to: Currency): string | null {
  if (amount <= 0 || toAmount <= 0) return null;
  const scaled = (BigInt(toAmount) * pow10(CURRENCY_DECIMALS[from] + RATE_DECIMALS)) / (BigInt(amount) * pow10(CURRENCY_DECIMALS[to]));
  return scaledToInput(Number(scaled), RATE_DECIMALS, true);
}

export function addToMap(map: MoneyMap, currency: Currency, minor: number): void {
  map[currency] = (map[currency] ?? 0) + minor;
}

export const HIDDEN = "••••";
