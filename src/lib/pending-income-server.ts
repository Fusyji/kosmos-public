import "server-only";
import { pendingDataSchema } from "@/domain/pending-income";
import type { FinanceClient } from "@/lib/finance-server";

export async function readPendingIncome(client: FinanceClient) {
  const { data, error } = await client.rpc("pending_income_snapshot");
  if (error) throw error;
  return pendingDataSchema.parse(data);
}
