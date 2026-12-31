"use client";

import { Pencil, Plus, PlusCircle, MinusCircle, LineChart } from "lucide-react";
import { useMemo, useState } from "react";
import { ConfirmDelete } from "@/components/confirm-delete";
import { DataGate } from "@/components/data-gate";
import { amountTone } from "@/components/money-stack";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { positionOf, portfolioTotals, txsByInvestment, type Position } from "@/domain/investments";
import { formatQuantity } from "@/domain/money";
import { CURRENCIES, type Investment } from "@/domain/types";
import { cn } from "@/lib/utils";
import { useActions, useData, useFormat } from "@/modules/data/data-provider";
import { TransactionDialog } from "@/modules/transactions/transaction-dialog";
import { InvestmentDialog, KIND_LABEL } from "./investment-dialog";
import { ValuationDialog } from "./valuation-dialog";

const pct = (roi: number | null) => (roi === null ? "—" : `${roi >= 0 ? "+" : ""}${roi.toFixed(1)}%`);

/** Indicador que muestra un estado claro cuando no hay base para calcularlo. */
function Metric({ label, value, tone, why }: { label: string; value: string | null; tone?: number | null; why: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      {value === null ? (
        <dd className="text-sm text-muted-foreground" title={why}>
          No disponible
          <span className="sr-only">: {why}</span>
        </dd>
      ) : (
        <dd className={cn("text-sm tabular-nums", tone != null && amountTone(tone))}>{value}</dd>
      )}
    </div>
  );
}

function Row({ inv, pos }: { inv: Investment; pos: Position }) {
  const fmt = useFormat();
  const { deleteInvestment } = useActions();
  const [editing, setEditing] = useState(false);
  const [valuing, setValuing] = useState(false);
  const [dialog, setDialog] = useState<null | "investment" | "divestment">(null);
  const c = inv.currency;
  const noBasis = "Una venta parcial no indicó la cantidad vendida. Registra cantidades para calcularlo.";
  return (
    <Card>
      <CardContent className="grid gap-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-medium">{inv.name}</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              <Badge variant="secondary">{KIND_LABEL[inv.kind]}</Badge>
              <Badge variant="outline">{c}</Badge>
              {pos.closed && <Badge variant="outline">Posición cerrada</Badge>}
            </div>
          </div>
          <div className="text-right">
            <p className="font-sans text-xl font-semibold tabular-nums">{fmt(pos.value, c)}</p>
            <p className="text-xs text-muted-foreground">{pos.valued ? "valor estimado (manual)" : "sin valoración: se muestra el capital neto"}</p>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-x-2 gap-y-3 sm:grid-cols-3">
          <Metric label="Capital aportado (compras)" value={fmt(pos.contributed, c)} why="" />
          <Metric label="Cobrado por ventas" value={fmt(pos.proceeds, c)} why="" />
          <Metric label="Coste de lo que mantienes" value={pos.costBasis === null ? null : fmt(pos.costBasis, c)} why={noBasis} />
          <Metric label="Resultado no realizado" value={pos.unrealized === null ? null : fmt(pos.unrealized, c)} tone={pos.unrealized} why={noBasis} />
          <Metric label="Resultado realizado" value={pos.realized === null ? null : fmt(pos.realized, c)} tone={pos.realized} why={noBasis} />
          <Metric label="Rentabilidad (no realizada)" value={pos.unrealized === null ? null : pct(pos.roi)} tone={pos.unrealized} why={noBasis} />
          <Metric label="Cantidad" value={pos.quantity === null ? null : formatQuantity(pos.quantity)} why="Alguna compra no indicó la cantidad." />
          <Metric label="Precio unitario implícito" value={pos.unitPrice === null ? null : fmt(pos.unitPrice, c)} why="Necesita la cantidad en cartera." />
        </dl>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setDialog("investment")}>
            <PlusCircle data-icon="inline-start" /> Comprar
          </Button>
          <Button variant="outline" size="sm" onClick={() => setDialog("divestment")} disabled={pos.closed}>
            <MinusCircle data-icon="inline-start" /> Vender
          </Button>
          <Button variant="outline" size="sm" onClick={() => setValuing(true)}>
            <LineChart data-icon="inline-start" /> Valoración
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label={`Editar ${inv.name}`} onClick={() => setEditing(true)}>
            <Pencil />
          </Button>
          <ConfirmDelete title={`¿Eliminar «${inv.name}»?`} description="Solo se pueden eliminar inversiones sin movimientos registrados." onConfirm={() => deleteInvestment(inv.id)} />
        </div>
        {editing && <InvestmentDialog open={editing} onOpenChange={setEditing} investment={inv} />}
        {valuing && <ValuationDialog open={valuing} onOpenChange={setValuing} investment={inv} position={pos} />}
        {dialog && <TransactionDialog open onOpenChange={(o) => !o && setDialog(null)} defaultType={dialog} defaultInvestmentId={inv.id} />}
      </CardContent>
    </Card>
  );
}

