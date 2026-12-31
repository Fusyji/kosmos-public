/**
 * Servicio de sincronizacion FX (bcv 02.4).
 *
 * Cadena: proveedor intermediario → adaptador (validado) → validacion politica
 * aqui → servicio FX → escritura administrativa (store) → PostgreSQL → BFF.
 *
 * Reglas duras:
 *  - Idempotencia: misma tasa + misma fecha valor = ninguna escritura.
 *  - Historico intacto: una tasa distinta para una fecha YA registrada NUNCA
 *    sobrescribe; queda como discrepancia para revision.
 *  - Proveedor atrasado (fecha valor menor que la ultima conocida): no escribe.
 *  - Fecha incoherente (fuera de la ventana de publicacion del BCV): no escribe.
 *  - Fechas valor distintas entre intermediarios: no son consenso, no escribe.
 *  - Misma fecha valor con tasas distintas (aunque sea 0.001%): no escribe.
 *  - Cambio anomalo >10% contra la ultima tasa valida: no escribe.
 *  - Ante cualquier fallo de red/HTTP/TLS no escribe nada: la ultima tasa
 *    valida sigue vigente para los usuarios.
 *
 * Toda comparacion monetaria es BigInt sobre texto decimal: cero floats.
 */

import { parseRateText } from "@/modules/fx/fx-money";
import { addDays, todayCaracas } from "./fx-dates";

/** Cambio de un dia a otro considerado anomalo (revision manual). */
export const MAX_SWING_RELATIVE_PCT = 10n;
/** Ventana coherente de fecha valor: el BCV publica 0–3 dias hacia adelante. */
export const MAX_FUTURE_DAYS = 3;

export type SyncAction =
  | "insertada"
  | "sin-cambios"
  | "discrepancia"
  | "discrepancia-magnitud"
  | "proveedor-atrasado"
  | "proveedores-discrepan"
  | "fechas-discrepantes"
  | "fecha-incoherente"
  | "sin-proveedor";

export type SyncQuote = {
  /** Identificador del intermediario (bcv-today | ve-dolarapi). */
  providerId: string;
  /** Nombre registrado como procedencia (no es el BCV directo). */
  source: string;
  sourceUrl: string;
  /** Decimal exacto en texto (1–8 decimales). */
  rateText: string;
  /** Fecha valor AAAA-MM-DD declarada por el intermediario. */
  effectiveDate: string;
};

export type StoredRate = {
  rateText: string;
  effectiveDate: string;
};

/** Almacen administrativo de fx_rates (implementado sobre REST con clave privada). */
export type FxStore = {
  /** Ultima tasa registrada (por fecha valor, la mas nueva). */
  latest(): Promise<StoredRate | null>;
  /** Tasa registrada para una fecha valor concreta, si existe. */
  byDate(effectiveDate: string): Promise<StoredRate | null>;
  /** Inserta una tasa con procedencia "automatico-tercero". created=false si ya existia. */
  insert(quote: { rateText: string; effectiveDate: string; source: string; sourceUrl?: string }): Promise<{ created: boolean }>;
};

export type SyncResult = {
  ok: boolean;
  action: SyncAction;
  effectiveDate: string | null;
  rateText: string | null;
  /** Intermediario que realmente se uso (o null si no se escribio). */
  usedProvider: string | null;
  /** Lo que vio cada intermediario (para revision; nunca contiene secretos). */
  providers: SyncQuote[];
  motivo: string | null;
};

export type SyncDeps = {
  fetchQuotes: () => Promise<SyncQuote[]>;
  store: FxStore;
  /** Momento de evaluacion (inyectable para pruebas). */
  now?: Date;
  /** Registro minimo de sincronizacion (sin informacion sensible). */
  log?: (message: string, detail?: Record<string, unknown>) => void;
};

function parseOrNull(rateText: string): { digits: bigint; scale: number } | null {
  return parseRateText(rateText);
}

