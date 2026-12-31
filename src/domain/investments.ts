import { impliedUnitPrice, mulDiv } from "./money";
import type { Investment, Transaction, Valuation } from "./types";

/**
 * Posición de una inversión, reconstruida SIEMPRE desde los movimientos (nada se guarda duplicado):
 *  - compra/aporte (`investment`) y venta/retiro (`divestment`) se reproducen en orden cronológico;
 *    en la misma fecha: primero las compras, luego las ventas parciales y por último la venta que CIERRA la posición;
 *    el resto, por id (determinista e independiente del orden del array: los movimientos no guardan hora).
 *  - coste medio: una venta con cantidad libera `costo × cantidad vendida ÷ cantidad en cartera`.
 *  - si falta información para calcular un indicador, el campo es `null` (nunca un importe inventado).
 *  - capital y mercado van separados: coste, aportado y realizado salen SOLO de los movimientos; el valor, de la
 *    última valoración (absoluta) más los movimientos que esa valoración no incluye (ver `inclusion`).
 */
export type Position = {
  /** Σ compras (capital aportado, bruto). */
  contributed: number;
  /** Σ ventas cobradas. */
  proceeds: number;
  /** compras − ventas. */
  netFlow: number;
  /** Cantidad en cartera (atómica 10^-8); null si alguna compra no indica cantidad. */
  quantity: number | null;
  /** Coste de lo que se mantiene; null si una venta parcial no tenía cantidad. */
  costBasis: number | null;
  /** Resultado realizado por ventas; null si no se puede calcular. */
  realized: number | null;
  /** Valor ESTIMADO actual (valoración manual + movimientos posteriores). */
  value: number;
  /** false = aún no hay ninguna valoración manual (el valor es solo capital neto). */
  valued: boolean;
  /** Posición cerrada por una venta total. */
  closed: boolean;
  /** Resultado no realizado = valor − coste; null si el coste no es calculable. */
  unrealized: number | null;
  /** No realizado ÷ coste × 100; null si no hay base. */
  roi: number | null;
  /** Precio unitario implícito (valor ÷ cantidad); null si no hay cantidad. */
  unitPrice: number | null;
  /** Inconsistencias (p. ej. vender más de lo que hay). */
  problems: string[];
};

/** Orden dentro de un mismo día: compras → ventas parciales → venta total. */
const rank = (t: Transaction) => (t.type === "investment" ? 0 : t.closesPosition ? 2 : 1);

/**
 * ¿La valoración `v` ya contiene el movimiento `t`? Una valoración es un valor ABSOLUTO a su fecha:
 *  - nuevas (`includedTxIds`): incluye lo que ya estaba registrado al valorar y lo registrado después con fecha
 *    ANTERIOR a la suya (un olvido retroactivo no es dinero nuevo). Lo registrado después con fecha igual o posterior se suma.
 *  - heredadas (sin `includedTxIds`): incluye todo lo fechado hasta su fecha.
 */
const inclusion = (v: Valuation) => {
  const known = v.includedTxIds && new Set(v.includedTxIds);
  return (t: Transaction) => (known ? known.has(t.id) || t.date < v.date : t.date <= v.date);
};

/** Valoración manual a `date`: guarda qué movimientos de la inversión ya estaban registrados (y por tanto incluidos). */
export const newValuation = (date: string, value: number, invTxs: Transaction[]): Valuation => ({ date, value, includedTxIds: invTxs.map((t) => t.id).sort() });

export function txsByInvestment(txs: Transaction[]): Map<string, Transaction[]> {
  const m = new Map<string, Transaction[]>();
  for (const t of txs) {
    if ((t.type !== "investment" && t.type !== "divestment") || !t.investmentId) continue;
    const list = m.get(t.investmentId);
    if (list) list.push(t);
    else m.set(t.investmentId, [t]);
  }
  return m;
}

const chrono = (a: Transaction, b: Transaction) =>
  a.date !== b.date ? (a.date < b.date ? -1 : 1) : rank(a) !== rank(b) ? rank(a) - rank(b) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/** `invTxs`: movimientos de ESTA inversión (ver txsByInvestment). `upTo`: fecha ISO inclusive. */
