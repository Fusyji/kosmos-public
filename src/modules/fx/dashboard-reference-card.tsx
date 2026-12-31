"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { FxLatestResponse } from "@/lib/fx/latest";
import { convertVesMinorToUsdMinor, formatRate } from "./fx-money";
import { useFormat, usePreview } from "@/modules/data/data-provider";

type State = { state: "loading" } | { state: "demo" } | { state: "error" } | { state: "ready"; data: FxLatestResponse };
const DEMO = process.env.NEXT_PUBLIC_APP_MODE === "demo";

function rateLabel(rate: string) {
  return formatRate(rate) ?? rate.replace(".", ",");
}

function verificationLabel(method: string | null) {
  if (method === "manual-operador") return "Carga manual del operador; no verificada automáticamente.";
  if (method === "automatico-tercero") return "Proveedor automático; no verificado directamente contra el BCV.";
  return "Método de verificación no especificado.";
}

export function DashboardFxReference({ availableVes }: { availableVes: number }) {
  const preview = usePreview();
  const noFetch = DEMO || preview; // la vista previa no tiene sesión: no consulta /api/finance
  const [state, setState] = useState<State>(noFetch ? { state: "demo" } : { state: "loading" });
  const fmt = useFormat();
  const equivalent = state.state === "ready" && state.data.status === "vigente" && state.data.rate
    ? convertVesMinorToUsdMinor(BigInt(availableVes), state.data.rate) : null;

  useEffect(() => {
    if (noFetch) return;
    let alive = true;
    fetch("/api/finance/fx/latest?base=USD&quote=VES")
      .then(async (res) => {
        if (!res.ok) throw new Error("No se pudo obtener la referencia.");
        return (await res.json()) as FxLatestResponse;
      })
      .then((data) => {
        if (alive) setState({ state: "ready", data });
      })
      .catch(() => {
        if (alive) setState({ state: "error" });
      });
    return () => {
      alive = false;
    };
  }, [noFetch]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Referencia USD/VES</CardTitle>
        <CardDescription>Referencia informativa; no modifica tus saldos.</CardDescription>
      </CardHeader>
      <CardContent>
        {state.state === "loading" && <p role="status" className="text-sm text-muted-foreground">Cargando referencia…</p>}
        {state.state === "demo" && <p className="text-sm text-muted-foreground">La referencia real no se consulta en modo demo.</p>}
        {state.state === "error" && <p role="alert" className="text-sm text-muted-foreground">No se pudo cargar la referencia USD/VES.</p>}
        {state.state === "ready" && state.data.status === "ausente" && <p className="text-sm text-muted-foreground">No hay una referencia USD/VES disponible.</p>}
        {state.state === "ready" && state.data.status === "futura" && (
          <p className="text-sm text-muted-foreground">Hay una referencia futura desde {state.data.effectiveDate}; no se muestra como cotización actual.</p>
        )}
        {state.state === "ready" && (state.data.status === "vigente" || state.data.status === "desactualizada") && state.data.rate && (
          <div className="grid gap-2">
            {equivalent !== null && Number.isSafeInteger(Number(equivalent)) && (
              <div className="rounded-xl bg-secondary p-4">
                <p className="text-sm text-muted-foreground">Saldo disponible en bolívares, equivalente aproximado</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{fmt(Number(equivalent), "USD")}</p>
              </div>
            )}
            <p className="text-xl font-semibold tabular-nums tracking-tight">
              {state.data.status === "vigente" ? "1 USD =" : "Última referencia registrada: 1 USD ="} {rateLabel(state.data.rate)} VES
            </p>
            {state.data.status === "desactualizada" && (
              <p className="text-sm font-medium text-warning-text">Desactualizada; no usar como cotización actual.</p>
            )}
            <p className="text-xs leading-relaxed text-muted-foreground">
              Fecha efectiva: {state.data.effectiveDate} · Fuente: {state.data.source ?? "no especificada"} · {verificationLabel(state.data.verificationMethod)}
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
