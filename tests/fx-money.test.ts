import { describe, expect, it } from "vitest";
import {
  convertUsdMinorToVesMinor,
  convertUsdToVesMinor,
  convertVesMinorToUsdMinor,
  convertVesToUsdMinor,
  formatRate,
  impliedCanonicalRate,
  parseRateText,
  trimRateZeros,
} from "@/modules/fx/fx-money";

describe("Tasas exactas (sin float)", () => {
  describe("parseRateText", () => {
    it("acepta 1 a 8 decimales con punto o coma", () => {
      expect(parseRateText("36.5")).toEqual({ digits: 365n, scale: 1 });
      expect(parseRateText("36,12345678")).toEqual({ digits: 3612345678n, scale: 8 });
      expect(parseRateText("100")).toEqual({ digits: 100n, scale: 0 });
    });

    it("rechaza cero, negativos, 9 decimales y basura", () => {
      for (const v of ["0", "-3", "36.123456789", "abc", "", "12,34,56"]) {
        expect(parseRateText(v), v).toBeNull();
      }
    });
  });

  describe("conversiones", () => {
    it("USD→VES exacto: 1 USD a 36,5 = Bs. 36,50", () => {
      expect(convertUsdToVesMinor("1", "36.5")).toBe(3650n);
      // 100 USD × 36,12345678 = 3612,345678 VES → 361235 céntimos.
      expect(convertUsdToVesMinor("100", "36.12345678")).toBe(361235n);
    });

    it("VES→USD exacto: Bs. 36,50 a 36,5 = $1,00", () => {
      expect(convertVesToUsdMinor("36,50", "36.5")).toBe(100n);
    });

    it("redondeo mitad fuera de cero documentado", () => {
      // 0,01 USD a tasa 1,005 → 0,01005 VES → 1 céntimo.
      expect(convertUsdToVesMinor("0,01", "1.005")).toBe(1n);
    });

    it("entradas invalidas devuelven null sin lanzar", () => {
      expect(convertUsdToVesMinor("abc", "36.5")).toBeNull();
      expect(convertUsdToVesMinor("1", "0")).toBeNull();
      expect(convertVesToUsdMinor("", "36.5")).toBeNull();
    });
  });

  describe("formatRate", () => {
    it("recorta ceros y usa coma decimal", () => {
      expect(formatRate("36.50000000")).toBe("36,5");
      expect(formatRate("100")).toBe("100");
      expect(formatRate("mala")).toBeNull();
    });
  });
});

describe("MULTIMONEDA 01A · conversión canónica (BigInt)", () => {
  it("USD -> VES: céntimos destino exactos", () => {
    expect(convertUsdMinorToVesMinor(100_000n, "876.7976")).toBe(87_679_760n); // 1.000,00 USD
    expect(convertUsdMinorToVesMinor(1n, "2")).toBe(2n); // 0,01 USD × 2
  });

  it("VES -> USD: divide por la tasa canónica (nunca multiplica por la inversa)", () => {
    expect(convertVesMinorToUsdMinor(876_797_600n, "876.7976")).toBe(1_000_000n);
    expect(convertVesMinorToUsdMinor(87_679_760n, "876.7976")).toBe(100_000n);
  });

  it("redondeo mitad hacia fuera con BigInt (sin float)", () => {
    // 0,01 USD × 1,005 = 0,01005 USD -> el céntimo VES resultante redondea a 1
    expect(convertUsdMinorToVesMinor(1n, "1.005")).toBe(1n);
    expect(convertUsdMinorToVesMinor(3n, "0.0005")).toBe(0n); // 0,000015 -> 0
  });

  it("tasa implícita canónica en ambos sentidos", () => {
    // USD -> VES: 1.000 USD -> 1.804.000,00 VES implican 1804 VES/USD
    expect(impliedCanonicalRate("USD", 100_000n, 180_400_000n)).toBe("1804");
    // VES -> USD: 1.804.000,00 VES -> 1.000 USD implican la MISMA tasa canónica
    expect(impliedCanonicalRate("VES", 180_400_000n, 100_000n)).toBe("1804");
  });

  it("rechaza tasas inexistentes y preserva precisión de 8 decimales", () => {
    expect(convertUsdMinorToVesMinor(100n, "abc")).toBeNull();
    expect(convertUsdMinorToVesMinor(100n, "-5")).toBeNull();
    expect(impliedCanonicalRate("USD", 3n, 10n)).toBe("3,33333333");
  });
});

describe("MULTIMONEDA 01A · trimRateZeros (relleno de NUMERIC(30,12))", () => {
  it("recorta SOLO los ceros a la derecha de la parte decimal", () => {
    expect(trimRateZeros("876.797600000000")).toBe("876.7976");
    expect(trimRateZeros("36.123456790000")).toBe("36.12345679");
    expect(trimRateZeros("1000.000000000000")).toBe("1000");
    expect(trimRateZeros("0.000000000000")).toBe("0");
  });

  it("sin parte decimal (o incompleta) no se toca nada: «1000» sigue siendo «1000»", () => {
    expect(trimRateZeros("1000")).toBe("1000");
    expect(trimRateZeros("876.")).toBe("876.");
    expect(trimRateZeros("876.7976000000001")).toBe("876.7976000000001"); // no es todo ceros
    expect(trimRateZeros("abc")).toBe("abc");
    expect(trimRateZeros("  876,5  ")).toBe("876,5"); // solo normaliza espacios exteriores
  });

  it("el dominio de entrada acepta el relleno de12 decimales sin admitir9+ decimales reales", () => {
    expect(parseRateText("876.797600000000")).toEqual({ digits: 8767976n, scale: 4 });
    expect(convertUsdMinorToVesMinor(100_000n, "876.797600000000")).toBe(87_679_760n);
    expect(convertVesMinorToUsdMinor(876_797_600n, "876.797600000000")).toBe(1_000_000n);
    expect(parseRateText("36.123456789")).toBeNull(); //9 decimales REALES: sigue rechazado
    expect(parseRateText("876.7976000000001")).toBeNull(); //13 decimales significativos: rechazado
  });
});
