"use client";

import type { Currency } from "@/domain/types";
import { cn } from "@/lib/utils";
import { useFormat } from "@/modules/data/data-provider";

/**
 * Monto grande: código ISO pequeño y arriba, parte entera en tinta y decimales atenuados.
 * Respeta «ocultar importes» (el formateador devuelve la máscara) y lee el monto completo a lectores de pantalla.
 */
export function BigAmount({ minor, currency, className }: { minor: number; currency: Currency; className?: string }) {
  const text = useFormat()(minor, currency);
  const m = /^(−?)([A-Z]+) (.*),(\d+)$/.exec(text);
  if (!m) return <span className={cn("tabular-nums", className)}>{text}</span>;
  const [, sign, code, int, dec] = m;
  return (
    <span className={cn("tabular-nums", className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {sign}
        <span className="mr-1.5 align-top text-[0.4em] leading-[2.2] font-semibold tracking-normal text-muted-foreground">{code}</span>
        {int}
        <span className="opacity-50">,{dec}</span>
      </span>
    </span>
  );
}
