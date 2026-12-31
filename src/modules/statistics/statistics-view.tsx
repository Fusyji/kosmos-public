"use client";

import { useState } from "react";
import { DataGate } from "@/components/data-gate";
import { NativeSelect } from "@/components/native-select";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/states";
import { expenseByCategory, monthlySeries } from "@/domain/calculations";
import { addMonths, monthLong, monthOf, monthRange, todayISO } from "@/domain/dates";
import { CURRENCIES, type Currency } from "@/domain/types";
import { ChartCard } from "@/modules/charts/chart-parts";
import { CategoryDonut, MonthlyBars, SERIES, TrendLines } from "@/modules/charts/charts-lazy";
import { useData, useFormat } from "@/modules/data/data-provider";

function Statistics() {
  const data = useData();
  const fmt = useFormat();
  const currencies = CURRENCIES.filter((c) => data.accounts.some((a) => a.currency === c));
  const [currencyChoice, setCurrency] = useState<Currency>(data.settings.mainCurrency);
  const currency = currencies.includes(currencyChoice) ? currencyChoice : (currencies[0] ?? data.settings.mainCurrency);
  const cur = monthOf(todayISO());
  const months = monthRange(addMonths(cur, -11), cur);
  const [catMonth, setCatMonth] = useState(cur);

  const series = monthlySeries(data, months, currency);
  const slices = catMonth === "all" ? expenseByCategory(data, months[0], cur, currency) : expenseByCategory(data, catMonth, catMonth, currency);

  const last = series.at(-1)!;
  const prev = series.at(-2);
  const hasPortfolio = series.some((p) => p.portfolio > 0) && data.investments.some((i) => i.currency === currency && i.valuations.length >= 2);

  if (!data.accounts.length) return (
    <>
      <PageHeader title="Estadísticas" />
      <EmptyState title="Sin datos para mostrar" description="Crea cuentas y registra movimientos para ver tus estadísticas." />
    </>
  );

  return (
    <>
      <PageHeader
        title="Estadísticas"
        description="Últimos 12 meses. Cada gráfico usa una sola moneda para no mezclar valores."
        help={
          <>
            <p>Elige una moneda y todos los gráficos se recalculan solo con las cuentas en esa moneda.</p>
            <p>Los gastos por categoría y la evolución mensual salen de tus movimientos registrados.</p>
          </>
        }
        actions={
          <>
            <label htmlFor="stat-currency" className="sr-only">
              Moneda
            </label>
            <NativeSelect id="stat-currency" className="w-28" value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
              {currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </NativeSelect>
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Gastos por mes"
          description={prev ? `Este mes (en curso): ${fmt(last.expense, currency)} · mes anterior completo: ${fmt(prev.expense, currency)}` : currency}
        >
          <MonthlyBars data={series} currency={currency} label="Gastos por mes" series={[{ key: "expense", name: "Gastos", color: SERIES[1] }]} />
        </ChartCard>
        <ChartCard title="Ingresos frente a gastos" description={currency}>
          <MonthlyBars
            data={series}
            currency={currency}
            label="Ingresos y gastos por mes"
            series={[
              { key: "income", name: "Ingresos", color: SERIES[0] },
              { key: "expense", name: "Gastos", color: SERIES[1] },
            ]}
          />
        </ChartCard>
        <ChartCard title="Gastos por categoría" description={catMonth === "all" ? "Últimos 12 meses" : monthLong(catMonth)}>
          <div className="mb-3">
            <label htmlFor="cat-month" className="sr-only">
              Período de las categorías
            </label>
            <NativeSelect id="cat-month" className="w-52" value={catMonth} onChange={(e) => setCatMonth(e.target.value)}>
              <option value="all">Últimos 12 meses</option>
              {[...months].reverse().map((m) => (
                <option key={m} value={m}>
                  {monthLong(m)}
                </option>
              ))}
            </NativeSelect>
          </div>
          <CategoryDonut slices={slices} currency={currency} />
        </ChartCard>
        <ChartCard title="Evolución del balance mensual" description="Ingresos − gastos de cada mes (sin transferencias ni inversión)">
          <TrendLines data={series} currency={currency} label="Balance mensual" series={[{ key: "result", name: "Balance del mes", color: SERIES[0] }]} />
        </ChartCard>
        <ChartCard title="Evolución del portafolio" description="Valoración manual estimada frente a los aportes netos" className="lg:col-span-2">
          {hasPortfolio ? (
            <TrendLines
              data={series}
              currency={currency}
              label="Evolución del portafolio"
              series={[
                { key: "portfolio", name: "Valor estimado", color: SERIES[0] },
                { key: "contributed", name: "Aportes netos (compras − ventas)", color: SERIES[3] },
              ]}
            />
          ) : (
            <EmptyState title="Aún no hay historial" description={`Actualiza el valor de tus inversiones en ${currency} en distintas fechas para ver su evolución.`} />
          )}
        </ChartCard>
      </div>
    </>
  );
}

export function StatisticsView() {
  return (
    <DataGate>
      <Statistics />
    </DataGate>
  );
}
