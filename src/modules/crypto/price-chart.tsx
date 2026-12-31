"use client";

import { useMemo } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney } from "@/domain/money";
import { axisProps, compactTick, gridProps, SERIES } from "@/modules/charts/chart-parts";
import type { RangeKey } from "./btc-history";

const H = 280;

const locale = () => "es-VE";

const TICK: Record<RangeKey, Intl.DateTimeFormatOptions> = {
  dia: { hour: "2-digit", minute: "2-digit" },
  semana: { day: "numeric", month: "short" },
  mes: { day: "numeric", month: "short" },
  anio: { month: "short", year: "2-digit" },
};
const TIP: Record<RangeKey, Intl.DateTimeFormatOptions> = {
  dia: { dateStyle: "medium", timeStyle: "short" },
  semana: { dateStyle: "medium", timeStyle: "short" },
  mes: { dateStyle: "medium", timeStyle: "short" },
  anio: { dateStyle: "medium" },
};

type Point = { t: number; v: number };
type TipProps = { active?: boolean; payload?: ReadonlyArray<{ value?: number | string; payload?: Point }> };

function PriceTip({ active, payload, tipDate, name, format }: TipProps & { tipDate: Intl.DateTimeFormat; name: string; format: (minor: number) => string }) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      <p className="mb-1 font-medium">{tipDate.format(p.t)}</p>
      <p className="flex items-center gap-2 tabular-nums">
        <span className="inline-block size-2.5 rounded-sm" style={{ background: SERIES[0] }} aria-hidden />
        <span className="text-muted-foreground">{name}</span>
        <span className="ml-auto pl-3 font-medium">{format(p.v)}</span>
      </p>
    </div>
  );
}

/**
 * Línea de precio (o de valor de tus BTC) en USDT. `format` decide cómo se muestra cada importe:
 * el precio de mercado es público; el valor de tu saldo respeta «ocultar importes».
 */
export function PriceChart({ points, range, name, format, label }: { points: Point[]; range: RangeKey; name: string; format: (minor: number) => string; label: string }) {
  const xTick = useMemo(() => {
    const f = new Intl.DateTimeFormat(locale(), TICK[range]);
    return (t: number) => f.format(t);
  }, [range]);
  const tipDate = useMemo(() => new Intl.DateTimeFormat(locale(), TIP[range]), [range]);

  return (
    <div role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height={H}>
        <LineChart data={points} margin={{ left: 0, right: 8, top: 4 }}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={xTick} {...axisProps} />
          <YAxis tickFormatter={compactTick("USDT")} width={56} domain={["auto", "auto"]} {...axisProps} />
          <Tooltip cursor={{ stroke: "var(--viz-axis)", strokeDasharray: "3 3" }} content={<PriceTip tipDate={tipDate} name={name} format={format} />} />
          <Line type="monotone" dataKey="v" name={name} stroke={SERIES[0]} strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export const usdt = (minor: number) => formatMoney(minor, "USDT", { currencyDisplay: "code", locale: locale() });
