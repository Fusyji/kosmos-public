// Carga, solo cuando la pregunta lo pide, los datos que no vienen en `AppData` (mismas fuentes que sus pantallas).
import { plannedMonth, type Planned, type PlannedTopic } from "@/domain/assistant-planned";
import { estimatedExpensesSchema, estimatedPaymentId } from "@/domain/estimated-expenses";
import { pendingDataSchema } from "@/domain/pending-income";
import type { Transaction } from "@/domain/types";
import { isDemoDeployment } from "@/lib/auth-config";
import { demoEstimatedKey, demoPendingKey, readDemoEstimated, readDemoPending } from "@/modules/pending-income/demo-storage";

async function get(path: string): Promise<unknown> {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error(path);
  return response.json();
}

export async function loadPlanned(topic: PlannedTopic, question: string, today: string, transactions: Transaction[]): Promise<Planned> {
  const demo = isDemoDeployment();
  if (topic === "pending") {
    return { pending: demo ? readDemoPending(await demoPendingKey()) : pendingDataSchema.parse(await get("/api/finance/pending-income")) };
  }
  const month = plannedMonth(question, today);
  if (!month) return {};
  const expenses = demo ? readDemoEstimated(await demoEstimatedKey()) : estimatedExpensesSchema.parse(await get("/api/finance/estimated-expenses"));
  const spent = new Set(transactions.filter((t) => t.type === "expense").map((t) => t.id));
  const paid = await Promise.all(expenses.map(async (e) => (spent.has(await estimatedPaymentId(e.id, month)) ? e.id : null)));
  return { estimated: { expenses, paidIds: paid.filter((id): id is string => !!id) } };
}
