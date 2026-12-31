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

const VERSION_RE = /^[0-9]{1,19}$/;

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return unauthorized();
    const { id } = await params;
    const body = (await request.json().catch(() => null)) as { tx?: unknown; expectedVersion?: unknown } | null;
    const parsed = transactionSchema.safeParse(body?.tx ?? body);
    if (!parsed.success || parsed.data.id !== id) return badRequest();
    const expectedVersion = body != null && typeof body === "object" && "expectedVersion" in body ? body.expectedVersion : undefined;
    if (expectedVersion !== undefined && (typeof expectedVersion !== "string" || !VERSION_RE.test(expectedVersion))) {
      return badRequest();
    }
    const { data, error } = await client.rpc("save_transaction", {
      p_request_id: randomUUID(),
      p_tx: transactionToWire(parsed.data),
      ...(expectedVersion !== undefined ? { p_expected_version: expectedVersion } : {}),
    });
    if (error) return repoErrorResponse(error);
    return NextResponse.json(data ?? { ok: true });
  } catch (error) {
    return repoErrorResponse(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return unauthorized();
    const { id } = await params;
    const body = (await request.json().catch(() => null)) as { expectedVersion?: unknown } | null;
    const expectedVersion = body?.expectedVersion;
    if (expectedVersion !== undefined && (typeof expectedVersion !== "string" || !VERSION_RE.test(expectedVersion))) {
      return badRequest();
    }
    const { data, error } = await client.rpc("delete_transaction", {
      p_request_id: randomUUID(),
      p_id: id,
      ...(expectedVersion !== undefined ? { p_expected_version: expectedVersion } : {}),
    });
    if (error) return repoErrorResponse(error);
    return NextResponse.json(data ?? { ok: true });
  } catch (error) {
    return repoErrorResponse(error);
  }
}
