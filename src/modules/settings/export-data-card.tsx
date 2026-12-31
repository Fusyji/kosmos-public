"use client";

import { useState } from "react";
import { Download, FileText, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buildFinanceSheets, exportFileName } from "@/lib/export/finance-sheets";
import { buildPdfFromSheets, pdfFileName } from "@/lib/export/pdf-sections";
import { buildXlsx, XLSX_MIME } from "@/lib/export/xlsx";
import { useData } from "@/modules/data/data-provider";
import { demoEstimatedKey, demoPendingKey, readDemoEstimated, readDemoPending } from "@/modules/pending-income/demo-storage";

/** Modo demostración: los datos viven en localStorage y se exportan sin llamar al backend. */
const DEMO = process.env.NEXT_PUBLIC_APP_MODE === "demo";

function descargarBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Se libera tras el clic: el navegador ya tiene el blob.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function nombreDesdeDisposicion(res: Response, alternativa: string): string {
  return res.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] ?? alternativa;
}

/** Copia propia de los registros financieros. Solo descarga: nunca escribe. */
export function ExportDataCard() {
  const data = useData();
  const [loading, setLoading] = useState<"xlsx" | "pdf" | null>(null);

  const exportar = async (formato: "xlsx" | "pdf") => {
    setLoading(formato);
    try {
      if (DEMO) {
        // Demo: se genera en el navegador con los datos locales. Nada viaja al servidor.
        const meta = { userId: "modo-demo", generatedAt: new Date().toISOString() };
        const [pendingKey, estimatedKey] = await Promise.all([demoPendingKey(), demoEstimatedKey()]);
        const sheets = buildFinanceSheets(data, meta, readDemoPending(pendingKey), readDemoEstimated(estimatedKey));
        if (formato === "xlsx") {
          descargarBlob(new Blob([buildXlsx(sheets)], { type: XLSX_MIME }), exportFileName());
        } else {
          descargarBlob(new Blob([await buildPdfFromSheets(sheets, meta)], { type: "application/pdf" }), pdfFileName());
        }
        toast.success(formato === "xlsx" ? "Exportación Excel generada" : "Exportación PDF generada");
        return;
      }
      const res = await fetch(formato === "xlsx" ? "/api/finance/export/xlsx" : "/api/finance/export/pdf", { credentials: "same-origin" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        toast.error(body?.error ?? "No se pudo generar la exportación. Inténtalo de nuevo.");
        return;
      }
      const blob = await res.blob();
      descargarBlob(blob, nombreDesdeDisposicion(res, formato === "xlsx" ? exportFileName() : pdfFileName()));
      toast.success(formato === "xlsx" ? "Exportación Excel descargada" : "Exportación PDF descargada");
    } catch {
      toast.error("No se pudo generar la exportación. Inténtalo de nuevo.");
    } finally {
      setLoading(null);
    }
  };

  return (
    <Card data-tour="config-exportar">
      <CardHeader>
        <CardTitle>Exportar mis datos</CardTitle>
        <CardDescription>
          Descarga una copia de tus registros financieros: cuentas y ajustes de saldo, categorías, movimientos, transferencias, inversiones, valoraciones, presupuestos, gastos estimados e ingresos pendientes con sus abonos.
          Solo contiene tus datos; no incluye contraseñas ni información de otros usuarios.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-3">
        <Button onClick={() => void exportar("xlsx")} disabled={loading !== null}>
          {loading === "xlsx" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />}
          {loading === "xlsx" ? "Preparando…" : "Descargar Excel"}
        </Button>
        <Button variant="outline" onClick={() => void exportar("pdf")} disabled={loading !== null}>
          {loading === "pdf" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <FileText className="size-4" aria-hidden />}
          {loading === "pdf" ? "Preparando…" : "Descargar PDF"}
        </Button>
      </CardContent>
    </Card>
  );
}