/** Comparacion exacta de dos tasas en texto (BigInt, sin float). */
export function sameRate(a: string, b: string): boolean {
  const pa = parseOrNull(a);
  const pb = parseOrNull(b);
  if (!pa || !pb) return false;
  const scale = Math.max(pa.scale, pb.scale);
  return pa.digits * 10n ** BigInt(scale - pa.scale) === pb.digits * 10n ** BigInt(scale - pb.scale);
}

/** |a-b| * 100 / min(a,b) en puntos porcentuales, con BigInt. */
export function relativeChangePct(a: string, b: string): bigint | null {
  const pa = parseOrNull(a);
  const pb = parseOrNull(b);
  if (!pa || !pb) return null;
  const scale = Math.max(pa.scale, pb.scale);
  const va = pa.digits * 10n ** BigInt(scale - pa.scale);
  const vb = pb.digits * 10n ** BigInt(scale - pb.scale);
  if (va === vb) return 0n;
  const min = va < vb ? va : vb;
  if (min === 0n) return null;
  const diff = va < vb ? vb - va : va - vb;
  return (diff * 100n) / min;
}

/** Cambio relativo maximo entre cualquier par de intermediarios (informativo: la
 *  politica usa igualdad EXACTA de tasa normalizada, no porcentajes). */
export function maxDivergencePct(quotes: SyncQuote[]): bigint | null {
  let worst: bigint | null = null;
  for (let i = 0; i < quotes.length; i++) {
    for (let j = i + 1; j < quotes.length; j++) {
      const rel = relativeChangePct(quotes[i].rateText, quotes[j].rateText);
      if (rel !== null && (worst === null || rel > worst)) worst = rel;
    }
  }
  return worst;
}

