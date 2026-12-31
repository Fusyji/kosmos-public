import { MAX_MINOR, minorToInput, parseMoney, parseQuantity, quantityToInput } from "@/domain/money";
import type { Account, Transaction } from "@/domain/types";
import { RATE_SOURCES, RATE_VERIFICATION_METHODS } from "@/domain/types";
import type { TransactionFormValues } from "@/validation/schemas";
import { convertUsdMinorToVesMinor, convertVesMinorToUsdMinor, trimRateZeros } from "@/modules/fx/fx-money";

type Built = { tx: Transaction } | { error: { field: keyof TransactionFormValues; message: string } };

/** Convierte valores del formulario (texto) en un Transaction canónico, solo con los campos de su tipo. */
export function buildTransaction(v: TransactionFormValues, accounts: Account[], id: string): Built {
  const from = accounts.find((a) => a.id === v.accountId);
  if (!from) return { error: { field: "accountId", message: "Cuenta no válida" } };
  const amount = parseMoney(v.amount, from.currency);
  if (!amount) return { error: { field: "amount", message: `Importe no válido para ${from.currency}` } };
  const base = { id, type: v.type, date: v.date, amount, accountId: v.accountId, description: v.description.trim() || undefined };

  if (v.type === "transfer") {
    const to = accounts.find((a) => a.id === v.toAccountId);
    if (!to) return { error: { field: "toAccountId", message: "Cuenta no válida" } };
    // MULTIMONEDA 02: comisión opcional en la moneda de la cuenta de ORIGEN. Se
    // debita además del importe principal (que aquí no se toca nunca y que es
    // el único que alimenta la tasa). Vacío o «0» = sin comisión: se omite del
    // objeto canónico (ausente = cero, igual que en 01A/01B).
    const feeText = v.fee.trim();
    if (feeText.startsWith("-")) return { error: { field: "fee", message: "La comisión no puede ser negativa" } };
    const fee = feeText ? parseMoney(feeText, from.currency) : 0;
    if (fee === null) return { error: { field: "fee", message: `Comisión no válida para ${from.currency}` } };
    const conComision = fee ? { feeAmount: fee } : {};
    if (from.currency === to.currency) return { tx: { ...base, toAccountId: to.id, toAmount: amount, ...conComision } };
    // MULTIMONEDA 01A: la tasa declarada es opcional; sin ella manda lo recibido
    // (y se exige, como siempre). Texto canónico al guardar: separador decimal y
    // sin los ceros a la derecha que añade NUMERIC(30,12) (ver `trimRateZeros`).
    const rate = trimRateZeros(v.rate.trim().replace(",", "."));
    // MULTIMONEDA 01B: referencia del histórico (solo con tasa; el esquema ya lo
    // exige, aquí se defiende también quien llame sin validar).
    const refId = v.rateFxRateId.trim();
    if (!rate) {
      if (refId) return { error: { field: "rate", message: "La referencia de tasa exige la tasa" } };
      const toAmount = parseMoney(v.toAmount, to.currency);
      if (!toAmount) return { error: { field: "toAmount", message: `Indica cuánto recibe la cuenta en ${to.currency}` } };
      return { tx: { ...base, toAccountId: to.id, toAmount, ...conComision } };
    }

    // Con tasa explícita el importe recibido se DERIVA de ella (BigInt, redondeo
    // existente, orientación VES por 1 USD en ambos sentidos). Solo el par
    // canónico USD↔VES es tasable: en cualquier otro par (p. ej. USDT) la tasa
    // no significa «VES por 1 USD», así que se rechaza aquí mismo.
    const esParTasable =
      (from.currency === "USD" && to.currency === "VES") || (from.currency === "VES" && to.currency === "USD");
    if (!esParTasable)
      return { error: { field: "rate", message: "La tasa solo aplica a transferencias entre USD y VES" } };
    const esperado = from.currency === "USD"
      ? convertUsdMinorToVesMinor(BigInt(amount), rate)
      : convertVesMinorToUsdMinor(BigInt(amount), rate);
    if (esperado === null) return { error: { field: "rate", message: "Tasa no válida" } };
    if (esperado <= 0n)
      return { error: { field: "rate", message: "Con esa tasa, el importe recibido sería cero" } };
    if (esperado > BigInt(MAX_MINOR))
      return { error: { field: "rate", message: "Con esa tasa, el importe recibido supera el máximo admitido" } };
    const esperadoMinor = Number(esperado);
    const conTasa = {
      ...base,
      toAccountId: to.id,
      rate,
      rateEffectiveDate: v.rateEffectiveDate.trim(),
      // Procedencia inequívoca: la tasa la declara quien hace la transferencia
      // y NO está verificada por ningún tercero (los dominios automáticos de
      // fx_rates no aplican a movimientos).
      rateSource: RATE_SOURCES[0],
      // MULTIMONEDA 01B: con referencia a fx_rates la verificación es
      // «seleccionada-fx-rates» (el SERVIDOR la fija y la comprueba contra la
      // tabla con el id); sin referencia, «declarada-usuario».
      rateVerificationMethod: refId ? RATE_VERIFICATION_METHODS[1] : RATE_VERIFICATION_METHODS[0],
      ...(refId ? { rateFxRateId: refId } : {}),
      // MULTIMONEDA 02: la comisión viaja separada; `toAmount` se sigue
      // derivando SOLO de `amount` × tasa (la comisión jamás entra en la tasa).
      ...conComision,
    };
    // Sin recibido escrito: se deriva de la tasa. Escrito: nunca se guarda una
    // discrepancia en silencio (al editar a mano el recibido el formulario ya
    // pasa a modo «Sin tasa» y limpia la tasa).
    if (!v.toAmount.trim()) return { tx: { ...conTasa, toAmount: esperadoMinor } };
    const toAmount = parseMoney(v.toAmount, to.currency);
    if (!toAmount) return { error: { field: "toAmount", message: `Importe recibido no válido para ${to.currency}` } };
    if (toAmount !== esperadoMinor) {
      return {
        error: {
          field: "toAmount",
          message: `Con la tasa declarada, la cuenta destino debe recibir ${minorToInput(esperadoMinor, to.currency)} ${to.currency}`,
        },
      };
    }
    return { tx: { ...conTasa, toAmount } };
  }
  if (v.type === "investment" || v.type === "divestment") {
    const quantity = v.quantity.trim() ? parseQuantity(v.quantity) : undefined;
    if (quantity === null || quantity === 0) return { error: { field: "quantity", message: "Cantidad no válida" } };
    return {
      tx: {
        ...base,
        investmentId: v.investmentId,
        ...(quantity ? { quantity } : {}),
        ...(v.type === "divestment" && v.closesPosition ? { closesPosition: true } : {}),
      },
    };
  }
  return { tx: { ...base, categoryId: v.categoryId } };
}

