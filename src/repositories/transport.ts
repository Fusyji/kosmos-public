import { MAX_MINOR, MAX_QTY } from "@/domain/money";
import type { Account, AppData, Budget, Category, Investment, Settings, Transaction } from "@/domain/types";

/** Error centralizado del repositorio remoto (nunca expone tokens ni SQL). */
export const CONFLICT_MESSAGE = "El registro cambió en otro lugar. Revisa los datos actualizados e inténtalo de nuevo.";

export class RepoError extends Error {
  readonly code: "no-auth" | "no-red" | "rechazado" | "no-encontrado" | "conflicto" | "validacion" | "no-disponible";
  constructor(
    code: RepoError["code"],
    message: string,
  ) {
    super(message);
    this.code = code;
  }
}

const AUTH_MSG = "Tu sesión ha expirado o no es válida. Recarga la página para iniciar sesión.";
const NET_MSG = "No se pudo conectar con el servidor. Comprueba tu conexión e inténtalo de nuevo.";

/** Traduce estado HTTP / codigo del contrato a error centralizado.
 *  Las RPC devuelven el sobre SQLSTATE (p. ej. P0001) en `code` y el codigo
 *  de aplicacion en `message`: se examinan ambos. */
export function mapRepoError(status: number, code: unknown, message?: unknown): RepoError {
  const known = (v: unknown): RepoError["code"] | null => {
    switch (String(v ?? "")) {
      case "not_found":
        return "no-encontrado";
      case "validation":
        return "validacion";
      case "conflict":
      case "id_conflict":
      case "request_reused":
        return "conflicto";
      default:
        return null;
    }
  };
  if (status === 401) return new RepoError("no-auth", AUTH_MSG);
  if (status === 0) return new RepoError("no-red", NET_MSG);
  // Restricciones de integridad PostgREST (el dominio ya las anticipa en cliente).
  if (String(code ?? "") === "23505") return new RepoError("validacion", "Ya existe un registro igual.");
  if (String(code ?? "") === "23503") return new RepoError("validacion", "No se puede eliminar porque tiene movimientos asociados.");
  if (status === 404) return new RepoError("no-encontrado", "El registro no existe o no te pertenece.");
  if (status === 409) return new RepoError("conflicto", CONFLICT_MESSAGE);
  if (status === 400) {
    // PostgREST devuelve 400 para TODA excepción P0001 de las RPC: not_found y conflict mantienen su significado propio.
    const specific = String(code ?? "") === "P0001" ? known(message) : null;
    if (specific === "no-encontrado") return new RepoError("no-encontrado", "El registro no existe o no te pertenece.");
    if (specific === "conflicto") return new RepoError("conflicto", CONFLICT_MESSAGE);
    // MULTIMONEDA 01B: los rechazos de dominio de las RPC llegan como código en
    // `message` (p. ej. "validation") y con el texto propio en `details` (ya
    // superficieado por `toRepoHttp`); si hay texto humano se explica el rechazo
    // en lugar del genérico. Un código conocido sigue traduciéndose al mensaje
    // centralizado. El texto procede solo de mensajes controlados por la BD
    // (`_fail`/`_map_error`), nunca de SQL.
    const texto = typeof message === "string" && message.trim() !== "" && !known(message) ? message : null;
    return new RepoError("validacion", texto ?? "Los datos no son válidos.");
  }
  if (status === 403) return new RepoError("rechazado", "No tienes permiso para esta operación.");
  const byCode = known(code) ?? known(message);
  if (byCode === "no-encontrado") return new RepoError("no-encontrado", "El registro no existe o no te pertenece.");
  if (byCode === "validacion") return new RepoError("validacion", "Los datos no son válidos.");
  if (byCode === "conflicto") return new RepoError("conflicto", CONFLICT_MESSAGE);
  return new RepoError("no-disponible", "El servicio no está disponible. Inténtalo más tarde.");
}

/** Texto entero de transporte → number validado. Nunca parseFloat ni Number() directo. */
export function wireInt(s: unknown, max: number): number {
  if (typeof s !== "string" || !/^-?[0-9]{1,16}$/.test(s)) throw new RepoError("validacion", "Respuesta del servidor con formato inesperado.");
  const big = BigInt(s);
  if (big > BigInt(max) || big < -BigInt(max)) throw new RepoError("validacion", "Respuesta del servidor fuera de rango.");
  return Number(big);
}

