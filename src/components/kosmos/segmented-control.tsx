"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export type ChoiceOption<T extends string> = {
  value: T;
  label: ReactNode;
  /** Obligatorio cuando `label` es solo un icono. */
  ariaLabel?: string;
};

type ChoiceProps<T extends string> = {
  value: T;
  onChange: (value: T) => void;
  options: readonly ChoiceOption<T>[];
  /** Nombre accesible del grupo. */
  label: string;
  className?: string;
};

/** Flechas, Inicio y Fin mueven la selección (patrón radiogroup con tabindex móvil). */
function useRadioKeys<T extends string>({ value, onChange, options }: Pick<ChoiceProps<T>, "value" | "onChange" | "options">) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (event: KeyboardEvent) => {
    const index = options.findIndex((o) => o.value === value);
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : step === undefined ? null : (index + step + options.length) % options.length;
    if (next === null) return;
    event.preventDefault();
    onChange(options[next].value);
    refs.current[next]?.focus();
  };
  return { refs, onKeyDown };
}

/** Pista hundida con pulgar deslizante. Alto de 44 px. */
export function SegmentedControl<T extends string>({ value, onChange, options, label, className }: ChoiceProps<T>) {
  const { refs, onKeyDown } = useRadioKeys({ value, onChange, options });
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      className={cn("relative grid h-11 rounded-full bg-surface-sunken p-1", className)}
    >
      <span
        aria-hidden
        style={{ width: `calc((100% - 0.5rem) / ${options.length})`, transform: `translateX(${index * 100}%)` }}
        className="absolute inset-y-1 left-1 rounded-full bg-card shadow-sm motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out"
      />
      {options.map((option, i) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={option.ariaLabel}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={cn(
              "relative z-10 inline-flex items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring [&_svg]:size-4",
              selected ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** Selector de moneda: la elegida en píldora clara, el resto transparente. Las opciones son códigos ISO. */
export function CurrencyChips<T extends string>({ value, onChange, options, label, className }: ChoiceProps<T>) {
  const { refs, onKeyDown } = useRadioKeys({ value, onChange, options });
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onKeyDown} className={cn("flex flex-wrap gap-1", className)}>
      {options.map((option, i) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={option.ariaLabel}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold tabular-nums transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring",
              selected ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:bg-surface-sunken hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
