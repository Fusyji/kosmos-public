/* eslint-disable @typescript-eslint/no-explicit-any -- respuestas JSON del backend sin tipar; se validan con appDataSchema */
// Entorno de pruebas de integración contra Postgres (imagen de Supabase) + PostgREST DESECHABLES, levantados por global-setup.ts.
// Nunca toca un Supabase remoto: aborta si hay SUPABASE_URL, si el host no es 127.0.0.1 o si el contenedor no es `kosmos-it-*`.
// No lee ficheros `.env*`; el secreto JWT solo existe en memoria (lo fija global-setup en process.env).
import { execFile } from "node:child_process";
import { expect } from "vitest";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { MAX_MINOR, MAX_QTY } from "@/domain/money";
import type { AppData, Transaction } from "@/domain/types";

const need = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`Falta ${k}: estas pruebas se ejecutan con \`npm run test:backend\` (global-setup levanta los contenedores)`);
  return v;
};
if (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL) throw new Error("ABORTADO: hay una URL de Supabase definida; este arnés solo habla con contenedores locales");
export const BASE = need("KOSMOS_IT_URL");
const PG = need("KOSMOS_IT_PG");
const SECRET = need("KOSMOS_IT_JWT_SECRET");
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE) || !PG.startsWith("kosmos-it-")) throw new Error("ABORTADO: el destino no es un contenedor local kosmos-it-*");

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");
/** JWT HS256 (el mismo esquema que PostgREST valida con PGRST_JWT_SECRET). */
function sign(claims: Record<string, unknown>): string {
  const body = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify({ ...claims, jti: randomUUID(), exp: Math.floor(Date.now() / 1000) + 3600 }))}`;
  return `${body}.${b64(createHmac("sha256", SECRET).update(body).digest())}`;
}
export const ANON: string = sign({ role: "anon" });
/** Administrador de la instancia local (rol `kosmos_it_admin`, BYPASSRLS, solo DML de tablas), el equivalente al project_admin de InsForge. Solo siembra. */
export const ADMIN: string = sign({ role: "kosmos_it_admin" });

/** SQL como `postgres` dentro del contenedor (siembra y manipulación de estado; no existe vía PostgREST). Devuelve la salida tal cual (-At). */
export function sql(query: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = execFile("docker", ["exec", "-i", PG, "psql", "-h", "127.0.0.1", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-X", "-At"], { maxBuffer: 1 << 24 }, (e, out, err) =>
      e ? reject(new Error(`psql: ${err.trim() || e.message}`)) : resolve(out.trim()),
    );
    p.stdin!.end(query);
  });
}

export type Res = { status: number; body: any };

/** Rechazo EXACTO: código HTTP, código SQLSTATE/PostgREST y, si se indica, mensaje. Sustituye a los «status >= 400», que aprueban cualquier fallo. */
export function expectErr(r: Res, status: number, code: string, message?: string) {
  if (process.env.KOSMOS_IT_DISCOVER) console.error("DISCOVER", new Error().stack?.split("\n")[2]?.trim(), JSON.stringify([r.status, r.body?.code, r.body?.message]));
  expect(message === undefined ? [r.status, r.body?.code] : [r.status, r.body?.code, r.body?.message]).toEqual(message === undefined ? [status, code] : [status, code, message]);
}
/** JWT → token de sesión Kosmos que se envía en `X-Kosmos-Session` (la puerta `kosmos_session_allowed()`). */
const kosmosOf = new Map<string, string>();

export async function call(token: string, method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res> {
  const k = kosmosOf.get(token);
  const r = await fetch(BASE + p, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(k ? { "X-Kosmos-Session": k } : {}), ...headers },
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

export type Session = { id: string; token: string; email: string; password: string; kosmos: string };
const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const jwtFor = (id: string, kosmos?: string): string => {
  const t = sign({ role: "authenticated", sub: id, aud: "authenticated" });
  if (kosmos) kosmosOf.set(t, kosmos);
  return t;
};

/**
 * Alta de un usuario con sesión completa: fila en auth.users, perfil de seguridad y sesión Kosmos (hash SHA-256 del token que viaja en
 * `X-Kosmos-Session`). GoTrue y el OTP no están en el arnés: se siembran como los dejaría el BFF tras un inicio de sesión válido.
 */
export async function signUp(label: string): Promise<Session> {
  const id = randomUUID();
  const email = `${label}-${runId}-${id.slice(0, 8)}@example.test`;
  const kosmos = randomUUID() + randomUUID();
  const hash = createHash("sha256").update(kosmos, "utf8").digest("hex");
  await sql(`
    insert into auth.users(id, aud, role, email) values ('${id}', 'authenticated', 'authenticated', '${email}');
    insert into public.kosmos_security_profiles(user_id) values ('${id}');
    insert into public.kosmos_sessions(user_id, token_hash, user_agent) values ('${id}', '${hash}', 'kosmos-it');`);
  return { id, token: jwtFor(id, kosmos), email, password: "", kosmos };
}

/** Segundo JWT del mismo usuario y la misma sesión Kosmos (otro «dispositivo»). */
export async function signIn(s: Session): Promise<Session> {
  return { ...s, token: jwtFor(s.id, s.kosmos) };
}

/** JWT válido del usuario SIN cabecera `X-Kosmos-Session` (sesión Kosmos inexistente para la puerta). */
export const withoutSession = (s: Session): Session => ({ ...s, token: jwtFor(s.id) });
/** JWT del usuario `s` con la cabecera X-Kosmos-Session de OTRA sesión (p. ej. la de otro usuario). */
export const withKosmos = (s: Session, kosmos: string): Session => ({ ...s, token: jwtFor(s.id, kosmos), kosmos });

export const rpc = (s: { token: string }, fn: string, args: Record<string, unknown> = {}) => call(s.token, "POST", `/rpc/${fn}`, args);
export const insert = (s: { token: string }, table: string, rows: Record<string, unknown>[]) => call(s.token, "POST", `/${table}`, rows);
export const select = (s: { token: string }, table: string, query = "") => call(s.token, "GET", `/${table}${query}`);
export const patch = (s: { token: string }, table: string, query: string, values: Record<string, unknown>) =>
  call(s.token, "PATCH", `/${table}${query}`, values, { Prefer: "return=representation" });
export const remove = (s: { token: string }, table: string, query: string) =>
  call(s.token, "DELETE", `/${table}${query}`, undefined, { Prefer: "return=representation" });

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
