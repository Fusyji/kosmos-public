"use client";

import { useEffect, useState } from "react";
import { ArrowLeftRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { FxLatestResponse } from "@/lib/fx/latest";
import { useFormat } from "@/modules/data/data-provider";
import { convertUsdToVesMinor, convertVesToUsdMinor, formatRate } from "./fx-money";

type FxState =
  | { state: "loading" }
  | { state: "ready"; data: FxLatestResponse }
  | { state: "error"; message: string };

const STATUS_LABEL: Record<FxLatestResponse["status"], string> = {
  vigente: "Vigente",
  futura: "Próxima publicación",
  desactualizada: "Desactualizada",
  ausente: "Sin datos",
};

/** Tarjeta de tasa USD/VES + conversor visual. Solo lectura: jamas escribe movimientos. */
export function FxCard() {
  const fmt = useFormat();
  const [fx, setFx] = useState<FxState>({ state: "loading" });
  const [amount, setAmount] = useState("100");
  const [inverted, setInverted] = useState(false);

  useEffect(() => {
    let alive = true;
    // Sin sesion no se intenta la lectura: evita un 401 ruidoso y respeta el BFF.
    fetch("/api/auth/session")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!alive) return;
        if (!data?.user) {
          setFx({ state: "error", message: "No se pudo obtener la tasa de referencia." });
          return;
        }
        return fetch("/api/finance/fx/latest?base=USD&quote=VES").then(async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const payload = (await res.json()) as FxLatestResponse;
          if (alive) setFx({ state: "ready", data: payload });
        });
      })
      .catch(() => {
        if (alive) setFx({ state: "error", message: "No se pudo obtener la tasa de referencia." });
      });
    return () => {
      alive = false;
    };
  }, []);

  const rateText = fx.state === "ready" && fx.data.rate ? fx.data.rate : null;
  const converted = rateText
    ? inverted
      ? convertVesToUsdMinor(amount, rateText)
      : convertUsdToVesMinor(amount, rateText)
    : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tasa de cambio USD/VES</CardTitle>
        <CardDescription>Referencia oficial del BCV. Solo visualización: no modifica tus movimientos.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        {fx.state === "loading" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Cargando tasa…
          </p>
        )}
        {fx.state === "error" && <p className="text-sm text-muted-foreground">{fx.message}</p>}
        {fx.state === "ready" && fx.data.status === "ausente" && (
          <p className="text-sm text-muted-foreground">Sin datos de tasa disponibles por ahora.</p>
        )}
        {fx.state === "ready" && fx.data.status !== "ausente" && rateText && (
          <>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <p className="text-2xl font-bold tracking-tight">
                Bs. {formatRate(rateText) ?? rateText}
              </p>
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                {STATUS_LABEL[fx.data.status]}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              1 USD = {formatRate(rateText) ?? rateText} VES · Fecha valor: {fx.data.effectiveDate} · Fuente: {fx.data.source}
              {fx.data.verificationMethod === "manual-operador" ? " (carga manual del operador)" : ""}
              {fx.data.verificationMethod === "automatico-tercero" ? " (proveedor externo automático; no verificado directamente contra el BCV)" : ""}
            </p>
            {fx.data.next && (
              <p className="text-xs text-muted-foreground">
                Próxima publicación: {formatRate(fx.data.next.rate) ?? fx.data.next.rate} VES desde el {fx.data.next.effectiveDate}.
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-end">
              <div className="space-y-1.5">
                <Label htmlFor="fx-amount">{inverted ? "Importe en VES" : "Importe en USD"}</Label>
                <Input
                  id="fx-amount"
                  inputMode="decimal"
                  autoComplete="off"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="100"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Invertir dirección de conversión"
                onClick={() => setInverted((v) => !v)}
              >
                <ArrowLeftRight className="size-4" aria-hidden />
              </Button>
              <div className="space-y-1.5">
                <p className="text-sm font-medium">{inverted ? "Equivalente en USD" : "Equivalente en VES"}</p>
                <p className="rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-[15px] font-semibold tabular-nums" aria-live="polite">
                  {converted === null ? "—" : fmt(Number(converted), inverted ? "USD" : "VES")}
                </p>
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
