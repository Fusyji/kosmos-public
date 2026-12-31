import "server-only";
import { estimatedExpensesSchema } from "@/domain/estimated-expenses";
import type { FinanceClient } from "@/lib/finance-server";

export async function readEstimatedExpenses(client: FinanceClient) {
  const { data, error } = await client.from("estimated_expenses").select("id,name,kind,month,day,amount,currency,category_id");
  if (error) throw error;
  return estimatedExpensesSchema.parse((data ?? []).map((row: { category_id: string }) => ({ ...row, categoryId: row.category_id })));
}