const reqStr = (v: unknown): string => {
  if (typeof v !== "string") throw new RepoError("validacion", "Respuesta del servidor con formato inesperado.");
  return v;
};

/* eslint-disable @typescript-eslint/no-explicit-any -- JSON de transporte sin tipar; cada campo se valida abajo */
export function snapshotToAppData(s: any): AppData {
  if (!s || typeof s !== "object") throw new RepoError("validacion", "Respuesta del servidor con formato inesperado.");
  const accounts: Account[] = (s.accounts ?? []).map((a: any) => ({
    id: reqStr(a.id),
    name: reqStr(a.name),
    type: a.type,
    currency: a.currency,
    openingBalance: wireInt(a.openingBalance, MAX_MINOR),
  }));
  const balanceAdjustments = (s.balanceAdjustments ?? []).map((a: any) => ({
    id: reqStr(a.id), accountId: reqStr(a.accountId), date: reqStr(a.date),
    amount: wireInt(a.amount, Number.MAX_SAFE_INTEGER), target: wireInt(a.target, MAX_MINOR),
  }));
  const categories: Category[] = (s.categories ?? []).map((c: any) => ({
    id: reqStr(c.id),
    name: reqStr(c.name),
    kind: c.kind,
  }));
  const transactions: Transaction[] = (s.transactions ?? []).map((t: any) => {
    const { rowVersion: _rv, ...rest } = t;
    void _rv;
    return {
      ...rest,
      amount: wireInt(t.amount, MAX_MINOR),
      ...(t.toAmount !== undefined ? { toAmount: wireInt(t.toAmount, MAX_MINOR) } : {}),
      ...(t.quantity !== undefined ? { quantity: wireInt(t.quantity, MAX_QTY) } : {}),
      // MULTIMONEDA 02: comisión opcional (0 = sin comisión; jsonb_strip_nulls
      // la omite en las transferencias antiguas).
      ...(t.feeAmount !== undefined ? { feeAmount: wireInt(t.feeAmount, MAX_MINOR) } : {}),
    };
  });
  const investments: Investment[] = (s.investments ?? []).map((i: any) => ({
    id: reqStr(i.id),
    name: reqStr(i.name),
    kind: i.kind,
    currency: i.currency,
    currentValue: wireInt(i.currentValue, MAX_MINOR),
    valuations: (i.valuations ?? []).map((v: any) => ({
      date: reqStr(v.date),
      value: wireInt(v.value, MAX_MINOR),
      includedTxIds: v.includedTxIds,
    })),
  }));
  const budgets: Budget[] = (s.budgets ?? []).map((b: any) => ({
    id: reqStr(b.id),
    categoryId: reqStr(b.categoryId),
    currency: b.currency,
    limit: wireInt(b.limit, MAX_MINOR),
  }));
  const settings: Settings = s.settings;
  return { accounts, balanceAdjustments, categories, transactions, investments, budgets, settings };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Dominio → fila PostgREST. Jamas incluye user_id: lo fija la sesion (defecto auth.uid()). */
export function accountToRow(a: Account): Record<string, unknown> {
  return { id: a.id, name: a.name, type: a.type, currency: a.currency, opening_balance: a.openingBalance };
}

/** Cuerpo de un UPDATE: `authenticated` no tiene GRANT UPDATE sobre `id`, y PostgREST
 *  lo incluiría en el SET aunque no cambie (403 permission denied). */
export function withoutId(row: Record<string, unknown>): Record<string, unknown> {
  const { id: _id, ...rest } = row;
  void _id;
  return rest;
}

export function categoryToRow(c: Category): Record<string, unknown> {
  return { id: c.id, name: c.name, kind: c.kind };
}

export function settingsToRow(s: Settings): Record<string, unknown> {
  return { main_currency: s.mainCurrency, hide_amounts: s.hideAmounts };
}

/** Metadata de inversion (sin currentValue/valuations: los deriva el servidor). */
export function investmentToRow(i: Investment): Record<string, unknown> {
  return { id: i.id, name: i.name, kind: i.kind, currency: i.currency };
}

export function budgetToRow(b: Budget): Record<string, unknown> {
  return { id: b.id, category_id: b.categoryId, currency: b.currency, limit: b.limit };
}

/** Movimiento del dominio → payload wire de save_transaction (enteros como texto). */
export function transactionToWire(t: Transaction): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: t.id,
    type: t.type,
    date: t.date,
    amount: String(t.amount),
    accountId: t.accountId,
  };
  if (t.toAccountId !== undefined) out.toAccountId = t.toAccountId;
  if (t.toAmount !== undefined) out.toAmount = String(t.toAmount);
  if (t.categoryId !== undefined) out.categoryId = t.categoryId;
  if (t.investmentId !== undefined) out.investmentId = t.investmentId;
  if (t.quantity !== undefined) out.quantity = String(t.quantity);
  if (t.closesPosition !== undefined) out.closesPosition = t.closesPosition;
  if (t.description !== undefined) out.description = t.description;
  // MULTIMONEDA 01A: la trazabilidad de la tasa viaja con el movimiento (si no,
  // el BFF guardaría la transferencia SIN su tasa y sus metadatos).
  if (t.rate !== undefined) out.rate = t.rate;
  if (t.rateEffectiveDate !== undefined) out.rateEffectiveDate = t.rateEffectiveDate;
  if (t.rateSource !== undefined) out.rateSource = t.rateSource;
  if (t.rateVerificationMethod !== undefined) out.rateVerificationMethod = t.rateVerificationMethod;
  if (t.rateFxRateId !== undefined) out.rateFxRateId = t.rateFxRateId;
  // MULTIMONEDA 02: la comisión viaja como texto (ausente = cero; el servidor
  // valida rango, precisión y alcance con `_wire_int` + trigger + CHECK).
  if (t.feeAmount !== undefined) out.feeAmount = String(t.feeAmount);
  return out;
}

