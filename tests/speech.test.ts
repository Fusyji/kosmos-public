import { describe, expect, it } from "vitest";
import { joinTranscript } from "@/modules/assistant/speech";

describe("dictado", () => {
  it("une lo ya escrito con lo reconocido sin espacios sobrantes", () => {
    expect(joinTranscript("  ¿Cuánto tengo", [" en Binance ", "?"])).toBe("¿Cuánto tengo en Binance ?");
    expect(joinTranscript("", ["hola"])).toBe("hola");
    expect(joinTranscript("", [])).toBe("");
  });
});
