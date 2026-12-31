"use client";

import { ArrowDownLeft, ArrowUpRight, Landmark, Scale, TrendingUp, Wallet } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { DataGate } from "@/components/data-gate";
import { EmptyState } from "@/components/states";
import { amountTone, MoneyStack } from "@/components/money-stack";
import { NativeSelect } from "@/components/native-select";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { availableByCurrency, expenseByCategory, monthlySeries, netWorthByCurrency, periodSummary, portfolioValueByCurrency } from "@/domain/calculations";
import { addMonths, monthEnd, monthOf, todayISO } from "@/domain/dates";
import { CURRENCIES, type Currency } from "@/domain/types";
import { summaryCurrencies } from "@/domain/summary-currencies";
import { useSummaryExtras } from "./use-summary-currencies";
import { chartMonths, PERIODS, periodRange, type PeriodKey } from "@/domain/periods";
import { cn } from "@/lib/utils";
import { ChartCard } from "@/modules/charts/chart-parts";
import { CategoryDonut, MonthlyBars, SERIES, TrendLines } from "@/modules/charts/charts-lazy";
import { useData, useFormat } from "@/modules/data/data-provider";
import { DashboardFxReference } from "@/modules/fx/dashboard-reference-card";
import { BalanceHero } from "./balance-hero";
import { SuggestionsCard } from "./suggestions-card";
import { TransactionGroups } from "@/modules/transactions/transaction-groups";
import { TransactionRow } from "@/modules/transactions/transaction-row";

// Series de presentación estables: ocultar importes no cambia la geometría.
const INCOME_EXPENSE_SERIES = [
  { key: "income" as const, name: "Ingresos", color: SERIES[0] },
  { key: "expense" as const, name: "Gastos", color: SERIES[1] },
];
const BALANCE_SERIES = [
  { key: "netWorth" as const, name: "Patrimonio", color: SERIES[0] },
  { key: "accounts" as const, name: "Saldo en cuentas", color: SERIES[2] },
];

