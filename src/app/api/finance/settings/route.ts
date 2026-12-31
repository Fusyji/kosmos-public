import { NextResponse } from "next/server";
import { repoErrorResponse, requireFinanceClient } from "@/lib/finance-server";
import { settingsToRow } from "@/repositories/transport";
import { settingsSchema } from "@/validation/schemas";

function unauthorized() {
  return NextResponse.json(
    { error: "Tu sesión ha expirado o no es válida. Recarga la página para iniciar sesión.", code: "no-auth" },
    { status: 401 }
  );
}

export async function GET() {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return unauthorized();
    // app_bootstrap es idempotente: garantiza la fila sin duplicarla.
    const { data, error } = await client.rpc("app_bootstrap");
    if (error || !data) return repoErrorResponse(error);
    return NextResponse.json(data);
  } catch (error) {
    return repoErrorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return unauthorized();
    const body: unknown = await request.json().catch(() => null);
    const parsed = settingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Los datos no son válidos.", code: "validacion" }, { status: 400 });
    }
    await client.rpc("app_bootstrap");
    const { data, error } = await client.from("user_settings").update(settingsToRow(parsed.data)).select();
    if (error) return repoErrorResponse(error);
    if (!data || data.length === 0) {
      return NextResponse.json({ error: "El registro no existe o no te pertenece.", code: "no-encontrado" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return repoErrorResponse(error);
  }
}
