import { describe, expect, it } from "vitest";
import { buildMessages, chatHistory, SYSTEM_PROMPT, tidyReply } from "@/modules/assistant/chat/model";

describe("chat generativo local: mensajes", () => {
  it("antepone el prompt de sistema y termina con la pregunta nueva", () => {
    const m = buildMessages([], "hola");
    expect(m).toEqual([{ role: "system", content: SYSTEM_PROMPT }, { role: "user", content: "hola" }]);
  });
  it("conserva solo los últimos 3 turnos y empieza por un mensaje del usuario", () => {
    const h = Array.from({ length: 5 }, (_, i) => [{ role: "user" as const, content: `u${i}` }, { role: "assistant" as const, content: `a${i}` }]).flat();
    const m = buildMessages(h, "nueva");
    expect(m.map((x) => x.content)).toEqual([SYSTEM_PROMPT, "u2", "a2", "u3", "a3", "u4", "a4", "nueva"]);
  });
  it("descarta una respuesta huérfana al inicio y los mensajes vacíos, y recorta los muy largos", () => {
    const m = buildMessages([{ role: "assistant", content: "suelta" }, { role: "user", content: " " }, { role: "user", content: "x".repeat(900) }], "q");
    expect(m).toHaveLength(3);
    expect(m[1].content).toHaveLength(400);
  });
  it("no le pasa las respuestas con datos de la persona ni sus preguntas, solo lo conversado con él", () => {
    const h = chatHistory([
      { from: "user", text: "¿cuánto tengo?" },
      { from: "assistant", lines: ["Banco: USD 1.000,00"] },
      { from: "user", text: "cuéntame un chiste" },
      { from: "assistant", lines: ["Había una vez…"], generated: true },
      { from: "user", text: "¿cuánto me deben?" },
      { from: "assistant", lines: ["Ana: USD 60,00"] },
      { from: "assistant", lines: ["corrección sin pregunta"] },
    ]);
    expect(h).toEqual([{ role: "user", content: "cuéntame un chiste" }, { role: "assistant", content: "Había una vez…" }]);
  });
  it("el prompt prohíbe inventar datos de la persona", () => {
    expect(SYSTEM_PROMPT).toContain("nunca inventes saldos");
  });
});

describe("chat generativo local: texto final", () => {
  it("recorta espacios", () => expect(tidyReply("  Hola.  ", false)).toBe("Hola."));
  it("si llegó al límite de tokens, corta en la última frase completa", () => {
    expect(tidyReply("Un presupuesto es un plan. Sirve para controlar gastos. Además puedes", true)).toBe("Un presupuesto es un plan. Sirve para controlar gastos.");
  });
  it("si no hay frase completa útil, añade puntos suspensivos", () => {
    expect(tidyReply("Un presupuesto es un plan de cómo gastar tu dinero cada", true)).toBe("Un presupuesto es un plan de cómo gastar tu dinero cada…");
  });
});
