"use client";

import { Banknote, Hourglass, Landmark, PiggyBank, Pencil, Plus, Smartphone, ArrowLeftRight, type LucideIcon } from "lucide-react";
import { useMemo, useState } from "react";
import Link from "next/link";
import { ConfirmDelete } from "@/components/confirm-delete";
import { DataGate } from "@/components/data-gate";
import { InstitutionLogo } from "@/components/institution-logo";
import { MoneyStack } from "@/components/money-stack";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/field";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { accountBalances, availableByCurrency } from "@/domain/calculations";
import { detectInstitution } from "@/domain/institutions";
import { minorToInput, parseMoney } from "@/domain/money";
import { toast } from "sonner";
import type { Account, AccountType } from "@/domain/types";
import { useActions, useData, useFormat } from "@/modules/data/data-provider";
import { TransactionDialog } from "@/modules/transactions/transaction-dialog";
import { ACCOUNT_LABEL, AccountDialog } from "./account-dialog";

const ICON: Record<AccountType, LucideIcon> = { cash: Banknote, bank: Landmark, wallet: Smartphone, savings: PiggyBank };

function AccountCard({ account, balance }: { account: Account; balance: number }) {
  const fmt = useFormat();
  const { deleteAccount, setAccountBalance } = useActions();
  const [editing, setEditing] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [busy, setBusy] = useState(false);
  const Icon = ICON[account.type];
  const institution = detectInstitution(account.name);
  return (
    <Card>
      <CardContent className="grid gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3">
            {institution ? (
              <InstitutionLogo institution={institution} />
            ) : (
              <span className="grid size-10 place-items-center rounded-full bg-primary-soft text-primary">
                <Icon className="size-5" aria-hidden />
              </span>
            )}
            <div>
              <p className="text-base font-semibold">{account.name}</p>
              <p className="text-xs text-muted-foreground">{ACCOUNT_LABEL[account.type]}</p>
            </div>
          </div>
          <Badge variant="outline">{account.currency}</Badge>
        </div>
        <p className="font-heading text-[1.375rem] leading-7 font-bold tabular-nums tracking-tight">{fmt(balance, account.currency)}</p>
        <div className="flex justify-end gap-1.5">
          <Button variant="outline" size="sm" onClick={() => setAdjusting(true)} aria-label={`Ajustar saldo de ${account.name}`}>Ajustar saldo</Button>
          <Button variant="ghost" size="icon-sm" aria-label={`Editar cuenta ${account.name}`} onClick={() => setEditing(true)}>
            <Pencil />
          </Button>
          <ConfirmDelete title={`¿Eliminar la cuenta «${account.name}»?`} description="Solo se pueden eliminar cuentas sin movimientos." onConfirm={() => deleteAccount(account.id)} />
        </div>
        {editing && <AccountDialog open={editing} onOpenChange={setEditing} account={account} />}
        {adjusting && <Dialog open onOpenChange={setAdjusting}><DialogContent>
          <DialogHeader><DialogTitle>Ajustar saldo de {account.name}</DialogTitle>
            <DialogDescription>Se registrará un ajuste con fecha de hoy. No cuenta como ingreso ni gasto y conserva los saldos anteriores.</DialogDescription></DialogHeader>
          <form className="grid gap-4" onSubmit={async (event) => {
            event.preventDefault();
            const raw = String(new FormData(event.currentTarget).get("balance") ?? "").trim();
            const negative = raw.startsWith("-");
            const parsed = parseMoney(negative ? raw.slice(1) : raw, account.currency);
            if (parsed === null) return toast.error("Introduce un saldo válido.");
            setBusy(true);
            const problem = await setAccountBalance(account.id, negative ? -parsed : parsed);
            setBusy(false);
            if (problem) return toast.error(problem);
            toast.success("Saldo ajustado");
            setAdjusting(false);
          }}>
            <Field label={`Saldo actual (${account.currency})`} htmlFor={`balance-${account.id}`}><Input id={`balance-${account.id}`} name="balance" inputMode="decimal" defaultValue={minorToInput(balance, account.currency)} required /></Field>
            <DialogFooter><Button type="button" variant="outline" onClick={() => setAdjusting(false)}>Cancelar</Button><Button type="submit" disabled={busy}>Guardar saldo</Button></DialogFooter>
          </form>
        </DialogContent></Dialog>}
      </CardContent>
    </Card>
  );
}

function Accounts() {
  const data = useData();
  const [creating, setCreating] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const balances = useMemo(() => accountBalances(data), [data]);
  const totals = useMemo(() => availableByCurrency(data), [data]);

  return (
    <>
      <PageHeader
        title="Cuentas"
        description="Efectivo, bancos, billeteras y ahorros. Cada moneda se muestra por separado."
        help={
          <>
            <p>Cada cuenta tiene una sola moneda y su saldo se calcula con tus movimientos.</p>
            <p>Si el saldo real no coincide, usa «Ajustar saldo». Las transferencias entre cuentas no cuentan como ingreso ni como gasto.</p>
          </>
        }
        actions={
          <>
            <Link href="/ingresos-pendientes" className={buttonVariants({ variant: "secondary", size: "lg" })}>
              <Hourglass data-icon="inline-start" /> Ingresos pendientes
            </Link>
            {data.accounts.length > 1 && (
              <Button variant="outline" size="lg" onClick={() => setTransferring(true)}>
                <ArrowLeftRight data-icon="inline-start" /> Transferir
              </Button>
            )}
            <Button size="lg" onClick={() => setCreating(true)}>
              <Plus data-icon="inline-start" /> Nueva cuenta
            </Button>
          </>
        }
      />
      {data.accounts.length === 0 ? (
        <EmptyState title="No tienes cuentas" description="Crea una cuenta para empezar a registrar tu dinero." action={<Button onClick={() => setCreating(true)}>Crear cuenta</Button>} />
      ) : (
        <>
          <Card data-tour="cuentas-total" className="mb-4">
            <CardContent>
              <p className="mb-1 text-sm text-muted-foreground">Total disponible por moneda</p>
              <MoneyStack value={totals} />
              <p className="mt-2 text-xs text-muted-foreground">Las transferencias entre cuentas no cambian este total ni cuentan como ingreso o gasto.</p>
            </CardContent>
          </Card>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.accounts.map((a) => (
              <AccountCard key={a.id} account={a} balance={balances.get(a.id) ?? 0} />
            ))}
          </div>
        </>
      )}
      {creating && <AccountDialog open={creating} onOpenChange={setCreating} />}
      {transferring && <TransactionDialog open={transferring} onOpenChange={setTransferring} defaultType="transfer" />}
    </>
  );
}

export function AccountsView() {
  return (
    <DataGate>
      <Accounts />
    </DataGate>
  );
}
