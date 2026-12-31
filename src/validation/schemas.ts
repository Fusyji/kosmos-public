import { z } from "zod";
import { isValidISODate, todayISO } from "@/domain/dates";
import { CURRENCY_DECIMALS, MAX_MINOR, MAX_QTY, parseDecimal, parseQuantity } from "@/domain/money";
import { ACCOUNT_TYPES, CURRENCIES, INVESTMENT_KINDS, RATE_SOURCES, RATE_VERIFICATION_METHODS, TRANSACTION_TYPES } from "@/domain/types";
import { trimRateZeros } from "@/modules/fx/fx-money";

const text = (max: number) => z.string().trim().max(max, `Máximo ${max} caracteres`);
const name = z.string().trim().min(1, "Obligatorio").max(60, "Máximo 60 caracteres");
const isoDate = z.string().refine(isValidISODate, "Fecha no válida");
const minor = z.number().int().min(-MAX_MINOR).max(MAX_MINOR);
const positive = minor.positive();
const quantity = z.number().int().positive().max(MAX_QTY);
const currency = z.enum(CURRENCIES);
/**
 * Tasa manual: texto decimal, positiva, 1–8 decimales SIGNIFICATIVOS (nunca float).
 * Tolera el relleno de ceros de NUMERIC(30,12) ("876.797600000000" es el mismo
 * valor que "876.7976"): así la forma PERSISTIDA valida igual que la de entrada
 * sin admitir nunca9+ decimales reales. Solo normaliza coma→punto.
 */
const rateText = z
  .string()
  .trim()
  .superRefine((t, ctx) => {
    const canon = trimRateZeros(t.replace(",", "."));
    if (!/^\d{1,18}(\.\d{1,8})?$/.test(canon))
      ctx.addIssue({ code: "custom", message: "Tasa no válida (solo dígitos y separador decimal)" });
    else if (Number(canon) <= 0) ctx.addIssue({ code: "custom", message: "La tasa debe ser positiva" });
  })
  .transform((t) => t.replace(",", "."));
/**
 * Procedencia y verificación de la tasa EN UN MOVIMIENTO: dominios cerrados.
 * "manual-operador"/"automatico-tercero"/"automatico-verificado" son los valores
 * de `fx_rates` (01B): un usuario NO puede declararlos en una transferencia
 * ni atribuirse una verificación automática (p. ej. "bcv").
 */
const rateSource = z.enum(RATE_SOURCES, "Procedencia de la tasa no válida");
const rateVerification = z.enum(RATE_VERIFICATION_METHODS, "Método de verificación no válido");
export type RateVerificationMethod = z.infer<typeof rateVerification>;

// ---- Esquemas canónicos (forma persistida; también se usan en los repositorios) ----

export const accountSchema = z.object({
  id: z.string().min(1),
  name,
  type: z.enum(ACCOUNT_TYPES),
  currency,
  openingBalance: minor,
});
export const balanceAdjustmentSchema = z.object({
  id: z.string().min(1), accountId: z.string().min(1), date: isoDate,
  amount: z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER), target: minor,
});

export const categorySchema = z.object({ id: z.string().min(1), name, kind: z.enum(["income", "expense"]) });

