import { z } from "zod";
import { MAX_MINOR } from "./money";
import { CURRENCIES } from "./types";

export const monthSchema = z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/);
export const estimatedExpenseSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(60),
  kind: z.enum(["fixed", "variable"]),
  month: monthSchema,
  day: z.number().int().min(1).max(31),
  amount: z.number().int().min(1).max(MAX_MINOR),
  currency: z.enum(CURRENCIES),
  categoryId: z.string().min(1).max(64),
});
export type EstimatedExpense = z.infer<typeof estimatedExpenseSchema>;
export const estimatedExpensesSchema = z.array(estimatedExpenseSchema);

export function appliesInMonth(expense: EstimatedExpense, month: string) {
  return expense.kind === "fixed" ? month >= expense.month : month === expense.month;
}

export function estimatedDueDate(month: string, day: number) {
  const [year, number] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return `${month}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
}

/** Un ID estable hace idempotente el pago del mismo gasto y mes en distintos dispositivos. */
export async function estimatedPaymentId(id: string, month: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`kosmos-estimated-expense:${id}:${month}`)));
  bytes[6] = (bytes[6] & 15) | 0x50;
  bytes[8] = (bytes[8] & 63) | 0x80;
  const hex = Array.from(bytes.subarray(0, 16), (value) => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
