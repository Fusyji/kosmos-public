"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ConfirmDelete } from "@/components/confirm-delete";
import { DataGate } from "@/components/data-gate";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { todayISO } from "@/domain/dates";
import { parseMoney } from "@/domain/money";
import { pendingDataSchema, pendingIncomeSchema, pendingPaymentSchema, pendingRemaining, type PendingData, type PendingIncome } from "@/domain/pending-income";
import { CURRENCIES, type Currency } from "@/domain/types";
import { isDemoDeployment } from "@/lib/auth-config";
import { newId } from "@/lib/id";
import { useData, useFormat } from "@/modules/data/data-provider";
import { demoPendingKey, readDemoPending } from "./demo-storage";

type Change = { type: "income" | "payment"; value: unknown } | { type: "income" | "payment"; id: string };

function PendingIncome() {
  const { settings } = useData();
  const format = useFormat();
  const [data, setData] = useState<PendingData | null>(null);
  const [storageKey, setStorageKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [currency, setCurrency] = useState<Currency>(settings.mainCurrency);

  const load = useCallback(async (key: string | null) => {
    if (isDemoDeployment()) {
      if (!key) return;
      return readDemoPending(key);
    }
    const response = await fetch("/api/finance/pending-income", { cache: "no-store" });
    if (!response.ok) throw new Error("No se pudieron cargar los ingresos pendientes.");
    return pendingDataSchema.parse(await response.json());
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        let key: string | null = null;
        if (isDemoDeployment()) {
          key = await demoPendingKey();
        }
        const loaded = await load(key);
        if (active && loaded) { setStorageKey(key); setData(loaded); }
      } catch { if (active) setError("No se pudieron cargar los ingresos pendientes. Recarga la página."); }
    })();
    return () => { active = false; };
  }, [load]);

  async function change(change: Change): Promise<string | null> {
    try {
      if (!data) return "Los datos aún no están disponibles.";
      if (isDemoDeployment()) {
        if (!storageKey) return "Los datos aún no están disponibles.";
        const current = await load(storageKey);
        if (!current) return "Los datos aún no están disponibles.";
        let next: PendingData;
        if ("id" in change) {
          next = change.type === "income"
            ? { incomes: current.incomes.filter((i) => i.id !== change.id), payments: current.payments.filter((p) => p.pendingIncomeId !== change.id) }
            : { ...current, payments: current.payments.filter((p) => p.id !== change.id) };
        } else if (change.type === "income") {
          next = { ...current, incomes: [...current.incomes, pendingIncomeSchema.parse(change.value)] };
        } else {
          const payment = pendingPaymentSchema.parse(change.value);
          const income = current.incomes.find((i) => i.id === payment.pendingIncomeId);
          if (!income || payment.amount > pendingRemaining(income, current.payments)) return "El abono supera el importe pendiente.";
          next = { ...current, payments: [...current.payments, payment] };
        }
        localStorage.setItem(storageKey, JSON.stringify(pendingDataSchema.parse(next)));
        setData(next);
      } else {
        const response = await fetch("/api/finance/pending-income", {
          method: "id" in change ? "DELETE" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change),
        });
        if (!response.ok) {
          const result = await response.json().catch(() => null);
          return typeof result?.error === "string" ? result.error : "No se pudo guardar el cambio.";
        }
        try { setData(await load(null) ?? null); }
        catch { setData(null); setError("El cambio se guardó, pero no se pudo actualizar la lista. Recarga la página."); }
      }
      return null;
    } catch {
      if (!isDemoDeployment()) {
        setData(null);
        setError("No se pudo confirmar el resultado. Recarga para comprobarlo antes de intentarlo de nuevo.");
      }
      return "No se pudo confirmar el cambio. Comprueba tu conexión.";
    }
  }

  async function addIncome(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const amount = parseMoney(String(fields.get("amount") ?? ""), currency);
    const value = pendingIncomeSchema.safeParse({ id: newId(), name: fields.get("name"), currency, amount });
    if (!value.success) return toast.error("Introduce un nombre y un importe válido mayor que cero.");
    setBusy(true);
    const problem = await change({ type: "income", value: value.data });
    setBusy(false);
    if (problem) return toast.error(problem);
    form.reset();
    setCurrency(settings.mainCurrency);
    toast.success("Ingreso pendiente registrado");
  }

  async function addPayment(event: React.FormEvent<HTMLFormElement>, income: PendingIncome) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const amount = parseMoney(String(fields.get("amount") ?? ""), income.currency);
    const value = pendingPaymentSchema.safeParse({ id: newId(), pendingIncomeId: income.id, date: fields.get("date"), amount });
    if (!value.success) return toast.error("Introduce una fecha y un abono válido mayor que cero.");
    if (data && value.data.amount > pendingRemaining(income, data.payments)) return toast.error("El abono supera el importe pendiente.");
    setBusy(true);
    const problem = await change({ type: "payment", value: value.data });
    setBusy(false);
    if (problem) return toast.error(problem);
    form.reset();
    toast.success("Abono registrado");
  }

  return <>
    <PageHeader title="Ingresos pendientes" description="Lleva el seguimiento de lo que te deben. Los abonos no crean movimientos ni modifican tus cuentas."
      help={
        <>
          <p>Un pendiente es dinero que esperas recibir. Registra abonos para llevar cuánto falta.</p>
          <p>Para que el dinero entre a una cuenta, registra el ingreso como un movimiento aparte.</p>
        </>
      }
    />
    <Card className="mb-6"><CardContent>
      <h2 className="mb-4 text-section">Registrar un pendiente</h2>
      <form onSubmit={addIncome} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Persona o concepto" htmlFor="pending-name"><Input id="pending-name" name="name" required maxLength={60} /></Field>
        <Field label="Moneda" htmlFor="pending-currency"><NativeSelect id="pending-currency" value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>{CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}</NativeSelect></Field>
        <Field label="Importe total" htmlFor="pending-amount"><Input id="pending-amount" name="amount" inputMode="decimal" required /></Field>
        <Button type="submit" className="self-end" disabled={busy || !data}>Registrar</Button>
      </form>
    </CardContent></Card>
    {error && <p role="alert" className="text-destructive-text">{error}</p>}
    {!data && !error && <p role="status">Cargando ingresos pendientes…</p>}
    {data?.incomes.length === 0 && <p className="text-sm text-muted-foreground">Todavía no tienes ingresos pendientes.</p>}
    <div className="grid gap-4 md:grid-cols-2">{data?.incomes.map((income) => {
      const payments = data.payments.filter((p) => p.pendingIncomeId === income.id);
      const remaining = pendingRemaining(income, payments);
      return <Card key={income.id}><CardContent className="grid gap-3">
        <div className="flex items-start justify-between gap-3"><div><h2 className="text-base">{income.name}</h2><p className="text-sm text-muted-foreground">Total {format(income.amount, income.currency)}</p></div>
          <ConfirmDelete title={`¿Eliminar «${income.name}»?`} description="Se eliminará también su historial de abonos." onConfirm={() => change({ type: "income", id: income.id })} />
        </div>
        <p className="text-lg font-medium">{remaining === 0 ? "Completado" : `Pendiente: ${format(remaining, income.currency)}`}</p>
        {payments.length > 0 && <ul className="divide-y text-sm">{payments.map((payment) => <li key={payment.id} className="flex items-center justify-between gap-2 py-1"><span>{payment.date} · {format(payment.amount, income.currency)}</span><ConfirmDelete title="¿Eliminar este abono?" description="El importe volverá a quedar pendiente." onConfirm={() => change({ type: "payment", id: payment.id })} /></li>)}</ul>}
        {remaining > 0 && <form onSubmit={(event) => addPayment(event, income)} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <Field label="Abono" htmlFor={`amount-${income.id}`}><Input id={`amount-${income.id}`} name="amount" inputMode="decimal" required /></Field>
          <Field label="Fecha" htmlFor={`date-${income.id}`}><Input id={`date-${income.id}`} name="date" type="date" defaultValue={todayISO()} required /></Field>
          <Button type="submit" className="self-end" disabled={busy}>Añadir abono</Button>
        </form>}
      </CardContent></Card>;
    })}</div>
  </>;
}

export function PendingIncomeView() {
  return <DataGate><PendingIncome /></DataGate>;
}
