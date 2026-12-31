"use client";

import { useState } from "react";
import { Download, FileText, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { recoveryCodesText, recoveryCodesPdf } from "@/lib/export/recovery-codes";

export function RecoveryCodesCard({ codes, email }: { codes: string[]; email: string }) {
  const [loading, setLoading] = useState<"txt" | "pdf" | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function download(format: "txt" | "pdf") {
    setLoading(format);
    setError(null);
    try {
      const blob = format === "pdf"
        ? new Blob([await recoveryCodesPdf(codes, email)], { type: "application/pdf" })
        : new Blob([recoveryCodesText(codes, email)], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `kosmos-codigos-recuperacion.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      setError("No se pudo generar el archivo. Tus códigos siguen disponibles aquí; vuelve a intentarlo.");
    } finally { setLoading(null); }
  }
  return (
    <Card className="border-primary/25">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><ShieldCheck className="size-5 text-link" aria-hidden />Guarda tus códigos de recuperación</CardTitle>
        <CardDescription>Solo se muestran ahora. Puedes descargarlos o guardarlos fuera de este dispositivo antes de salir.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <ul aria-label="Códigos de recuperación" className="grid gap-2 sm:grid-cols-2">
          {codes.map((code, index) => <li key={code} className="flex items-center gap-3 rounded-xl border bg-secondary/30 px-4 py-3">
            <span className="text-xs text-muted-foreground" aria-hidden>{String(index + 1).padStart(2, "0")}</span>
            <code className="break-all font-mono text-sm select-all">{code}</code>
          </li>)}
        </ul>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button type="button" size="lg" disabled={loading !== null} onClick={() => void download("pdf")}>
            {loading === "pdf" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <FileText className="size-4" aria-hidden />}
            {loading === "pdf" ? "Preparando PDF…" : "Descargar PDF"}
          </Button>
          <Button type="button" variant="outline" size="lg" disabled={loading !== null} onClick={() => void download("txt")}>
            {loading === "txt" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />}
            Descargar TXT
          </Button>
        </div>
        {error && <p role="alert" className="text-sm text-destructive-text">{error}</p>}
        <p className="text-xs text-muted-foreground">Cada código sirve una sola vez. Los archivos permiten acceder a tu cuenta: guárdalos en un lugar privado.</p>
      </CardContent>
    </Card>
  );
}