function Investments() {
  const { investments, transactions } = useData();
  const fmt = useFormat();
  const [creating, setCreating] = useState(false);
  const positions = useMemo(() => {
    const by = txsByInvestment(transactions);
    return new Map(investments.map((i) => [i.id, positionOf(i, by.get(i.id) ?? [])]));
  }, [investments, transactions]);
  const totals = useMemo(() => portfolioTotals(investments, transactions), [investments, transactions]);
  const currencies = CURRENCIES.filter((c) => totals.has(c));

  return (
    <>
      <PageHeader
        title="Inversiones"
        description="Tu portafolio personal. Los valores son estimaciones que actualizas tú."
        help={
          <>
            <p>Cada inversión tiene su propia moneda; los totales se muestran por moneda y nunca se mezclan.</p>
            <p>El valor actual lo registras tú, así que la rentabilidad es una estimación.</p>
          </>
        }
        actions={
          <Button size="lg" onClick={() => setCreating(true)}>
            <Plus data-icon="inline-start" /> Nueva inversión
          </Button>
        }
      />
      {investments.length === 0 ? (
        <EmptyState title="Aún no tienes inversiones" description="Crea una inversión y registra su compra para seguir su rentabilidad." action={<Button onClick={() => setCreating(true)}>Añadir inversión</Button>} />
      ) : (
        <>
          <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {currencies.map((c) => {
              const t = totals.get(c)!;
              return (
                <Card key={c}>
                  <CardContent className="grid gap-1">
                    <p className="text-sm text-muted-foreground">Portafolio en {c} · estimado</p>
                    <p className="font-sans text-2xl font-semibold tabular-nums tracking-tight">{fmt(t.value, c)}</p>
                    <p className="text-sm text-muted-foreground tabular-nums">
                      Aportado {fmt(t.contributed, c)} · Cobrado {fmt(t.proceeds, c)}
                    </p>
                    <p className={cn("text-sm tabular-nums", t.unrealized !== null && amountTone(t.unrealized))}>
                      No realizado: {t.unrealized === null ? "no disponible" : `${fmt(t.unrealized, c)} (${pct(t.costBasis ? (t.unrealized / t.costBasis) * 100 : null)})`}
                    </p>
                    <p className={cn("text-sm tabular-nums", t.realized !== null && amountTone(t.realized))}>Realizado: {t.realized === null ? "no disponible" : fmt(t.realized, c)}</p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
          <p className="mb-4 text-xs text-muted-foreground">
            Las compras salen de tus cuentas pero <strong>no son gasto</strong>; las ventas entran pero <strong>no son ingreso</strong>. Las monedas no se suman entre sí.
          </p>
          <div className="grid gap-4 xl:grid-cols-2">
            {investments.map((i) => (
              <Row key={i.id} inv={i} pos={positions.get(i.id)!} />
            ))}
          </div>
        </>
      )}
      {creating && <InvestmentDialog open={creating} onOpenChange={setCreating} />}
    </>
  );
}

export function InvestmentsView() {
  return (
    <DataGate>
      <Investments />
    </DataGate>
  );
}
