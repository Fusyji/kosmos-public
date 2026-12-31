import { describe, expect, it } from "vitest";
import {
  convertMinor, formatMoney, formatQuantity, impliedRate, impliedUnitPrice, minorToInput, mulDiv, parseAmount, parseDecimal,
  parseMoney, parseQuantity, positionValue, quantityToInput, scaledToInput, MAX_MINOR,
} from "@/domain/money";
import { availableByCurrency } from "@/domain/calculations";
import { base, tx, withTx } from "./helpers";

describe("parseo de importes (sin floating point)", () => {
  it("caso real que fallaba: 0.125 / 0.500 NO se interpretan como miles", () => {
    expect(parseAmount("0.125")).toBeNull(); // 3 decimales: no cabe en 2
    expect(parseAmount("0.500")).toBeNull();
    expect(parseAmount("0.5")).toBe(50);
    expect(parseAmount("0,05")).toBe(5);
  });
  it("separadores de miles y decimales", () => {
    expect(parseAmount("12")).toBe(1200);
    expect(parseAmount("12,5")).toBe(1250);
    expect(parseAmount("1.234,56")).toBe(123456);
    expect(parseAmount("1,234.56")).toBe(123456);
    expect(parseAmount("1.234")).toBe(123400);
    expect(parseAmount("12.345.678")).toBe(1234567800);
    expect(parseAmount("19.99")).toBe(1999);
    expect(parseAmount("0")).toBe(0);
  });
  it("0.1 + 0.2 === 0.3 en unidades menores", () => {
    expect(parseAmount("0.1")! + parseAmount("0.2")!).toBe(parseAmount("0.3"));
  });
  it("rechaza entradas inválidas", () => {
    for (const bad of ["", " ", "abc", "-5", "+5", "1.234,567", "12.345,6,7", "1e3", "NaN", "Infinity", "1,,2", "0x10", "9".repeat(20)]) expect(parseAmount(bad)).toBeNull();
  });
  it("valores extremos: tope por importe", () => {
    expect(parseAmount("10000000000")).toBe(MAX_MINOR); // 10 mil millones exactos
    expect(parseAmount("10000000000,01")).toBeNull();
    expect(parseAmount("90071992547409.91")).toBeNull(); // antes se aceptaba (MAX_SAFE_INTEGER)
    expect(parseMoney("1", "USD")).toBe(100);
  });
  it("decimales configurables por moneda (extensible)", () => {
    expect(parseDecimal("1.5", 0, 1e9)).toBeNull();
    expect(parseDecimal("1.000", 0, 1e9)).toBe(1000); // miles
    expect(parseDecimal("1.234", 3, 1e9)).toBe(1234); // con 3 decimales es decimal, no miles
    expect(parseDecimal("0,12345678", 8, 1e12)).toBe(12345678);
    expect(scaledToInput(12345678, 8, true)).toBe("0.12345678");
    expect(scaledToInput(5, 2)).toBe("0.05");
    expect(scaledToInput(-1250, 2)).toBe("-12.50");
    expect(minorToInput(123456, "VES")).toBe("1234.56");
  });
});

describe("cantidades de activos (no son dinero)", () => {
  it("hasta 8 decimales exactos", () => {
    expect(parseQuantity("0,00000001")).toBe(1);
    expect(parseQuantity("0,000000001")).toBeNull();
    expect(parseQuantity("1.5")).toBe(150_000_000);
    expect(parseQuantity("0.00123456")).toBe(123456);
  });
  it("tope: 10 millones de unidades", () => {
    expect(parseQuantity("10000000")).toBe(1e15);
    expect(parseQuantity("10000000,00000001")).toBeNull();
  });
  it("formatea sin ceros finales y ida/vuelta", () => {
    expect(formatQuantity(123456)).toBe("0,00123456");
    expect(formatQuantity(150_000_000)).toBe("1,5");
    expect(formatQuantity(0)).toBe("0");
    expect(quantityToInput(150_000_000)).toBe("1.5");
    expect(parseQuantity(quantityToInput(123456))).toBe(123456);
  });
});

describe("formato", () => {
  it("por moneda, con signo y cero", () => {
    expect(formatMoney(123456, "USD")).toBe("$1.234,56");
    expect(formatMoney(-5, "USDT")).toBe("-USDT 0,05");
    expect(formatMoney(0, "VES")).toBe("Bs. 0,00");
    expect(formatMoney(-0, "USD")).toBe("$0,00");
    expect(formatMoney(MAX_MINOR, "USD")).toBe("$10.000.000.000,00");
  });

  it("presenta importes de UI con código ISO y respeta locale sin cambiar los valores", () => {
    const ui = { locale: "es-VE", currencyDisplay: "code" as const };
    expect(formatMoney(125000, "USD", ui)).toBe("USD 1.250,00");
    expect(formatMoney(4_532_050, "VES", ui)).toBe("VES 45.320,50");
    expect(formatMoney(10_000, "USDT", ui)).toBe("USDT 100,00");
    expect(formatMoney(-4_890, "USD", ui)).toBe("−USD 48,90");
    expect(formatMoney(0, "VES", ui)).toBe("VES 0,00");
    expect(formatMoney(125000, "USD", { locale: "en-US", currencyDisplay: "code" })).toBe("USD 1,250.00");
    expect(formatMoney(123456, "USD")).toBe("$1.234,56"); // compatibilidad de exportaciones
  });

  it("ARS mantiene dos decimales y nunca se presenta con el símbolo ambiguo $", () => {
    expect(parseMoney("125000,50", "ARS")).toBe(12_500_050);
    expect(formatMoney(12_500_050, "ARS", { locale: "es-VE", currencyDisplay: "code" })).toBe("ARS 125.000,50");
    expect(formatMoney(12_500_050, "ARS", { locale: "en-US", currencyDisplay: "code" })).toBe("ARS 125,000.50");
    expect(formatMoney(12_500_050, "ARS")).toBe("ARS 125.000,50"); // Excel/PDF heredados también conservan el código
    expect(formatMoney(0, "ARS", { currencyDisplay: "code" })).toBe("ARS 0,00");
  });
});

