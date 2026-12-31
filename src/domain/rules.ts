import { positionOf, txsByInvestment } from "./investments";
import type { AppData, Transaction } from "./types";
import { convertUsdMinorToVesMinor, convertVesMinorToUsdMinor } from "@/modules/fx/fx-money";

/**
 * Reglas entre entidades que el esquema por sí solo no puede comprobar. Devuelve un mensaje o null.
 * `today` (ISO): si se indica, rechaza fechas futuras (solo al GUARDAR; los datos ya guardados no se juzgan por ello).
 */
export function checkTransaction(t: Transaction, data: AppData, today?: string): string | null {
  if (today && t.date > today) return "La fecha no puede ser futura";
  const from = data.accounts.find((a) => a.id === t.accountId);
  if (!from) return "La cuenta no existe";
  if (t.type === "transfer") {
    const to = data.accounts.find((a) => a.id === t.toAccountId);
    if (!to) return "La cuenta de destino no existe";
    if (to.currency === from.currency && t.toAmount !== t.amount)
      return "En la misma moneda el importe enviado y el recibido deben coincidir";
    if (to.currency === from.currency && t.rate !== undefined)
      return "La tasa solo aplica a transferencias entre USD y VES";
    if (to.currency !== from.currency && t.rate !== undefined) {
      // MULTIMONEDA 01A: la tasa declarada debe servir para las dos monedas KOSMOS.
      if (!((from.currency === "USD" && to.currency === "VES") || (from.currency === "VES" && to.currency === "USD")))
        return "La tasa solo aplica a transferencias entre USD y VES";
      // …y el importe recibido debe derivarse EXACTAMENTE de esa tasa (mismo
      // redondeo que al construirlo: BigInt, mitad hacia fuera de cero).
      const esperado = from.currency === "USD"
        ? convertUsdMinorToVesMinor(BigInt(t.amount), t.rate)
        : convertVesMinorToUsdMinor(BigInt(t.amount), t.rate);
      if (esperado === null) return "La tasa declarada no es válida";
      if (t.toAmount === undefined || t.toAmount !== Number(esperado))
        return "El importe recibido no corresponde a la tasa declarada";
    }
  }
  if (t.type === "investment" || t.type === "divestment") {
    const inv = data.investments.find((i) => i.id === t.investmentId);
    if (!inv) return "La inversión no existe";
    if (inv.currency !== from.currency) return "La cuenta y la inversión deben estar en la misma moneda";
  }
  if (t.type === "income" || t.type === "expense") {
    const cat = data.categories.find((c) => c.id === t.categoryId);
    if (!cat) return "La categoría no existe";
    if (cat.kind !== t.type) return "La categoría no corresponde al tipo de movimiento";
  }
  return null;
}

const dup = (ids: string[]) => new Set(ids).size !== ids.length;

/**
 * Invariantes de TODO el conjunto de datos. Se comprueba al cargar y ANTES de guardar cualquier
 * cambio (sobre el estado resultante), de modo que una operación inválida no se aplique ni parcialmente.
 */
export function checkIntegrity(data: AppData): string | null {
  const collections = { cuentas: data.accounts, ajustes: data.balanceAdjustments ?? [], categorías: data.categories, movimientos: data.transactions, inversiones: data.investments, presupuestos: data.budgets };
  for (const [name, list] of Object.entries(collections)) if (dup(list.map((x) => x.id))) return `Hay ${name} con identificador duplicado`;
  if ((data.balanceAdjustments ?? []).some((adjustment) => !data.accounts.some((account) => account.id === adjustment.accountId))) return "Un ajuste corresponde a una cuenta inexistente";
  for (const t of data.transactions) {
    const bad = checkTransaction(t, data);
    if (bad) return `Movimiento ${t.date}: ${bad}`;
  }
  for (const b of data.budgets) if (!data.categories.some((c) => c.id === b.categoryId)) return "Un presupuesto apunta a una categoría inexistente";
  const by = txsByInvestment(data.transactions);
  for (const inv of data.investments) {
    const [problem] = positionOf(inv, by.get(inv.id) ?? []).problems;
    if (problem) return `${inv.name}: ${problem}`;
  }
  return null;
}

export const accountHasMovements = (data: AppData, id: string) =>
  data.transactions.some((t) => t.accountId === id || t.toAccountId === id) || (data.balanceAdjustments ?? []).some((adjustment) => adjustment.accountId === id);

export const categoryInUse = (data: AppData, id: string) =>
  data.transactions.some((t) => t.categoryId === id) || data.budgets.some((b) => b.categoryId === id);

export const investmentHasContributions = (data: AppData, id: string) =>
  data.transactions.some((t) => t.investmentId === id);
