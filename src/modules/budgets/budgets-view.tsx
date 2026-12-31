"use client";

import { newId } from "@/lib/id";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, Pencil, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { ConfirmDelete } from "@/components/confirm-delete";
import { DataGate } from "@/components/data-gate";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { budgetUsage } from "@/domain/calculations";
import { addMonths, monthLong, monthOf, todayISO } from "@/domain/dates";
import { minorToInput, parseMoney } from "@/domain/money";
import { CURRENCIES, CURRENCY_LABELS, type Budget } from "@/domain/types";
import { cn } from "@/lib/utils";
import { useActions, useData, useFormat } from "@/modules/data/data-provider";
import { budgetFormSchema, type BudgetFormValues } from "@/validation/schemas";
import { EstimatedExpenses } from "./estimated-expenses";

function BudgetDialog({ open, onOpenChange, budget }: { open: boolean; onOpenChange: (o: boolean) => void; budget?: Budget }) {
  const { categories, settings } = useData();
  const { saveBudget } = useActions();
  const { register, handleSubmit, setError, formState } = useForm<BudgetFormValues>({
    resolver: zodResolver(budgetFormSchema),
    defaultValues: budget
      ? { categoryId: budget.categoryId, currency: budget.currency, limit: minorToInput(budget.limit, budget.currency) }
      : { categoryId: "", currency: settings.mainCurrency, limit: "" },
  });
  const { errors, isSubmitting } = formState;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{budget ? "Editar presupuesto" : "Nuevo presupuesto"}</DialogTitle>
          <DialogDescription>Un límite mensual para una categoría de gasto. Se repite cada mes.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={handleSubmit(async (v) => {
            const limit = parseMoney(v.limit, v.currency);
            if (!limit) return setError("limit", { message: `Importe no válido para ${v.currency}` });
            const err = await saveBudget({ id: budget?.id ?? newId(), categoryId: v.categoryId, currency: v.currency, limit });
            if (err) return toast.error(err);
            toast.success("Presupuesto guardado");
            onOpenChange(false);
          })}
        >
          {/* Categoría y moneda definen el presupuesto: al editar solo cambia el límite (la base no permite más). */}
          <Field label="Categoría" htmlFor="bud-cat" error={errors.categoryId?.message} hint={budget ? "Para cambiar la categoría o la moneda, crea otro presupuesto." : undefined}>
            <NativeSelect id="bud-cat" disabled={!!budget} {...(budget ? { defaultValue: budget.categoryId } : register("categoryId"))}>
              <option value="">Elige una categoría</option>
              {categories.filter((c) => c.kind === "expense").map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Moneda" htmlFor="bud-cur">
              <NativeSelect id="bud-cur" disabled={!!budget} {...(budget ? { defaultValue: budget.currency } : register("currency"))}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>{CURRENCY_LABELS[c]}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Límite mensual" htmlFor="bud-limit" error={errors.limit?.message}>
              <Input id="bud-limit" inputMode="decimal" autoComplete="off" placeholder="0,00" {...register("limit")} />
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

function BudgetCard({ budget, month }: { budget: Budget; month: string }) {
  const data = useData();
  const fmt = useFormat();
  const { deleteBudget } = useActions();
  const [editing, setEditing] = useState(false);
  const name = data.categories.find((c) => c.id === budget.categoryId)?.name ?? "Categoría";
  const u = budgetUsage(budget, data, month);
  const pct = Math.min(100, Math.round(u.ratio * 100));
  const state = u.over ? "Excedido" : u.ratio >= 0.8 ? "Cerca del límite" : "En orden";
  return (
    <Card>
      <CardContent className="grid gap-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-base font-semibold">{name}</p>
            <p className="text-xs text-muted-foreground tabular-nums">Límite {fmt(budget.limit, budget.currency)}</p>
          </div>
          <Badge variant={u.over ? "destructive" : "secondary"}>
            {u.over && <AlertTriangle data-icon="inline-start" />}
            {state}
          </Badge>
        </div>
        <div
          role="progressbar"
          aria-label={`Uso del presupuesto de ${name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          aria-valuetext={`${Math.round(u.ratio * 100)}% usado`}
          className="h-3 overflow-hidden rounded-full bg-muted"
        >
          <div className={cn("h-full rounded-full transition-all", u.over ? "bg-destructive-text" : u.ratio >= 0.8 ? "bg-warning-text" : "bg-success-text")} style={{ width: `${pct}%` }} />
        </div>
        <div className="flex justify-between text-sm tabular-nums">
          <span>
            Gastado {fmt(u.spent, budget.currency)} ({Math.round(u.ratio * 100)}%)
          </span>
          <span className={u.over ? "text-destructive-text" : "text-muted-foreground"}>
            {u.over ? `Excedido por ${fmt(-u.remaining, budget.currency)}` : `Quedan ${fmt(u.remaining, budget.currency)}`}
          </span>
        </div>
        <div className="flex justify-end gap-1.5">
          <Button variant="ghost" size="icon-sm" aria-label={`Editar presupuesto de ${name}`} onClick={() => setEditing(true)}>
            <Pencil />
          </Button>
          <ConfirmDelete title={`¿Eliminar el presupuesto de ${name}?`} description="Tus movimientos no se modifican." onConfirm={() => deleteBudget(budget.id)} />
        </div>
        {editing && <BudgetDialog open={editing} onOpenChange={setEditing} budget={budget} />}
      </CardContent>
    </Card>
  );
}

function Budgets() {
  const { budgets } = useData();
  const cur = monthOf(todayISO());
  const [month, setMonth] = useState(cur);
  const [creating, setCreating] = useState(false);
  const months = useMemo(() => Array.from({ length: 15 }, (_, i) => addMonths(cur, 3 - i)), [cur]);
  return (
    <>
      <PageHeader
        title="Presupuestos"
        description="Define cuánto quieres gastar al mes por categoría y sigue tu avance."
        help={
          <>
            <p>Un presupuesto fija el límite de gasto de una categoría en una moneda, mes a mes.</p>
            <p>La barra cambia de color cuando llevas el 80 % y cuando te excedes; además lo dice con texto.</p>
          </>
        }
        actions={
          <>
            <label htmlFor="bud-month" className="sr-only">
              Mes
            </label>
            <NativeSelect id="bud-month" className="w-44" value={month} onChange={(e) => setMonth(e.target.value)}>
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthLong(m)}
                </option>
              ))}
            </NativeSelect>
            <Button size="lg" onClick={() => setCreating(true)}>
              <Plus data-icon="inline-start" /> Nuevo
            </Button>
          </>
        }
      />
      {budgets.length === 0 ? (
        <EmptyState title="Aún no tienes presupuestos" description="Crea uno para saber cuánto llevas gastado en una categoría este mes." action={<Button onClick={() => setCreating(true)}>Crear presupuesto</Button>} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {budgets.map((b) => (
            <BudgetCard key={b.id} budget={b} month={month} />
          ))}
        </div>
      )}
      {creating && <BudgetDialog open={creating} onOpenChange={setCreating} />}
      <EstimatedExpenses month={month} />
    </>
  );
}

export function BudgetsView() {
  return (
    <DataGate>
      <Budgets />
    </DataGate>
  );
}
