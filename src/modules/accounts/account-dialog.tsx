"use client";

import { newId } from "@/lib/id";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { Field } from "@/components/field";
import { InstitutionLogo } from "@/components/institution-logo";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { detectInstitution, suggestInstitutions } from "@/domain/institutions";
import { minorToInput, parseMoney } from "@/domain/money";
import { ACCOUNT_TYPES, CURRENCIES, CURRENCY_LABELS, type Account, type AccountType } from "@/domain/types";
import { useActions } from "@/modules/data/data-provider";
import { accountFormSchema, type AccountFormValues } from "@/validation/schemas";

export const ACCOUNT_LABEL: Record<AccountType, string> = {
  cash: "Efectivo",
  bank: "Cuenta bancaria",
  wallet: "Billetera digital",
  savings: "Cuenta de ahorro",
};

export function AccountDialog({ open, onOpenChange, account }: { open: boolean; onOpenChange: (o: boolean) => void; account?: Account }) {
  const { saveAccount } = useActions();
  const { register, handleSubmit, setError, setValue, control, formState } = useForm<AccountFormValues>({
    resolver: zodResolver(accountFormSchema),
    defaultValues: account
      ? { name: account.name, type: account.type, currency: account.currency, openingBalance: minorToInput(account.openingBalance, account.currency) }
      : { name: "", type: "bank", currency: "USD", openingBalance: "0" },
  });
  const { errors, isSubmitting } = formState;
  const typed = useWatch({ control, name: "name" }) ?? "";
  const recognized = detectInstitution(typed);
  const suggestions = suggestInstitutions(typed);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{account ? "Editar cuenta" : "Nueva cuenta"}</DialogTitle>
          <DialogDescription>Nombre, tipo, moneda y el saldo con el que empieza.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-5"
          onSubmit={handleSubmit(async (v) => {
            const openingBalance = parseMoney(v.openingBalance, v.currency);
            if (openingBalance === null) return setError("openingBalance", { message: `Importe no válido para ${v.currency}` });
            const err = await saveAccount({ id: account?.id ?? newId(), name: v.name.trim(), type: v.type, currency: v.currency, openingBalance });
            if (err) return toast.error(err);
            toast.success(account ? "Cuenta actualizada" : "Cuenta creada");
            onOpenChange(false);
          })}
        >
          <Field label="Nombre" htmlFor="acc-name" error={errors.name?.message}>
            <div className="relative">
              {recognized && <InstitutionLogo institution={recognized} className="pointer-events-none absolute top-1/2 left-2.5 size-6 -translate-y-1/2 text-[0.5rem]" />}
              <Input id="acc-name" autoComplete="off" maxLength={60} className={recognized ? "pl-11" : undefined} {...register("name")} />
            </div>
            {recognized && <p className="mt-1.5 text-xs text-muted-foreground">Reconocido: {recognized.name}. Verás su logo en tus cuentas.</p>}
            {suggestions.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Sugerencias de bancos y plataformas">
                {suggestions.map((i) => (
                  <button
                    key={i.id}
                    type="button"
                    onClick={() => setValue("name", i.name, { shouldValidate: true })}
                    className="flex h-9 items-center gap-2 rounded-full border border-input pr-3 pl-1 text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring"
                  >
                    <InstitutionLogo institution={i} className="size-7 text-[0.5rem]" />
                    {i.name}
                  </button>
                ))}
              </div>
            )}
          </Field>
          <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
            <Field label="Tipo" htmlFor="acc-type">
              <NativeSelect id="acc-type" {...register("type")}>
                {ACCOUNT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {ACCOUNT_LABEL[t]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Moneda" htmlFor="acc-currency">
              <NativeSelect id="acc-currency" {...register("currency")}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {CURRENCY_LABELS[c]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <Field label="Saldo inicial" htmlFor="acc-opening" error={errors.openingBalance?.message} hint="El saldo actual = saldo inicial + movimientos.">
            <Input id="acc-opening" inputMode="decimal" autoComplete="off" {...register("openingBalance")} />
          </Field>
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
