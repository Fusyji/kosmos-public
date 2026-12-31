"use client";

import { ArrowLeftRight, ArrowDownLeft, ArrowUpRight, Pencil, TrendingDown, TrendingUp } from "lucide-react";
import { useState } from "react";
import { ConfirmDelete } from "@/components/confirm-delete";
import { Button } from "@/components/ui/button";
import { formatQuantity, impliedRate } from "@/domain/money";
import type { Transaction } from "@/domain/types";
import { cn } from "@/lib/utils";
import { useActions, useData, useFormat } from "@/modules/data/data-provider";
import { TransactionDetail } from "./transaction-detail";
import { TransactionDialog } from "./transaction-dialog";

const STYLE = {
  income: { icon: ArrowDownLeft, tone: "bg-success text-success-foreground", sign: "+" },
  expense: { icon: ArrowUpRight, tone: "bg-destructive text-destructive-foreground", sign: "−" },
  transfer: { icon: ArrowLeftRight, tone: "bg-surface-sunken text-foreground", sign: "" },
  investment: { icon: TrendingUp, tone: "bg-surface-sunken text-foreground", sign: "" },
  divestment: { icon: TrendingDown, tone: "bg-surface-sunken text-foreground", sign: "+" },
} as const;

export function TransactionRow({ tx, editable = false }: { tx: Transaction; editable?: boolean }) {
  const { accounts, categories, investments } = useData();
  const fmt = useFormat();
  const { deleteTransaction } = useActions();
  const [editing, setEditing] = useState(false);
  const [viewing, setViewing] = useState(false);

  const from = accounts.find((a) => a.id === tx.accountId);
  const to = accounts.find((a) => a.id === tx.toAccountId);
  const st = STYLE[tx.type];
  const Icon = st.icon;
  const title =
    tx.type === "transfer"
      ? `Transferencia a ${to?.name ?? "—"}`
      : tx.type === "investment"
        ? `Compra de ${investments.find((i) => i.id === tx.investmentId)?.name ?? "inversión"}`
        : tx.type === "divestment"
          ? `Venta de ${investments.find((i) => i.id === tx.investmentId)?.name ?? "inversión"}${tx.closesPosition ? " (total)" : ""}`
        : (categories.find((c) => c.id === tx.categoryId)?.name ?? "Sin categoría");
  const amount =
    tx.type === "transfer" && to && to.currency !== from?.currency && tx.toAmount
      ? `${fmt(tx.amount, from!.currency)} → ${fmt(tx.toAmount, to.currency)}`
      : fmt(tx.amount, from?.currency ?? "USD");

  const rate = tx.type === "transfer" && to && from && to.currency !== from.currency && tx.toAmount ? impliedRate(tx.amount, from.currency, tx.toAmount, to.currency) : null;

  return (
    <li className="flex min-h-16 items-center gap-3 py-2.5">
      <button type="button" aria-haspopup="dialog" aria-label={`Ver detalles: ${title}, ${st.sign}${amount}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={() => setViewing(true)}>
        <span className={cn("grid size-10 shrink-0 place-items-center rounded-full", st.tone)}>
          <Icon className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-medium">{title}</p>
          <p className="truncate text-[0.8125rem] text-muted-foreground">
            {from?.name ?? "Cuenta eliminada"}
            {tx.quantity ? ` · ${formatQuantity(tx.quantity)} u.` : ""}
            {rate ? ` · tasa usada ${rate.replace(".", ",")}` : ""}
            {tx.description ? ` · ${tx.description}` : ""}
          </p>
        </div>
        <p className={cn("max-w-[55%] text-right text-[0.9375rem] font-bold tabular-nums", tx.type === "income" && "text-success-text", tx.type === "expense" && "text-destructive-text")}>
          {st.sign}
          {amount}
        </p>
      </button>
      {viewing && <TransactionDetail tx={tx} title={title} open={viewing} onOpenChange={setViewing} onEdit={editable ? () => setEditing(true) : undefined} />}
      {editable && (
        <div className="flex gap-1.5">
          <Button variant="ghost" size="icon-sm" aria-label={`Editar: ${title}`} onClick={() => setEditing(true)}>
            <Pencil />
          </Button>
          <ConfirmDelete title="¿Eliminar movimiento?" description={`${title} · ${amount}. El saldo de la cuenta se recalculará.`} onConfirm={() => deleteTransaction(tx.id)} />
        </div>
      )}
      {editing && <TransactionDialog open={editing} onOpenChange={setEditing} transaction={tx} />}
    </li>
  );
}