export const transactionSchema = z
  .object({
    id: z.string().min(1),
    type: z.enum(TRANSACTION_TYPES),
    date: isoDate,
    amount: positive,
    accountId: z.string().min(1),
    toAccountId: z.string().min(1).optional(),
    toAmount: positive.optional(),
    categoryId: z.string().min(1).optional(),
    investmentId: z.string().min(1).optional(),
    quantity: quantity.optional(),
    closesPosition: z.boolean().optional(),
    description: text(200).optional(),
    rate: rateText.optional(),
    rateEffectiveDate: isoDate.optional(),
    rateSource: rateSource.optional(),
    rateVerificationMethod: rateVerification.optional(),
    // MULTIMONEDA 01B: referencia al registro de fx_rates (UUID); solo con
    // verificación "seleccionada-fx-rates". La autoridad (par, tasa exacta,
    // fecha) la valida PostgreSQL; esto es coherencia temprana en el cliente.
    rateFxRateId: z
      .string()
      .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "Referencia de tasa no válida")
      .optional(),
    // MULTIMONEDA 02: comisión opcional de la transferencia (unidades menores de
    // la moneda de ORIGEN; se debita además del importe principal, que nunca se
    // toca). El servidor (trigger + CHECK `transactions_fee_scope`) reafirma
    // alcance y rango; aquí es coherencia temprana en el cliente.
    feeAmount: minor.min(0).optional(),
  })
  .superRefine((t, ctx) => {
    const need = (ok: boolean, path: string, message: string) => ok || ctx.addIssue({ code: "custom", path: [path], message });
    if (t.type === "transfer") {
      need(!!t.toAccountId, "toAccountId", "Elige la cuenta de destino");
      need(t.toAccountId !== t.accountId, "toAccountId", "El origen y el destino deben ser distintos");
      need(t.toAmount !== undefined, "toAmount", "Falta el importe recibido");
    } else if (t.type === "investment" || t.type === "divestment") {
      need(!!t.investmentId, "investmentId", "Elige la inversión");
      need(t.type === "divestment" || !t.closesPosition, "closesPosition", "Solo una venta puede cerrar la posición");
    } else {
      need(t.quantity === undefined, "quantity", "La cantidad solo aplica a inversiones");
      need(!!t.categoryId, "categoryId", "Elige una categoría");
    }
    // MULTIMONEDA 01A: la tasa y sus metadatos van juntos o no van.
    const tieneTasa = t.rate !== undefined;
    const tieneMeta = t.rateEffectiveDate !== undefined || t.rateSource !== undefined || t.rateVerificationMethod !== undefined;
    need(!tieneMeta || tieneTasa, "rate", "Los metadatos de tasa requieren la tasa");
    if (tieneTasa) {
      need(!!t.rateEffectiveDate, "rateEffectiveDate", "Indica la fecha de la tasa");
      need(!!t.rateSource, "rateSource", "Indica la procedencia de la tasa");
      need(!!t.rateVerificationMethod, "rateVerificationMethod", "Indica el método de verificación");
      need(t.type === "transfer", "rate", "La tasa solo aplica a transferencias");
      need(t.rateEffectiveDate === undefined || t.rateEffectiveDate <= t.date, "rateEffectiveDate", "La fecha de la tasa no puede ser posterior a la del movimiento");
    }
    // MULTIMONEDA 01B: la referencia y su verificación van juntas, en ambas
    // direcciones (espejo de las CHECK `transactions_rate_fx_coherent`).
    const tieneRef = t.rateFxRateId !== undefined;
    const seleccionada = t.rateVerificationMethod === "seleccionada-fx-rates";
    need(!tieneRef || tieneTasa, "rate", "La referencia de tasa requiere la tasa");
    need(!tieneRef || seleccionada, "rateVerificationMethod", "La referencia de tasa exige verificación seleccionada-fx-rates");
    need(!seleccionada || tieneRef, "rateFxRateId", "Una tasa seleccionada de fx_rates exige su referencia");
    // MULTIMONEDA 02: la comisión solo aplica a transferencias (espejo de la
    // CHECK `transactions_fee_scope` y del trigger en el servidor).
    need(t.feeAmount === undefined || t.type === "transfer", "feeAmount", "La comisión solo aplica a transferencias");
  });

export const valuationSchema = z.object({ date: isoDate, value: minor.min(0), includedTxIds: z.array(z.string().min(1)).optional(), netFlow: minor.optional() });
export const investmentSchema = z.object({
  id: z.string().min(1),
  name,
  kind: z.enum(INVESTMENT_KINDS),
  currency,
  currentValue: minor.min(0),
  valuations: z.array(valuationSchema),
});

export const budgetSchema = z.object({ id: z.string().min(1), categoryId: z.string().min(1), currency, limit: positive });
export const settingsSchema = z.object({ mainCurrency: currency, hideAmounts: z.boolean() });

export const appDataSchema = z.object({
  accounts: z.array(accountSchema),
  balanceAdjustments: z.array(balanceAdjustmentSchema).default([]),
  categories: z.array(categorySchema),
  transactions: z.array(transactionSchema),
  investments: z.array(investmentSchema),
  budgets: z.array(budgetSchema),
  settings: settingsSchema,
});

