import type { AppData, Investment, Transaction } from "@/domain/types";

export const UNIT = 100_000_000; // 1 unidad entera = 10^8 atómicas

export const base: AppData = {
  accounts: [
    { id: "a", name: "Banco", type: "bank", currency: "USD", openingBalance: 100000 },
    { id: "b", name: "Ahorro", type: "savings", currency: "USD", openingBalance: 0 },
    { id: "c", name: "Bs", type: "bank", currency: "VES", openingBalance: 0 },
  ],
  categories: [
    { id: "food", name: "Comida", kind: "expense" },
    { id: "pay", name: "Salario", kind: "income" },
  ],
  transactions: [],
  investments: [{ id: "i", name: "ETF", kind: "etf", currency: "USD", currentValue: 0, valuations: [] }],
  budgets: [],
  settings: { mainCurrency: "USD", hideAmounts: false },
};

let n = 0;
export const tx = (t: Partial<Transaction> & Pick<Transaction, "type" | "amount" | "accountId">): Transaction => ({ id: `t${String(++n).padStart(4, "0")}`, date: "2026-03-10", ...t });
export const withTx = (...transactions: Transaction[]): AppData => ({ ...base, transactions });
export const inv = (over: Partial<Investment> = {}): Investment => ({ ...base.investments[0], ...over });
export const buy = (date: string, amount: number, quantity?: number, id = "i") => tx({ type: "investment", date, amount, accountId: "a", investmentId: id, quantity });
export const sell = (date: string, amount: number, quantity?: number, closesPosition = false, id = "i") =>
  tx({ type: "divestment", date, amount, accountId: "a", investmentId: id, quantity, ...(closesPosition ? { closesPosition } : {}) });
