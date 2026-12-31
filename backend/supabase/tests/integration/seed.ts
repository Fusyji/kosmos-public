import { expect } from "vitest";
import { insert, rpc, select, today, uuid, wireTx, type Session } from "./local-env";
import type { Transaction } from "@/domain/types";

export const UNIT = 100_000_000; // 1 unidad de activo = 10^8 atómicas

export type Basics = { bank: string; savings: string; ves: string; food: string; salary: string; etf: string; btc: string };

/** Datos base de un usuario creados por CRUD directo (RLS + GRANT por columna; sin user_id). */
export async function seedBasics(s: Session): Promise<Basics> {
  const b: Basics = { bank: uuid(), savings: uuid(), ves: uuid(), food: uuid(), salary: uuid(), etf: uuid(), btc: uuid() };
  const ok = (r: { status: number }) => expect(r.status, `alta directa ${JSON.stringify((r as { body?: unknown }).body)}`).toBe(201);
  ok(await insert(s, "accounts", [
    { id: b.bank, name: "Banco", type: "bank", currency: "USD", opening_balance: 100_000 },
    { id: b.savings, name: "Ahorro", type: "savings", currency: "USD", opening_balance: 0 },
    { id: b.ves, name: "Bs", type: "bank", currency: "VES", opening_balance: 0 },
  ]));
  ok(await insert(s, "categories", [
    { id: b.food, name: "Comida", kind: "expense" },
    { id: b.salary, name: "Salario", kind: "income" },
  ]));
  ok(await insert(s, "investments", [
    { id: b.etf, name: "ETF", kind: "etf", currency: "USD" },
    { id: b.btc, name: "BTC", kind: "crypto", currency: "USD" },
  ]));
  return b;
}

/** save_transaction con un request_id nuevo. */
export function save(s: Session, t: Transaction, opts: { expectedVersion?: string; ack?: string[]; sameDay?: boolean; requestId?: string } = {}) {
  return rpc(s, "save_transaction", {
    p_request_id: opts.requestId ?? uuid(),
    p_tx: wireTx(t),
    ...(opts.expectedVersion ? { p_expected_version: opts.expectedVersion } : {}),
    ...(opts.ack ? { p_ack: opts.ack } : {}),
    ...(opts.sameDay ? { p_same_day_included: true } : {}),
  });
}

export const buy = (b: Basics, date: string, amount: number, quantity?: number, investmentId = b.etf): Transaction => ({
  id: uuid(), type: "investment", date, amount, accountId: b.bank, investmentId, ...(quantity ? { quantity } : {}),
});
export const sell = (b: Basics, date: string, amount: number, quantity?: number, closes = false, investmentId = b.etf): Transaction => ({
  id: uuid(), type: "divestment", date, amount, accountId: b.bank, investmentId, ...(quantity ? { quantity } : {}), ...(closes ? { closesPosition: true } : {}),
});

export const valuate = (s: Session, investmentId: string, date: string, value: number, requestId = uuid()) =>
  rpc(s, "add_valuation", { p_request_id: requestId, p_investment_id: investmentId, p_date: date, p_value: String(value) });

export type Everything = Basics & { plan: string; income: string; adjustment: string };

/** Una fila en CADA tabla de usuario con acceso de cliente (movimiento, valoración y su instantánea, revisión, presupuesto, ajustes, gasto estimado, ingreso pendiente y abono, ajuste de saldo). */
export async function seedEverything(s: Session): Promise<Everything> {
  const b = await seedBasics(s);
  const ok = (r: { status: number }, what: string) => expect(r.status, what).toBeLessThan(300);
  ok(await save(s, { id: uuid(), type: "expense", date: today(), amount: 500, accountId: b.bank, categoryId: b.food }), "gasto");
  ok(await save(s, buy(b, today(), 1000, UNIT)), "compra");
  ok(await valuate(s, b.etf, today(), 1200), "valoración");
  ok(await insert(s, "budgets", [{ id: uuid(), category_id: b.food, currency: "USD", limit: 500 }]), "presupuesto");
  ok(await rpc(s, "app_bootstrap"), "ajustes");
  const plan = uuid();
  ok(await insert(s, "estimated_expenses", [{ id: plan, name: "Alquiler", kind: "fixed", month: "2026-12", day: 5, amount: 100, currency: "USD", category_id: b.food }]), "gasto estimado");
  const income = uuid();
  ok(await insert(s, "pending_income", [{ id: income, name: "Cobro", currency: "USD", amount: 1000 }]), "ingreso pendiente");
  ok(await insert(s, "pending_income_payments", [{ id: uuid(), pending_income_id: income, date: today(), amount: 100 }]), "abono");
  const adjustment = uuid();
  ok(await rpc(s, "set_account_balance", { p_account_id: b.bank, p_target: "5000", p_request_id: adjustment }), "ajuste de saldo");
  return { ...b, plan, income, adjustment };
}

/** Tablas de usuario que un cliente autenticado puede leer: todas llevan la política restrictiva de sesión Kosmos. */
export const GATED_TABLES = [
  "account_balance_adjustments", "accounts", "budgets", "categories", "estimated_expenses", "investments", "ledger_revisions",
  "pending_income", "pending_income_payments", "transactions", "user_settings", "valuation_transactions", "valuations",
] as const;

/** Filas visibles para la sesión `s` en cada tabla protegida. */
export async function visibleRows(s: { token: string }): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of GATED_TABLES) {
    const r = await select(s, t, "?select=user_id");
    expect(r.status, t).toBe(200);
    out[t] = (r.body as unknown[]).length;
  }
  return out;
}
