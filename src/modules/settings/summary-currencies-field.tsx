"use client";

import { Menu } from "@base-ui/react/menu";
import { Check, ChevronDown } from "lucide-react";
import { Field } from "@/components/field";
import { BASE_SUMMARY_CURRENCIES, OPTIONAL_SUMMARY_CURRENCIES } from "@/domain/summary-currencies";
import { CURRENCY_LABELS } from "@/domain/types";
import { useSummaryExtras } from "@/modules/dashboard/use-summary-currencies";

/** Desplegable con casillas: monedas adicionales (USD, ARS) que se suman a VES, USDT y BTC en el resumen. */
export function SummaryCurrenciesField() {
  const { extras, setExtras } = useSummaryExtras();
  return (
    <Field
      label="Monedas del resumen"
      htmlFor="set-summary-currencies"
      hint={`El resumen muestra ${BASE_SUMMARY_CURRENCIES.join(", ")} y la moneda principal. Activa otras si las necesitas. Se guarda en este dispositivo.`}
    >
      <Menu.Root>
        <Menu.Trigger
          id="set-summary-currencies"
          className="flex h-11 w-full items-center justify-between gap-2 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring dark:bg-card"
        >
          <span className="truncate">{extras.length ? `Adicionales: ${extras.join(", ")}` : "Sin monedas adicionales"}</span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="start" sideOffset={6} className="z-50">
            <Menu.Popup className="w-(--anchor-width) min-w-56 rounded-2xl bg-popover p-1.5 text-popover-foreground shadow-[0_8px_24px_-10px_color-mix(in_srgb,var(--foreground)_40%,transparent)] ring-1 ring-foreground/10 outline-none">
              {OPTIONAL_SUMMARY_CURRENCIES.map((c) => (
                <Menu.CheckboxItem
                  key={c}
                  closeOnClick={false}
                  checked={extras.includes(c)}
                  onCheckedChange={(on) => setExtras(OPTIONAL_SUMMARY_CURRENCIES.filter((x) => (x === c ? on : extras.includes(x))))}
                  className="flex min-h-11 cursor-default items-center gap-2 rounded-xl px-3 text-sm outline-none data-highlighted:bg-muted"
                >
                  <span className="grid size-5 place-items-center">
                    <Menu.CheckboxItemIndicator><Check className="size-4" aria-hidden /></Menu.CheckboxItemIndicator>
                  </span>
                  {CURRENCY_LABELS[c]}
                </Menu.CheckboxItem>
              ))}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </Field>
  );
}