/** Extrae { status, code, message } del error de PostgREST (supabase-js).
 *  Los rechazos de dominio de las RPC (`_fail`/`_map_error`) viajan con el código
 *  de aplicación en `message` (p. ej. "validation") y el texto propio en
 *  `details`: se prefiere ese texto (siempre controlado por la BD, nunca SQL) de
 *  modo que el rechazo llegue explicado y no como un genérico opaco. */
export function toRepoHttp(error: unknown): { status: number; code: unknown; message: unknown } {
  const e = error as {
    statusCode?: number; status?: number; code?: unknown; message?: unknown; details?: unknown;
  } | null;
  // PostgrestError (supabase-js) no trae el estado HTTP, solo el SQLSTATE/PGRST en `code`: se deduce igual que PostgREST.
  const status =
    typeof e?.statusCode === "number"
      ? e.statusCode
      : typeof e?.status === "number"
        ? e.status
        : statusFromCode(e?.code) ?? 500;
  const detalles = typeof e?.details === "string" && e.details.trim() !== "" ? e.details : null;
  return { status, code: e?.code ?? null, message: detalles ?? e?.message ?? null };
}

function statusFromCode(code: unknown): number | null {
  const c = String(code ?? "");
  if (c === "P0001" || c === "23502" || c === "23514" || /^22/.test(c)) return 400;
  if (c === "42501") return 403;
  if (/^23/.test(c)) return 409;
  if (c === "PGRST301" || c === "PGRST303") return 401;
  if (c === "PGRST116") return 404;
  return null;
}

/** HTTP seguro para un codigo centralizado (sin filtrar detalles). */
export function repoHttpStatus(code: RepoError["code"]): number {
  switch (code) {
    case "no-auth":
      return 401;
    case "no-encontrado":
      return 404;
    case "conflicto":
      return 409;
    case "validacion":
      return 400;
    case "rechazado":
      return 403;
    default:
      return 502;
  }
}

/** rowVersion por movimiento desde el snapshot crudo (para optimistic locking). */
/* eslint-disable @typescript-eslint/no-explicit-any */
export function extractTxVersions(s: any): Map<string, string> {
  const map = new Map<string, string>();
  for (const t of (s?.transactions ?? [])) {
    if (t && typeof t.id === "string" && typeof t.rowVersion === "string") {
      map.set(t.id, t.rowVersion);
    }
  }
  return map;
}

/**
 * Sanea el wire crudo antes de enviarlo al navegador: elimina metadatos
 * internos no usados por el dominio (recordedAt/reviewNeededAt).
 * Conserva rowVersion (optimistic locking del BFF) y todos los campos
 * del contrato. No transforma valores.
 */
