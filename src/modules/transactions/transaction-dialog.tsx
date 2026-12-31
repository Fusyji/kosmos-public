"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Transaction, TransactionType } from "@/domain/types";
import type { TransactionFormValues } from "@/validation/schemas";
import { TransactionForm } from "./transaction-form";

export function TransactionDialog({ open, onOpenChange, transaction, defaultType, defaultInvestmentId, draftKey, prefill, onSaved }: { prefill?: Partial<TransactionFormValues>; /** Solo tras guardar (cerrar sin guardar no lo llama). */ onSaved?: () => void; open: boolean; onOpenChange: (o: boolean) => void; transaction?: Transaction; defaultType?: TransactionType; defaultInvestmentId?: string; draftKey?: string }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{transaction ? "Editar movimiento" : "Nuevo movimiento"}</DialogTitle>
          <DialogDescription>{transaction ? "Los cambios se reflejan al instante en el panel." : "Importe, categoría y cuenta: lo demás es opcional."}</DialogDescription>
        </DialogHeader>
        <TransactionForm initial={transaction} defaultType={defaultType} defaultInvestmentId={defaultInvestmentId} draftKey={draftKey} prefill={prefill} onDone={() => { onSaved?.(); onOpenChange(false); }} />
      </DialogContent>
    </Dialog>
  );
}
