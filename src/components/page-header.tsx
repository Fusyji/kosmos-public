import type { ReactNode } from "react";
import { HelpButton } from "@/components/kosmos/help-button";

/** Título grande de pantalla raíz. `help` (2–3 frases) añade el botón «?» con la ayuda de la pantalla. */
export function PageHeader({ title, description, actions, help }: { title: string; description?: string; actions?: ReactNode; help?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-display sm:text-hero">{title}</h1>
        {description && <p className="mt-2 max-w-xl text-sm text-muted-foreground">{description}</p>}
      </div>
      <div className="flex max-w-full flex-wrap items-center gap-2">
        {actions && <div data-tour="page-actions" className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
        {help && <HelpButton title={title}>{help}</HelpButton>}
      </div>
    </div>
  );
}
