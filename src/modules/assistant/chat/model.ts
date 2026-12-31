// Chat generativo local (WebLLM/WebGPU): modelo, prompt y armado de mensajes. Módulo puro (sin navegador) para poder probarlo.
// El modelo NO recibe los datos de la persona: solo conversa y explica conceptos. Las cifras siguen saliendo de `answer()`.
// Los ids y rutas deben coincidir con scripts/upload-chat-model.mjs (pesos en R2, servidos en /modelos/*).

export const CHAT_MODEL_ID = "Qwen2.5-0.5B-Instruct-q4f16_1-MLC";
export const CHAT_LIB = "Qwen2-0.5B-Instruct-q4f16_1_cs1k-webgpu.wasm";
export const CHAT_LIB_VERSION = "v0_2_87/base";
export const CHAT_DOWNLOAD_MB = 290;
/** Memoria de GPU que pide el modelo (web-llm `vram_required_MB`, con contexto de 4096; con 2048 es menor). */
export const CHAT_VRAM_MB = 945;
export const CHAT_CONTEXT = 2048;
export const CHAT_MAX_TOKENS = 120;
/** Turnos previos que se envían al modelo (un turno = pregunta + respuesta). */
const HISTORY_TURNS = 3;
const MAX_ENTRY_CHARS = 400;

export const SYSTEM_PROMPT =
  "Eres el asistente de KOSMOS, una app de finanzas personales. Respondes siempre en español, con amabilidad y en máximo 3 frases cortas. " +
  "Puedes charlar y explicar conceptos de finanzas personales (presupuesto, ahorro, inversión, deuda, inflación). " +
  "No conoces los datos de la persona: nunca inventes saldos, montos, gastos ni movimientos suyos. " +
  "Si te piden sus datos, le sugieres preguntar «¿Cuánto tengo?», «¿En qué gasto más?» o «¿Cómo van mis presupuestos?». " +
  "No das asesoría de inversión personalizada.";

export type ChatTurn = { role: "user" | "assistant"; content: string };
export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

type LogMessage = { from: "user"; text: string } | { from: "assistant"; lines: string[]; generated?: boolean };

/** Historial para el modelo: SOLO lo conversado con él (pregunta + respuesta generada). Las respuestas con datos de la persona
 *  (saldos, gastos, nombres…) y sus preguntas no se le pasan: el panel promete que no ve tus datos. */
export function chatHistory(log: LogMessage[]): ChatTurn[] {
  return log.flatMap((m, i): ChatTurn[] => {
    const asked = log[i - 1];
    if (m.from !== "assistant" || !m.generated || asked?.from !== "user") return [];
    return [{ role: "user", content: asked.text }, { role: "assistant", content: m.lines.join(" ") }];
  });
}

/** Últimos turnos de la conversación (texto plano, recortado) + la pregunta nueva, listos para el modelo. */
export function buildMessages(history: ChatTurn[], question: string): ChatMessage[] {
  const recent = history.filter((m) => m.content.trim()).slice(-HISTORY_TURNS * 2).map((m) => ({ ...m, content: m.content.slice(0, MAX_ENTRY_CHARS) }));
  // El modelo exige alternar usuario/asistente: si el historial empieza por una respuesta, se descarta.
  while (recent[0]?.role === "assistant") recent.shift();
  return [{ role: "system", content: SYSTEM_PROMPT }, ...recent, { role: "user", content: question }];
}

/** Texto final mostrable: sin espacios sobrantes y sin cortar a media palabra si el modelo llegó al límite de tokens. */
export function tidyReply(text: string, truncated: boolean): string {
  const t = text.trim();
  if (!truncated) return t;
  const end = Math.max(t.lastIndexOf("."), t.lastIndexOf("!"), t.lastIndexOf("?"));
  return end > t.length * 0.4 ? t.slice(0, end + 1) : `${t}…`;
}
