"use client";

import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { DataGate } from "@/components/data-gate";
import { AccountSelect } from "@/components/account-select";
import { NativeSelect } from "@/components/native-select";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { monthLong, monthOf } from "@/domain/dates";
import { TRANSACTION_TYPES } from "@/domain/types";
import { useData } from "@/modules/data/data-provider";
import { TransactionForm, TYPE_LABEL } from "./transaction-form";
import { TransactionGroups } from "./transaction-groups";
import { TransactionRow } from "./transaction-row";

const PAGE = 40;

function Transactions() {
  const { transactions, accounts, categories, investments } = useData();
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [accountId, setAccountId] = useState("");
  const [month, setMonth] = useState("");
  const [shown, setShown] = useState(PAGE);

  const months = useMemo(() => [...new Set(transactions.map((t) => monthOf(t.date)))].sort().reverse(), [transactions]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return transactions.filter((t) => {
      if (type && t.type !== type) return false;
      if (accountId && t.accountId !== accountId && t.toAccountId !== accountId) return false;
      if (month && monthOf(t.date) !== month) return false;
      if (!needle) return true;
      const hay = [
        t.description,
        categories.find((c) => c.id === t.categoryId)?.name,
        investments.find((i) => i.id === t.investmentId)?.name,
        accounts.find((a) => a.id === t.accountId)?.name,
        accounts.find((a) => a.id === t.toAccountId)?.name,
      ];
      return hay.some((h) => h?.toLowerCase().includes(needle));
    });
  }, [transactions, accounts, categories, investments, q, type, accountId, month]);

  const reset = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setShown(PAGE);
  };
  const hasFilters = !!(q || type || accountId || month);

  return (
    <>
      <PageHeader
        title="Movimientos"
        description="Registra y revisa tus ingresos, gastos, transferencias y aportes."
        help={
          <>
            <p>Registra un movimiento con importe, categoría y cuenta; la fecha de hoy ya viene puesta.</p>
            <p>Usa el buscador y los filtros para revisar el historial. Al editar o eliminar, el saldo de la cuenta se recalcula.</p>
          </>
        }
      />

      {accounts.length === 0 ? (
        <EmptyState title="Necesitas una cuenta" description="Crea una cuenta en la sección Cuentas para registrar movimientos." />
      ) : (
        <Card data-tour="mov-registro">
          <CardHeader>
            <CardTitle>Registro rápido</CardTitle>
            <CardDescription>Importe, categoría y cuenta. La fecha de hoy ya está puesta.</CardDescription>
          </CardHeader>
          <CardContent>
            <TransactionForm />
          </CardContent>
        </Card>
      )}

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Historial</CardTitle>
          <CardDescription>
            {filtered.length} {filtered.length === 1 ? "movimiento" : "movimientos"}
            {hasFilters ? " con los filtros actuales" : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4">
          <div data-tour="mov-filtros" className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative sm:col-span-2 lg:col-span-1">
              <Search className="pointer-events-none absolute top-3.5 left-4 size-4 text-muted-foreground" aria-hidden />
              <Input aria-label="Buscar movimientos" className="rounded-full pl-10" placeholder="Buscar…" value={q} onChange={(e) => reset(setQ)(e.target.value)} />
            </div>
            <NativeSelect aria-label="Filtrar por tipo" value={type} onChange={(e) => reset(setType)(e.target.value)}>
              <option value="">Todos los tipos</option>
              {TRANSACTION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABEL[t]}
                </option>
              ))}
            </NativeSelect>
            <AccountSelect aria-label="Filtrar por cuenta" accounts={accounts} selectedId={accountId} placeholder="Todas las cuentas" value={accountId} onChange={(e) => reset(setAccountId)(e.target.value)} />
            <NativeSelect aria-label="Filtrar por mes" value={month} onChange={(e) => reset(setMonth)(e.target.value)}>
              <option value="">Todos los meses</option>
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthLong(m)}
                </option>
              ))}
            </NativeSelect>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              title={hasFilters ? "Ningún movimiento coincide" : "Todavía no hay movimientos"}
              description={hasFilters ? "Prueba con otros filtros." : "Registra el primero con el formulario de arriba."}
              action={
                hasFilters ? (
                  <Button variant="outline" onClick={() => { setQ(""); setType(""); setAccountId(""); setMonth(""); }}>
                    Quitar filtros
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <TransactionGroups txs={filtered.slice(0, shown)}>{(t) => <TransactionRow key={t.id} tx={t} editable />}</TransactionGroups>
              {filtered.length > shown && (
                <Button variant="outline" className="mx-auto" onClick={() => setShown((s) => s + PAGE)}>
                  Mostrar más ({filtered.length - shown} restantes)
                </Button>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </>
  );
}

export function TransactionsView() {
  return (
    <DataGate>
      <Transactions />
    </DataGate>
  );
}
