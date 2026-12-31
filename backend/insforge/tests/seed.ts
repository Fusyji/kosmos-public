import { expect } from "vitest";
import { insert, rpc, uuid, wireTx, type Session } from "./local-env";
import type { Transaction } from "@/domain/types";

export const UNIT = 100_000_000; // 1 unidad de activo = 10^8 atómicas

export type Basics = { bank: string; savings: string; ves: string; food: string; salary: string; etf: string; btc: string };

/** Datos base de un usuario creados por CRUD directo (RLS + GRANT por columna; sin user_id). */
export async function seedBasics(s: Session): Promise<Basics> {
  const b: Basics = { bank: uuid(), savings: uuid(), ves: uuid(), food: uuid(), salary: uuid(), etf: uuid(), btc: uuid() };
  const ok = (r: { status: number }) => expect(r.status, "alta directa").toBe(201);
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
