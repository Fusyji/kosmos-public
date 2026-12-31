import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { repoErrorResponse, requireFinanceClient } from "@/lib/finance-server";
import { investmentToRow, withoutId } from "@/repositories/transport";
import { investmentSchema } from "@/validation/schemas";

function unauthorized() {
  return NextResponse.json(
    { error: "Tu sesión ha expirado o no es válida. Recarga la página para iniciar sesión.", code: "no-auth" },
    { status: 401 }
  );
}

function badRequest() {
  return NextResponse.json({ error: "Los datos no son válidos.", code: "validacion" }, { status: 400 });
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return unauthorized();
    const { id } = await params;
    const body: unknown = await request.json().catch(() => null);
    const parsed = investmentSchema.safeParse(body);
    if (!parsed.success || parsed.data.id !== id) return badRequest();

    // 1. Metadata (las valoraciones viven en su propia tabla).
    const { data, error } = await client.from("investments").update(withoutId(investmentToRow(parsed.data))).eq("id", id).select();
    if (error) return repoErrorResponse(error);
    if (!data || data.length === 0) {
      return NextResponse.json({ error: "El registro no existe o no te pertenece.", code: "no-encontrado" }, { status: 404 });
    }

    // 2. Sincronizar la valoracion de hoy si el cliente trae una distinta.
    // DataProvider solo crea valoraciones con fecha de hoy; add_valuation
    // sustituye la del mismo dia con el mismo resultado (idempotente) y el
    // servidor calcula includedTxIds. Otras fechas se ignoran: ya estan servidas.
    const today = todayISO();
    const todayVal = parsed.data.valuations.find((v) => v.date === today);
    if (todayVal) {
      const { data: current, error: readError } = await client
        .from("valuations")
        .select("date,value")
        .eq("investment_id", id);
      if (readError) return repoErrorResponse(readError);
      const same = (current ?? []).some(
        (v: { date: string; value: number }) => v.date === today && v.value === todayVal.value
      );
      if (!same) {
        const { error: valError } = await client.rpc("add_valuation", {
          p_request_id: randomUUID(),
          p_investment_id: id,
          p_date: today,
          p_value: String(todayVal.value),
        });
        if (valError) return repoErrorResponse(valError);
      }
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
    const { data, error } = await client.from("investments").delete().eq("id", id).select();
    if (error) return repoErrorResponse(error);
    if (!data || data.length === 0) {
      return NextResponse.json({ error: "El registro no existe o no te pertenece.", code: "no-encontrado" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return repoErrorResponse(error);
  }
}
