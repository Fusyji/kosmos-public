// Entidades de dominio. Todos los importes son enteros en unidades menores
// (centavos): 1234 = 12,34. Las fechas son strings ISO "YYYY-MM-DD".

export const CURRENCIES = ["USD", "VES", "USDT", "ARS", "BTC"] as const;
export type Currency = (typeof CURRENCIES)[number];
/** Etiquetas breves; el código ISO sigue visible para evitar símbolos ambiguos. */
export const CURRENCY_LABELS: Record<Currency, string> = {
  USD: "USD",
  VES: "VES",
  USDT: "USDT",
  ARS: "ARS — Peso argentino",
  BTC: "BTC — Bitcoin",
};

export const ACCOUNT_TYPES = ["cash", "bank", "wallet", "savings"] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const TRANSACTION_TYPES = ["income", "expense", "transfer", "investment", "divestment"] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const INVESTMENT_KINDS = ["stock", "etf", "crypto", "other"] as const;
export type InvestmentKind = (typeof INVESTMENT_KINDS)[number];

export type Account = {
  id: string;
  name: string;
  type: AccountType;
  currency: Currency;
  openingBalance: number;
};

export type BalanceAdjustment = { id: string; accountId: string; date: string; amount: number; target: number };

export type Category = {
  id: string;
  name: string;
  kind: "income" | "expense";
};

export type Transaction = {
  id: string;
  type: TransactionType;
  date: string;
  /** Importe en la moneda de `accountId` (siempre > 0). */
  amount: number;
  accountId: string;
  /** Solo transferencias. */
  toAccountId?: string;
  /** Solo transferencias: importe acreditado en la moneda de `toAccountId`. */
  toAmount?: number;
  /** Solo ingresos y gastos. */
  categoryId?: string;
  /** Solo compras/aportes (`investment`) y ventas/retiros (`divestment`). */
  investmentId?: string;
  /** Cantidad de activo comprada/vendida, en unidades atómicas de 10^-8. Opcional. */
  quantity?: number;
  /** Solo `divestment`: la venta cierra toda la posición. */
  closesPosition?: boolean;
  description?: string;
  /**
   * MULTIMONEDA 01A — trazabilidad de la tasa en transferencias USD<->VES.
   * Orientación canónica: VES por 1 USD (p. ej. "876.79760000"). Se guarda
   * como texto decimal exacto (nunca float) y es OPCIONAL: las transferencias
   * antiguas y las manuales sin tasa no lo llevan.
   */
  rate?: string;
  /** Fecha valor de la tasa aplicada (AAAA-MM-DD); <= date del movimiento. */
  rateEffectiveDate?: string;
  /**
   * Procedencia de la tasa EN ESTE MOVIMIENTO: siempre "usuario" (la declara quien
   * registra la transferencia). NO es el dominio de fx_rates ("manual-operador",
   * "automatico-tercero"): una tasa de proveedor automático vive en `fx_rates`,
   * nunca aquí, y el usuario no puede declararse verificado por un tercero.
   */
  rateSource?: RateSource;
  /**
   * Verificación de la tasa (MULTIMONEDA 01B): "declarada-usuario" (tasa
   * manual, sin validación externa) o "seleccionada-fx-rates" (tasa del
   * histórico, comprobada por el SERVIDOR contra el registro `rateFxRateId`).
   */
  rateVerificationMethod?: RateVerificationMethod;
  /**
   * MULTIMONEDA 01B — ID del registro de `fx_rates` que respalda la tasa.
   * Presente SOLO con `rateVerificationMethod = "seleccionada-fx-rates"`: las
   * tasas manuales no lo llevan. El servidor lo valida contra la tabla (par,
   * tasa exacta y fecha) antes de persistirlo.
   */
  rateFxRateId?: string;
  /**
   * MULTIMONEDA 02 — comisión opcional de una transferencia, en unidades
   * menores de la MONEDA DE LA CUENTA DE ORIGEN. Se debita del origen ADEMÁS
   * del importe principal (`amount` permanece separado); el destino recibe
   * `toAmount` sin tocar. Ausente = cero = comportamiento idéntico a 01A/01B.
   * La comisión NUNCA entra en la tasa de cambio ni se contabiliza como gasto.
   */
  feeAmount?: number;
};

/** Procedencia admitida para la tasa de una transferencia (ver `RATE_SOURCES`). */
export type RateSource = (typeof RATE_SOURCES)[number];
/** Verificación admitida para la tasa de una transferencia (ver `RATE_VERIFICATION_METHODS`). */
export type RateVerificationMethod = (typeof RATE_VERIFICATION_METHODS)[number];

/** Única procedencia válida en `transactions`: la tasa la declara el propio usuario. */
export const RATE_SOURCES = ["usuario"] as const;
/**
 * Verificación válida en `transactions` (MULTIMONEDA 01B):
 * - "declarada-usuario": tasa manual, sin validación externa.
 * - "seleccionada-fx-rates": tasa elegida del histórico y comprobada por el
 *   servidor contra el registro `rateFxRateId` (exige referencia; sin ella se
 *   rechaza como procedencia falsificada).
 * Los dominios de `fx_rates` ("manual-operador", "automatico-tercero"…) siguen
 * vedados en movimientos.
 */
export const RATE_VERIFICATION_METHODS = ["declarada-usuario", "seleccionada-fx-rates"] as const;

/**
 * Valoración manual: valor ABSOLUTO de la posición en `date` (no una variación ni un aporte de capital).
 * `includedTxIds`: movimientos de la inversión que ya estaban registrados al valorar. La valoración los incluye,
 * igual que a los registrados después con fecha anterior a `date`; el resto se suma o resta al valor (ver `positionOf`).
 * Sin `includedTxIds` (datos de la fase 01.1) se asume que incluye todo lo fechado hasta `date`.
 * `netFlow` es un dato heredado de la fase 01.1: ya no se escribe ni se usa.
 */
export type Valuation = { date: string; value: number; includedTxIds?: string[]; netFlow?: number };

export type Investment = {
  id: string;
  name: string;
  kind: InvestmentKind;
  currency: Currency;
  /** Copia de la última valoración manual (fuente de verdad: `valuations`). */
  currentValue: number;
  /** Historial de valoraciones manuales (ordenado por fecha). */
  valuations: Valuation[];
};

export type Budget = {
  id: string;
  categoryId: string;
  currency: Currency;
  /** Límite mensual. */
  limit: number;
};

export type Settings = {
  mainCurrency: Currency;
  hideAmounts: boolean;
};

export type AppData = {
  accounts: Account[];
  balanceAdjustments?: BalanceAdjustment[];
  categories: Category[];
  transactions: Transaction[];
  investments: Investment[];
  budgets: Budget[];
  settings: Settings;
};

/** Importes por moneda: nunca se suman monedas distintas entre sí. */
export type MoneyMap = Partial<Record<Currency, number>>;
