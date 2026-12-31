import { positionOf, txsByInvestment } from "./investments";
import { addToMap } from "./money";
import { monthEnd, monthOf } from "./dates";
import type { Account, AppData, Budget, Currency, MoneyMap, Transaction } from "./types";

type Ledger = Pick<AppData, "accounts" | "transactions"> & Pick<AppData, "balanceAdjustments">;

const byId = <T extends { id: string }>(items: T[]) => new Map(items.map((i) => [i.id, i]));

/** Saldo de cada cuenta = apertura + movimientos hasta `upTo` (inclusive). */
export function accountBalances({ accounts, transactions, balanceAdjustments }: Ledger, upTo?: string): Map<string, number> {
  const bal = new Map(accounts.map((a) => [a.id, a.openingBalance]));
  const add = (id: string | undefined, n: number) => {
    if (id && bal.has(id)) bal.set(id, bal.get(id)! + n);
  };
  for (const t of transactions) {
    if (upTo && t.date > upTo) continue;
    if (t.type === "income" || t.type === "divestment") add(t.accountId, t.amount);
    else if (t.type === "expense" || t.type === "investment") add(t.accountId, -t.amount);
    else {
      // MULTIMONEDA 02: el origen debita principal + comisión (cero si no hay);
      // el destino acredita SOLO lo recibido — la comisión jamás le toca.
      add(t.accountId, -(t.amount + (t.feeAmount ?? 0)));
      add(t.toAccountId, t.toAmount ?? t.amount);
    }
  }
  for (const adjustment of balanceAdjustments ?? []) {
    if (!upTo || adjustment.date <= upTo) add(adjustment.accountId, adjustment.amount);
  }
  return bal;
}

/** Saldo disponible por moneda (sin inversiones). */
export function availableByCurrency(ledger: Ledger, upTo?: string): MoneyMap {
  const bal = accountBalances(ledger, upTo);
  const out: MoneyMap = {};
  for (const a of ledger.accounts) addToMap(out, a.currency, bal.get(a.id) ?? 0);
  return out;
}

/** Valor estimado por moneda de todas las posiciones (hasta `upTo`, o actual). */
export function portfolioValueByCurrency(investments: AppData["investments"], txs: Transaction[], upTo?: string): MoneyMap {
  const by = txsByInvestment(txs);
  const out: MoneyMap = {};
  for (const inv of investments) addToMap(out, inv.currency, positionOf(inv, by.get(inv.id) ?? [], upTo).value);
  return out;
}

/** Patrimonio = saldo de cuentas + valor estimado de inversiones, por moneda. */
export function netWorthByCurrency(data: AppData, upTo?: string): MoneyMap {
  const out = availableByCurrency(data, upTo);
  for (const [cur, v] of Object.entries(portfolioValueByCurrency(data.investments, data.transactions, upTo)) as [Currency, number][]) addToMap(out, cur, v);
  return out;
}

export type PeriodSummary = { income: MoneyMap; expense: MoneyMap; result: MoneyMap; invested: MoneyMap; divested: MoneyMap };

/**
 * Ingresos/gastos de los meses [from..to]. Las transferencias, los aportes a inversiones y las
 * ventas de inversiones NO son ingreso ni gasto (se reportan aparte en `invested` y `divested`).
 */
export function periodSummary({ accounts, transactions }: Ledger, from: string, to: string): PeriodSummary {
  const acc = byId(accounts);
  const s: PeriodSummary = { income: {}, expense: {}, result: {}, invested: {}, divested: {} };
  for (const t of transactions) {
    const m = monthOf(t.date);
    if (m < from || m > to) continue;
    const cur = acc.get(t.accountId)?.currency;
    if (!cur) continue;
    if (t.type === "income") addToMap(s.income, cur, t.amount);
    else if (t.type === "expense") addToMap(s.expense, cur, t.amount);
    else if (t.type === "investment") addToMap(s.invested, cur, t.amount);
    else if (t.type === "divestment") addToMap(s.divested, cur, t.amount);
  }
  for (const c of new Set([...Object.keys(s.income), ...Object.keys(s.expense)]) as Set<Currency>)
    s.result[c] = (s.income[c] ?? 0) - (s.expense[c] ?? 0);
  return s;
}

