"use client";

import { CURRENCIES, type Currency, type MoneyMap } from "@/domain/types";
import { cn } from "@/lib/utils";
import { useData, useFormat } from "@/modules/data/data-provider";

/**
 * Muestra importes por moneda sin sumarlas: la moneda principal destacada y las
 * demás (si tienen valor) debajo, cada una en su propia línea.
 */
export function MoneyStack({ value, className, currencies = CURRENCIES }: { value: MoneyMap; className?: string; /** Monedas que se pueden listar; la principal siempre se muestra. */ currencies?: readonly Currency[] }) {
  const main = useData().settings.mainCurrency;
  const fmt = useFormat();
  const order: Currency[] = [main, ...currencies.filter((c) => c !== main)];
  const extras = order.slice(1).filter((c) => value[c]);
  return (
    <div className={className}>
      <p className="font-heading text-[1.375rem] leading-7 font-bold tabular-nums tracking-tight">{fmt(value[main] ?? 0, main)}</p>
      {extras.map((c) => (
        <p key={c} className="text-sm text-muted-foreground tabular-nums">
          {fmt(value[c]!, c)}
        </p>
      ))}
    </div>
  );
}

export function amountTone(n: number) {
  return cn(n > 0 && "text-success-text", n < 0 && "text-destructive-text");
}
