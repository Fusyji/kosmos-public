/* eslint-disable @typescript-eslint/no-explicit-any -- respuestas JSON del backend sin tipar; se validan con appDataSchema */
// Entorno de pruebas de integración contra una instancia LOCAL y desechable de InsForge.
// Lee solo la URL y la clave ANÓNIMA (las mismas que tendría un navegador); nunca la API key de administrador.
// Aborta si el destino no es localhost: estas pruebas crean usuarios y datos.
import { readFileSync } from "node:fs";
import path from "node:path";
import { MAX_MINOR, MAX_QTY } from "@/domain/money";
import type { AppData, Transaction } from "@/domain/types";

const dir = process.env.INSFORGE_LOCAL_DIR;
if (!dir) throw new Error("Define INSFORGE_LOCAL_DIR con el directorio de la instancia local (npx -y @insforge/cli local start)");
const project = JSON.parse(readFileSync(path.join(dir, ".insforge/project.json"), "utf8")) as { oss_host: string; project_name: string };
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(project.oss_host) || project.project_name !== "local")
  throw new Error(`ABORTADO: ${dir} no apunta a una instancia local`);
const env = Object.fromEntries(
  readFileSync(path.join(dir, ".env.local"), "utf8")
    .split("\n")
    .filter((l) => l.includes("="))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
);
if (env.NEXT_PUBLIC_INSFORGE_URL !== project.oss_host) throw new Error("ABORTADO: .env.local y project.json no coinciden");

export const BASE = project.oss_host;
export const ANON: string = env.NEXT_PUBLIC_INSFORGE_ANON_KEY;

export type Res = { status: number; body: any };

export async function call(token: string, method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res> {
  const r = await fetch(BASE + p, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    /* texto plano */
  }
  return { status: r.status, body: parsed };
}

export type Session = { id: string; token: string; email: string; password: string };
const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Alta por el flujo oficial de InsForge Auth (POST /api/auth/users) → sesión real con rol `authenticated`. */
export async function signUp(label: string): Promise<Session> {
  const email = `${label}-${runId}@example.test`;
  const password = `Pw-${crypto.randomUUID()}`;
  const r = await call(ANON, "POST", "/api/auth/users?client_type=server", { email, password });
  if (r.status !== 200 || !r.body?.accessToken) throw new Error(`alta fallida (${r.status})`);
  return { id: r.body.user.id, token: r.body.accessToken, email, password };
}

/** Segunda sesión independiente del mismo usuario (otro «dispositivo»). */
export async function signIn(s: Session): Promise<Session> {
  const r = await call(ANON, "POST", "/api/auth/sessions?client_type=server", { email: s.email, password: s.password });
  if (r.status !== 200 || !r.body?.accessToken) throw new Error(`inicio de sesión fallido (${r.status})`);
  return { ...s, token: r.body.accessToken };
}

export const rpc = (s: { token: string }, fn: string, args: Record<string, unknown> = {}) => call(s.token, "POST", `/api/database/rpc/${fn}`, args);
export const insert = (s: { token: string }, table: string, rows: Record<string, unknown>[]) => call(s.token, "POST", `/api/database/records/${table}`, rows);
export const select = (s: { token: string }, table: string, query = "") => call(s.token, "GET", `/api/database/records/${table}${query}`);
export const patch = (s: { token: string }, table: string, query: string, values: Record<string, unknown>) =>
  call(s.token, "PATCH", `/api/database/records/${table}${query}`, values, { Prefer: "return=representation" });
export const remove = (s: { token: string }, table: string, query: string) =>
  call(s.token, "DELETE", `/api/database/records/${table}${query}`, undefined, { Prefer: "return=representation" });

// ---------- Contrato de transporte: enteros como TEXTO, conversión explícita y validada ----------

/** Texto entero → number, solo si es un entero exacto dentro del máximo del dominio. Nunca parseFloat ni Number(texto) directo. */
export function wireInt(s: unknown, max: number): number {
  if (typeof s !== "string" || !/^-?[0-9]{1,16}$/.test(s)) throw new TypeError(`entero de transporte inválido: ${String(s)}`);
  const big = BigInt(s);
  if (big > BigInt(max) || big < -BigInt(max)) throw new RangeError(`fuera de rango: ${s}`);
  return Number(big);
}
const toWire = (n: number | undefined) => (n === undefined ? undefined : String(n));

/** Transaction del dominio → payload de save_transaction. */
export function wireTx(t: Transaction): Record<string, unknown> {
  const out: Record<string, unknown> = { ...t, amount: toWire(t.amount), toAmount: toWire(t.toAmount), quantity: toWire(t.quantity), feeAmount: toWire(t.feeAmount) };
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}

/** Respuesta de get_snapshot → AppData del dominio (convierte texto → number con validación). */
export function fromSnapshot(s: any): AppData {
  return {
    accounts: s.accounts.map((a: any) => ({ id: a.id, name: a.name, type: a.type, currency: a.currency, openingBalance: wireInt(a.openingBalance, MAX_MINOR) })),
    categories: s.categories.map((c: any) => ({ id: c.id, name: c.name, kind: c.kind })),
    transactions: s.transactions.map((t: any) => {
      const rest = { ...t };
      delete rest.rowVersion;
      return {
        ...rest,
        amount: wireInt(t.amount, MAX_MINOR),
        ...(t.toAmount !== undefined ? { toAmount: wireInt(t.toAmount, MAX_MINOR) } : {}),
        ...(t.quantity !== undefined ? { quantity: wireInt(t.quantity, MAX_QTY) } : {}),
        ...(t.feeAmount !== undefined ? { feeAmount: wireInt(t.feeAmount, MAX_MINOR) } : {}),
      };
    }),
    investments: s.investments.map((i: any) => ({
      id: i.id,
      name: i.name,
      kind: i.kind,
      currency: i.currency,
      currentValue: wireInt(i.currentValue, MAX_MINOR),
      valuations: i.valuations.map((v: any) => ({ date: v.date, value: wireInt(v.value, MAX_MINOR), includedTxIds: v.includedTxIds })),
    })),
    budgets: s.budgets.map((b: any) => ({ id: b.id, categoryId: b.categoryId, currency: b.currency, limit: wireInt(b.limit, MAX_MINOR) })),
    settings: s.settings,
  };
}

export const today = () => new Date().toISOString().slice(0, 10); // el contenedor usa UTC
export const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
export const uuid = () => crypto.randomUUID();
