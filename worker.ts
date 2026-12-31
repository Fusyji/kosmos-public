/**
 * Entrada del Worker: delega todo en OpenNext y añade el cron diario de FX.
 * El cron envía CRON_SECRET como Bearer desde este scheduled().
 * La petición pasa por el propio Worker (WORKER_SELF_REFERENCE), así que el
 * handler /api/finance/fx/sync valida el secreto igual que antes.
 */
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore generado por `opennextjs-cloudflare build` (no existe antes del build)
import handler from "./.open-next/worker.js";
import { MODEL_PREFIX, serveModel, type ModelBucket } from "./src/lib/serve-model";

type SelfEnv = {
  WORKER_SELF_REFERENCE: { fetch(request: Request): Promise<Response> };
  CRON_SECRET?: string;
  MODELOS?: ModelBucket; // R2 con los pesos del clasificador local (ver docs/MODELO-LOCAL.md)
};

const worker = {
  fetch(request: Request, env: SelfEnv, ctx: unknown) {
    if (new URL(request.url).pathname.startsWith(MODEL_PREFIX)) return serveModel(request, env.MODELOS);
    return handler.fetch(request, env, ctx);
  },

  async scheduled(_controller: unknown, env: SelfEnv, ctx: { waitUntil(p: Promise<unknown>): void }) {
    ctx.waitUntil(
      (async () => {
        const response = await env.WORKER_SELF_REFERENCE.fetch(
          new Request("https://self/api/finance/fx/sync", {
            method: "POST",
            headers: { authorization: `Bearer ${env.CRON_SECRET ?? ""}` },
          }),
        );
        console.log(`[fx-sync-cron] status ${response.status}`);
        if (!response.ok) throw new Error(`fx-sync-cron: HTTP ${response.status}`);
      })(),
    );
  },
};

export default worker;
