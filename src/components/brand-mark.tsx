import { cn } from "@/lib/utils";

/** Núcleo y órbita del sistema visual KOSMOS; decorativo junto al nombre. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-8 shrink-0 text-link", className)} aria-hidden="true" focusable="false">
      <ellipse cx="12" cy="12" rx="10" ry="5.5" transform="rotate(-30 12 12)" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="3" fill="currentColor" />
    </svg>
  );
}
