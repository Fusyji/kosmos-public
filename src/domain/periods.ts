import { addMonths, monthOf, monthRange } from "./dates";

export const PERIODS = [
  { key: "this-month", label: "Este mes" },
  { key: "last-month", label: "Mes anterior" },
  { key: "3m", label: "Últimos 3 meses" },
  { key: "6m", label: "Últimos 6 meses" },
  { key: "12m", label: "Últimos 12 meses" },
  { key: "year", label: "Año en curso" },
] as const;
export type PeriodKey = (typeof PERIODS)[number]["key"];

/** Rango de meses [from..to] para un período, respecto a `today` (ISO). */
export function periodRange(key: PeriodKey, today: string): { from: string; to: string } {
  const cur = monthOf(today);
  switch (key) {
    case "this-month": return { from: cur, to: cur };
    case "last-month": return { from: addMonths(cur, -1), to: addMonths(cur, -1) };
    case "3m": return { from: addMonths(cur, -2), to: cur };
    case "6m": return { from: addMonths(cur, -5), to: cur };
    case "12m": return { from: addMonths(cur, -11), to: cur };
    case "year": return { from: `${cur.slice(0, 4)}-01`, to: cur };
  }
}

/** Meses a graficar: el período, ampliado hasta un mínimo para dar contexto. */
export function chartMonths(range: { from: string; to: string }, min = 6): string[] {
  const months = monthRange(range.from, range.to);
  return months.length >= min ? months : monthRange(addMonths(range.to, -(min - 1)), range.to);
}
