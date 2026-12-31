"use client";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDate } from "@/domain/dates";
import { formatQuantity, impliedRate } from "@/domain/money";
import type { Transaction } from "@/domain/types";
import { useData, useFormat } from "@/modules/data/data-provider";
import { TYPE_LABEL } from "./transaction-form";

/** Ficha de solo lectura de un movimiento. «Editar» solo aparece si quien la abre puede editar. */
export function TransactionDetail({ tx, title, open, onOpenChange, onEdit }: {
  tx: Transaction;
  title: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onEdit?: () => void;
}) {
  const { accounts, categories, investments } = useData();
  const fmt = useFormat();
  const from = accounts.find((a) => a.id === tx.accountId);
  const to = accounts.find((a) => a.id === tx.toAccountId);
  const crossRate = tx.type === "transfer" && from && to && to.currency !== from.currency && tx.toAmount ? impliedRate(tx.amount, from.currency, tx.toAmount, to.currency) : null;

  const rows: [string, string | undefined][] = [
    ["Tipo", TYPE_LABEL[tx.type]],
    ["Fecha", formatDate(tx.date)],
    [tx.type === "transfer" ? "Cuenta de origen" : "Cuenta", from?.name ?? "Cuenta eliminada"],
    ["Cuenta de destino", tx.type === "transfer" ? (to?.name ?? "Cuenta eliminada") : undefined],
    ["Importe acreditado", tx.toAmount && to ? fmt(tx.toAmount, to.currency) : undefined],
    ["Comisión", tx.feeAmount && from ? fmt(tx.feeAmount, from.currency) : undefined],
    ["Tasa usada", crossRate?.replace(".", ",")],
    ["Fecha de la tasa", tx.rateEffectiveDate ? formatDate(tx.rateEffectiveDate) : undefined],
    ["Verificación de la tasa", tx.rateVerificationMethod === "seleccionada-fx-rates" ? "Tomada del historial de tasas" : tx.rateVerificationMethod ? "Declarada por ti" : undefined],
    ["Categoría", tx.categoryId ? (categories.find((c) => c.id === tx.categoryId)?.name ?? "Sin categoría") : undefined],
    ["Inversión", tx.investmentId ? (investments.find((i) => i.id === tx.investmentId)?.name ?? "Inversión eliminada") : undefined],
    ["Cantidad", tx.quantity ? `${formatQuantity(tx.quantity)} u.` : undefined],
    ["Cierra la posición", tx.closesPosition ? "Sí" : undefined],
    ["Descripción", tx.description || undefined],
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="text-lg font-bold tabular-nums text-foreground">{fmt(tx.amount, from?.currency ?? "USD")}</DialogDescription>
        </DialogHeader>
        <dl className="divide-y divide-border text-sm">
          {rows.filter(([, value]) => value).map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 py-2">
              <dt className="shrink-0 text-muted-foreground">{label}</dt>
              <dd className="min-w-0 break-words text-right font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cerrar</Button>
          {onEdit && <Button onClick={() => { onOpenChange(false); onEdit(); }}>Editar</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
