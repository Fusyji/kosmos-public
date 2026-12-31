// El modelo corre en este Worker para no bloquear la interfaz.
import { WebWorkerMLCEngineHandler } from "@mlc-ai/web-llm";

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (m: MessageEvent) => handler.onmessage(m);
