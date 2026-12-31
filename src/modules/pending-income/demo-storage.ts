import { pendingDataSchema } from "@/domain/pending-income";
import { estimatedExpensesSchema } from "@/domain/estimated-expenses";

export async function demoScopedKey(name: string) {
  const response = await fetch("/api/auth/session");
  if (!response.ok) throw new Error("No se pudo comprobar la sesión.");
  const session = await response.json();
  const userId = typeof session.user?.id === "string" ? session.user.id.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 64) : "anon";
  return `kosmos-${name}-demo:${userId || "anon"}`;
}

export const demoPendingKey = () => demoScopedKey("pending-income");
export const demoEstimatedKey = () => demoScopedKey("estimated-expenses");

export function readDemoPending(key: string) {
  const raw = localStorage.getItem(key);
  return pendingDataSchema.parse(raw ? JSON.parse(raw) : { incomes: [], payments: [] });
}

export function readDemoEstimated(key: string) {
  const raw = localStorage.getItem(key);
  return estimatedExpensesSchema.parse(raw ? JSON.parse(raw) : []);
}
