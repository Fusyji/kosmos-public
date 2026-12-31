import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isValidISODate } from "@/domain/dates";
import { monthSchema } from "@/domain/estimated-expenses";
import { MAX_MINOR } from "@/domain/money";
import { repoErrorResponse, requireFinanceClient } from "@/lib/finance-server";

const schema = z.object({
  id: z.string().uuid(), month: monthSchema, accountId: z.string().uuid(),
  date: z.string().refine(isValidISODate), amount: z.number().int().min(1).max(MAX_MINOR),
});

export async function POST(request: Request) {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return NextResponse.json({ error: "Tu sesión ha expirado." }, { status: 401 });
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Los datos no son válidos." }, { status: 400 });
    const value = parsed.data;
    const { data, error } = await client.rpc("pay_estimated_expense", {
      p_id: value.id, p_month: value.month, p_account_id: value.accountId, p_date: value.date,
      p_amount: String(value.amount), p_request_id: randomUUID(),
    });
    if (error) return repoErrorResponse(error);
    return NextResponse.json(data ?? { ok: true });
  } catch (error) { return repoErrorResponse(error); }
}