// ---- Esquemas de formularios (todo texto; sin transformaciones) ----

// Prevalidación de formulario con el máximo de decimales de cualquier moneda; el constructor de cada
// formulario vuelve a interpretar el texto con los decimales EXACTOS de la moneda elegida.
const FORM_DECIMALS = Math.max(...Object.values(CURRENCY_DECIMALS));
const amountText = (v: string) => parseDecimal(v, FORM_DECIMALS, Number.MAX_SAFE_INTEGER) !== null;
const amountField = z.string().superRefine((v, ctx) => {
  if (!v.trim()) return ctx.addIssue({ code: "custom", message: "Introduce un importe" });
  const n = parseDecimal(v, FORM_DECIMALS, Number.MAX_SAFE_INTEGER);
  if (n === null) ctx.addIssue({ code: "custom", message: `Importe no válido (solo números, máx. ${FORM_DECIMALS} decimales)` });
  else if (n <= 0) ctx.addIssue({ code: "custom", message: "El importe debe ser mayor que 0" });
});
const amountOrZero = z.string().refine(amountText, "Importe no válido");
const quantityField = z.string().refine((v) => v.trim() === "" || parseQuantity(v) !== null, "Cantidad no válida (máx. 8 decimales)");

export const transactionFormSchema = z
  .object({
    type: z.enum(TRANSACTION_TYPES),
    amount: amountField,
    accountId: z.string().min(1, "Elige una cuenta"),
    toAccountId: z.string(),
    toAmount: z.string(),
    categoryId: z.string(),
    investmentId: z.string(),
    quantity: quantityField,
    closesPosition: z.boolean(),
    date: isoDate.refine((d) => d <= todayISO(), "La fecha no puede ser futura"),
    description: text(200),
    // Entrada de la tasa: 1–8 decimales significativos (texto; nunca float).
    rate: z.string().superRefine((v, ctx) => {
      const s = v.trim();
      if (!s) return;
      const canon = trimRateZeros(s.replace(",", ".")); // NUMERIC(30,12) puede traer ceros a la derecha
      if (!/^\d{1,18}(\.\d{1,8})?$/.test(canon))
        ctx.addIssue({ code: "custom", message: "Tasa no válida (solo dígitos, hasta 8 decimales)" });
      else if (Number(canon) <= 0) ctx.addIssue({ code: "custom", message: "La tasa debe ser positiva" });
    }),
    rateEffectiveDate: z.string(),
    rateSource: z.string(),
    rateVerificationMethod: z.string(),
    // MULTIMONEDA 01B: referencia del histórico aplicada con «Usar esta tasa»
    // (texto; vacío en los modos «Sin tasa» y «Tasa manual»).
    rateFxRateId: z.string(),
    // MULTIMONEDA 02: comisión opcional de la transferencia (texto; vacío o «0»
    // = sin comisión). La moneda la fija la cuenta de origen al construir.
    fee: z.string().superRefine((v, ctx) => {
      const s = v.trim();
      if (!s) return;
      if (s.startsWith("-")) return ctx.addIssue({ code: "custom", message: "La comisión no puede ser negativa" });
      if (parseDecimal(s, FORM_DECIMALS, Number.MAX_SAFE_INTEGER) === null)
        ctx.addIssue({ code: "custom", message: `Comisión no válida (solo números, máx. ${FORM_DECIMALS} decimales)` });
    }),
  })
  .superRefine((f, ctx) => {
    const need = (ok: boolean, path: string, message: string) => ok || ctx.addIssue({ code: "custom", path: [path], message });
    if (f.type === "transfer") {
      need(!!f.toAccountId, "toAccountId", "Elige la cuenta de destino");
      need(!f.toAccountId || f.toAccountId !== f.accountId, "toAccountId", "Origen y destino deben ser distintos");
    } else if (f.type === "investment" || f.type === "divestment") need(!!f.investmentId, "investmentId", "Elige la inversión");
    else need(!!f.categoryId, "categoryId", "Elige una categoría");
    // MULTIMONEDA 02: la comisión es exclusiva de transferencias.
    need(f.type === "transfer" || !f.fee.trim(), "fee", "La comisión solo aplica a transferencias");
    // MULTIMONEDA 01A: metadatos de tasa coherentes y solo en transferencias.
    const tieneTasa = f.rate.trim().length > 0;
    const tieneMeta = f.rateEffectiveDate.trim().length > 0 || f.rateSource.trim().length > 0 || f.rateVerificationMethod.trim().length > 0;
    need(!tieneMeta || tieneTasa, "rate", "Los metadatos de tasa requieren la tasa");
    if (tieneTasa) {
      need(f.type === "transfer", "rate", "La tasa solo aplica a transferencias");
      need(!!f.rateEffectiveDate.trim(), "rateEffectiveDate", "Indica la fecha de la tasa");
      need(f.rateEffectiveDate.trim() === "" || f.rateEffectiveDate.trim() <= f.date, "rateEffectiveDate", "La fecha de la tasa no puede ser posterior a la del movimiento");
      // Procedencia y verificación NO se preguntan en el formulario: las fija
      // `buildTransaction` con los valores canónicos del dominio ("usuario" /
      // "declarada-usuario", o "seleccionada-fx-rates" con referencia 01B) y el
      // esquema canónico las exige al persistir.
    }
    // MULTIMONEDA 01B: la referencia exige la tasa, y declarar «seleccionada»
    // sin referencia es procedencia falsificada (el servidor también lo rechaza).
    const tieneRef = f.rateFxRateId.trim().length > 0;
    const seleccionada = f.rateVerificationMethod.trim() === "seleccionada-fx-rates";
    need(!tieneRef || tieneTasa, "rate", "La referencia de tasa exige la tasa");
    need(!seleccionada || tieneRef, "rateFxRateId", "Una tasa seleccionada de fx_rates exige su referencia");
    if (tieneRef)
      need(
        f.rateVerificationMethod.trim() === "" || seleccionada,
        "rateVerificationMethod",
        "La referencia de tasa exige verificación seleccionada-fx-rates",
      );
  });
