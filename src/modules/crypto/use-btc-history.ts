"use client";

import { useEffect, useState } from "react";
import { parseKlines, RANGES, type Candle, type RangeKey } from "./btc-history";

const REFRESH_MS = 60_000;

type Result = { range: RangeKey; candles: Candle[] | null };

/** Velas BTC/USDT del rango elegido (Binance, API pública); se refrescan cada minuto. */
export function useBtcHistory(range: RangeKey): { candles: Candle[] | null; loading: boolean; error: boolean } {
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    const { interval, limit } = RANGES.find((r) => r.key === range)!;
    const load = async () => {
      try {
        const res = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=${interval}&limit=${limit}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error(String(res.status));
        const candles = parseKlines(await res.json());
        if (candles.length === 0) throw new Error("vacío");
        setResult({ range, candles });
      } catch {
        // Un fallo en un refresco conserva el gráfico anterior; solo el primero muestra error.
        if (!ctrl.signal.aborted) setResult((prev) => (prev?.range === range && prev.candles ? prev : { range, candles: null }));
      }
    };
    void load();
    const id = setInterval(load, REFRESH_MS);
    return () => {
      ctrl.abort();
      clearInterval(id);
    };
  }, [range]);

  // Mientras llega el primer dato del rango nuevo, el resultado anterior no cuenta.
  const current = result?.range === range ? result : null;
  return { candles: current?.candles ?? null, loading: current === null, error: current !== null && current.candles === null };
}
