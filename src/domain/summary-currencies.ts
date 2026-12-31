import { CURRENCIES, type Currency } from "./types";

/** Monedas que el resumen muestra siempre. El resto es opcional (Configuración). */
export const BASE_SUMMARY_CURRENCIES: readonly Currency[] = ["VES", "USDT", "BTC"];
export const OPTIONAL_SUMMARY_CURRENCIES: readonly Currency[] = CURRENCIES.filter((c) => !BASE_SUMMARY_CURRENCIES.includes(c));

/** Monedas visibles en el resumen: las base, las activadas y la principal (para no dejar el saldo grande sin su moneda). */
export function summaryCurrencies(main: Currency, extras: readonly Currency[]): Currency[] {
  return CURRENCIES.filter((c) => c === main || BASE_SUMMARY_CURRENCIES.includes(c) || extras.includes(c));
}

/** Lee la lista guardada; ignora lo que no sea una moneda opcional válida. */
export function parseExtras(raw: string): Currency[] {
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? OPTIONAL_SUMMARY_CURRENCIES.filter((c) => list.includes(c)) : [];
  } catch {
    return [];
  }
}
