// Chat generativo en el dispositivo con WebLLM (WebGPU). Pesos y librería desde nuestro R2 (/modelos/mlc/…, ver docs/MODELO-LOCAL.md):
// la CSP solo permite 'self'. Se carga bajo demanda (el paquete y el Worker no pesan hasta activar el chat).
import type { MLCEngineInterface } from "@mlc-ai/web-llm";
import { CHAT_CONTEXT, CHAT_LIB, CHAT_LIB_VERSION, CHAT_MAX_TOKENS, CHAT_MODEL_ID, CHAT_VRAM_MB, tidyReply, type ChatMessage } from "./model";

type Gpu = { requestAdapter(): Promise<unknown | null> };

/** WebGPU presente y con adaptador (requestAdapter puede no responder nunca en algunos equipos: se descarta a los 5 s). */
export async function chatSupported(): Promise<boolean> {
  const gpu = (navigator as unknown as { gpu?: Gpu }).gpu;
  if (!gpu) return false;
  try {
    return !!(await Promise.race([gpu.requestAdapter(), new Promise<null>((r) => setTimeout(() => r(null), 5000))]));
  } catch {
    return false;
  }
}

let loading: Promise<MLCEngineInterface> | undefined;
let worker: Worker | undefined;

export function loadChat(onProgress?: (percent: number) => void): Promise<MLCEngineInterface> {
  loading ??= (async () => {
    const { CreateWebWorkerMLCEngine } = await import("@mlc-ai/web-llm");
    worker = new Worker(new URL("./chat-worker.ts", import.meta.url), { type: "module" });
    return CreateWebWorkerMLCEngine(
      worker,
      CHAT_MODEL_ID,
      {
        appConfig: {
          model_list: [
            {
              model: `${location.origin}/modelos/mlc/${CHAT_MODEL_ID}/resolve/main/`,
              model_id: CHAT_MODEL_ID,
              model_lib: `${location.origin}/modelos/mlc/lib/${CHAT_LIB_VERSION}/${CHAT_LIB}`,
              vram_required_MB: CHAT_VRAM_MB,
              low_resource_required: true,
              overrides: { context_window_size: CHAT_CONTEXT },
            },
          ],
        },
        initProgressCallback: (p) => onProgress?.(Math.round(p.progress * 100)),
      },
    );
  })().catch((e) => {
    worker?.terminate();
    worker = undefined;
    loading = undefined; // permite reintentar tras un fallo de red
    throw e;
  });
  return loading;
}

/** Libera la GPU y el Worker (al desactivar el chat). */
export function unloadChat() {
  worker?.terminate();
  worker = undefined;
  loading = undefined;
}

/** Genera la respuesta enviando cada trozo de texto a `onText` (texto acumulado). Devuelve el texto final. */
export async function streamChat(messages: ChatMessage[], onText: (acc: string) => void, signal?: AbortSignal): Promise<string> {
  const engine = await loadChat();
  const onAbort = () => void engine.interruptGenerate();
  signal?.addEventListener("abort", onAbort);
  try {
    const chunks = await engine.chat.completions.create({
      messages,
      stream: true,
      temperature: 0.4,
      top_p: 0.9,
      repetition_penalty: 1.05,
      max_tokens: CHAT_MAX_TOKENS,
    });
    let acc = "";
    let finish: string | null | undefined;
    for await (const c of chunks) {
      acc += c.choices[0]?.delta?.content ?? "";
      finish = c.choices[0]?.finish_reason ?? finish;
      onText(acc);
    }
    return tidyReply(acc, finish === "length");
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
}
