"use client";

import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { EmptyState } from "@/components/states";
import type { CategorySlice, MonthPoint } from "@/domain/calculations";
import { monthLong } from "@/domain/dates";
import type { Currency } from "@/domain/types";
import { useFormat } from "@/modules/data/data-provider";
import { axisProps, categoryColor, compactTick, DataTable, gridProps, Legend, monthTick, MoneyTooltip, SERIES, useCategories } from "./chart-parts";

const H = 260;

// Solo se memoriza el dibujo; tablas y tooltips siguen la visibilidad de importes.

type Series = { key: Exclude<keyof MonthPoint, "month">; name: string; color: string };

function seriesTable(caption: string, data: MonthPoint[], series: Series[], fmt: (n: number) => string) {
  return <DataTable caption={caption} columns={["Mes", ...series.map((s) => s.name)]} rows={data.map((d) => [monthLong(d.month), ...series.map((s) => fmt(d[s.key] as number))])} />;
}

/** Barras agrupadas (ingresos vs gastos) o de una sola serie (gastos). */
export function MonthlyBars({ data, currency, series, label }: { data: MonthPoint[]; currency: Currency; series: Series[]; label: string }) {
  const fmt = useFormat();
  const plot = useMemo(() => (
    <ResponsiveContainer width="100%" height={H}>
      <BarChart data={data} barGap={2} margin={{ left: 0, right: 4, top: 4 }}>
        <CartesianGrid {...gridProps} />
        <XAxis dataKey="month" tickFormatter={monthTick} {...axisProps} />
        <YAxis tickFormatter={compactTick(currency)} width={48} {...axisProps} />
        <Tooltip cursor={{ fill: "var(--viz-grid)" }} content={<MoneyTooltip currency={currency} labelFormatter={monthLong} />} />
        {series.map((s) => (
          <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  ), [data, currency, series]);
  return (
    <div role="img" aria-label={label}>
      {series.length > 1 && <Legend items={series.map((s) => ({ name: s.name, color: s.color }))} />}
      {plot}
      {seriesTable(label, data, series, (n) => fmt(n, currency))}
    </div>
  );
}

export function TrendLines({ data, currency, series, label }: { data: MonthPoint[]; currency: Currency; series: Series[]; label: string }) {
  const fmt = useFormat();
  const plot = useMemo(() => (
    <ResponsiveContainer width="100%" height={H}>
      <LineChart data={data} margin={{ left: 0, right: 8, top: 4 }}>
        <CartesianGrid {...gridProps} />
        <XAxis dataKey="month" tickFormatter={monthTick} {...axisProps} />
        <YAxis tickFormatter={compactTick(currency)} width={48} domain={["auto", "auto"]} {...axisProps} />
        <Tooltip cursor={{ stroke: "var(--viz-axis)", strokeDasharray: "3 3" }} content={<MoneyTooltip currency={currency} labelFormatter={monthLong} />} />
        {series.map((s) => (
          <Line key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} dot={{ r: 3, strokeWidth: 2, stroke: "var(--card)", fill: s.color }} activeDot={{ r: 5 }} isAnimationActive={false} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  ), [data, currency, series]);
  return (
    <div role="img" aria-label={label}>
      {series.length > 1 && <Legend items={series.map((s) => ({ name: s.name, color: s.color }))} />}
      {plot}
      {seriesTable(label, data, series, (n) => fmt(n, currency))}
    </div>
  );
}

export function CategoryDonut({ slices, currency }: { slices: CategorySlice[]; currency: Currency }) {
  const fmt = useFormat();
  const categories = useCategories();
  const plot = useMemo(() => (
    <ResponsiveContainer width="100%" height={200}>
      <PieChart>
        <Pie data={slices} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="92%" paddingAngle={2} stroke="var(--card)" strokeWidth={2} isAnimationActive={false}>
          {slices.map((s) => (
            <Cell key={s.categoryId} fill={categoryColor(categories, s.categoryId)} />
          ))}
        </Pie>
        <Tooltip content={<MoneyTooltip currency={currency} />} />
      </PieChart>
    </ResponsiveContainer>
  ), [categories, slices, currency]);
  if (!slices.length) return <EmptyState title="Sin gastos en este período" description="Registra un gasto para ver su distribución por categoría." />;
  return (
    <div className="grid items-center gap-4 sm:grid-cols-2">
      <div role="img" aria-label="Distribución de gastos por categoría">
        {plot}
      </div>
      <ul className="grid gap-1.5 text-sm">
        {slices.slice(0, 8).map((s) => (
          <li key={s.categoryId} className="flex items-center gap-2">
            <span className="inline-block size-2.5 shrink-0 rounded-sm" style={{ background: categoryColor(categories, s.categoryId) }} aria-hidden />
            <span className="truncate">{s.name}</span>
            <span className="ml-auto tabular-nums text-muted-foreground">{s.pct.toFixed(0)}%</span>
            <span className="w-24 text-right tabular-nums">{fmt(s.value, currency)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export { SERIES };
