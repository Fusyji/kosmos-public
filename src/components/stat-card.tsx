import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";

const ICON_TONE = {
  neutral: "bg-surface-sunken text-foreground",
  income: "bg-success text-success-foreground",
  expense: "bg-destructive text-destructive-foreground",
} as const;

/** `tone`: ingreso o egreso pintan el círculo del icono; el icono lleva siempre la dirección (flecha). */
export function StatCard({ title, icon: Icon, hint, children, className, tone = "neutral" }: { title: string; icon: LucideIcon; hint?: string; children: ReactNode; className?: string; tone?: keyof typeof ICON_TONE }) {
  return (
    <Card className={cn("animate-in fade-in-0 slide-in-from-bottom-1 duration-300", className)}>
      <CardContent className="grid h-full content-start gap-3">
        <div className="flex items-center justify-between gap-2 text-sm font-semibold text-muted-foreground">
          <span>{title}</span>
          <span className={cn("grid size-7 shrink-0 place-items-center rounded-full", ICON_TONE[tone])}>
            <Icon className="size-4" aria-hidden />
          </span>
        </div>
        {children}
        {hint && <p className="text-[13px] leading-relaxed text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}
