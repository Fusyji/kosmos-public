import { describe, expect, it } from "vitest";
import { parseKlines, rangeStats, RANGES } from "@/modules/crypto/btc-history";

// [openTime, open, high, low, close, volume, ...] como responde /api/v3/klines
const row = (t: number, high: string, low: string, close: string) => [t, "0", high, low, close, "1", t + 1, "0", 1, "0", "0", "0"];

describe("histórico BTC (velas de Binance)", () => {
  it("convierte high/low/close a centavos de USDT", () => {
    expect(parseKlines([row(1000, "78285.00000000", "77517.20000000", "77893.02000000")])).toEqual([
      { t: 1000, close: 7_789_302, high: 7_828_500, low: 7_751_720 },
    ]);
  });

  it("descarta filas ilegibles sin inventar valores", () => {
    const ok = row(1, "10.00000000", "9.00000000", "9.50000000");
    expect(parseKlines([ok, ["x"], null, row(2, "abc", "9", "9")])).toHaveLength(1);
    expect(parseKlines({ code: -1121 })).toEqual([]);
  });

  it("rangeStats: máximo, mínimo y variación del rango", () => {
    const c = parseKlines([row(1, "110.00000000", "90.00000000", "100.00000000"), row(2, "130.00000000", "95.00000000", "120.00000000")]);
    expect(rangeStats(c)).toEqual({ high: 13_000, low: 9_000, first: 10_000, last: 12_000, changePct: 20 });
    expect(rangeStats([])).toBeNull();
  });

  it("define los cuatro rangos pedidos con límite acotado", () => {
    expect(RANGES.map((r) => r.key)).toEqual(["dia", "semana", "mes", "anio"]);
    for (const r of RANGES) expect(r.limit).toBeLessThanOrEqual(1000); // tope de Binance por petición
  });
});
