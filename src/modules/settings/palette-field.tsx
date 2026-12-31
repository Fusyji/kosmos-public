"use client";

import { Check } from "lucide-react";
import { PALETTES } from "@/domain/palettes";
import { cn } from "@/lib/utils";
import { usePalette } from "./use-palette";

/** Paletas de color con vista previa (color del modo claro y del oscuro). Funcionan con el tema claro, oscuro o automático. */
export function PaletteField() {
  const { palette, setPalette } = usePalette();
  return (
    <div className="grid gap-1.5 sm:col-span-2">
      <p id="palette-label" className="text-sm font-medium">Paleta de color</p>
      <div role="radiogroup" aria-labelledby="palette-label" className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {PALETTES.map((p) => {
          const selected = p.id === palette;
          return (
            <label
              key={p.id}
              className={cn(
                "flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl bg-surface-sunken px-3 text-sm font-medium transition-colors has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring",
                selected ? "ring-2 ring-primary" : "hover:bg-muted",
              )}
            >
              <input type="radio" name="palette" value={p.id} checked={selected} onChange={() => setPalette(p.id)} className="sr-only" />
              <span aria-hidden className="relative size-8 shrink-0 overflow-hidden rounded-full ring-1 ring-foreground/15">
                <span className="absolute inset-0" style={{ background: `linear-gradient(135deg, ${p.swatch[0]} 50%, ${p.swatch[1]} 50%)` }} />
              </span>
              <span className="min-w-0 flex-1 break-words leading-tight">{p.label}</span>
              {selected && <Check className="size-4 shrink-0 text-primary" aria-hidden />}
            </label>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">Se combina con el tema claro u oscuro. Se guarda en este dispositivo.</p>
    </div>
  );
}