describe("BTC (8 decimales)", () => {
  it("1 BTC = 10^8 unidades menores y se formatea con código", () => {
    expect(parseMoney("0,00123456", "BTC")).toBe(123_456);
    expect(parseMoney("0,123456789", "BTC")).toBeNull(); // más de 8 decimales
    expect(formatMoney(123_456, "BTC", { locale: "es-VE", currencyDisplay: "code" })).toBe("BTC 0,00123456");
  });

  it("equivalencia en USDT = satoshis × precio (centavos), redondeada una vez", () => {
    // 0,5 BTC a 67.123,45 USDT = 33.561,725 -> 33.561,73 (mitad hacia fuera de cero)
    expect(positionValue(50_000_000, 6_712_345)).toBe(3_356_173);
    expect(positionValue(0, 6_712_345)).toBe(0);
  });
});

describe("redondeo exacto", () => {
  it("mulDiv: mitad hacia fuera de cero, simétrico", () => {
    expect(mulDiv(5, 1, 2)).toBe(3);
    expect(mulDiv(-5, 1, 2)).toBe(-3);
    expect(mulDiv(7, 1, 3)).toBe(2);
    expect(mulDiv(1, 1, 3)).toBe(0);
    expect(mulDiv(2, 1, 3)).toBe(1);
    expect(mulDiv(7543, 61728, 123456)).toBe(3772); // 3771,5
  });
  it("mulDiv: exacto donde el float falla y lanza fuera de rango", () => {
    expect(mulDiv(9_007_199_254_740_991, 1, 1)).toBe(9_007_199_254_740_991);
    expect(mulDiv(999_999_999_999, 100_000_000, 100_000_000)).toBe(999_999_999_999);
    expect(() => mulDiv(1e12, 1e8, 3)).toThrow(RangeError);
    expect(() => mulDiv(1, 1, 0)).toThrow(RangeError);
  });
  it("valor de posición = cantidad × precio, una sola vez redondeado", () => {
    expect(positionValue(50_000_000, 6_000_000)).toBe(3_000_000); // 0,5 BTC × 60.000
    expect(positionValue(123456, 6_543_210)).toBe(8078); // 0,00123456 × 65.432,10 = 80,78
    expect(impliedUnitPrice(3_000_000, 50_000_000)).toBe(6_000_000);
  });
});

describe("operaciones entre monedas (solo con tasa explícita)", () => {
  it("convierte con la tasa dada y redondea una vez", () => {
    expect(convertMinor(10000, "USD", "VES", "36,5")).toBe(365000);
    expect(convertMinor(1, "USD", "VES", "36.5")).toBe(37); // 36,5 céntimos -> 37
    expect(convertMinor(0, "USD", "VES", "36.5")).toBe(0);
  });
  it("rechaza tasas inválidas o cero (no inventa nada)", () => {
    for (const r of ["", "abc", "0", "-3", "1.123456789"]) expect(convertMinor(100, "USD", "VES", r)).toBeNull();
  });
  it("tasa implícita de un movimiento", () => {
    expect(impliedRate(1000, "USDT", 36500, "VES")).toBe("36.5");
    expect(impliedRate(3, "USD", 10, "VES")).toBe("3.33333333");
    expect(impliedRate(0, "USD", 10, "VES")).toBeNull();
  });
  it("las monedas nunca se suman entre sí", () => {
    const d = withTx(tx({ type: "transfer", amount: 1000, toAmount: 36500, accountId: "a", toAccountId: "c" }));
    expect(availableByCurrency(d)).toEqual({ USD: 99000, VES: 36500 });
    expect(Object.keys(availableByCurrency(base)).sort()).toEqual(["USD", "VES"]);
  });
});

describe("identificadores sin contexto seguro", () => {
  it("uuidV4 produce un UUID v4 válido y distinto cada vez, sin crypto.randomUUID", async () => {
    const { uuidV4 } = await import("@/lib/id");
    const re = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    const a = uuidV4();
    expect(a).toMatch(re);
    expect(uuidV4()).not.toBe(a);
    expect(uuidV4(new Uint8Array(16).fill(255))).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");
    expect(uuidV4(new Uint8Array(16))).toBe("00000000-0000-4000-8000-000000000000");
  });
});
