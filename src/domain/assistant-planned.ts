// Ingresos pendientes («¿cuánto me deben?») y gastos estimados («¿qué me falta por pagar?»). No vienen con `AppData`:
// la pantalla los carga solo cuando `plannedTopic` dice que la pregunta trata de ellos. Recibe el texto normalizado.
import { askedPeriod } from "./assistant-period";
import { addMonths, monthLong, monthOf } from "./dates";
import { appliesInMonth, estimatedDueDate, type EstimatedExpense } from "./estimated-expenses";
import { pendingRemaining, type PendingData } from "./pending-income";
import { CURRENCIES, type Currency, type MoneyMap } from "./types";

export type Planned = {
  pending?: PendingData;
  /** `paidIds`: gastos estimados ya pagados en `plannedMonth` de la pregunta. */
  estimated?: { expenses: EstimatedExpense[]; paidIds: string[] };
};
export type PlannedTopic = "pending" | "estimated";

const PENDING = /\b(por cobrar|me deben?|me adeudan?|me tienen? que (pagar|dar)|falta(n)? (por )?cobrar|(ingresos?|cobros?|abonos?) pendientes?|por recibir)\b/;
const ESTIMATED = /\b(gastos? (estimados?|previstos?|planificados?|programados?|fijos?|pendientes?)|pagos? (pendientes?|fijos?|proximos?)|proximos pagos|por pagar|(falta|tengo que|debo) pagar|que me toca pagar)\b/;

export const plannedTopic = (q: string): PlannedTopic | null => (PENDING.test(q) ? "pending" : ESTIMATED.test(q) ? "estimated" : null);

/** Mes de los gastos estimados que pide la pregunta; `null` si pide algo que no es un mes. */
export function plannedMonth(q: string, today: string): string | null {
  const cur = monthOf(today);
  if (/\b(proximo mes|mes que viene|mes siguiente)\b/.test(q)) return addMonths(cur, 1);
  const period = askedPeriod(q.replace(/\bproximos pagos\b|\bpagos? proximos?\b/, "pagos"), today);
  if (!period?.month) return null;
  // Planificar mira hacia delante: «diciembre» sin año es el que viene, no el del año pasado.
  const upcoming = `${cur.slice(0, 4)}-${period.month.slice(5)}`;
  return !/\b(20\d\d|pasad[oa]|anterior)\b/.test(q) && period.month < cur && upcoming > cur ? upcoming : period.month;
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const GENERIC = new Set(["prestamo", "pago", "deuda", "cobro", "para", "por", "del", "las", "los", "una"]);

type Fmt = (minor: number, currency: Currency) => string;
const totals = (map: MoneyMap, fmt: Fmt) => CURRENCIES.filter((c) => map[c] !== undefined).map((c) => `• ${fmt(map[c]!, c)}`);
const add = (map: MoneyMap, c: Currency, n: number) => (map[c] = (map[c] ?? 0) + n);

export function pendingLines(q: string, data: PendingData, fmt: Fmt, only?: Currency): string[] {
  const open = data.incomes
    .map((income) => ({ income, left: pendingRemaining(income, data.payments) }))
    .filter(({ income, left }) => left > 0 && (!only || income.currency === only));
  if (!open.length) return ["No tienes ingresos pendientes por cobrar."];
  // «¿Cuánto me debe Ana?»: solo los conceptos que nombra la pregunta, si alguno coincide.
  const named = open.filter(({ income }) => norm(income.name).split(" ").some((w) => w.length > 2 && !GENERIC.has(w) && ` ${q} `.includes(` ${w} `)));
  const shown = named.length ? named : open;
  const sum: MoneyMap = {};
  shown.forEach(({ income, left }) => add(sum, income.currency, left));
  return [
    "Lo que tienes por cobrar a día de hoy:",
    ...shown.map(({ income, left }) => `• ${income.name}: ${fmt(left, income.currency)}${left < income.amount ? ` (de ${fmt(income.amount, income.currency)})` : ""}`),
    ...(shown.length > 1 ? ["Total por moneda:", ...totals(sum, fmt)] : []),
  ];
}

export function estimatedLines(month: string, { expenses, paidIds }: NonNullable<Planned["estimated"]>, fmt: Fmt, only?: Currency): string[] {
  const items = expenses.filter((e) => appliesInMonth(e, month) && (!only || e.currency === only)).sort((a, b) => a.day - b.day);
  if (!items.length) return [`No tienes gastos estimados para ${monthLong(month)}.`];
  const unpaid: MoneyMap = {};
  const lines = items.map((e) => {
    const paid = paidIds.includes(e.id);
    if (!paid) add(unpaid, e.currency, e.amount);
    return `• ${e.name}: ${fmt(e.amount, e.currency)} — ${paid ? "pagado" : `pendiente (día ${Number(estimatedDueDate(month, e.day).slice(8))})`}`;
  });
  const left = totals(unpaid, fmt);
  return [`Gastos estimados de ${monthLong(month)}:`, ...lines, ...(left.length ? ["Por pagar:", ...left] : ["Ya está todo pagado."])];
}
