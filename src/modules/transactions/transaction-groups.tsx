import { Fragment, type ReactNode } from "react";
import { todayISO } from "@/domain/dates";
import type { Transaction } from "@/domain/types";

const dayFmt = new Intl.DateTimeFormat("es-VE", { weekday: "long", day: "numeric", timeZone: "UTC" });

/** «Hoy · sábado 7», «Ayer · viernes 6» o «jueves 5». */
export function dayLabel(date: string, today = todayISO()): string {
  const d = new Date(`${date}T00:00:00Z`);
  const diff = Math.round((new Date(`${today}T00:00:00Z`).getTime() - d.getTime()) / 86_400_000);
  const text = dayFmt.format(d);
  return diff === 0 ? `Hoy · ${text}` : diff === 1 ? `Ayer · ${text}` : text;
}

/** Agrupa movimientos (ya ordenados) por día con una etiqueta encima de cada grupo. */
export function TransactionGroups({ txs, children }: { txs: Transaction[]; children: (tx: Transaction) => ReactNode }) {
  const groups: { date: string; items: Transaction[] }[] = [];
  for (const t of txs) {
    const last = groups[groups.length - 1];
    if (last?.date === t.date) last.items.push(t);
    else groups.push({ date: t.date, items: [t] });
  }
  return (
    <div className="grid grid-cols-1 gap-4">
      {groups.map((g) => (
        <Fragment key={g.date}>
          <section aria-label={dayLabel(g.date)}>
            <h2 className="mb-1 font-sans text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">{dayLabel(g.date)}</h2>
            <ul className="divide-y">{g.items.map(children)}</ul>
          </section>
        </Fragment>
      ))}
    </div>
  );
}
