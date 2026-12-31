import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export function Field({ label, error, hint, htmlFor, className, children }: {
  label: string;
  error?: string;
  hint?: string;
  htmlFor: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("grid content-start gap-2", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && !error && <p className="text-xs leading-snug text-muted-foreground">{hint}</p>}
      {error && (
        <p role="alert" className="text-xs leading-snug text-destructive-text">
          {error}
        </p>
      )}
    </div>
  );
}
