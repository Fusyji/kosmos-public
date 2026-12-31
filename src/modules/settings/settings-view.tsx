"use client";

import { ScrollText, ShieldCheck } from "lucide-react";
import { useState } from "react";

import { newId } from "@/lib/id";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTheme } from "next-themes";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { ConfirmDelete } from "@/components/confirm-delete";
import { DataGate } from "@/components/data-gate";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ListRow } from "@/components/kosmos/inset-list";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { PaletteField } from "./palette-field";
import { SummaryCurrenciesField } from "./summary-currencies-field";
import { CURRENCIES, CURRENCY_LABELS, type Currency } from "@/domain/types";
import { useActions, useAmountVisibility, useData } from "@/modules/data/data-provider";
import { ExportDataCard } from "@/modules/settings/export-data-card";
import { PanicButton } from "@/modules/settings/panic-button";
import { ResetDataCard } from "@/modules/settings/reset-data-card";
import { FxCard } from "@/modules/fx/fx-card";
import { requestOpenTutorial } from "@/modules/onboarding/onboarding-storage";
import { categoryFormSchema, type CategoryFormValues } from "@/validation/schemas";

function Categories() {
  const { categories } = useData();
  const { saveCategory, deleteCategory } = useActions();
  const [editingId, setEditingId] = useState<string | null>(null);
  const { register, handleSubmit, reset, formState } = useForm<CategoryFormValues>({
    resolver: zodResolver(categoryFormSchema),
    defaultValues: { name: "", kind: "expense" },
  });
  return (
    <Card data-tour="config-categorias">
      <CardHeader>
        <CardTitle>Categorías</CardTitle>
        <CardDescription>Se pueden borrar solo si no tienen movimientos ni presupuestos.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <form
          noValidate
          className="grid gap-2 sm:grid-cols-[1fr_9rem_auto]"
          onSubmit={handleSubmit(async (v) => {
            const err = await saveCategory({ id: editingId ?? newId(), name: v.name.trim(), kind: v.kind });
            if (err) return toast.error(err);
            toast.success(editingId ? "Categoría actualizada" : "Categoría añadida");
            setEditingId(null);
            reset({ name: "", kind: v.kind });
          })}
        >
          <Field label={editingId ? "Nombre de categoría" : "Nueva categoría"} htmlFor="cat-name" error={formState.errors.name?.message}>
            <Input id="cat-name" maxLength={60} autoComplete="off" placeholder="Ej.: Mascotas" {...register("name")} />
          </Field>
          <Field label="Tipo" htmlFor="cat-kind">
            <NativeSelect id="cat-kind" disabled={!!editingId} {...register("kind")}>
              <option value="expense">Gasto</option>
              <option value="income">Ingreso</option>
            </NativeSelect>
          </Field>
          <Button type="submit" size="lg" className="self-end">
            {editingId ? "Guardar" : "Añadir"}
          </Button>
        </form>
        {editingId && <Button type="button" variant="outline" onClick={() => { setEditingId(null); reset({ name: "", kind: "expense" }); }}>Cancelar edición</Button>}
        <div className="grid gap-4 sm:grid-cols-2">
          {(["expense", "income"] as const).map((kind) => (
            <div key={kind}>
              <h2 className="mb-1 font-sans text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">{kind === "expense" ? "Gastos" : "Ingresos"}</h2>
              <ul className="divide-y">
                {categories
                  .filter((c) => c.kind === kind)
                  .map((c) => (
                    <li key={c.id} className="flex min-h-12 items-center justify-between text-base">
                      {c.name}
                      <div className="flex items-center gap-2">
                        <Button type="button" variant="outline" size="sm" aria-label={`Editar ${c.name}`} onClick={() => { setEditingId(c.id); reset({ name: c.name, kind: c.kind }); }}>Editar</Button>
                        <ConfirmDelete title={`¿Eliminar «${c.name}»?`} description="Esta acción no se puede deshacer." onConfirm={() => deleteCategory(c.id)} />
                      </div>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function Settings() {
  const { settings } = useData();
  const { hidden, setHidden } = useAmountVisibility();
  const { updateSettings } = useActions();
  const { theme, setTheme } = useTheme();
  return (
    <>
      <PageHeader
        title="Configuración"
        description="Moneda, apariencia y categorías."
        help={
          <>
            <p>La moneda principal es la que se destaca en el resumen y los gráficos; las monedas nunca se suman entre sí.</p>
            <p>Una categoría solo se puede borrar si no tiene movimientos ni presupuestos.</p>
          </>
        }
      />
      <div className="grid gap-4">
        <Card data-tour="config-preferencias">
          <CardHeader>
            <CardTitle>Preferencias</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-5 sm:grid-cols-2">
            <Field label="Moneda principal" htmlFor="set-currency" hint="Se destaca en el resumen y los gráficos. Las monedas nunca se suman entre sí.">
              <NativeSelect
                id="set-currency"
                value={settings.mainCurrency}
                onChange={async (e) => {
                  const err = await updateSettings({ mainCurrency: e.target.value as Currency });
                  if (err) toast.error(err);
                }}
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>{CURRENCY_LABELS[c]}</option>
                ))}
              </NativeSelect>
            </Field>
            <SummaryCurrenciesField />
            <Field label="Tema" htmlFor="set-theme">
              <NativeSelect id="set-theme" value={theme ?? "system"} onChange={(e) => setTheme(e.target.value)}>
                <option value="system">Automático (sistema)</option>
                <option value="light">Claro</option>
                <option value="dark">Oscuro</option>
              </NativeSelect>
            </Field>
            <PaletteField />
            <div className="flex items-center justify-between gap-4 sm:col-span-2">
              <div>
                <p id="hide-label" className="text-sm font-medium">
                  Ocultar importes
                </p>
                <p className="text-xs text-muted-foreground">Útil para usar la app en público. También está en la barra superior.</p>
              </div>
              <Switch aria-labelledby="hide-label" checked={hidden} onCheckedChange={async (v) => {
                const error = await setHidden(v);
                if (error) toast.error("No pudimos guardar la preferencia. Se mantiene en esta sesión.");
              }} />
            </div>
            <div className="flex items-center justify-between gap-4 sm:col-span-2">
              <div>
                <p className="text-sm font-medium">Tutorial paso a paso</p>
                <p className="text-xs text-muted-foreground">Recorre la aplicación y repasa cada una de sus funciones.</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => requestOpenTutorial()}>
                Realizar tutorial
              </Button>
            </div>
          </CardContent>
        </Card>
        <Categories />
        <Card data-tour="config-seguridad">
          <CardHeader><CardTitle>Seguridad y versiones</CardTitle><CardDescription>Revisa tus sesiones, configura una app autenticadora y consulta las novedades.</CardDescription></CardHeader>
          <CardContent>
            <ul className="overflow-hidden rounded-2xl bg-surface-sunken">
              <ListRow href="/configuracion/seguridad" leading={<ShieldCheck />} title="Gestionar seguridad" description="Sesiones, PIN de bloqueo y app autenticadora" />
              <ListRow href="/releases" leading={<ScrollText />} title="Notas de versión" description="Qué hay de nuevo en Kosmos" />
            </ul>
          </CardContent>
        </Card>
        <FxCard />
        <ExportDataCard />
        <ResetDataCard />
        <PanicButton />
      </div>
    </>
  );
}

export function SettingsView() {
  return (
    <DataGate>
      <Settings />
    </DataGate>
  );
}
