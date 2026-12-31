import { AlertTriangle, Inbox, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";

/** `shortcut`: atajo secundario subrayado que reutiliza datos ("Copiar el de octubre"). */
export function EmptyState({ title, description, action, shortcut, icon: Icon = Inbox }: { title: string; description?: string; action?: ReactNode; shortcut?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl bg-card px-6 py-10 text-center">
      <span className="mb-1 grid size-14 place-items-center rounded-full bg-surface-sunken">
        <Icon className="size-6 text-muted-foreground" aria-hidden />
      </span>
      <p className="font-heading text-[1.0625rem] font-bold">{title}</p>
      {description && <p className="max-w-[34ch] text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
      {shortcut && <div className="text-sm text-muted-foreground underline underline-offset-[3px]">{shortcut}</div>}
    </div>
  );
}

export function ErrorState({ title, message, action }: { title: string; message: string; action?: ReactNode }) {
  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-2 rounded-2xl border border-destructive/30 bg-destructive/5 px-6 py-10 text-center">
      <AlertTriangle className="size-8 text-destructive-text" aria-hidden />
      <p className="font-heading font-bold">{title}</p>
      <p className="text-sm text-muted-foreground">{message}</p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="grid gap-4" aria-busy="true" aria-label="Cargando">
      <Skeleton className="h-8 w-48" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-28 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-72 rounded-2xl" />
    </div>
  );
}
