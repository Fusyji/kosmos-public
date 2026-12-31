"use client";

import { Menu } from "@base-ui/react/menu";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Plus, type LucideIcon } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { TransactionType } from "@/domain/types";
import { clearDraft, readDraft } from "@/lib/draft";
import { cn } from "@/lib/utils";
import { TransactionDialog } from "@/modules/transactions/transaction-dialog";

// Orden de arriba abajo: la acción más frecuente (gasto) queda más cerca del pulgar.
const ACTIONS: { type: TransactionType; icon: LucideIcon; title: string; description: string }[] = [
  { type: "transfer", icon: ArrowLeftRight, title: "Transferir entre cuentas", description: "Mueve dinero de una cuenta a otra." },
  { type: "income", icon: ArrowDownLeft, title: "Registrar ingreso", description: "Suma dinero a una de tus cuentas." },
  { type: "expense", icon: ArrowUpRight, title: "Registrar gasto", description: "Resta dinero de una de tus cuentas." },
];

const DRAFT_KEY = "movement-new";

/**
 * Menú de acciones del botón flotante (móvil) y del botón «Nuevo movimiento» de la barra lateral.
 * Cada opción abre el mismo formulario con el tipo ya elegido.
 */
export function NewMovementMenu({ variant }: { variant: "fab" | "sidebar" }) {
  // Si la pestaña se descartó en segundo plano o se bloqueó por PIN con el formulario a medias, reabre con sus datos.
  // Hay dos menús montados (botón flotante < lg, barra lateral ≥ lg): solo el visible lo reabre. Se monta tras cargar datos (sin SSR).
  const [type, setType] = useState<TransactionType | null>(() => {
    if (typeof window === "undefined" || window.matchMedia("(min-width: 1024px)").matches === (variant === "fab")) return null;
    return readDraft<{ type?: TransactionType }>(DRAFT_KEY)?.type ?? null;
  });
  const trigger = useRef<HTMLButtonElement>(null);
  const fab = variant === "fab";
  return (
    <>
      <Menu.Root modal>
        <Menu.Trigger
          ref={trigger}
          data-tour="nuevo-mov"
          data-keyboard-hide={fab ? "" : undefined}
          aria-label={fab ? "Nuevo movimiento (móvil)" : "Nuevo movimiento"}
          render={
            <Button
              size={fab ? "icon-lg" : "lg"}
              className={cn(
                "group/fab",
                fab && "fixed right-4 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-30 size-16 shadow-[0_10px_24px_-8px_color-mix(in_srgb,var(--primary)_60%,transparent)] data-popup-open:z-[60] lg:hidden",
                !fab && "w-full",
              )}
            />
          }
        >
          <Plus className={cn("transition-transform duration-200 group-data-popup-open/fab:rotate-45 motion-reduce:transition-none", fab ? "size-7" : "size-5")} aria-hidden />
          {!fab && "Nuevo movimiento"}
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Backdrop className="fixed inset-0 z-40 bg-overlay/45 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
          <Menu.Positioner side={fab ? "top" : "bottom"} align={fab ? "end" : "start"} sideOffset={12} className="z-50">
            <Menu.Popup className="w-[min(20rem,calc(100vw-2rem))] origin-(--transform-origin) rounded-3xl bg-popover p-2 text-popover-foreground shadow-[0_8px_24px_-10px_color-mix(in_srgb,var(--foreground)_40%,transparent)] outline-none transition-[opacity,transform] duration-200 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
              {ACTIONS.map(({ type: t, icon: Icon, title, description }) => (
                <Menu.Item
                  key={t}
                  onClick={() => setType(t)}
                  className="flex min-h-16 cursor-default items-center gap-3 rounded-2xl px-3 py-2 outline-none data-highlighted:bg-muted focus-visible:ring-3 focus-visible:ring-ring"
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-sunken"><Icon className="size-5" aria-hidden /></span>
                  <span className="min-w-0">
                    <span className="block text-[0.9375rem] font-semibold">{title}</span>
                    <span className="block text-[0.8125rem] text-muted-foreground">{description}</span>
                  </span>
                </Menu.Item>
              ))}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {type && (
        <TransactionDialog
          open
          defaultType={type}
          draftKey={DRAFT_KEY}
          onOpenChange={(open) => {
            if (open) return;
            clearDraft(DRAFT_KEY); // cerrar (X, atrás, guardar) descarta el borrador; solo una interrupción lo conserva
            setType(null);
            window.setTimeout(() => trigger.current?.focus(), 0);
          }}
        />
      )}
    </>
  );
}
