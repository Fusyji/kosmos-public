import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";

// DataProvider vive en el layout raíz: así Resumen (/) y el resto de pantallas comparten los datos.
export function FinanceShell({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
