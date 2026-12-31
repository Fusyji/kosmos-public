"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { Position } from "@/domain/investments";
import { formatQuantity, parseMoney, positionValue } from "@/domain/money";
import type { Investment } from "@/domain/types";
import { useActions, useFormat } from "@/modules/data/data-provider";

/** Valoración MANUAL: valor total de la posición o, si hay cantidad, precio por unidad. */
export function ValuationDialog({ open, onOpenChange, investment, position }: { open: boolean; onOpenChange: (o: boolean) => void; investment: Investment; position: Position }) {
  const { addValuation } = useActions();
  const fmt = useFormat();
  const [total, setTotal] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState<string>();
  const qty = position.quantity;
  const canPrice = qty !== null && qty > 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (total.trim() && price.trim()) return setError("Indica el valor total o el precio unitario, no ambos.");
    let value: number | null = null;
    if (price.trim()) {
      const p = parseMoney(price, investment.currency);
      if (p === null) return setError("Precio no válido");
      try {
        value = positionValue(qty!, p);
      } catch {
        return setError("El resultado es demasiado grande");
      }
    } else if (total.trim()) value = parseMoney(total, investment.currency);
    if (value === null) return setError("Introduce un importe válido");
    const err = await addValuation(investment.id, value);
    if (err) return toast.error(err);
    toast.success("Valoración guardada (estimada)");
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Valoración de {investment.name}</DialogTitle>
          <DialogDescription>
            Valor estimado actual: {fmt(position.value, investment.currency)}. Es una estimación manual; la app no consulta precios de mercado.
          </DialogDescription>
        </DialogHeader>
        <form noValidate className="grid gap-5" onSubmit={submit}>
          <Field label={`Valor total de la posición (${investment.currency})`} htmlFor="val-total" error={error}>
            <Input id="val-total" inputMode="decimal" autoComplete="off" placeholder="0,00" value={total} onChange={(e) => { setTotal(e.target.value); setError(undefined); }} />
          </Field>
          {canPrice && (
            <Field label={`…o precio por unidad (${investment.currency})`} htmlFor="val-price" hint={`Cantidad en cartera: ${formatQuantity(qty!)}. Valor = cantidad × precio.`}>
              <Input id="val-price" inputMode="decimal" autoComplete="off" placeholder="0,00" value={price} onChange={(e) => { setPrice(e.target.value); setError(undefined); }} />
            </Field>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit">Guardar valoración</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
