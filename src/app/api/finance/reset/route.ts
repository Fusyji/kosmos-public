import { NextResponse } from "next/server";
import { z } from "zod";
import { repoErrorResponse, requireFinanceClient } from "@/lib/finance-server";

const schema = z.object({ confirm: z.literal("BORRAR") });

/** Borra los datos financieros del usuario de la sesión. La cuenta y su seguridad no se tocan. */
export async function POST(request: Request) {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return NextResponse.json({ error: "Tu sesión ha expirado.", code: "no-auth" }, { status: 401 });
    if (!schema.safeParse(await request.json().catch(() => null)).success) {
      return NextResponse.json({ error: "Falta la confirmación.", code: "validacion" }, { status: 400 });
    }
    const { error } = await client.rpc("reset_my_data");
    if (error) return repoErrorResponse(error);
    return NextResponse.json({ ok: true });
  } catch (error) { return repoErrorResponse(error); }
}
