import type { ReactNode } from "react";
import { DataProvider } from "@/modules/data/data-provider";

// Resumen (/) y el resto de pantallas de la app comparten un solo proveedor de datos:
// cambiar de pestaña no vuelve a cargar el snapshot. Las pantallas de acceso quedan fuera.
export default function AppLayout({ children }: { children: ReactNode }) {
  return <DataProvider>{children}</DataProvider>;
}
