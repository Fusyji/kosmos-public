/**
 * Sincronizacion automatica de la tasa USD/VES (bcv 02.4).
 *
 * Pensado para un cron diario (una ejecucion al dia):
 *   GET/POST /api/finance/fx/sync  con  Authorization: Bearer <CRON_SECRET>
 *
 * Seguridad:
 *  - Exclusivamente de servidor: no hay sesion de usuario ni datos de usuario.
 *  - CRON_SECRET obligatorio: sin el secreto configurado el endpoint falla
 *    cerrado (503); sin cabecera valida responde 401. Comparacion en tiempo
 *    constante. Nunca se registra el secreto.
 *  - Un usuario normal NO puede forzar sincronizaciones administrativas.
 *  - La unica escritura posible es una tasa automatica por intermediario,
 *    validada, idempotente y nunca sobrescribiendo el historico.
 */

import { NextResponse } from "next/server";
import { createFxSyncStore } from "@/lib/fx/fx-sync-store";
import { runFxSync } from "@/lib/fx/fx-sync";
import type { SyncQuote } from "@/lib/fx/fx-sync";
import { fetchIntermediaryQuotes, defaultFetcher, outcomesToSyncQuotes } from "@/lib/fx/intermediary-source";

/**
 * Log de sincronizacion sin informacion sensible (nunca imprime secretos).
 * La escritura usa la identidad tecnica de minimo privilegio: no hay clave
 * administrativa en este proceso (ver fx-sync-store.ts).
 */
const syncLog = (message: string, detail?: Record<string, unknown>) => console.log(`[fx-sync] ${message}`, detail ?? "");

async function quotesForSync(): Promise<SyncQuote[]> {
  const outcomes = await fetchIntermediaryQuotes(defaultFetcher);
  for (const outcome of outcomes) {
    if (!outcome.quote) syncLog("proveedor descartado", { proveedor: outcome.providerId, motivo: outcome.error ?? "desconocido" });
  }
  return outcomesToSyncQuotes(outcomes);
}

/** Comparacion en tiempo constante (evita filtrar el secreto por tiempo). */
function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

function authorized(request: Request): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return false;
  return safeEqual(match[1].trim(), expected);
}

async function handle(request: Request): Promise<NextResponse> {
  if (!process.env.CRON_SECRET) {
    syncLog("CRON_SECRET no configurado: sincronizacion deshabilitada");
    return NextResponse.json({ error: "Sincronizacion no configurada en este entorno.", code: "cron-no-configurado" }, { status: 503 });
  }
  if (!authorized(request)) {
    return NextResponse.json({ error: "No autorizado.", code: "no-autorizado" }, { status: 401 });
  }
  // Sin identidad tecnica NO se sincroniza (falla cerrado): jamas se cae a una
  // credencial administrativa desde el cron.
  if (!process.env.FX_SYNC_EMAIL || !process.env.FX_SYNC_PASSWORD) {
    syncLog("identidad tecnica no configurada: sincronizacion deshabilitada");
    return NextResponse.json({ error: "Identidad de sincronizacion no configurada en este entorno.", code: "identidad-no-configurada" }, { status: 503 });
  }
  try {
    const result = await runFxSync({ fetchQuotes: quotesForSync, store: createFxSyncStore(), log: syncLog });
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: "Error interno de sincronizacion.", code: "error-interno" }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
