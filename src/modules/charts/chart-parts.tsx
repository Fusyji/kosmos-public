"use client";

import type { ReactNode } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCompact } from "@/domain/money";
import { monthLabel } from "@/domain/dates";
import type { Category, Currency } from "@/domain/types";
import { useData, useFormat } from "@/modules/data/data-provider";

export const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--series-5)", "var(--series-6)", "var(--series-7)", "var(--series-8)"];

/** El color sigue a la categoría (no a su ranking). A partir de la 8.ª, gris neutro. */
export function categoryColor(categories: Category[], id: string): string {
  const idx = categories.filter((c) => c.kind === "expense").findIndex((c) => c.id === id);
  return idx >= 0 && idx < 7 ? SERIES[idx] : "var(--viz-axis)";
}

export const axisProps = { minTickGap: 14, tick: { fill: "var(--viz-axis)", fontSize: 12, fontVariantNumeric: "tabular-nums" }, axisLine: false, tickLine: false } as const;
export const gridProps = { stroke: "var(--viz-grid)", vertical: false } as const;
export const monthTick = (m: string) => monthLabel(m);
export const compactTick = (currency: Currency) => (v: number) => formatCompact(v, currency);

type TipProps = {
  active?: boolean;
  payload?: ReadonlyArray<{ name?: string | number; value?: number | string; color?: string; payload?: { name?: string } }>;
  label?: string | number;
};

/** Tooltip HTML con importes formateados (respeta "ocultar importes"). */
export function MoneyTooltip({ active, payload, label, currency, labelFormatter }: TipProps & { currency: Currency; labelFormatter?: (l: string) => string }) {
  const fmt = useFormat();
  if (!active || !payload?.length) return null;
  const title = label !== undefined && label !== "" ? String(label) : payload[0].payload?.name;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      {title && <p className="mb-1 font-medium">{labelFormatter && label !== undefined ? labelFormatter(String(label)) : title}</p>}
      {payload.map((p, i) => (
        <p key={i} className="flex items-center gap-2 tabular-nums">
          <span className="inline-block size-2.5 rounded-sm" style={{ background: p.color }} aria-hidden />
          <span className="text-muted-foreground">{p.name}</span>
          <span className="ml-auto pl-3 font-medium">{fmt(Number(p.value), currency)}</span>
        </p>
      ))}
    </div>
  );
}

export function ChartCard({ title, description, children, className }: { title: string; description?: string; children: ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription className="tabular-nums">{description}</CardDescription>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export function Legend({ items }: { items: { name: string; color: string }[] }) {
  return (
    <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((i) => (
        <li key={i.name} className="flex items-center gap-1.5">
          <span className="inline-block size-2.5 rounded-sm" style={{ background: i.color }} aria-hidden /> {i.name}
        </li>
      ))}
    </ul>
  );
}

/** Alternativa textual del gráfico para lectores de pantalla. */
export function DataTable({ caption, columns, rows }: { caption: string; columns: string[]; rows: (string | number)[][] }) {
  return (
    // Un <table> ignora width/overflow: el recorte `sr-only` va en un contenedor para no ensanchar la página en móvil.
    <div className="sr-only">
    <table>
      <caption>{caption}</caption>
      <thead>
        <tr>
          {columns.map((c) => (
            <th key={c} scope="col">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((cell, j) => (
              <td key={j}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}

export function useCategories() {
  return useData().categories;
}