export function positionOf(inv: Investment, invTxs: Transaction[], upTo?: string): Position {
  const txs = invTxs.filter((t) => !upTo || t.date <= upTo).sort(chrono);
  const problems: string[] = [];
  let contributed = 0;
  let proceeds = 0;
  let quantity: number | null = 0;
  let costBasis: number | null = 0;
  let realized: number | null = 0;
  let closedAt: string | null = null; // fecha de la última venta total sin compras posteriores

  for (const t of txs) {
    if (t.type === "investment") {
      contributed += t.amount;
      if (costBasis !== null) costBasis += t.amount;
      quantity = quantity !== null && t.quantity !== undefined ? quantity + t.quantity : null;
      closedAt = null;
      continue;
    }
    proceeds += t.amount;
    if (t.closesPosition) {
      if (quantity !== null && t.quantity !== undefined && t.quantity !== quantity) problems.push(`La venta total del ${t.date} no coincide con la cantidad en cartera`);
      realized = realized !== null && costBasis !== null ? realized + t.amount - costBasis : null;
      quantity = 0;
      costBasis = 0;
      closedAt = t.date;
      continue;
    }
    const sold = t.quantity;
    if (sold !== undefined && quantity !== null && sold > quantity) problems.push(`La venta del ${t.date} supera la cantidad en cartera`);
    if (sold !== undefined && quantity !== null && costBasis !== null && sold <= quantity && quantity > 0) {
      const released = sold === quantity ? costBasis : mulDiv(costBasis, sold, quantity);
      realized = realized !== null ? realized + t.amount - released : null;
      costBasis -= released;
      quantity -= sold;
    } else {
      // Venta parcial sin base suficiente: el coste y el resultado realizado dejan de ser calculables.
      costBasis = null;
      realized = null;
      quantity = sold !== undefined && quantity !== null ? Math.max(0, quantity - sold) : null;
    }
  }

  const netFlow = contributed - proceeds;
  const vals = inv.valuations.map((v, i) => ({ v, i })).filter(({ v }) => !upTo || v.date <= upTo).sort((a, b) => (a.v.date < b.v.date ? -1 : a.v.date > b.v.date ? 1 : a.i - b.i));
  const last = vals.at(-1)?.v;
  // Valor = valoración absoluta + flujo neto de los movimientos que ella NO incluye.
  const included = last && inclusion(last);
  let value = last ? Math.max(0, last.value + txs.reduce((s, t) => (included!(t) ? s : s + (t.type === "investment" ? t.amount : -t.amount)), 0)) : Math.max(0, netFlow);
  const closed = closedAt !== null && (!last || last.date <= closedAt);
  if (closed) value = 0;

  const unrealized = costBasis === null ? null : value - costBasis;
  return {
    contributed,
    proceeds,
    netFlow,
    quantity,
    costBasis,
    realized,
    value,
    valued: !!last,
    closed,
    unrealized,
    roi: unrealized !== null && costBasis! > 0 ? (unrealized / costBasis!) * 100 : null,
    unitPrice: quantity !== null && quantity > 0 ? impliedUnitPrice(value, quantity) : null,
    problems,
  };
}

/** Suma de posiciones por moneda. Un indicador es null si falta en ALGUNA posición de esa moneda. */
export function portfolioTotals(investments: Investment[], txs: Transaction[]) {
  const by = txsByInvestment(txs);
  const out = new Map<string, { value: number; contributed: number; proceeds: number; costBasis: number | null; realized: number | null; unrealized: number | null }>();
  for (const inv of investments) {
    const p = positionOf(inv, by.get(inv.id) ?? []);
    const cur = out.get(inv.currency) ?? { value: 0, contributed: 0, proceeds: 0, costBasis: 0, realized: 0, unrealized: 0 };
    cur.value += p.value;
    cur.contributed += p.contributed;
    cur.proceeds += p.proceeds;
    cur.costBasis = cur.costBasis !== null && p.costBasis !== null ? cur.costBasis + p.costBasis : null;
    cur.realized = cur.realized !== null && p.realized !== null ? cur.realized + p.realized : null;
    cur.unrealized = cur.unrealized !== null && p.unrealized !== null ? cur.unrealized + p.unrealized : null;
    out.set(inv.currency, cur);
  }
  return out;
}
