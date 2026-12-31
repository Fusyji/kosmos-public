"use client";

import { CONFLICT_MESSAGE } from "@/repositories/transport";
import { newId } from "@/lib/id";
import { readDraft, writeDraft } from "@/lib/draft";
import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { Field } from "@/components/field";
import { AccountSelect } from "@/components/account-select";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { todayISO } from "@/domain/dates";
import { formatQuantity, minorToInput, parseMoney } from "@/domain/money";
import { positionOf, txsByInvestment } from "@/domain/investments";
import { convertUsdMinorToVesMinor, convertVesMinorToUsdMinor, impliedCanonicalRate, trimRateZeros } from "@/modules/fx/fx-money";
import { RATE_SOURCES, RATE_VERIFICATION_METHODS, type Transaction, type TransactionType } from "@/domain/types";
import type { FxReferenceResponse } from "@/lib/fx/reference";
import { cn } from "@/lib/utils";
import { useActions, useData } from "@/modules/data/data-provider";
import { transactionFormSchema, type TransactionFormValues } from "@/validation/schemas";
import { buildTransaction, toFormValues } from "./build";
import { ReceiptScan } from "./receipt-scan";

export const TYPE_LABEL: Record<TransactionType, string> = {
  expense: "Gasto",
  income: "Ingreso",
  transfer: "Transferencia",
  investment: "Compra de inversión",
  divestment: "Venta de inversión",
};

const MAIN_TYPES = [
  { value: "expense", label: "Gasto" },
  { value: "income", label: "Ingreso" },
  { value: "transfer", label: "Transferencia" },
  { value: "investment", label: "Inversión" },
] as const;

// MULTIMONEDA 01B — modalidades de tasa ofrecidas en transferencias USD↔VES:
// sin tasa (manda el recibido), tasa manual (declarada) y referencia histórica
// (elegida del histórico de KOSMOS y comprobada por el servidor al guardar).
const RATE_MODES = [
  { value: "sin-tasa", label: "Sin tasa" },
  { value: "manual", label: "Tasa manual" },
  { value: "historica", label: "Referencia histórica" },
] as const;
type RateMode = (typeof RATE_MODES)[number]["value"];
/** Respuesta del BFF anclada a la fecha pedida (`at`): un cambio de fecha invalida el dato. */
type RefState =
  | { state: "loading"; at: string }
  | { state: "ready"; at: string; data: FxReferenceResponse }
  | { state: "error"; at: string };

