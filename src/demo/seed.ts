import { addMonths, monthRange, todayISO } from "@/domain/dates";
import { newValuation } from "@/domain/investments";
import { mulDiv, QTY_DECIMALS } from "@/domain/money";
import type { Account, AppData, Category, Investment, Transaction, Valuation } from "@/domain/types";

// Datos 100 % ficticios y deterministas (PRNG con semilla) para ~12 meses.

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const accounts: Account[] = [
  { id: "acc-cash", name: "Efectivo", type: "cash", currency: "USD", openingBalance: 15000 },
  { id: "acc-bank", name: "Banco principal", type: "bank", currency: "USD", openingBalance: 250000 },
  { id: "acc-savings", name: "Cuenta de ahorro", type: "savings", currency: "USD", openingBalance: 800000 },
  { id: "acc-wallet", name: "Billetera digital", type: "wallet", currency: "USD", openingBalance: 30000 },
  { id: "acc-ves", name: "Cuenta en bolívares", type: "bank", currency: "VES", openingBalance: 1500000 },
  { id: "acc-usdt", name: "Billetera USDT", type: "wallet", currency: "USDT", openingBalance: 60000 },
];

const categories: Category[] = [
  ...["Vivienda", "Alimentación", "Transporte", "Salud", "Ocio", "Suscripciones", "Educación", "Ropa", "Otros gastos"].map(
    (name, i): Category => ({ id: `cat-e${i}`, name, kind: "expense" }),
  ),
  ...["Salario", "Freelance", "Intereses"].map((name, i): Category => ({ id: `cat-i${i}`, name, kind: "income" })),
];
const cat = (name: string) => categories.find((c) => c.name === name)!.id;

// `price`: precio unitario inicial en unidades menores (p. ej. 6000000 = 60.000,00). Solo para datos ficticios.
const INVESTMENTS = [
  { id: "inv-etf", name: "ETF indexado mundial", kind: "etf", currency: "USD", price: 10000, drift: 0.008, vol: 0.025 },
  { id: "inv-stock", name: "Acciones tecnológicas", kind: "stock", currency: "USD", price: 18000, drift: 0.012, vol: 0.05 },
  { id: "inv-btc", name: "Bitcoin", kind: "crypto", currency: "USD", price: 6000000, drift: 0.02, vol: 0.13 },
  { id: "inv-eth", name: "Ether", kind: "crypto", currency: "USDT", price: 300000, drift: 0.015, vol: 0.14 },
] as const;
const UNIT = 10 ** QTY_DECIMALS;

