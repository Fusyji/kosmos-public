"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ConfirmDelete } from "@/components/confirm-delete";
import { Field } from "@/components/field";
import { MoneyStack } from "@/components/money-stack";
import { AccountSelect } from "@/components/account-select";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { todayISO } from "@/domain/dates";
import { appliesInMonth, estimatedDueDate, estimatedExpenseSchema, estimatedExpensesSchema, estimatedPaymentId, type EstimatedExpense } from "@/domain/estimated-expenses";
import { minorToInput, parseMoney } from "@/domain/money";
import { CURRENCIES, type Currency, type MoneyMap } from "@/domain/types";
import { isDemoDeployment } from "@/lib/auth-config";
import { newId } from "@/lib/id";
import { useActions, useData, useFormat } from "@/modules/data/data-provider";
import { demoEstimatedKey, readDemoEstimated } from "@/modules/pending-income/demo-storage";

function ExpenseForm({ month, expense, close, save }: { month: string; expense?: EstimatedExpense; close: () => void; save: (expense: EstimatedExpense) => Promise<string | null> }) {
  const { categories, settings } = useData();
  const [currency, setCurrency] = useState<Currency>(expense?.currency ?? settings.mainCurrency);
  const [kind, setKind] = useState<"fixed" | "variable">(expense?.kind ?? "fixed");
  const [busy, setBusy] = useState(false);
  const options = categories.filter((category) => category.kind === "expense");

  return <Dialog open onOpenChange={(open) => { if (!open) close(); }}><DialogContent>
    <DialogHeader><DialogTitle>{expense ? "Editar gasto estimado" : "Nuevo gasto estimado"}</DialogTitle>
      <DialogDescription>Los fijos se repiten cada mes desde el mes seleccionado; los variables pertenecen a ese mes.</DialogDescription></DialogHeader>
    <form className="grid gap-3" onSubmit={async (event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      const value = estimatedExpenseSchema.safeParse({ id: expense?.id ?? newId(), name: fields.get("name"), kind, month: expense?.month ?? month,
        day: Number(fields.get("day")), amount: parseMoney(String(fields.get("amount") ?? ""), currency), currency, categoryId: fields.get("category") });
      if (!value.success) return toast.error("Revisa el nombre, la categoría, el día y el importe.");
      setBusy(true);
      const problem = await save(value.data);
      setBusy(false);
      if (problem) return toast.error(problem);
      toast.success("Gasto estimado guardado");
      close();
    }}>
      <Field label="Concepto" htmlFor="estimate-name"><Input id="estimate-name" name="name" defaultValue={expense?.name} maxLength={60} required /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Tipo" htmlFor="estimate-kind"><NativeSelect id="estimate-kind" value={kind} onChange={(event) => setKind(event.target.value as "fixed" | "variable")}><option value="fixed">Fijo mensual</option><option value="variable">Variable de este mes</option></NativeSelect></Field>
        <Field label="Categoría" htmlFor="estimate-category"><NativeSelect id="estimate-category" name="category" defaultValue={expense?.categoryId ?? ""} required><option value="">Elige una categoría</option>{options.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</NativeSelect></Field>
        <Field label="Moneda" htmlFor="estimate-currency"><NativeSelect id="estimate-currency" value={currency} onChange={(event) => setCurrency(event.target.value as Currency)}>{CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}</NativeSelect></Field>
        <Field label="Importe estimado" htmlFor="estimate-amount"><Input id="estimate-amount" name="amount" inputMode="decimal" defaultValue={expense ? minorToInput(expense.amount, expense.currency) : ""} required /></Field>
        <Field label="Día de pago" htmlFor="estimate-day" hint="Si el mes es más corto, se usa su último día."><Input id="estimate-day" name="day" type="number" min={1} max={31} defaultValue={expense?.day ?? 1} required /></Field>
      </div>
      <DialogFooter><Button type="button" variant="outline" onClick={close}>Cancelar</Button><Button type="submit" disabled={busy || !options.length}>Guardar</Button></DialogFooter>
    </form>
  </DialogContent></Dialog>;
}

export function EstimatedExpenses({ month }: { month: string }) {
  const data = useData();
  const format = useFormat();
  const { saveTransaction, retryLoad } = useActions();
  const [expenses, setExpenses] = useState<EstimatedExpense[] | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<EstimatedExpense | "new" | null>(null);
  const [paymentIds, setPaymentIds] = useState<{ month: string; ids: Record<string, string> }>({ month: "", ids: {} });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (storageKey: string | null) => {
    if (isDemoDeployment()) {
      if (!storageKey) throw new Error("Datos no disponibles");
      return readDemoEstimated(storageKey);
    }
    const response = await fetch("/api/finance/estimated-expenses", { cache: "no-store" });
    if (!response.ok) throw new Error("No se pudieron cargar los gastos estimados");
    return estimatedExpensesSchema.parse(await response.json());
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const storageKey = isDemoDeployment() ? await demoEstimatedKey() : null;
        const values = await load(storageKey);
        if (active) { setKey(storageKey); setExpenses(values); }
      } catch { if (active) setError("No se pudieron cargar los gastos estimados. Recarga la página."); }
    })();
    return () => { active = false; };
  }, [load]);

  useEffect(() => {
    let active = true;
    Promise.all((expenses ?? []).map(async (expense) => [expense.id, await estimatedPaymentId(expense.id, month)] as const))
      .then((pairs) => { if (active) setPaymentIds({ month, ids: Object.fromEntries(pairs) }); })
      .catch(() => { if (active) setError("Para registrar pagos abre Kosmos mediante HTTPS."); });
    return () => { active = false; };
  }, [expenses, month]);

  async function change(value: EstimatedExpense | string): Promise<string | null> {
    if (!expenses) return "Los datos aún no están disponibles.";
    try {
      if (isDemoDeployment()) {
        if (!key) return "Los datos aún no están disponibles.";
        const current = await load(key);
        const next = typeof value === "string" ? current.filter((item) => item.id !== value)
          : current.some((item) => item.id === value.id) ? current.map((item) => item.id === value.id ? value : item) : [...current, value];
        localStorage.setItem(key, JSON.stringify(estimatedExpensesSchema.parse(next)));
        setExpenses(next);
      } else {
        const deleting = typeof value === "string";
        const response = await fetch("/api/finance/estimated-expenses", { method: deleting ? "DELETE" : expenses.some((item) => item.id === value.id) ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" }, body: JSON.stringify(deleting ? { id: value } : value) });
        if (!response.ok) { const body = await response.json().catch(() => null); return body?.error ?? "No se pudo guardar."; }
        try { setExpenses(await load(null)); }
        catch { setExpenses(null); setError("El cambio se guardó, pero no se pudo actualizar la lista. Recarga la página."); }
      }
      return null;
    } catch {
      if (!isDemoDeployment()) { setExpenses(null); setError("No se pudo confirmar el resultado. Recarga para comprobarlo antes de intentarlo de nuevo."); }
      return "No se pudo confirmar el cambio. Comprueba tu conexión.";
    }
  }

  async function pay(event: React.FormEvent<HTMLFormElement>, expense: EstimatedExpense) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const account = data.accounts.find((item) => item.id === fields.get("account") && item.currency === expense.currency);
    const amount = parseMoney(String(fields.get("amount") ?? ""), expense.currency);
    const date = String(fields.get("date") ?? "");
    if (!account || !amount) return toast.error("Elige una cuenta compatible y un importe válido.");
    setBusy(true);
    try {
      const id = await estimatedPaymentId(expense.id, month);
      if (data.transactions.some((transaction) => transaction.id === id)) return toast.error("Este gasto ya está pagado en el mes seleccionado.");
      if (isDemoDeployment()) {
        const problem = await saveTransaction({ id, type: "expense", date, amount, accountId: account.id, categoryId: expense.categoryId, description: expense.name });
        if (problem) return toast.error(problem);
      } else {
        const response = await fetch("/api/finance/estimated-expenses/pay", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: expense.id, month, accountId: account.id, date, amount }),
        });
        if (!response.ok) {
          const body = await response.json().catch(() => null);
          return toast.error(body?.error ?? "No se pudo registrar el pago.");
        }
        await retryLoad();
      }
      toast.success("Pago registrado como gasto");
    } catch { toast.error("No se pudo confirmar el pago. Recarga para comprobarlo; un reintento no duplicará el movimiento."); }
    finally { setBusy(false); }
  }

  const visible = (expenses ?? []).filter((expense) => appliesInMonth(expense, month));
  const ids = paymentIds.month === month ? paymentIds.ids : {};
  const unpaid: MoneyMap = {};
  for (const expense of visible) {
    if (ids[expense.id] && !data.transactions.some((transaction) => transaction.id === ids[expense.id] && transaction.type === "expense")) {
      unpaid[expense.currency] = (unpaid[expense.currency] ?? 0) + expense.amount;
    }
  }
  return <section className="mt-8" aria-labelledby="estimated-title">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 id="estimated-title" className="text-2xl font-medium">Gastos estimados</h2><p className="text-sm text-muted-foreground">Planifica importes y fechas. Al pagar, se registra un gasto en la cuenta elegida.</p></div>
      <Button variant="outline" onClick={() => setEditing("new")} disabled={!expenses}>Nuevo gasto estimado</Button></div>
    {error && <p role="alert" className="mb-3 text-sm text-destructive-text">{error}</p>}
    {!expenses && !error && <p role="status">Cargando gastos estimados…</p>}
    {expenses && visible.length === 0 && <p className="text-sm text-muted-foreground">No hay gastos estimados para este mes.</p>}
    {visible.length > 0 && visible.every((expense) => ids[expense.id]) && <Card className="mb-4"><CardContent><p className="mb-1 text-sm text-muted-foreground">Estimado pendiente de pago</p><MoneyStack value={unpaid} /><p className="mt-1 text-xs text-muted-foreground">Importe orientativo; no se aparta dinero automáticamente.</p></CardContent></Card>}
    <div className="grid gap-4 md:grid-cols-2">{visible.map((expense) => {
      const paid = data.transactions.find((transaction) => transaction.id === ids[expense.id]);
      const accounts = data.accounts.filter((account) => account.currency === expense.currency);
      return <Card key={expense.id}><CardHeader><CardTitle>{expense.name}</CardTitle><CardDescription>{expense.kind === "fixed" ? "Fijo mensual" : "Variable"} · Fecha prevista {estimatedDueDate(month, expense.day)}</CardDescription></CardHeader>
        <CardContent className="grid gap-3"><p className="font-medium">Estimado {format(expense.amount, expense.currency)}</p>
          {paid ? paid.type === "expense"
            ? <p className="text-sm text-success-text">Pagado · {format(paid.amount, data.accounts.find((account) => account.id === paid.accountId)?.currency ?? expense.currency)}</p>
            : <p className="text-sm text-destructive-text">El movimiento vinculado ya no es un gasto. Edítalo o elimínalo antes de volver a pagar.</p>
            : <form onSubmit={(event) => pay(event, expense)} className="grid gap-2 sm:grid-cols-2">
              <Field label="Cuenta de pago" htmlFor={`pay-account-${expense.id}`}><AccountSelect id={`pay-account-${expense.id}`} name="account" required defaultValue={accounts[0]?.id ?? ""} accounts={accounts} placeholder="Elige una cuenta" /></Field>
              <Field label="Importe pagado" htmlFor={`pay-amount-${expense.id}`}><Input id={`pay-amount-${expense.id}`} name="amount" inputMode="decimal" defaultValue={minorToInput(expense.amount, expense.currency)} required /></Field>
              <Field label="Fecha de pago" htmlFor={`pay-date-${expense.id}`}><Input id={`pay-date-${expense.id}`} name="date" type="date" defaultValue={todayISO()} required /></Field>
              <Button type="submit" className="self-end" disabled={busy || !accounts.length || !ids[expense.id]}>Pagar</Button>
              {!accounts.length && <p className="text-sm text-muted-foreground sm:col-span-2">Crea una cuenta en {expense.currency} para registrar el pago.</p>}
            </form>}
          <div className="flex justify-end gap-2"><Button variant="outline" size="sm" onClick={() => setEditing(expense)} aria-label={`Editar ${expense.name}`}>Editar</Button>
            <ConfirmDelete title={`¿Eliminar «${expense.name}»?`} description="Los gastos ya registrados no se eliminan." onConfirm={() => change(expense.id)} /></div>
        </CardContent></Card>;
    })}</div>
    {editing && <ExpenseForm key={editing === "new" ? "new" : editing.id} month={month} expense={editing === "new" ? undefined : editing} close={() => setEditing(null)} save={change} />}
  </section>;
}
