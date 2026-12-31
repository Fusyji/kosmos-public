import { toMinor } from "./use-btc-price";

/** Rangos del gráfico: cada uno pide a Binance velas de un intervalo distinto (≈ 150–365 puntos). */
export const RANGES = [
  { key: "dia", label: "Día", interval: "5m", limit: 288, detail: "últimas 24 horas" },
  { key: "semana", label: "Semana", interval: "1h", limit: 168, detail: "últimos 7 días" },
  { key: "mes", label: "Mes", interval: "4h", limit: 180, detail: "últimos 30 días" },
  { key: "anio", label: "Año", interval: "1d", limit: 365, detail: "últimos 12 meses" },
] as const;
export type RangeKey = (typeof RANGES)[number]["key"];

/** Una vela: cierre, máximo y mínimo en centavos de USDT. */
export type Candle = { t: number; close: number; high: number; low: number };

/** Respuesta de /api/v3/klines -> velas. Descarta filas ilegibles en vez de inventar valores. */
export function parseKlines(raw: unknown): Candle[] {
  if (!Array.isArray(raw)) return [];
  const out: Candle[] = [];
  for (const row of raw) {
    if (!Array.isArray(row) || typeof row[0] !== "number") continue;
    const high = toMinor(row[2]);
    const low = toMinor(row[3]);
    const close = toMinor(row[4]);
    if (high === null || low === null || close === null) continue;
    out.push({ t: row[0], close, high, low });
  }
  return out;
}

export type RangeStats = { high: number; low: number; first: number; last: number; changePct: number | null };

/** Máximo, mínimo y variación del rango (la variación es solo de presentación). */
export function rangeStats(candles: readonly Candle[]): RangeStats | null {
  if (candles.length === 0) return null;
  const first = candles[0].close;
  const last = candles[candles.length - 1].close;
  return {
    high: Math.max(...candles.map((c) => c.high)),
    low: Math.min(...candles.map((c) => c.low)),
    first,
    last,
    changePct: first > 0 ? ((last - first) / first) * 100 : null,
  };
}
