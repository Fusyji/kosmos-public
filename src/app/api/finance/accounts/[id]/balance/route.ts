import { NextResponse } from "next/server";
import { z } from "zod";
import { MAX_MINOR } from "@/domain/money";
import { repoErrorResponse, requireFinanceClient } from "@/lib/finance-server";

const schema = z.object({ target: z.number().int().min(-MAX_MINOR).max(MAX_MINOR), requestId: z.string().uuid() });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return NextResponse.json({ error: "Tu sesión ha expirado." }, { status: 401 });
    const { id } = await params;
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!z.string().uuid().safeParse(id).success || !parsed.success) return NextResponse.json({ error: "Los datos no son válidos." }, { status: 400 });
    const { data, error } = await client.rpc("set_account_balance", {
      p_account_id: id, p_target: String(parsed.data.target), p_request_id: parsed.data.requestId,
    });
    if (error) return repoErrorResponse(error);
    return NextResponse.json(data ?? { ok: true });
  } catch (error) { return repoErrorResponse(error); }
}