export function sanitizeSnapshot(s: any): any {
  if (!s || typeof s !== "object" || Array.isArray(s)) return s;
  const invs = Array.isArray(s.investments) ? s.investments : [];
  return {
    ...s,
    investments: invs.map((i: any) => ({
      ...i,
      valuations: (Array.isArray(i?.valuations) ? i.valuations : []).map((v: any) => {
        if (!v || typeof v !== "object") return v;
        const { recordedAt: _r, reviewNeededAt: _rv, ...rest } = v;
        void _r;
        void _rv;
        return rest;
      }),
    })),
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Diagnostico seguro del contrato snapshot: devuelve el PRIMER campo que
 * incumple (ruta + tipo esperado + tipo recibido). Jamas incluye valores,
 * correos, identificadores ni tokens: solo formas. Uso exclusivo en logs
 * del servidor; el cliente conserva el mensaje generico.
 */
export type ContractIssue = { path: string; expected: string; received: string };

const kindOf = (v: any): string =>
  v === null ? "null" : Array.isArray(v) ? "array" : typeof v;
const isIntText = (v: any): boolean => typeof v === "string" && /^-?[0-9]{1,16}$/.test(v);

export function diagnoseSnapshot(s: any): ContractIssue | null {
  if (!s || typeof s !== "object") return { path: "$", expected: "object", received: kindOf(s) };
  const checkStr = (path: string, v: any): ContractIssue | null =>
    typeof v === "string" ? null : { path, expected: "string", received: kindOf(v) };
  const checkIntText = (path: string, v: any): ContractIssue | null =>
    isIntText(v) ? null : { path, expected: "texto-entero", received: kindOf(v) };
  for (const [key, fields] of [
    ["accounts", ["id", "name"]],
    ["categories", ["id", "name"]],
  ] as const) {
    const arr = s[key];
    if (arr === undefined) continue;
    if (!Array.isArray(arr)) return { path: key, expected: "array", received: kindOf(arr) };
    for (let i = 0; i < arr.length; i++) {
      for (const f of fields) {
        const bad = checkStr(`${key}[${i}].${f}`, arr[i]?.[f]);
        if (bad) return bad;
      }
      if (key === "accounts") {
        const bad = checkIntText(`${key}[${i}].openingBalance`, arr[i]?.openingBalance);
        if (bad) return bad;
      }
    }
  }
  const txs = s.transactions;
  if (txs !== undefined) {
    if (!Array.isArray(txs)) return { path: "transactions", expected: "array", received: kindOf(txs) };
    for (let i = 0; i < txs.length; i++) {
      const t = txs[i];
      for (const f of ["id", "date"] as const) {
        const bad = checkStr(`transactions[${i}].${f}`, t?.[f]);
        if (bad) return bad;
      }
      for (const f of ["amount", "toAmount", "quantity", "feeAmount"] as const) {
        if (t?.[f] === undefined) continue;
        const bad = checkIntText(`transactions[${i}].${f}`, t[f]);
        if (bad) return bad;
      }
    }
  }
  const invs = s.investments;
  if (invs !== undefined) {
    if (!Array.isArray(invs)) return { path: "investments", expected: "array", received: kindOf(invs) };
    for (let i = 0; i < invs.length; i++) {
      for (const f of ["id", "name"] as const) {
        const bad = checkStr(`investments[${i}].${f}`, invs[i]?.[f]);
        if (bad) return bad;
      }
      const bad = checkIntText(`investments[${i}].currentValue`, invs[i]?.currentValue);
      if (bad) return bad;
      const vals = invs[i]?.valuations ?? [];
      if (!Array.isArray(vals)) return { path: `investments[${i}].valuations`, expected: "array", received: kindOf(vals) };
      for (let j = 0; j < vals.length; j++) {
        const b1 = checkStr(`investments[${i}].valuations[${j}].date`, vals[j]?.date);
        if (b1) return b1;
        const b2 = checkIntText(`investments[${i}].valuations[${j}].value`, vals[j]?.value);
        if (b2) return b2;
      }
    }
  }
  const buds = s.budgets;
  if (buds !== undefined) {
    if (!Array.isArray(buds)) return { path: "budgets", expected: "array", received: kindOf(buds) };
    for (let i = 0; i < buds.length; i++) {
      for (const f of ["id", "categoryId"] as const) {
        const bad = checkStr(`budgets[${i}].${f}`, buds[i]?.[f]);
        if (bad) return bad;
      }
      const bad = checkIntText(`budgets[${i}].limit`, buds[i]?.limit);
      if (bad) return bad;
    }
  }
  return null;
}
