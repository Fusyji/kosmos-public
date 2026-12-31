import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** Lista agrupada tipo iOS: etiqueta en mayúscula opcional y tarjeta con filas separadas por líneas interiores. */
export function InsetList({ label, children, className }: { label?: string; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      {label && <h2 className="mb-2 px-1 font-sans text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">{label}</h2>}
      <ul className="overflow-hidden rounded-[1.25rem] bg-card">{children}</ul>
    </section>
  );
}

type RowProps = {
  title: ReactNode;
  description?: ReactNode;
  /** Icono (20 px), cuadro de categoría o avatar. La línea separadora empieza después de él. */
  leading?: ReactNode;
  /** Valor, interruptor o marca de selección. */
  trailing?: ReactNode;
  /** Con `href` o `onClick` la fila es interactiva y muestra un chevron si no hay `trailing`. */
  href?: string;
  onClick?: () => void;
};

export function ListRow({ title, description, leading, trailing, href, onClick }: RowProps) {
  const interactive = !!(href || onClick);
  const className = cn(
    "relative flex w-full items-center gap-3 px-4 text-left outline-none",
    description ? "min-h-16 py-2.5" : "min-h-14 py-2",
    // Separador interior: arranca en el texto, no en el borde.
    "not-last:after:absolute not-last:after:right-0 not-last:after:bottom-0 not-last:after:h-px not-last:after:bg-border",
    leading ? "not-last:after:left-14" : "not-last:after:left-4",
    interactive && "transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring",
  );
  const body = (
    <>
      {leading && <span className="grid size-8 shrink-0 place-items-center [&_svg]:size-5">{leading}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-medium">{title}</span>
        {description && <span className="block truncate text-[0.8125rem] text-muted-foreground">{description}</span>}
      </span>
      {trailing ?? (interactive && <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />)}
    </>
  );
  return (
    <li>
      {href ? <Link href={href} className={className}>{body}</Link> : onClick ? <button type="button" onClick={onClick} className={className}>{body}</button> : <div className={className}>{body}</div>}
    </li>
  );
}
