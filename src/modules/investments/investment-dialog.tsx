"use client";

import { newId } from "@/lib/id";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CURRENCIES, CURRENCY_LABELS, INVESTMENT_KINDS, type Investment, type InvestmentKind } from "@/domain/types";
import { useActions } from "@/modules/data/data-provider";
import { investmentFormSchema, type InvestmentFormValues } from "@/validation/schemas";

export const KIND_LABEL: Record<InvestmentKind, string> = { stock: "Acción", etf: "ETF", crypto: "Criptomoneda", other: "Otro activo" };

/** Crea o edita nombre/tipo/moneda. El capital y el valor salen de las compras y valoraciones registradas. */
export function InvestmentDialog({ open, onOpenChange, investment }: { open: boolean; onOpenChange: (o: boolean) => void; investment?: Investment }) {
  const { saveInvestment } = useActions();
  const { register, handleSubmit, formState } = useForm<InvestmentFormValues>({
    resolver: zodResolver(investmentFormSchema),
    defaultValues: investment ? { name: investment.name, kind: investment.kind, currency: investment.currency } : { name: "", kind: "etf", currency: "USD" },
  });
  const { errors, isSubmitting } = formState;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{investment ? "Editar inversión" : "Nueva inversión"}</DialogTitle>
          <DialogDescription>
            {investment ? "Para cambiar el valor usa «Valoración»." : "Después registra su compra (con fecha anterior si ya la tenías): así se fija el capital aportado."}
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-5"
          onSubmit={handleSubmit(async (v) => {
            const err = await saveInvestment({
              id: investment?.id ?? newId(),
              name: v.name.trim(),
              kind: v.kind,
              currency: v.currency,
              currentValue: investment?.currentValue ?? 0,
              valuations: investment?.valuations ?? [],
            });
            if (err) return toast.error(err);
            toast.success(investment ? "Inversión actualizada" : "Inversión creada");
            onOpenChange(false);
          })}
        >
          <Field label="Nombre" htmlFor="inv-name" error={errors.name?.message}>
            <Input id="inv-name" autoComplete="off" maxLength={60} placeholder="Ej.: ETF indexado" {...register("name")} />
          </Field>
          <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
            <Field label="Tipo de activo" htmlFor="inv-kind">
              <NativeSelect id="inv-kind" {...register("kind")}>
                {INVESTMENT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABEL[k]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Moneda" htmlFor="inv-currency">
              <NativeSelect id="inv-currency" {...register("currency")}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {CURRENCY_LABELS[c]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              Guardar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
