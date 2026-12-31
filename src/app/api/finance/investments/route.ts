import { NextResponse } from "next/server";
import { repoErrorResponse, requireFinanceClient } from "@/lib/finance-server";
import { investmentToRow } from "@/repositories/transport";
import { investmentSchema } from "@/validation/schemas";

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
    const { data, error } = await client.from("investments").select("*");
    if (error) return repoErrorResponse(error);
    return NextResponse.json(data ?? []);
  } catch (error) {
    return repoErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return unauthorized();
    const body: unknown = await request.json().catch(() => null);
    const parsed = investmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Los datos no son válidos.", code: "validacion" }, { status: 400 });
    }
    const { data, error } = await client.from("investments").insert(investmentToRow(parsed.data)).select();
    if (error) return repoErrorResponse(error);
    return NextResponse.json(data?.[0] ?? null, { status: 201 });
  } catch (error) {
    return repoErrorResponse(error);
  }
}