export function toFormValues(t: Transaction, currency: Parameters<typeof minorToInput>[1] = "USD", toCurrency = currency): TransactionFormValues {
  return {
    type: t.type,
    amount: minorToInput(t.amount, currency),
    date: t.date,
    accountId: t.accountId,
    toAccountId: t.toAccountId ?? "",
    toAmount: t.toAmount !== undefined && t.toAmount !== t.amount ? minorToInput(t.toAmount, toCurrency) : "",
    categoryId: t.categoryId ?? "",
    investmentId: t.investmentId ?? "",
    quantity: t.quantity ? quantityToInput(t.quantity) : "",
    closesPosition: !!t.closesPosition,
    description: t.description ?? "",
    // La tasa del servidor llega como NUMERIC(30,12) ("876.797600000000"):
    // se recortan los ceros para que el campo de edición acepte 1–8 decimales.
    rate: t.rate ? trimRateZeros(t.rate) : "",
    rateEffectiveDate: t.rateEffectiveDate ?? "",
    rateSource: t.rateSource ?? "",
    rateVerificationMethod: t.rateVerificationMethod ?? "",
    rateFxRateId: t.rateFxRateId ?? "",
    // MULTIMONEDA 02: sin comisión (ausente o 0) el campo queda vacío: la
    // presentación de una transferencia histórica no cambia.
    fee: t.feeAmount ? minorToInput(t.feeAmount, currency) : "",
  };
}