export type CategorySlice = { categoryId: string; name: string; value: number; pct: number };

export function expenseByCategory(data: AppData, from: string, to: string, currency: Currency): CategorySlice[] {
  const acc = byId(data.accounts);
  const cats = byId(data.categories);
  const totals = new Map<string, number>();
  let total = 0;
  for (const t of data.transactions) {
    const m = monthOf(t.date);
    if (t.type !== "expense" || m < from || m > to || acc.get(t.accountId)?.currency !== currency) continue;
    const key = t.categoryId ?? "";
    totals.set(key, (totals.get(key) ?? 0) + t.amount);
    total += t.amount;
  }
  return [...totals]
    .map(([categoryId, value]) => ({
      categoryId,
      name: cats.get(categoryId)?.name ?? "Sin categoría",
      value,
      pct: total > 0 ? (value / total) * 100 : 0,
    }))
    .sort((a, b) => b.value - a.value);
}

export type MonthPoint = {
  month: string;
  income: number;
  expense: number;
  result: number;
  netWorth: number;
  /** Saldo de cuentas (patrimonio sin inversiones). */
  accounts: number;
  portfolio: number;
  /** Aportes netos acumulados (compras − ventas). */
  contributed: number;
};

/** Serie mensual en UNA moneda, para gráficos. */
export function monthlySeries(data: AppData, months: string[], currency: Currency): MonthPoint[] {
  const accCur = new Map(data.accounts.map((a) => [a.id, a.currency]));
  const invs = data.investments.filter((i) => i.currency === currency);
  const invTxs = txsByInvestment(data.transactions);
  const rows = new Map<string, MonthPoint>(
    months.map((month) => [month, { month, income: 0, expense: 0, result: 0, netWorth: 0, accounts: 0, portfolio: 0, contributed: 0 }]),
  );
  for (const t of data.transactions) {
    const row = rows.get(monthOf(t.date));
    if (!row || accCur.get(t.accountId) !== currency) continue;
    if (t.type === "income") row.income += t.amount;
    else if (t.type === "expense") row.expense += t.amount;
  }
  for (const row of rows.values()) {
    const end = monthEnd(row.month);
    row.result = row.income - row.expense;
    row.netWorth = netWorthByCurrency(data, end)[currency] ?? 0;
    const pos = invs.map((i) => positionOf(i, invTxs.get(i.id) ?? [], end));
    row.portfolio = pos.reduce((s, p) => s + p.value, 0);
    row.accounts = row.netWorth - row.portfolio;
    row.contributed = pos.reduce((s, p) => s + p.netFlow, 0);
  }
  return months.map((m) => rows.get(m)!);
}

export function budgetUsage(b: Budget, data: Pick<AppData, "accounts" | "transactions">, month: string) {
  const acc = byId(data.accounts);
  let spent = 0;
  for (const t of data.transactions)
    if (t.type === "expense" && t.categoryId === b.categoryId && monthOf(t.date) === month && acc.get(t.accountId)?.currency === b.currency)
      spent += t.amount;
  const ratio = b.limit > 0 ? spent / b.limit : 0;
  return { spent, remaining: b.limit - spent, ratio, over: spent > b.limit };
}

export const currencyOf = (accounts: Account[], accountId: string) => accounts.find((a) => a.id === accountId)?.currency;

/** Más recientes primero; con la misma fecha, el último registrado primero. */
export function sortTransactions(txs: Transaction[]): Transaction[] {
  return txs
    .map((t, i) => ({ t, i }))
    .sort((a, b) => (a.t.date === b.t.date ? b.i - a.i : a.t.date < b.t.date ? 1 : -1))
    .map(({ t }) => t);
}
