"use client";

import * as React from "react";
import { Popover } from "@base-ui/react/popover";
import { Check } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { InstitutionLogo } from "@/components/institution-logo";
import { institutionById } from "@/domain/institutions";
import { cn } from "@/lib/utils";

const wideQuery = "(min-width: 640px)";
const subscribeWide = (cb: () => void) => {
  const m = window.matchMedia(wideQuery);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};

type Opt = { value: string; label: string; disabled: boolean; brand?: string };

/**
 * <select> nativo con el estilo de Input: accesible, con etiquetas y formularios nativos.
 * La lista desplegable del sistema (una ventana ajena al estilo de la app, en escritorio y en móvil) se
 * sustituye por una propia: desplegable bajo el campo desde 640 px y hoja inferior en pantallas estrechas; el <select> sigue siendo la fuente de verdad (valor y evento `change`).
 * Las opciones con `data-brand` (id de una entidad de institutions.ts) muestran además su logo.
 */
export const NativeSelect = React.forwardRef<HTMLSelectElement, React.ComponentProps<"select">>(function NativeSelect(
  { className, onMouseDown, onClick, onKeyDown, ...props },
  ref,
) {
  const inner = React.useRef<HTMLSelectElement | null>(null);
  const setRefs = (el: HTMLSelectElement | null) => {
    inner.current = el;
    if (typeof ref === "function") ref(el);
    else if (ref) ref.current = el;
  };
  const wide = React.useSyncExternalStore(subscribeWide, () => window.matchMedia(wideQuery).matches, () => true);
  const selectedRef = React.useRef<HTMLButtonElement | null>(null);
  const [sheet, setSheet] = React.useState<Sheet | null>(null);

  const open = () => {
    const el = inner.current;
    if (!el || el.disabled) return;
    setSheet({
      title: el.labels?.[0]?.textContent?.trim() || el.getAttribute("aria-label") || "Elige una opción",
      value: el.value,
      anchor: el,
      options: Array.from(el.options).map((o) => ({ value: o.value, label: o.text, disabled: o.disabled, brand: o.dataset.brand })),
    });
  };

  const choose = (value: string) => {
    const el = inner.current;
    setSheet(null);
    if (!el || el.value === value) return;
    el.value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };

  return (
    <>
      <select
        ref={setRefs}
        className={cn(
          "native-select h-11 w-full min-w-0 appearance-none rounded-lg border border-input bg-transparent py-0 pr-10 pl-3 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50 aria-invalid:border-destructive-text dark:bg-card [&>option]:bg-popover [&>option]:text-popover-foreground",
          className,
        )}
        onMouseDown={(e) => {
          onMouseDown?.(e);
          if (e.defaultPrevented) return;
          e.preventDefault(); // evita la ventana nativa del sistema
          e.currentTarget.focus();
        }}
        onClick={(e) => {
          onClick?.(e);
          if (e.defaultPrevented) return;
          e.preventDefault();
          open();
        }}
        onKeyDown={(e) => {
          onKeyDown?.(e);
          if (!e.defaultPrevented && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            open();
          }
        }}
        {...props}
      />
      {sheet &&
        (wide ? (
          <Popover.Root open onOpenChange={(o) => !o && setSheet(null)}>
            <Popover.Portal>
              <Popover.Positioner anchor={sheet.anchor} side="bottom" align="start" sideOffset={6} collisionPadding={12} className="z-[60]">
                <Popover.Popup
                  initialFocus={selectedRef}
                  className="w-(--anchor-width) min-w-44 overflow-hidden rounded-2xl bg-popover p-1.5 text-sm text-popover-foreground shadow-[0_12px_32px_-12px_color-mix(in_srgb,var(--foreground)_45%,transparent)] ring-1 ring-foreground/10 outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0"
                >
                  <Options sheet={sheet} choose={choose} selectedRef={selectedRef} className="max-h-[min(20rem,var(--available-height))]" optionClassName="min-h-10 rounded-xl px-3 text-sm focus-visible:bg-muted focus-visible:ring-0" logoClassName="size-6 text-[0.5rem]" />
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
        ) : (
          <Dialog open onOpenChange={(o) => !o && setSheet(null)}>
            <DialogContent showCloseButton={false} className="max-h-[80dvh] gap-2 p-3 pt-7">
              <DialogHeader>
                <DialogTitle className="px-2">{sheet.title}</DialogTitle>
              </DialogHeader>
              <Options sheet={sheet} choose={choose} selectedRef={selectedRef} className="-m-1 p-1" optionClassName="min-h-12 rounded-2xl px-4 text-base" logoClassName="size-8 text-[0.55rem]" />
            </DialogContent>
          </Dialog>
        ))}
    </>
  );
});

type Sheet = { title: string; options: Opt[]; value: string; anchor: HTMLSelectElement };

/** Lista de opciones común a la hoja móvil y al desplegable de escritorio. Flechas ↑/↓ mueven el foco. */
function Options({
  sheet,
  choose,
  selectedRef,
  className,
  optionClassName,
  logoClassName,
}: {
  sheet: Sheet;
  choose: (v: string) => void;
  selectedRef: React.RefObject<HTMLButtonElement | null>;
  className?: string;
  optionClassName: string;
  logoClassName: string;
}) {
  return (
    <div
      role="listbox"
      aria-label={sheet.title}
      className={cn("grid gap-1 overflow-y-auto", className)}
      onKeyDown={(e) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        e.preventDefault();
        const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
        const at = items.indexOf(document.activeElement as HTMLButtonElement);
        items[(at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
      }}
    >
      {sheet.options.map((o) => {
        const selected = o.value === sheet.value;
        const inst = o.brand ? institutionById(o.brand) : undefined;
        return (
          <button
            key={o.value}
            ref={selected ? selectedRef : undefined}
            type="button"
            role="option"
            aria-selected={selected}
            disabled={o.disabled}
            onClick={() => choose(o.value)}
            className={cn(
              "flex items-center justify-between gap-3 text-left outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring disabled:opacity-50",
              selected ? "bg-primary-soft font-semibold" : "hover:bg-muted",
              optionClassName,
            )}
          >
            <span className="flex min-w-0 items-center gap-3">
              {inst && <InstitutionLogo institution={inst} className={logoClassName} />}
              <span className="min-w-0 break-words">{o.label}</span>
            </span>
            {selected && <Check className="size-4 shrink-0 text-primary" aria-hidden />}
          </button>
        );
      })}
    </div>
  );
}
