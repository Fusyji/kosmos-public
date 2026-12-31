import { NextResponse } from "next/server";
import { z } from "zod";
import { estimatedExpenseSchema } from "@/domain/estimated-expenses";
import { readEstimatedExpenses } from "@/lib/estimated-expenses-server";
import { repoErrorResponse, requireFinanceClient } from "@/lib/finance-server";

const unauthorized = () => NextResponse.json({ error: "Tu sesión ha expirado." }, { status: 401 });
const invalid = () => NextResponse.json({ error: "Los datos no son válidos." }, { status: 400 });
const serverSchema = estimatedExpenseSchema.extend({ categoryId: z.string().uuid() });

export async function GET() {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return unauthorized();
    return NextResponse.json(await readEstimatedExpenses(client), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return repoErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return unauthorized();
    const parsed = serverSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return invalid();
    const { categoryId, ...value } = parsed.data;
    const { error } = await client.from("estimated_expenses").insert([{ ...value, category_id: categoryId }]);
    if (error) return repoErrorResponse(error);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) { return repoErrorResponse(error); }
}

export async function PATCH(request: Request) {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return unauthorized();
    const parsed = serverSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return invalid();
    const { id, categoryId, ...value } = parsed.data;
    const { data, error } = await client.from("estimated_expenses").update({ ...value, category_id: categoryId }).eq("id", id).select("id");
    if (error) return repoErrorResponse(error);
    if (!data?.length) return NextResponse.json({ error: "El registro no existe o no te pertenece." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) { return repoErrorResponse(error); }
}

export async function DELETE(request: Request) {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return unauthorized();
    const parsed = z.object({ id: z.string().uuid() }).safeParse(await request.json().catch(() => null));
    if (!parsed.success) return invalid();
    const { data, error } = await client.from("estimated_expenses").delete().eq("id", parsed.data.id).select("id");
    if (error) return repoErrorResponse(error);
    if (!data?.length) return NextResponse.json({ error: "El registro no existe o no te pertenece." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) { return repoErrorResponse(error); }
}