export type TransactionFormValues = z.infer<typeof transactionFormSchema>;

export const accountFormSchema = z.object({
  name,
  type: z.enum(ACCOUNT_TYPES),
  currency,
  openingBalance: amountOrZero,
});
export type AccountFormValues = z.infer<typeof accountFormSchema>;

export const investmentFormSchema = z.object({
  name,
  kind: z.enum(INVESTMENT_KINDS),
  currency,
});
export type InvestmentFormValues = z.infer<typeof investmentFormSchema>;

export const budgetFormSchema = z.object({ categoryId: z.string().min(1, "Elige una categoría"), currency, limit: amountField });
export type BudgetFormValues = z.infer<typeof budgetFormSchema>;

export const categoryFormSchema = z.object({ name, kind: z.enum(["income", "expense"]) });
export type CategoryFormValues = z.infer<typeof categoryFormSchema>;

// ---- Esquemas de autenticación ----

export const loginSchema = z.object({
  email: z.string().trim().email("Introduce un correo electrónico válido"),
  password: z.string().min(1, "La contraseña es requerida"),
  redirectTo: z.string().optional(),
});
export type LoginFormValues = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email("Introduce un correo electrónico válido"),
});
export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordSchema>;

export const verifyOtpSchema = z.object({
  code: z
    .string()
    .trim()
    .length(6, "El código debe tener exactamente 6 dígitos")
    .regex(/^[0-9]{6}$/, "El código solo debe contener dígitos numéricos"),
});
export type VerifyOtpFormValues = z.infer<typeof verifyOtpSchema>;

export const newPasswordSchema = z
  .object({
    newPassword: z
      .string()
      .min(12, "La contraseña debe tener al menos 12 caracteres"),
    confirmPassword: z.string().min(1, "Confirma la contraseña"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Las contraseñas no coinciden",
    path: ["confirmPassword"],
  });
export type NewPasswordFormValues = z.infer<typeof newPasswordSchema>;

export const registerSchema = z
  .object({
    email: z.string().trim().email("Introduce un correo electrónico válido"),
    password: z
      .string()
      .min(12, "La contraseña debe tener al menos 12 caracteres"),
    confirmPassword: z.string().min(1, "Confirma la contraseña"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Las contraseñas no coinciden",
    path: ["confirmPassword"],
  });
export type RegisterFormValues = z.infer<typeof registerSchema>;

