import { describe, expect, it } from "vitest";
import { parseExtras, summaryCurrencies } from "@/domain/summary-currencies";

describe("monedas del resumen", () => {
  it("por defecto solo VES, USDT y BTC (más la principal)", () => {
    expect(summaryCurrencies("USDT", [])).toEqual(["VES", "USDT", "BTC"]);
    expect(summaryCurrencies("USD", [])).toEqual(["USD", "VES", "USDT", "BTC"]);
  });
  it("USD y ARS aparecen solo si se activan", () => {
    expect(summaryCurrencies("USDT", ["ARS"])).toEqual(["VES", "USDT", "ARS", "BTC"]);
  });
  it("ignora valores guardados inválidos", () => {
    expect(parseExtras('["ARS","EUR","VES"]')).toEqual(["ARS"]);
    expect(parseExtras("no-json")).toEqual([]);
    expect(parseExtras('{"a":1}')).toEqual([]);
  });
});
