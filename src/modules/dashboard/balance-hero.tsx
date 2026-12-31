"use client";

import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { BigAmount } from "@/components/kosmos/big-amount";
import { CurrencyChips } from "@/components/kosmos/segmented-control";
import type { Currency } from "@/domain/types";
import { cn } from "@/lib/utils";
import { useFormat } from "@/modules/data/data-provider";

/** Tendencia real del saldo: línea de 2 px con área suave y punto final. Sin datos suficientes no se dibuja nada. */
function Trend({ values }: { values: number[] }) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (values.length < 3 || min === max) return null;
  const W = 300;
  const H = 56;
  const pad = 6;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * W, pad + (1 - (v - min) / (max - min)) * (H - pad * 2)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const [lx, ly] = pts[pts.length - 1];
  return (
    <div role="img" aria-label={`Tendencia del saldo en los últimos ${values.length} meses`} className="relative mt-5 h-14 w-full text-foreground">
      <svg aria-hidden viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="size-full overflow-visible">
        <path d={`${line} L${W} ${H} L0 ${H} Z`} fill="currentColor" opacity="0.07" />
        <path d={line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <span aria-hidden className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current" style={{ left: `${(lx / W) * 100}%`, top: `${(ly / H) * 100}%` }} />
    </div>
  );
}

export function BalanceHero({
  currencies,
  currency,
  onCurrency,
  amount,
  previous,
  trend,
}: {
  currencies: Currency[];
  currency: Currency;
  onCurrency: (c: Currency) => void;
  amount: number;
  /** Saldo al cierre del mes pasado en la misma moneda; sin él no se muestra la comparación. */
  previous: number | null;
  trend: number[];
}) {
  const fmt = useFormat();
  const delta = previous === null ? 0 : amount - previous;
  return (
    <section aria-label="Saldo disponible" data-tour="resumen-kpis" className="mb-5 rounded-3xl bg-linear-to-b from-primary-soft to-card p-5 sm:p-8">
      <p className="text-sm font-semibold text-muted-foreground">Saldo disponible en {currency}</p>
      <p className="mt-2 font-heading text-hero font-bold tracking-tight">
        <BigAmount minor={amount} currency={currency} />
      </p>
      {delta !== 0 && (
        <p className={cn("mt-2 flex items-center gap-1 text-sm font-semibold tabular-nums", delta > 0 ? "text-success-text" : "text-destructive-text")}>
          {delta > 0 ? <ArrowUpRight className="size-4" aria-hidden /> : <ArrowDownRight className="size-4" aria-hidden />}
          <span>{delta > 0 ? "+" : "−"}{fmt(Math.abs(delta), currency)} vs mes pasado</span>
        </p>
      )}
      <CurrencyChips
        className="mt-5"
        label="Moneda del saldo"
        value={currency}
        onChange={onCurrency}
        options={currencies.map((c) => ({ value: c, label: c }))}
      />
      <Trend values={trend} />
    </section>
  );
}
