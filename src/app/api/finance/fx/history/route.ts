import { NextResponse } from "next/server";
import { repoErrorResponse, requireFinanceClient } from "@/lib/finance-server";
import { normalizeRateText } from "@/lib/fx/latest";

function unauthorized() {
  return NextResponse.json(
    { error: "Tu sesión ha expirado o no es válida. Recarga la página para iniciar sesión.", code: "no-auth" },
    { status: 401 }
  );
}

function badRequest() {
  return NextResponse.json({ error: "Los datos no son válidos.", code: "validacion" }, { status: 400 });
}

export async function GET(request: Request) {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return unauthorized();
    const u = new URL(request.url);
    const base = u.searchParams.get("base") ?? "USD";
    const quote = u.searchParams.get("quote") ?? "VES";
    if (base !== "USD" || quote !== "VES") return badRequest();
    const limit = Math.min(Math.max(Number(u.searchParams.get("limit") ?? 30) || 30, 1), 90);
    const { data, error } = await client
      .from("fx_rates")
      .select("rate,effective_date,published_at,source,verification_method")
      .eq("base_currency", base)
      .eq("quote_currency", quote)
      .order("effective_date", { ascending: false })
      .limit(limit);
    if (error) return repoErrorResponse(error);
    const rows = ((data ?? []) as Record<string, unknown>[])
      .map((r) => {
        const rate = normalizeRateText(r.rate);
        if (!rate || typeof r.effective_date !== "string") return null;
        return {
          rate,
          effectiveDate: r.effective_date,
          publishedAt: typeof r.published_at === "string" ? r.published_at : null,
          source: typeof r.source === "string" ? r.source : "BCV",
          verificationMethod: typeof r.verification_method === "string" ? r.verification_method : "manual-operador",
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);
    return NextResponse.json({ rates: rows });
  } catch (error) {
    return repoErrorResponse(error);
  }
}