function Dashboard() {
  const data = useData();
  const fmt = useFormat();
  const [period, setPeriod] = useState<PeriodKey>("this-month");
  const main = data.settings.mainCurrency;
  const [picked, setPicked] = useState<Currency | null>(null);
  const today = todayISO();

  const view = useMemo(() => {
    const range = periodRange(period, today);
    const months = chartMonths(range);
    const summary = periodSummary(data, range.from, range.to);
    return {
      summary,
      available: availableByCurrency(data),
      netWorth: netWorthByCurrency(data),
      portfolio: portfolioValueByCurrency(data.investments, data.transactions),
      series: monthlySeries(data, months, main),
      slices: expenseByCategory(data, range.from, range.to, main),
    };
  }, [data, period, main, today]);

  const { extras } = useSummaryExtras();
  const visible = summaryCurrencies(main, extras);
  const hiddenWithBalance = CURRENCIES.filter((c) => !visible.includes(c) && (view.available[c] || view.netWorth[c]));
  const shown = visible.filter((c) => c === main || data.accounts.some((a) => a.currency === c));
  const heroCurrency = picked && shown.includes(picked) ? picked : main;
  const hero = useMemo(() => {
    const cur = monthOf(today);
    const months = chartMonths(periodRange("this-month", today));
    const at = (month: string) => availableByCurrency(data, monthEnd(month))[heroCurrency] ?? 0;
    const previous = at(addMonths(cur, -1));
    return { previous: previous === 0 ? null : previous, trend: months.map(at) };
  }, [data, heroCurrency, today]);

  const otherCurrencies = [...new Set(data.accounts.map((a) => a.currency))].filter((c) => c !== main);
  const recent = data.transactions.slice(0, 8);
  const periodLabel = PERIODS.find((p) => p.key === period)!.label.toLowerCase();

  if (!data.accounts.length)
    return (
      <>
        <PageHeader title="Resumen" />
        <EmptyState title="Aún no tienes cuentas" description="Crea tu primera cuenta para empezar a registrar movimientos." action={<Link href="/cuentas" className={buttonVariants()}>Crear cuenta</Link>} />
      </>
    );

  return (
    <>
      <PageHeader
        title="Resumen"
        description="Un poco de perspectiva para decidir mejor."
        help={
          <>
            <p>El saldo grande es la suma de tus cuentas en la moneda que elijas; las monedas nunca se suman entre sí.</p>
            <p>El período cambia las cifras de ingresos, gastos y gráficos. La comparación usa el cierre del mes pasado.</p>
          </>
        }
        actions={
          <>
            <label htmlFor="period" className="sr-only">
              Período
            </label>
            <NativeSelect id="period" className="w-44" value={period} onChange={(e) => setPeriod(e.target.value as PeriodKey)}>
              {PERIODS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </NativeSelect>
          </>
        }
      />

      <BalanceHero
        currencies={shown}
        currency={heroCurrency}
        onCurrency={setPicked}
        amount={view.available[heroCurrency] ?? 0}
        previous={hero.previous}
        trend={hero.trend}
      />

      <div className="grid gap-3 sm:grid-cols-2">
        <StatCard title="Ingresos" icon={ArrowDownLeft} tone="income" hint={periodLabel}>
          <MoneyStack value={view.summary.income} />
        </StatCard>
        <StatCard title="Gastos" icon={ArrowUpRight} tone="expense" hint={`${periodLabel} · sin transferencias ni inversión`}>
          <MoneyStack value={view.summary.expense} />
        </StatCard>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard title="Saldo disponible" icon={Wallet} hint="Suma de tus cuentas hoy (sin inversiones)">
          <div className="grid gap-1">
            {visible.map((currency) => (
              <p key={currency} className="text-lg font-bold tabular-nums tracking-tight">
                {fmt(view.available[currency] ?? 0, currency)}
              </p>
            ))}
          </div>
          {hiddenWithBalance.length > 0 && (
            <p className="mt-2 text-xs text-muted-foreground">
              Tienes saldo en {hiddenWithBalance.join(" y ")}, que no se muestra aquí. <Link href="/configuracion" className="text-link underline underline-offset-[3px] hover:no-underline">Activar en Configuración</Link>
            </p>
          )}
        </StatCard>
        <StatCard title="Patrimonio estimado" icon={Landmark} hint="Cuentas + portafolio estimado">
          <MoneyStack value={view.netWorth} currencies={visible} />
        </StatCard>
        <StatCard title="Balance del período" icon={Scale} hint="Ingresos − gastos">
          <p className={cn("font-heading text-[1.375rem] leading-7 font-bold tabular-nums tracking-tight", amountTone(view.summary.result[main] ?? 0))}>{fmt(view.summary.result[main] ?? 0, main)}</p>
          {otherCurrencies.map((c) =>
            view.summary.result[c] ? (
              <p key={c} className="text-sm text-muted-foreground tabular-nums">
                {fmt(view.summary.result[c]!, c)}
              </p>
            ) : null,
          )}
        </StatCard>
        <StatCard title="Portafolio (estimado)" icon={TrendingUp} hint="Valoración manual, no es un precio de mercado">
          <MoneyStack value={view.portfolio} />
        </StatCard>
      </div>

      {otherCurrencies.length > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          Las monedas se muestran por separado. Los gráficos se muestran en {main}; en Estadísticas puedes ver {otherCurrencies.join(" y ")}.
        </p>
      )}

      <SuggestionsCard />

      <div className="mt-6">
        <DashboardFxReference availableVes={view.available.VES ?? 0} />
      </div>

      <div data-tour="resumen-graficos" className="mt-10 grid gap-5 lg:grid-cols-2">
        <ChartCard title="Ingresos y gastos" description={`Por mes · ${main}`}>
          <MonthlyBars
            data={view.series}
            currency={main}
            label="Ingresos y gastos por mes"
            series={INCOME_EXPENSE_SERIES}
          />
        </ChartCard>
        <ChartCard title="Gastos por categoría" description={`${PERIODS.find((p) => p.key === period)!.label} · ${main}`}>
          <CategoryDonut slices={view.slices} currency={main} />
        </ChartCard>
        <ChartCard title="Evolución financiera" description={`Fin de cada mes · ${main}`} className="lg:col-span-2">
          <TrendLines
            data={view.series}
            currency={main}
            label="Evolución mensual del patrimonio y del saldo en cuentas"
            series={BALANCE_SERIES}
          />
        </ChartCard>
      </div>

      <Card data-tour="resumen-ultimos" className="mt-10">
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>Últimos movimientos</CardTitle>
            <Link href="/movimientos" className={buttonVariants({ variant: "link", size: "sm" })}>
              Ver todos
            </Link>
          </div>
        </CardHeader>
        <CardContent>
          {recent.length ? (
            <TransactionGroups txs={recent}>{(t) => <TransactionRow key={t.id} tx={t} />}</TransactionGroups>
          ) : (
            <EmptyState title="Todavía no hay movimientos" description="Usa «Nuevo movimiento» para registrar tu primer ingreso o gasto." />
          )}
        </CardContent>
      </Card>
    </>
  );
}

export function DashboardView() {
  return (
    <DataGate>
      <Dashboard />
    </DataGate>
  );
}