export function buildDemoData(now = new Date()): AppData {
  const rnd = mulberry32(2024);
  const between = (min: number, max: number) => Math.round(min + rnd() * (max - min));
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
  const today = todayISO(now);
  const thisMonth = today.slice(0, 7);
  const months = monthRange(addMonths(thisMonth, -11), thisMonth);

  const txs: Transaction[] = [];
  let n = 0;
  const push = (month: string, day: number, t: Omit<Transaction, "id" | "date" | "amount"> & { amount: number }) => {
    const date = `${month}-${String(day).padStart(2, "0")}`;
    if (date > today) return;
    txs.push({ id: `tx-${String(++n).padStart(4, "0")}`, date, ...t });
  };
  const expense = (m: string, d: number, accountId: string, category: string, amount: number, description?: string) =>
    push(m, d, { type: "expense", accountId, categoryId: cat(category), amount, description });
  const income = (m: string, d: number, accountId: string, category: string, amount: number, description?: string) =>
    push(m, d, { type: "income", accountId, categoryId: cat(category), amount, description });

  // Estado por inversión: precio de mercado ficticio y cantidad.
  const st: Record<string, { price: number; qty: number; valuations: Valuation[] }> = Object.fromEntries(
    INVESTMENTS.map((x) => [x.id, { price: x.price, qty: 0, valuations: [] }]),
  );
  months.forEach((m, i) => {
    for (const spec of INVESTMENTS) st[spec.id].price = Math.max(1, Math.round(st[spec.id].price * (1 + spec.drift + (rnd() - 0.5) * 2 * spec.vol)));
    income(m, 2, "acc-bank", "Salario", i < 6 ? 240000 : 255000, "Nómina");
    if (rnd() < 0.45) income(m, between(10, 25), "acc-wallet", "Freelance", between(15000, 60000), "Proyecto freelance");
    income(m, 28, "acc-savings", "Intereses", between(250, 450), "Intereses mensuales");
    expense(m, 3, "acc-bank", "Vivienda", 65000, "Alquiler");
    expense(m, 5, "acc-bank", "Vivienda", between(7000, 11000), "Luz, agua e internet");
    expense(m, 8, "acc-wallet", "Suscripciones", 1299, "Streaming");
    expense(m, 8, "acc-wallet", "Suscripciones", 999, "Música");
    expense(m, 9, "acc-wallet", "Suscripciones", 299, "Almacenamiento en la nube");
    for (let k = 0; k < between(5, 7); k++)
      expense(m, between(1, 28), pick(["acc-cash", "acc-bank"]), "Alimentación", between(1800, 9500), pick(["Supermercado", "Mercado", "Panadería"]));
    for (let k = 0; k < between(3, 5); k++)
      expense(m, between(1, 28), pick(["acc-cash", "acc-wallet"]), "Transporte", between(300, 2500), pick(["Transporte público", "Taxi", "Gasolina"]));
    for (let k = 0; k < between(2, 3); k++)
      expense(m, between(1, 28), "acc-bank", "Ocio", between(1500, 6500), pick(["Cine", "Restaurante", "Salida con amigos"]));
    if (rnd() < 0.4) expense(m, between(1, 28), "acc-bank", "Salud", between(2500, 9000), "Farmacia / consulta");
    if (rnd() < 0.3) expense(m, between(1, 28), "acc-bank", "Ropa", between(3000, 9000), "Ropa");
    if (i % 4 === 0) expense(m, 15, "acc-bank", "Educación", 4500, "Curso online");
    if (rnd() < 0.3) expense(m, between(1, 28), "acc-cash", "Otros gastos", between(500, 3000));
    // Gastos en bolívares
    for (let k = 0; k < 2; k++) expense(m, between(1, 28), "acc-ves", "Alimentación", between(30000, 90000), "Compras en bolívares");
    // Transferencias internas (no son gasto ni ingreso)
    push(m, 6, { type: "transfer", accountId: "acc-bank", toAccountId: "acc-savings", amount: 30000, toAmount: 30000, description: "Ahorro mensual" });
    push(m, 7, { type: "transfer", accountId: "acc-bank", toAccountId: "acc-cash", amount: 25000, toAmount: 25000, description: "Retiro de efectivo" });
    if (i % 3 === 1) push(m, 12, { type: "transfer", accountId: "acc-bank", toAccountId: "acc-wallet", amount: 15000, toAmount: 15000 });
    if (i % 2 === 0) {
      const usdt = between(2000, 5000);
      push(m, 14, { type: "transfer", accountId: "acc-usdt", toAccountId: "acc-ves", amount: usdt, toAmount: Math.round(usdt * 36.5), description: "Cambio de USDT a bolívares (demo)" });
    }
    // Compras (aportes de capital, no consumo) con cantidad al precio de mercado ficticio del mes.
    const buy = (id: string, account: string, amount: number) => {
      if (`${m}-20` > today) return;
      const quantity = mulDiv(amount, UNIT, st[id].price);
      push(m, 20, { type: "investment", accountId: account, investmentId: id, amount, quantity, description: "Aporte" });
      st[id].qty += quantity;
    };
    buy("inv-etf", "acc-bank", 15000);
    if (i % 2 === 1) buy("inv-stock", "acc-bank", 7500);
    if (i % 3 === 0) buy("inv-btc", "acc-wallet", 5000);
    buy("inv-eth", "acc-usdt", 3000);
    // Una venta parcial del ETF (30 % de lo que hay) para mostrar resultado realizado.
    if (i === 8 && st["inv-etf"].qty > 0) {
      const quantity = Math.floor(st["inv-etf"].qty * 0.3);
      const proceeds = mulDiv(quantity, st["inv-etf"].price, UNIT);
      push(m, 22, { type: "divestment", accountId: "acc-bank", investmentId: "inv-etf", amount: proceeds, quantity, description: "Venta parcial" });
      st["inv-etf"].qty -= quantity;
    }
    // Valoración manual de fin de mes (o de hoy).
    for (const spec of INVESTMENTS) {
      const x = st[spec.id];
      x.valuations.push({ date: m === thisMonth ? today : `${m}-28`, value: mulDiv(x.qty, x.price, UNIT) });
    }
  });

  const investments: Investment[] = INVESTMENTS.map((spec) => {
    // Cada valoración incluye los movimientos ya registrados a su fecha (ver `Valuation`).
    const valuations = st[spec.id].valuations.map((v) => newValuation(v.date, v.value, txs.filter((t) => t.investmentId === spec.id && t.date <= v.date)));
    return { id: spec.id, name: spec.name, kind: spec.kind, currency: spec.currency, currentValue: valuations.at(-1)!.value, valuations };
  });
  return {
    accounts,
    categories,
    transactions: txs.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id.localeCompare(a.id))),
    investments,
    budgets: [
      { id: "bud-1", categoryId: cat("Alimentación"), currency: "USD", limit: 45000 },
      { id: "bud-2", categoryId: cat("Ocio"), currency: "USD", limit: 12000 },
      { id: "bud-3", categoryId: cat("Transporte"), currency: "USD", limit: 9000 },
      { id: "bud-4", categoryId: cat("Suscripciones"), currency: "USD", limit: 2500 },
    ],
    settings: { mainCurrency: "USD", hideAmounts: false },
  };
}