export async function runFxSync(deps: SyncDeps): Promise<SyncResult> {
  const { store, log } = deps;
  const today = todayCaracas(deps.now ?? new Date());
  const maxDate = addDays(today, MAX_FUTURE_DAYS);
  // En fin de semana sigue siendo válida la fecha valor del viernes.
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  const minDate = addDays(today, weekday === 0 ? -2 : weekday === 6 ? -1 : 0);

  let quotes: SyncQuote[] = [];
  try {
    quotes = await deps.fetchQuotes();
  } catch {
    quotes = [];
  }
  if (quotes.length === 0) {
    log?.("sin proveedor valido");
    return { ok: false, action: "sin-proveedor", effectiveDate: null, rateText: null, usedProvider: null, providers: [], motivo: "Ningun intermediario devolvio una tasa valida." };
  }

  // 1) Ventana de coherencia de fecha valor.
  const coherent = quotes.filter((q) => q.effectiveDate >= minDate && q.effectiveDate <= maxDate);
  const descartadas = quotes.filter((q) => !coherent.includes(q));
  if (coherent.length === 0) {
    log?.("fecha valor fuera de la ventana coherente", { fechas: descartadas.map((q) => q.effectiveDate) });
    return { ok: false, action: "fecha-incoherente", effectiveDate: null, rateText: null, usedProvider: null, providers: quotes, motivo: `Fecha valor fuera de la ventana [${minDate}, ${maxDate}].` };
  }

  // 2) Consenso entre intermediarios.
  //    (a) Fechas valor distintas NO son consenso: sin saber cual refleja la
  //        publicacion oficial, no se escribe nada.
  const fechas = [...new Set(coherent.map((q) => q.effectiveDate))];
  if (fechas.length > 1) {
    log?.("fechas valor distintas entre intermediarios: sin escritura", { fechas });
    return { ok: false, action: "fechas-discrepantes", effectiveDate: null, rateText: null, usedProvider: null, providers: coherent, motivo: `Intermediarios declaran fechas valor distintas (${fechas.sort().join(", ")}).` };
  }
  //    (b) Misma fecha valor: la tasa normalizada debe ser EXACTAMENTE igual
  //        (tolerancia cero: ambos cotizan la misma fuente oficial). Una
  //        diferencia minima sigue siendo discrepancia no resuelta.
  const primary = coherent[0];
  for (const q of coherent) {
    if (!sameRate(q.rateText, primary.rateText)) {
      log?.("tasas distintas para la misma fecha valor: sin escritura", { valores: coherent.map((x) => `${x.providerId}=${x.rateText}`) });
      return {
        ok: false,
        action: "proveedores-discrepan",
        effectiveDate: primary.effectiveDate,
        rateText: primary.rateText,
        usedProvider: null,
        providers: coherent,
        motivo: `Intermediarios discrepan para ${primary.effectiveDate}: ${coherent.map((x) => `${x.providerId}=${x.rateText}`).join(" vs ")}.`,
      };
    }
  }

  // 3) Prioridad de fuente: el primer coherente (orden declarado en INTERMEDIARIES).

  // 4) Proveedor atrasado: nunca reintroduce tasas mas viejas que la ultima conocida.
  const latest = await store.latest();
  if (latest && primary.effectiveDate < latest.effectiveDate) {
    log?.("proveedor atrasado: sin escritura", { recibida: primary.effectiveDate, ultima: latest.effectiveDate });
    return { ok: true, action: "proveedor-atrasado", effectiveDate: primary.effectiveDate, rateText: primary.rateText, usedProvider: null, providers: coherent, motivo: `Fecha valor ${primary.effectiveDate} anterior a la ultima registrada (${latest.effectiveDate}).` };
  }

  // 5) Idempotencia y proteccion del historico.
  const existing = await store.byDate(primary.effectiveDate);
  if (existing) {
    if (sameRate(existing.rateText, primary.rateText)) {
      log?.("sin cambios", { fecha: primary.effectiveDate });
      return { ok: true, action: "sin-cambios", effectiveDate: primary.effectiveDate, rateText: primary.rateText, usedProvider: null, providers: coherent, motivo: "La tasa ya estaba registrada con el mismo valor." };
    }
    log?.("discrepancia con tasa registrada: historico no sobrescrito", { fecha: primary.effectiveDate });
    return {
      ok: false,
      action: "discrepancia",
      effectiveDate: primary.effectiveDate,
      rateText: primary.rateText,
      usedProvider: null,
      providers: coherent,
      motivo: `Fecha ${primary.effectiveDate} ya tenia ${existing.rateText}; se recibio ${primary.rateText}. Pendiente de revision manual.`,
    };
  }

  // 6) Cambio anomalo contra la ultima tasa valida.
  if (latest) {
    const swing = relativeChangePct(primary.rateText, latest.rateText);
    if (swing !== null && swing > MAX_SWING_RELATIVE_PCT) {
      log?.("cambio anomalo: escritura detenida", { puntos: String(swing) });
      return {
        ok: false,
        action: "discrepancia-magnitud",
        effectiveDate: primary.effectiveDate,
        rateText: primary.rateText,
        usedProvider: null,
        providers: coherent,
        motivo: `Variacion de ${swing}% contra la ultima tasa (${latest.rateText}). Pendiente de revision manual.`,
      };
    }
  }

  // 7) Escritura administrativa unica.
  try {
    const result = await store.insert({ rateText: primary.rateText, effectiveDate: primary.effectiveDate, source: primary.source, sourceUrl: primary.sourceUrl });
    if (!result.created) {
      log?.("insercion duplicada (concurrencia)", { fecha: primary.effectiveDate });
      return { ok: true, action: "sin-cambios", effectiveDate: primary.effectiveDate, rateText: primary.rateText, usedProvider: null, providers: coherent, motivo: "La tasa se registro mientras se sincronizaba." };
    }
    log?.("tasa insertada", { fecha: primary.effectiveDate, proveedor: primary.providerId });
    return { ok: true, action: "insertada", effectiveDate: primary.effectiveDate, rateText: primary.rateText, usedProvider: primary.providerId, providers: coherent, motivo: null };
  } catch (error) {
    log?.("error administrativo al escribir", { tipo: error instanceof Error ? error.name : "desconocido" });
    return { ok: false, action: "sin-proveedor", effectiveDate: primary.effectiveDate, rateText: primary.rateText, usedProvider: null, providers: coherent, motivo: "No se pudo completar la escritura administrativa." };
  }
}
