"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Bitcoin, TrendingDown, TrendingUp } from "lucide-react";
import { DataGate } from "@/components/data-gate";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { accountBalances } from "@/domain/calculations";
import { formatQuantity, positionValue } from "@/domain/money";
import { cn } from "@/lib/utils";
import { useData, useFormat } from "@/modules/data/data-provider";
import { RANGES, rangeStats, type RangeKey } from "./btc-history";
import { PriceChart, usdt } from "./price-chart";
import { useBtcHistory } from "./use-btc-history";
import { useBtcPrice, type PriceStatus } from "./use-btc-price";

const pctFormat = () =>
  new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    signDisplay: "exceptZero",
  });

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-sm font-medium tabular-nums", tone)}>{value}</p>
    </div>
  );
}

const STATUS: Record<PriceStatus, { label: string; tone: string }> = {
  connecting: { label: "Conectando…", tone: "text-muted-foreground" },
  live: { label: "En vivo", tone: "text-success-text" },
  polling: { label: "Actualizando cada 10 s", tone: "text-muted-foreground" },
  offline: { label: "Sin conexión con el mercado", tone: "text-destructive-text" },
};

function Crypto() {
  const data = useData();
  const fmt = useFormat();
  const { price, status } = useBtcPrice();
  const balances = useMemo(() => accountBalances(data), [data]);
  const holdings = data.accounts.filter((a) => a.currency === "BTC").map((a) => ({ account: a, sats: balances.get(a.id) ?? 0 }));
  const totalSats = holdings.reduce((s, h) => s + h.sats, 0);
  // Los satoshis (10^-8) comparten escala con la cantidad atómica: valor = cantidad × precio.
  const toUsdt = (sats: number) => (price ? positionValue(sats, price.priceMinor) : null);
  const total = toUsdt(totalSats);
  const change = price && price.openMinor > 0 ? ((price.priceMinor - price.openMinor) / price.openMinor) * 100 : null;
  const st = STATUS[status];
  const [range, setRange] = useState<RangeKey>("dia");
  const [mine, setMine] = useState(false);
  const { candles, loading, error } = useBtcHistory(range);
  const stats = candles ? rangeStats(candles) : null;
  const rangeInfo = RANGES.find((r) => r.key === range)!;
  const showMine = mine && totalSats > 0;
  // «Mis BTC»: el saldo ACTUAL valorado a cada precio histórico (no reconstruye tus compras pasadas).
  const points = (candles ?? []).map((c) => ({ t: c.t, v: showMine ? positionValue(totalSats, c.close) : c.close }));
  const pctFmt = (n: number) => `${new Intl.NumberFormat(typeof navigator === "undefined" ? "es-VE" : navigator.language || "es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" }).format(n)} %`;

  return (
    <>
      <PageHeader
        title="Cripto"
        description="Tu Bitcoin cruzado con el precio del mercado, en USDT y en tiempo real."
        help={
          <>
            <p>El precio de Bitcoin viene del mercado público y se expresa en USDT; es informativo.</p>
            <p>Si tienes cuentas en BTC, el valor de tu saldo se calcula con ese precio sin modificar tus datos.</p>
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card data-tour="cripto-precio">
          <CardHeader>
            <CardTitle className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2"><Bitcoin className="size-5" aria-hidden /> Bitcoin · BTC/USDT</span>
              <Badge variant="outline" className={cn(st.tone)} role="status">{st.label}</Badge>
            </CardTitle>
            <CardDescription>Precio de mercado de Binance. Es informativo: no modifica tus saldos.</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="font-heading text-3xl font-bold tabular-nums tracking-tight">{price ? usdt(price.priceMinor) : "—"}</p>
            {change !== null && (
              <p className={cn("mt-1 flex items-center gap-1 text-sm tabular-nums", change >= 0 ? "text-success-text" : "text-destructive-text")}>
                {change >= 0 ? <TrendingUp className="size-4" aria-hidden /> : <TrendingDown className="size-4" aria-hidden />}
                {pctFormat().format(change)} % en 24 h
              </p>
            )}
            {price && (
              <div className="mt-4 grid grid-cols-3 gap-3">
                <Stat label="Máx. 24 h" value={price.highMinor === null ? "—" : usdt(price.highMinor)} />
                <Stat label="Mín. 24 h" value={price.lowMinor === null ? "—" : usdt(price.lowMinor)} />
                <Stat label="Volumen 24 h" value={price.volumeQty === null ? "—" : `${formatQuantity(price.volumeQty).split(",")[0]} BTC`} />
              </div>
            )}
          </CardContent>
        </Card>

        <Card data-tour="cripto-equivalencia">
          <CardHeader>
            <CardTitle>Tu equivalencia en USDT</CardTitle>
            <CardDescription>Suma de tus cuentas en BTC × precio actual.</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="font-heading text-3xl font-bold tabular-nums tracking-tight">{total === null ? "—" : fmt(total, "USDT")}</p>
            <p className="mt-1 text-sm text-muted-foreground tabular-nums">{fmt(totalSats, "BTC")}</p>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4" data-tour="cripto-grafico">
        <CardHeader>
          <CardTitle>{showMine ? "Valor de tus BTC" : "Evolución del precio"}</CardTitle>
          <CardDescription>
            {showMine ? "Tu saldo actual en BTC valorado al precio de cada momento." : "Precio de 1 BTC en USDT."} · {rangeInfo.detail}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="group" aria-label="Rango del gráfico" className="flex gap-1 rounded-lg bg-muted p-1">
              {RANGES.map((r) => (
                <Button key={r.key} size="sm" variant={r.key === range ? "default" : "ghost"} aria-pressed={r.key === range} onClick={() => setRange(r.key)}>
                  {r.label}
                </Button>
              ))}
            </div>
            {totalSats > 0 && (
              <Button size="sm" variant="outline" aria-pressed={mine} onClick={() => setMine((m) => !m)}>
                {mine ? "Ver precio de 1 BTC" : "Ver valor de mis BTC"}
              </Button>
            )}
          </div>
          {error ? (
            <p role="alert" className="py-10 text-center text-sm text-muted-foreground">No pudimos cargar el histórico del mercado. Se reintenta cada minuto.</p>
          ) : loading || !stats ? (
            <p role="status" className="py-10 text-center text-sm text-muted-foreground">Cargando histórico…</p>
          ) : (
            <>
              <PriceChart
                points={points}
                range={range}
                name={showMine ? "Tus BTC" : "BTC/USDT"}
                format={showMine ? (n) => fmt(n, "USDT") : usdt}
                label={`Precio de Bitcoin en USDT, ${rangeInfo.detail}: de ${usdt(stats.first)} a ${usdt(stats.last)}, mínimo ${usdt(stats.low)}, máximo ${usdt(stats.high)}.`}
              />
              <div className="grid grid-cols-3 gap-3">
                <Stat
                  label={`Variación (${rangeInfo.label.toLowerCase()})`}
                  value={stats.changePct === null ? "—" : pctFmt(stats.changePct)}
                  tone={stats.changePct === null ? undefined : stats.changePct >= 0 ? "text-success-text" : "text-destructive-text"}
                />
                <Stat label="Máximo del rango" value={usdt(stats.high)} />
                <Stat label="Mínimo del rango" value={usdt(stats.low)} />
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <div className="mt-4" data-tour="cripto-cuentas">
        {holdings.length === 0 ? (
          <EmptyState
            title="Aún no tienes cuentas en Bitcoin"
            description="Crea una cuenta con moneda BTC en Cuentas y aquí verás su equivalencia en USDT."
            action={<Link href="/cuentas" className={buttonVariants()}>Ir a Cuentas</Link>}
          />
        ) : (
          <Card>
            <CardHeader><CardTitle>Por cuenta</CardTitle></CardHeader>
            <CardContent className="grid gap-3">
              {holdings.map(({ account, sats }) => {
                const v = toUsdt(sats);
                return (
                  <div key={account.id} className="flex items-center justify-between gap-3">
                    <p className="font-medium">{account.name}</p>
                    <div className="text-right tabular-nums">
                      <p>{fmt(sats, "BTC")}</p>
                      <p className="text-sm text-muted-foreground">{v === null ? "—" : `≈ ${fmt(v, "USDT")}`}</p>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}

export function CryptoView() {
  return (
    <DataGate>
      <Crypto />
    </DataGate>
  );
}
