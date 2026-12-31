import { NextResponse } from "next/server";
import { repoErrorResponse, requireFinanceClient } from "@/lib/finance-server";
import { budgetSchema } from "@/validation/schemas";

function unauthorized() {
  return NextResponse.json(
    { error: "Tu sesión ha expirado o no es válida. Recarga la página para iniciar sesión.", code: "no-auth" },
    { status: 401 }
  );
}

function badRequest() {
  return NextResponse.json({ error: "Los datos no son válidos.", code: "validacion" }, { status: 400 });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return unauthorized();
    const { id } = await params;
    const body: unknown = await request.json().catch(() => null);
    const parsed = budgetSchema.safeParse(body);
    if (!parsed.success || parsed.data.id !== id) return badRequest();
    const { data, error } = await client.from("budgets").update({ limit: parsed.data.limit }).eq("id", id).select();
    if (error) return repoErrorResponse(error);
    if (!data || data.length === 0) {
      return NextResponse.json({ error: "El registro no existe o no te pertenece.", code: "no-encontrado" }, { status: 404 });
    }
    return NextResponse.json(data[0]);
  } catch (error) {
    return repoErrorResponse(error);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return unauthorized();
    const { id } = await params;
    const { data, error } = await client.from("budgets").delete().eq("id", id).select();
    if (error) return repoErrorResponse(error);
    if (!data || data.length === 0) {
      return NextResponse.json({ error: "El registro no existe o no te pertenece.", code: "no-encontrado" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return repoErrorResponse(error);
  }
}
