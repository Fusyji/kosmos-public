import { budgetUsage, periodSummary } from "./calculations";
import { monthOf } from "./dates";
import type { AppData } from "./types";

export type Suggestion = { id: string; text: string; href: string; cta: string };

const DAY = 86_400_000;

/**
 * Sugerencias por reglas fijas sobre los datos que ya tiene la app (sin modelo, sin red).
 * Los id incluyen el mes cuando la sugerencia caduca, para que reaparezca al mes siguiente aunque se descarte.
 * Orden = prioridad; quien la muestra recorta la lista.
 */
export function suggestions(data: AppData, today: string): Suggestion[] {
  if (!data.accounts.length) return [];
  const out: Suggestion[] = [];
  const month = monthOf(today);
  const name = (id: string) => data.categories.find((c) => c.id === id)?.name ?? "una categoría";

  const alerts = data.budgets
    .map((b) => ({ b, u: budgetUsage(b, data, month) }))
    .filter(({ u }) => u.ratio >= 0.8)
    .sort((x, y) => y.u.ratio - x.u.ratio);
  for (const { b, u } of alerts)
    out.push({
      id: `budget-${b.id}-${month}`,
      text: u.over ? `Superaste el presupuesto de ${name(b.categoryId)} este mes.` : `Llevas el ${Math.floor(u.ratio * 100)} % del presupuesto de ${name(b.categoryId)} este mes.`,
      href: "/presupuestos",
      cta: "Ver presupuestos",
    });

  const s = periodSummary(data, month, month);
  const main = data.settings.mainCurrency;
  if ((s.expense[main] ?? 0) > (s.income[main] ?? 0) && (s.expense[main] ?? 0) > 0)
    out.push({ id: `overspend-${month}`, text: `Este mes gastas más de lo que ingresas en ${main}.`, href: "/estadisticas", cta: "Ver estadísticas" });

  if (!data.transactions.length)
    out.push({ id: "first-movement", text: "Registra tu primer movimiento para empezar a ver tu resumen.", href: "/movimientos", cta: "Registrar" });
  else {
    const last = data.transactions.reduce((m, t) => (t.date > m ? t.date : m), "");
    const days = Math.floor((Date.parse(today) - Date.parse(last)) / DAY);
    if (days >= 7) out.push({ id: `inactive-${month}`, text: `Hace ${days} días que no registras movimientos.`, href: "/movimientos", cta: "Registrar" });
  }

  if (!data.budgets.length && data.transactions.filter((t) => t.type === "expense").length >= 5)
    out.push({ id: "create-budget", text: "Ya tienes varios gastos: un presupuesto mensual te avisa antes de pasarte.", href: "/presupuestos", cta: "Crear presupuesto" });

  return out;
}
