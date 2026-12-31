import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { repoErrorResponse, requireFinanceClient } from "@/lib/finance-server";
import { transactionToWire } from "@/repositories/transport";
import { transactionSchema } from "@/validation/schemas";

function unauthorized() {
  return NextResponse.json(
    { error: "Tu sesión ha expirado o no es válida. Recarga la página para iniciar sesión.", code: "no-auth" },
    { status: 401 }
  );
}

function badRequest() {
  return NextResponse.json({ error: "Los datos no son válidos.", code: "validacion" }, { status: 400 });
}

export async function POST(request: Request) {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return unauthorized();
    const body: unknown = await request.json().catch(() => null);
    const txRaw = (body as { tx?: unknown } | null)?.tx ?? body;
    const parsed = transactionSchema.safeParse(txRaw);
    if (!parsed.success) return badRequest();
    const { data, error } = await client.rpc("save_transaction", {
      p_request_id: randomUUID(),
      p_tx: transactionToWire(parsed.data),
    });
    if (error) return repoErrorResponse(error);
    return NextResponse.json(data ?? { ok: true }, { status: 201 });
  } catch (error) {
    return repoErrorResponse(error);
  }
}
