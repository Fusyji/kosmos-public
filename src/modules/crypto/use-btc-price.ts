"use client";

import { useEffect, useState } from "react";
import { mulDiv, parseDecimal, parseQuantity } from "@/domain/money";

/** Precio de 1 BTC en USDT como importe menor (centavos de USDT); máx./mín./volumen son de las últimas 24 h. */
export type BtcPrice = {
  priceMinor: number;
  openMinor: number;
  highMinor: number | null;
  lowMinor: number | null;
  /** Volumen de 24 h en BTC (unidades de 10^-8). */
  volumeQty: number | null;
  updatedAt: number;
};
export type PriceStatus = "connecting" | "live" | "polling" | "offline";

const WS_URL = "wss://data-stream.binance.vision/ws/btcusdt@miniTicker";
const REST_URL = "https://data-api.binance.vision/api/v3/ticker/24hr?symbol=BTCUSDT";
const POLL_MS = 10_000;
const RETRY_MS = 5_000;

/** Texto con hasta 8 decimales ("67123.45000000") -> centavos, redondeado una sola vez. */
export const toMinor = (v: unknown): number | null => {
  if (typeof v !== "string") return null;
  const scaled = parseDecimal(v, 8, Number.MAX_SAFE_INTEGER);
  return scaled === null ? null : mulDiv(scaled, 1, 10 ** 6);
};

/**
 * Cotización BTC/USDT del mercado (Binance, API pública): WebSocket en tiempo real y,
 * si se corta, consulta REST cada 10 s mientras reintenta la conexión.
 */
export function useBtcPrice(): { price: BtcPrice | null; status: PriceStatus } {
  const [price, setPrice] = useState<BtcPrice | null>(null);
  const [status, setStatus] = useState<PriceStatus>("connecting");

  useEffect(() => {
    let alive = true;
    let ws: WebSocket | null = null;
    let poll: ReturnType<typeof setInterval> | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const apply = (last: unknown, open: unknown, high: unknown, low: unknown, volume: unknown) => {
      const priceMinor = toMinor(last);
      const openMinor = toMinor(open);
      if (!alive || priceMinor === null || openMinor === null) return;
      setPrice({
        priceMinor,
        openMinor,
        highMinor: toMinor(high),
        lowMinor: toMinor(low),
        // Los extras nunca invalidan el precio: si no se pueden leer, simplemente no se muestran.
        volumeQty: typeof volume === "string" ? parseQuantity(volume) : null,
        updatedAt: Date.now(),
      });
    };
    const stopPolling = () => {
      clearInterval(poll);
      poll = undefined;
    };
    const fetchOnce = async () => {
      try {
        const res = await fetch(REST_URL, { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const j = (await res.json()) as { lastPrice?: unknown; openPrice?: unknown; highPrice?: unknown; lowPrice?: unknown; volume?: unknown };
        apply(j.lastPrice, j.openPrice, j.highPrice, j.lowPrice, j.volume);
        if (alive) setStatus("polling");
      } catch {
        if (alive) setStatus("offline");
      }
    };
    const connect = () => {
      if (!alive) return;
      ws = new WebSocket(WS_URL);
      ws.onopen = () => stopPolling();
      ws.onmessage = (e) => {
        try {
          const m = JSON.parse(String(e.data)) as { c?: unknown; o?: unknown; h?: unknown; l?: unknown; v?: unknown };
          apply(m.c, m.o, m.h, m.l, m.v);
          if (alive) setStatus("live");
        } catch {
          /* mensaje ilegible: se ignora */
        }
      };
      ws.onclose = () => {
        if (!alive) return;
        if (!poll) {
          void fetchOnce();
          poll = setInterval(fetchOnce, POLL_MS);
        }
        retry = setTimeout(connect, RETRY_MS);
      };
    };
    connect();

    return () => {
      alive = false;
      stopPolling();
      clearTimeout(retry);
      ws?.close();
    };
  }, []);

  return { price, status };
}
