import { z } from "zod";
import { isValidISODate } from "./dates";
import { MAX_MINOR } from "./money";
import { CURRENCIES } from "./types";

const id = z.string().uuid();
const amount = z.number().int().min(1).max(MAX_MINOR);
export const pendingIncomeSchema = z.object({ id, name: z.string().trim().min(1).max(60), currency: z.enum(CURRENCIES), amount });
export const pendingPaymentSchema = z.object({ id, pendingIncomeId: id, date: z.string().refine(isValidISODate), amount });
export const pendingDataSchema = z.object({ incomes: z.array(pendingIncomeSchema), payments: z.array(pendingPaymentSchema) });
export type PendingIncome = z.infer<typeof pendingIncomeSchema>;
export type PendingPayment = z.infer<typeof pendingPaymentSchema>;
export type PendingData = z.infer<typeof pendingDataSchema>;

export function pendingRemaining(income: PendingIncome, payments: PendingPayment[]) {
  return income.amount - payments.filter((payment) => payment.pendingIncomeId === income.id).reduce((total, payment) => total + payment.amount, 0);
}