/** Grupo de radios nativos con estilo de segmentos: teclado (flechas) y lectores de pantalla gratis. */
function Segmented({ name, label, options, value, onChange, cols, className }: {
  name: string;
  label: string;
  options: readonly { value: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
  /** Columnas según el ancho del propio grupo (`@md:`), no de la pantalla: el formulario vive en hoja, diálogo y página. */
  cols: string;
  className?: string;
}) {
  return (
    <div className={cn("@container", className)}>
      <div role="radiogroup" aria-label={label} className={cn("grid gap-1.5 rounded-3xl bg-surface-sunken p-1.5", cols)}>
        {options.map((o) => (
          <label
            key={o.value}
            className={cn(
              "flex min-h-11 min-w-0 cursor-pointer items-center justify-center rounded-full px-2 text-center text-sm leading-tight font-semibold break-words transition-colors has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring",
              value === o.value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="sr-only" />
            {o.label}
          </label>
        ))}
      </div>
    </div>
  );
}

export function TransactionForm({ initial, prefill, defaultType = "expense", defaultInvestmentId, onDone, draftKey }: {
  initial?: Transaction;
  /** Movimiento NUEVO con campos ya rellenados (asistente): la persona los revisa y guarda. */
  prefill?: Partial<TransactionFormValues>;
  /** Si se indica (y no se edita), los valores se guardan como borrador y se restauran al volver a abrir. */
  draftKey?: string;
  defaultType?: TransactionType;
  defaultInvestmentId?: string;
  onDone?: () => void;
}) {
  const uid = useId(); // ids únicos: puede haber dos formularios a la vez (inline + diálogo)
  const data = useData();
  const { saveTransaction } = useActions();
  const { accounts, categories, investments } = data;
  // Un id por borrador: si el envío se repite (doble clic), actualiza el mismo movimiento en vez de duplicarlo.
  const [draftId, setDraftId] = useState(() => initial?.id ?? newId());

  const defaults = useMemo<TransactionFormValues>(() => {
    if (initial) {
      const cur = (id?: string) => accounts.find((a) => a.id === id)?.currency;
      return toFormValues(initial, cur(initial.accountId), cur(initial.toAccountId));
    }
    const inv = investments.find((i) => i.id === defaultInvestmentId);
    const preferred = accounts.find((a) => a.currency === (inv?.currency ?? data.settings.mainCurrency)) ?? accounts[0];
    return {
      type: defaultType,
      amount: "",
      date: todayISO(),
      accountId: preferred?.id ?? "",
      toAccountId: "",
      toAmount: "",
      categoryId: "",
      investmentId: inv?.id ?? "",
      quantity: "",
      closesPosition: false,
      description: "",
      rate: "",
      rateEffectiveDate: "",
      rateSource: "",
      rateVerificationMethod: "",
      rateFxRateId: "",
      fee: "",
      ...prefill,
    };
  }, [initial, prefill, defaultType, defaultInvestmentId, accounts, investments, data.settings.mainCurrency]);

  // MULTIMONEDA 01B: modalidad de tasa visible (solo UI). El estado persistido
  // vive en los campos: sin tasa = `rate` vacío; histórica = `rateFxRateId`.
  const restored = useRef(draftKey && !initial ? readDraft<Partial<TransactionFormValues>>(draftKey) : null);
  const start = useMemo(() => (restored.current ? { ...defaults, ...restored.current } : defaults), [defaults]);
  const [rateMode, setRateMode] = useState<RateMode>(() =>
    start.rateFxRateId ? "historica" : start.rate.trim() ? "manual" : "sin-tasa",
  );
  const [refFx, setRefFx] = useState<RefState | null>(null);

  const form = useForm<TransactionFormValues>({ resolver: zodResolver(transactionFormSchema), defaultValues: start });
  const { register, handleSubmit, control, setValue, setError, clearErrors, reset, formState } = form;
  const { errors, isSubmitting } = formState;
  useEffect(() => {
    if (!draftKey || initial) return;
    // eslint-disable-next-line react-hooks/incompatible-library -- suscripción imperativa de RHF; no se memoiza
    const sub = form.watch((values) => writeDraft(draftKey, values));
    return () => sub.unsubscribe();
  }, [draftKey, initial, form]);
  const [type, accountId, toAccountId, investmentId, closes] = useWatch({ control, name: ["type", "accountId", "toAccountId", "investmentId", "closesPosition"] });
  const [rateWatched, amountText, toAmountText, dateWatched, feeText] = useWatch({ control, name: ["rate", "amount", "toAmount", "date", "fee"] });
  const [refIdWatched, rateEffWatched] = useWatch({ control, name: ["rateFxRateId", "rateEffectiveDate"] });
  /** ID de la referencia histórica actualmente aplicada (vacío en modos sin-tasa/manual). */
  const refAplicada = refIdWatched?.trim() ?? "";
  const isInvestment = type === "investment" || type === "divestment";
  const toAmountField = register("toAmount");

  const from = accounts.find((a) => a.id === accountId);
  const to = accounts.find((a) => a.id === toAccountId);
  const crossCurrency = type === "transfer" && !!from && !!to && from.currency !== to.currency;
  // La tasa manual solo tiene sentido en el par canónico USD↔VES («VES por
  // 1 USD»). En USDT u otros pares no se ofrece campo de tasa ni preview.
  const esParTasable =
    !!from &&
    !!to &&
    ((from.currency === "USD" && to.currency === "VES") || (from.currency === "VES" && to.currency === "USD"));

  // MULTIMONEDA 01A: vista previa con BigInt y tasa implícita canónica (VES por 1 USD).
  const rateCalculada = useMemo(() => {
    if (!esParTasable || !rateWatched.trim() || !amountText.trim()) return null;
    const amountMinor = parseMoney(amountText, from!.currency);
    if (!amountMinor) return null;
    // amountMinor ya está en unidades menores (céntimos): la conversión devuelve céntimos destino.
    return from!.currency === "USD"
      ? convertUsdMinorToVesMinor(BigInt(amountMinor), rateWatched.trim())
      : convertVesMinorToUsdMinor(BigInt(amountMinor), rateWatched.trim());
  }, [esParTasable, rateWatched, amountText, from]);

  const rateImplied = useMemo(() => {
    if (!esParTasable || !from || !to || !amountText.trim() || !toAmountText.trim()) return "";
    const a = parseMoney(amountText, from.currency);
    const b = parseMoney(toAmountText, to.currency);
    if (!a || !b) return "";
    return impliedCanonicalRate(from.currency === "USD" ? "USD" : "VES", BigInt(a), BigInt(b)) ?? "";
  }, [esParTasable, from, to, amountText, toAmountText]);

  // Con tasa explícita, texto exacto del importe recibido derivado de esa tasa.
  const recibidoConTasa = useMemo(
    () => (rateCalculada !== null && to ? minorToInput(Number(rateCalculada), to.currency) : null),
    [rateCalculada, to],
  );

  // MULTIMONEDA 02: resumen «principal · comisión · total debitado · recibido».
  // Solo se pinta con comisión > 0: una transferencia sin comisión conserva la
  // presentación limpia de siempre. Cálculos en unidades menores (sin float).
  const resumenTransferencia = useMemo(() => {
    if (type !== "transfer" || !from || !amountText.trim()) return null;
    const principal = parseMoney(amountText, from.currency);
    if (!principal) return null;
    const comisionTexto = feeText?.trim() ?? "";
    if (!comisionTexto || comisionTexto.startsWith("-")) return null;
    const comision = parseMoney(comisionTexto, from.currency);
    if (comision === null || comision <= 0) return null;
    let recibido: number | null = null;
    if (to) {
      if (from.currency === to.currency) recibido = principal;
      else if (toAmountText.trim()) recibido = parseMoney(toAmountText, to.currency);
      // `rateCalculada` está en UNIDADES MENORES (como `principal`); usar el
      // texto `recibidoConTasa` aquí expondría el importe expandido como si
      // fuera menor y multiplicaría el error por 100.
      else if (rateCalculada !== null) recibido = Number(rateCalculada);
    }
    return { principal, comision, total: principal + comision, recibido };
  }, [type, from, to, amountText, feeText, toAmountText, rateCalculada]);

  // MULTIMONEDA 01A — coherencia tasa ↔ importe recibido (1/2): con tasa declarada
  // el recibido se RECALCULA con ella (BigInt, sin float). Solo cambia el campo:
  // ningún efecto puede disparar aquí la limpieza de la tasa.
  useEffect(() => {
    if (recibidoConTasa === null || toAmountText === recibidoConTasa) return;
    setValue("toAmount", recibidoConTasa);
    clearErrors("toAmount");
  }, [recibidoConTasa, toAmountText]); // eslint-disable-line react-hooks/exhaustive-deps

  // MULTIMONEDA 01A — coherencia tasa ↔ importe recibido (2/2): al quedarse sin
  // tasa (modo «Sin tasa») se limpian fecha, procedencia y la referencia 01B;
  // NINGÚN importe se toca.
  useEffect(() => {
    if (rateWatched.trim()) return;
    const [fecha, fuente, metodo, refId] = form.getValues(["rateEffectiveDate", "rateSource", "rateVerificationMethod", "rateFxRateId"]);
    if (!fecha && !fuente && !metodo && !refId) return;
    setValue("rateEffectiveDate", "");
    setValue("rateSource", "");
    setValue("rateVerificationMethod", "");
    setValue("rateFxRateId", "");
    clearErrors(["rate", "rateEffectiveDate", "rateSource", "rateVerificationMethod", "rateFxRateId"]);
  }, [rateWatched]); // eslint-disable-line react-hooks/exhaustive-deps
  // MULTIMONEDA 01A (01A.2): al cambiar a un par no tasable (p. ej. USD/VES →
  // USDT) la tasa declarada deja de significar «VES por 1 USD»: se limpian tasa
  // y metadatos (incluida la referencia), sin tocar ningún importe.
  useEffect(() => {
    if (esParTasable || !rateWatched.trim()) return;
    setValue("rate", "");
    setValue("rateEffectiveDate", "");
    setValue("rateSource", "");
    setValue("rateVerificationMethod", "");
    setValue("rateFxRateId", "");
    clearErrors(["rate", "rateEffectiveDate", "rateSource", "rateVerificationMethod", "rateFxRateId"]);
  }, [esParTasable]); // eslint-disable-line react-hooks/exhaustive-deps

  // MULTIMONEDA 01B (PASO 2/3): la referencia histórica se consulta SIEMPRE en
  // el BFF con la sesión del usuario, para la fecha del movimiento. Nunca a
  // proveedores externos desde el formulario, y nunca inventando un registro.
  // El estado visible se DERIVA (sin setState sincrónicos en el efecto): ver
  // `refActual` justo debajo.
  useEffect(() => {
    if (rateMode !== "historica" || !esParTasable || !dateWatched) return;
    let alive = true;
    fetch(`/api/finance/fx/reference?at=${encodeURIComponent(dateWatched)}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as FxReferenceResponse;
      })
      .then((data) => {
        if (alive) setRefFx({ state: "ready", at: dateWatched, data });
      })
      .catch(() => {
        if (alive) setRefFx({ state: "error", at: dateWatched });
      });
    return () => {
      alive = false;
    };
  }, [rateMode, esParTasable, dateWatched]);

  // Estado de la tarjeta DERIVADO: solo se da por buena una respuesta que
  // corresponda a la fecha pedida; una fecha nueva (o la primera consulta)
  // muestra «cargando» mientras el efecto vuelve a buscar, y salir del modo
  // histórico lo deja en null (la tarjeta no se pinta).
  const refActual: RefState | null =
    rateMode !== "historica" || !esParTasable || !dateWatched
      ? null
      : refFx && refFx.at === dateWatched
        ? refFx
        : { state: "loading", at: dateWatched };

  // MULTIMONEDA 01B: si al cambiar la fecha la referencia aplicada quedaría con
  // fecha POSTERIOR al movimiento, deja de ser válida (una tasa futura respecto
  // del movimiento nunca se usa): se limpia la tasa —y con ella metadatos y
  // referencia, vía el efecto de «sin tasa»— y la tarjeta ofrece de nuevo la
  // referencia correcta para la nueva fecha.
  useEffect(() => {
    const eff = rateEffWatched?.trim();
    if (!refAplicada || !eff || !dateWatched || eff <= dateWatched) return;
    setValue("rate", "");
  }, [dateWatched]); // eslint-disable-line react-hooks/exhaustive-deps
  const cats = categories.filter((c) => c.kind === (type === "income" ? "income" : "expense"));
  const invs = investments.filter((i) => i.currency === from?.currency);
  const held = useMemo(() => {
    const inv = investments.find((i) => i.id === investmentId);
    return inv ? positionOf(inv, txsByInvestment(data.transactions).get(inv.id) ?? []) : null;
  }, [investments, investmentId, data.transactions]);

  // Al cambiar de cuenta/tipo, descarta selecciones que ya no son válidas.
  useEffect(() => {
    if (isInvestment && !invs.some((i) => i.id === form.getValues("investmentId"))) setValue("investmentId", "");
  }, [isInvestment, accountId]); // eslint-disable-line react-hooks/exhaustive-deps

  // MULTIMONEDA 01B (PASO 3): cambio explícito de modalidad de tasa. Ninguna
  // modalidad toca importes; al volver a «Tasa manual» la tasa aplicada queda
  // como editable y a partir de ahí es «declarada-usuario» (nunca al revés).
  function cambiarModo(v: string) {
    const m = v as RateMode;
    if (m === rateMode) return;
    setRateMode(m);
    clearErrors(["rate", "rateEffectiveDate", "rateSource", "rateVerificationMethod", "rateFxRateId"]);
    if (m === "manual") {
      // Se retira SOLO la referencia: conserva la tasa y su fecha como propias.
      setValue("rateFxRateId", "");
      setValue("rateVerificationMethod", "");
      setValue("rateSource", "");
      return;
    }
    // «Sin tasa» e «Referencia histórica» parten de tasa vacía: la histórica se
    // aplica únicamente con el botón «Usar esta tasa» (consentimiento explícito).
    setValue("rateFxRateId", "");
    setValue("rate", "");
  }

  /** Aplica la referencia mostrada: tasa + fecha + procedencia + id (el servidor la revalida). */
  function aplicarReferencia() {
    if (refActual?.state !== "ready") return;
    const d = refActual.data;
    if (d.status !== "disponible" || !d.compatible || !d.id || !d.rate || !d.effectiveDate) return;
    setValue("rate", trimRateZeros(d.rate));
    setValue("rateEffectiveDate", d.effectiveDate);
    setValue("rateSource", RATE_SOURCES[0]);
    setValue("rateVerificationMethod", RATE_VERIFICATION_METHODS[1]);
    setValue("rateFxRateId", d.id);
    clearErrors(["rate", "rateEffectiveDate", "rateSource", "rateVerificationMethod", "rateFxRateId"]);
  }

  async function onSubmit(values: TransactionFormValues) {
    const built = buildTransaction(values, accounts, draftId);
    if ("error" in built) return setError(built.error.field, { message: built.error.message });
    const err = await saveTransaction(built.tx);
    if (err) {
      toast.error(err);
      // El formulario abierto tiene los valores viejos: guardarlos otra vez pisaría el cambio ajeno.
      if (initial && err === CONFLICT_MESSAGE) onDone?.();
      return;
    }
    toast.success(initial ? "Movimiento actualizado" : "Movimiento guardado");
    if (built.tx.type === "divestment" && !built.tx.closesPosition)
      toast.info("Actualiza la valoración de lo que queda de la inversión para mantener el valor estimado al día.");
    if (!initial) {
      setDraftId(newId()); // siguiente movimiento = nuevo registro
      // Conserva tipo, cuenta y fecha para registrar varios seguidos.
      reset({ ...defaults, type: values.type, accountId: values.accountId, date: values.date, toAccountId: values.toAccountId, investmentId: values.type === "investment" || values.type === "divestment" ? values.investmentId : "" });
    }
    onDone?.();
  }

  const symbol = from?.currency ?? "";
  // Rejilla de dos columnas sin huecos: con un número par de campos sueltos antes de la descripción
  // (transferencia entre monedas iguales, inversiones) esta ocupa la fila completa; en el resto
  // se coloca junto a la fecha.
  const descWide = (type === "transfer" && !crossCurrency) || isInvestment;

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="grid gap-5" noValidate>
      {!initial && type === "expense" && <ReceiptScan onUseTotal={(amount) => setValue("amount", amount, { shouldDirty: true, shouldValidate: true })} />}
      <Segmented
        name="tx-type"
        label="Tipo de movimiento"
        cols="grid-cols-2 @md:grid-cols-4 @md:rounded-full"
        options={MAIN_TYPES}
        value={isInvestment ? "investment" : type}
        onChange={(v) => {
          setValue("type", v as TransactionType);
          setValue("categoryId", "");
          setValue("investmentId", "");
          setValue("closesPosition", false);
          // Una tasa solo pertenece a transferencias: cambiar de tipo no arrastra metadatos.
          setValue("rate", "");
          setValue("rateEffectiveDate", "");
          setValue("rateSource", "");
          setValue("rateVerificationMethod", "");
          setValue("rateFxRateId", "");
          // MULTIMONEDA 02: la comisión solo pertenece a transferencias.
          setValue("fee", "");
          setRateMode("sin-tasa");
        }}
      />
      {isInvestment && (
        <Segmented
          name="tx-inv-kind"
          label="Compra o venta de inversión"
          cols="grid-cols-2 rounded-full"
          options={[
            { value: "investment", label: "Compra / aporte" },
            { value: "divestment", label: "Venta / retiro" },
          ]}
          value={type}
          onChange={(v) => {
            setValue("type", v as TransactionType);
            setValue("closesPosition", false);
          }}
        />
      )}

      <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2 sm:grid-flow-dense">
        <Field className="sm:col-span-2" label={`${type === "divestment" ? "Importe cobrado" : "Importe"}${symbol ? ` (${symbol})` : ""}`} htmlFor={`${uid}-amount`} error={errors.amount?.message}>
          <Input id={`${uid}-amount`} inputMode="decimal" autoComplete="off" placeholder="0,00" aria-invalid={!!errors.amount} className="h-14 rounded-2xl bg-surface-sunken font-heading text-2xl font-bold tabular-nums md:text-2xl" {...register("amount")} />
        </Field>
        <Field label={type === "transfer" ? "Desde la cuenta" : type === "divestment" ? "Cuenta que recibe" : "Cuenta"} htmlFor={`${uid}-account`} error={errors.accountId?.message}>
          <AccountSelect id={`${uid}-account`} aria-invalid={!!errors.accountId} accounts={accounts} selectedId={accountId} placeholder="Elige una cuenta" withCurrency {...register("accountId")} />
        </Field>

        {type === "transfer" && (
          <>
            <Field label="Hacia la cuenta" htmlFor={`${uid}-to`} error={errors.toAccountId?.message}>
              <AccountSelect id={`${uid}-to`} aria-invalid={!!errors.toAccountId} accounts={accounts.filter((a) => a.id !== accountId)} selectedId={toAccountId} placeholder="Elige una cuenta" withCurrency {...register("toAccountId")} />
            </Field>

            {/* MULTIMONEDA 02: comisión opcional en la moneda de ORIGEN. Se
                debita de la cuenta de origen ADEMÁS del importe principal; el
                destino recibe lo indicado y la comisión jamás toca la tasa. */}
            <Field
              label={`Comisión${symbol ? ` (${symbol})` : ""} (opcional)`}
              htmlFor={`${uid}-fee`}
              error={errors.fee?.message}
              hint="Se debita de la cuenta de origen junto al importe. Déjala vacía si no hay comisión."
            >
              <Input id={`${uid}-fee`} inputMode="decimal" autoComplete="off" placeholder="0,00" aria-invalid={!!errors.fee} {...register("fee")} />
            </Field>
            {resumenTransferencia && (
              <div className="sm:col-span-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs text-muted-foreground" aria-live="polite">
                <p>
                  Importe enviado: <strong>{minorToInput(resumenTransferencia.principal, from!.currency)}</strong> {from!.currency} ·
                  Comisión: <strong>{minorToInput(resumenTransferencia.comision, from!.currency)}</strong> {from!.currency}
                </p>
                <p className="font-medium">
                  Total debitado de la cuenta origen: <strong>{minorToInput(resumenTransferencia.total, from!.currency)}</strong>{" "}
                  {from!.currency}
                </p>
                {to && resumenTransferencia.recibido !== null && (
                  <p>
                    La cuenta destino recibe: <strong>{minorToInput(resumenTransferencia.recibido, to.currency)}</strong> {to.currency}{" "}
                    (la comisión nunca reduce lo recibido).
                  </p>
                )}
              </div>
            )}

            {crossCurrency && (
              <>
                <Field label={`Importe recibido (${to!.currency})`} htmlFor={`${uid}-toamount`} error={errors.toAmount?.message} hint="Las monedas son distintas: indica el importe real recibido. No se aplica ninguna tasa automática.">
                  <Input
                    id={`${uid}-toamount`}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0,00"
                    aria-invalid={!!errors.toAmount}
                    {...toAmountField}
                    onChange={(e) => {
                      toAmountField.onChange(e);
                      // Editar a mano el recibido con una tasa declarada ⇒ modo «Sin tasa»:
                      // desaparecen tasa, referencia y metadatos, pero NINGÚN importe se toca.
                      if (rateWatched.trim()) {
                        setValue("rate", "");
                        clearErrors(["rate", "rateEffectiveDate", "rateSource", "rateVerificationMethod", "rateFxRateId"]);
                      }
                      setRateMode("sin-tasa");
                    }}
                  />
                </Field>

                {/* MULTIMONEDA 01B: origen de la tasa — sin tasa / manual /
                    referencia histórica. Solo en el par canónico USD↔VES: en
                    USDT u otros pares la tasa no está definida y no se ofrece. */}
                {esParTasable && (
                  <>
                    <Segmented
                      name="tx-rate-mode"
                      label="Origen de la tasa"
                      className="sm:col-span-2"
                      cols="grid-cols-1 @sm:grid-cols-3 @sm:rounded-full"
                      options={RATE_MODES}
                      value={rateMode}
                      onChange={cambiarModo}
                    />

                    {rateMode === "manual" && (
                      <Field
                        label="Tasa aplicada (VES por 1 USD, opcional)"
                        htmlFor={`${uid}-rate`}
                        error={errors.rate?.message}
                        hint="Opcional. Si la indicas, el importe recibido se calcula con esa tasa. La orientación es siempre VES por 1 USD."
                      >
                        <Input id={`${uid}-rate`} inputMode="decimal" autoComplete="off" placeholder="876,7976" aria-invalid={!!errors.rate} {...register("rate")} />
                      </Field>
                    )}

                    {rateMode === "manual" && rateWatched.trim() !== "" && (
                      <Field label="Fecha de la tasa" htmlFor={`${uid}-ratedate`} error={errors.rateEffectiveDate?.message} hint="La fecha valor de la tasa que usaste (no puede ser posterior a la del movimiento).">
                        <Input id={`${uid}-ratedate`} type="date" max={dateWatched} aria-invalid={!!errors.rateEffectiveDate} {...register("rateEffectiveDate")} />
                      </Field>
                    )}

                    {/* MULTIMONEDA 01B (PASO 3): consulta de solo lectura al
                        histórico vía BFF. Se muestra valor, fecha efectiva y
                        procedencia; la tasa SOLO se aplica con «Usar esta tasa»
                        (y el servidor vuelve a validarla contra fx_rates). */}
                    {rateMode === "historica" && (
                      <div className="sm:col-span-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs text-muted-foreground" aria-live="polite">
                        {refActual?.state === "loading" && <p>Consultando el histórico de tasas…</p>}
                        {refActual?.state === "error" && <p>No se pudo consultar el histórico de tasas. Vuelve a intentarlo.</p>}
                        {refActual?.state === "ready" && refActual.data.status === "ausente" && (
                          <p>
                            No hay tasa registrada en KOSMOS para el {dateWatched} ni para fechas anteriores: no se inventa ninguna.
                            Usa «Tasa manual» o «Sin tasa».
                          </p>
                        )}
                        {refActual?.state === "ready" && refActual.data.status === "disponible" && (
                          <div className="grid gap-1.5">
                            <p>
                              Tasa de referencia: <strong>{refActual.data.rate?.replace(".", ",")}</strong> VES por 1 USD · vigente
                              desde <strong>{refActual.data.effectiveDate}</strong>
                            </p>
                            <p>
                              Procedencia: <strong>{refActual.data.source ?? "—"}</strong> · Verificación:{" "}
                              <strong>{refActual.data.verificationMethod ?? "—"}</strong>
                            </p>
                            {refActual.data.stale && (
                              <p>
                                Atención: la referencia es de una fecha anterior a la del movimiento ({refActual.data.effectiveDate}{" "}
                                anterior a {dateWatched}).
                              </p>
                            )}
                            {!refActual.data.compatible && refActual.data.rate && (
                              <p className="font-medium">
                                Esa tasa supera los 8 decimales que admite el motor de transferencias: se muestra completa, sin
                                redondearla, pero no puede aplicarse. Usa «Tasa manual» con un valor compatible.
                              </p>
                            )}
                            {refActual.data.compatible && refAplicada === refActual.data.id && (
                              <p className="font-medium">✓ Tasa aplicada a esta transferencia.</p>
                            )}
                            {refActual.data.compatible && refAplicada !== refActual.data.id && (
                              <div className="flex flex-wrap items-center gap-3 pt-0.5">
                                <Button type="button" size="sm" onClick={aplicarReferencia}>
                                  Usar esta tasa
                                </Button>
                                {refAplicada && (
                                  <span>
                                    Referencia aplicada: vigente desde {rateEffWatched || "—"}. Pulsa para usar la disponible más
                                    reciente.
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/*
                      MULTIMONEDA 01A/01B — procedencia inequívoca, y nominal frente a efectiva.
                      No se preguntan procedencia ni verificación: «usuario» / «declarada-usuario» para
                      la tasa manual, y «seleccionada-fx-rates» cuando procede de una referencia del
                      histórico (comprobada por el servidor contra fx_rates al guardar). Los dominios
                      automáticos de fx_rates siguen vedados y nadie se declara verificado por un tercero.
                    */}
                    {rateWatched.trim() !== "" ? (
                      <div className="sm:col-span-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                        {rateCalculada !== null && (
                          <p>
                            Con esa tasa, {amountText || "0"} {from!.currency} ≈ <strong>{minorToInput(Number(rateCalculada), to!.currency)}</strong> {to!.currency}.
                          </p>
                        )}
                        <p>
                          Tasa declarada (nominal): <strong>{rateWatched.trim().replace(".", ",")}</strong> VES por 1 USD · Tasa efectiva de estos importes: <strong>{rateImplied || "—"}</strong> VES por 1 USD.
                        </p>
                        <p>
                          Procedencia: <strong>usuario</strong> · Verificación:{" "}
                          <strong>{refAplicada ? "seleccionada-fx-rates" : "declarada-usuario"}</strong>{" "}
                          {refAplicada
                            ? "(tasa del histórico de KOSMOS, comprobada al guardar contra su registro)."
                            : "(declarada por ti, sin validación de un tercero)."}
                        </p>
                      </div>
                    ) : (
                      rateImplied !== "" && (
                        <div className="sm:col-span-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                          <p>
                            Tasa implícita de estos importes: <strong>{rateImplied}</strong> VES por 1 USD (los importes siempre la muestran, la declares o no).
                          </p>
                        </div>
                      )
                    )}
                  </>
                )}
              </>
            )}
          </>
        )}

        {(type === "expense" || type === "income") && (
          <Field label="Categoría" htmlFor={`${uid}-category`} error={errors.categoryId?.message}>
            <NativeSelect id={`${uid}-category`} aria-invalid={!!errors.categoryId} {...register("categoryId")}>
              <option value="">Elige una categoría</option>
              {cats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}

        {isInvestment && (
          <>
            <Field
              label="Inversión"
              htmlFor={`${uid}-investment`}
              error={errors.investmentId?.message}
              hint={type === "investment" ? "Una compra reduce el saldo de la cuenta pero no cuenta como gasto." : "El dinero cobrado entra a la cuenta pero no cuenta como ingreso."}
            >
              <NativeSelect id={`${uid}-investment`} aria-invalid={!!errors.investmentId} {...register("investmentId")}>
                <option value="">{invs.length ? "Elige una inversión" : "No hay inversiones en esa moneda"}</option>
                {invs.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field
              label={type === "investment" ? "Cantidad comprada (opcional)" : "Cantidad vendida (opcional)"}
              htmlFor={`${uid}-quantity`}
              error={errors.quantity?.message}
              hint={
                type === "divestment" && held
                  ? held.quantity === null
                    ? "Sin cantidades registradas en las compras: el resultado realizado no podrá calcularse."
                    : `En cartera: ${formatQuantity(held.quantity)}. Con la cantidad se calcula el resultado realizado (coste medio).`
                  : "Hasta 8 decimales. Permite calcular precio unitario y resultados."
              }
            >
              <Input id={`${uid}-quantity`} inputMode="decimal" autoComplete="off" placeholder="0,0" disabled={type === "divestment" && closes} {...register("quantity")} />
            </Field>
            {type === "divestment" && (
              <label className="flex min-h-11 items-center gap-3 text-sm sm:col-span-2">
                <input type="checkbox" className="size-5 shrink-0 accent-[var(--primary)]" {...register("closesPosition")} />
                Vendo toda la posición (la cierra y calcula el resultado realizado)
              </label>
            )}
          </>
        )}

        <Field label="Fecha" htmlFor={`${uid}-date`} error={errors.date?.message}>
          <Input id={`${uid}-date`} type="date" max={todayISO()} {...register("date")} />
        </Field>
        <Field label="Descripción (opcional)" htmlFor={`${uid}-desc`} error={errors.description?.message} className={descWide ? "sm:col-span-2" : undefined}>
          <Input id={`${uid}-desc`} maxLength={200} autoComplete="off" placeholder="Ej.: supermercado" {...register("description")} />
        </Field>
      </div>

      <div className="flex justify-end">
        <Button type="submit" size="lg" disabled={isSubmitting} className="w-full sm:w-auto">
          {initial ? "Guardar cambios" : `Guardar ${TYPE_LABEL[type].toLowerCase()}`}
        </Button>
      </div>
    </form>
  );
}
