import { NextResponse } from "next/server";
import { z } from "zod";
import { pendingIncomeSchema, pendingPaymentSchema } from "@/domain/pending-income";
import { repoErrorResponse, requireFinanceClient } from "@/lib/finance-server";
import { readPendingIncome } from "@/lib/pending-income-server";

const input = z.discriminatedUnion("type", [
  z.object({ type: z.literal("income"), value: pendingIncomeSchema }),
  z.object({ type: z.literal("payment"), value: pendingPaymentSchema }),
]);
const removal = z.object({ type: z.enum(["income", "payment"]), id: z.string().uuid() });
const unauthorized = () => NextResponse.json({ error: "Tu sesión ha expirado." }, { status: 401 });
const invalid = () => NextResponse.json({ error: "Los datos no son válidos." }, { status: 400 });

export async function GET() {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return unauthorized();
    return NextResponse.json(await readPendingIncome(client), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return repoErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return unauthorized();
    const parsed = input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return invalid();
    const entry = parsed.data;
    const row = entry.type === "income" ? entry.value : {
      id: entry.value.id, pending_income_id: entry.value.pendingIncomeId, date: entry.value.date, amount: entry.value.amount,
    };
    const { error } = await client.from(entry.type === "income" ? "pending_income" : "pending_income_payments").insert([row]);
    if (error) {
      if (error.message === "payment_exceeds_remaining") return NextResponse.json({ error: "El abono supera el importe pendiente." }, { status: 409 });
      return repoErrorResponse(error);
    }
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) { return repoErrorResponse(error); }
}

export async function DELETE(request: Request) {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return unauthorized();
    const parsed = removal.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return invalid();
    const { data, error } = await client.from(parsed.data.type === "income" ? "pending_income" : "pending_income_payments")
      .delete().eq("id", parsed.data.id).select("id");
    if (error) return repoErrorResponse(error);
    if (!data?.length) return NextResponse.json({ error: "El registro no existe o no te pertenece." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) { return repoErrorResponse(error); }
}
