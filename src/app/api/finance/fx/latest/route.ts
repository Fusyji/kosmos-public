import { NextResponse } from "next/server";
import { repoErrorResponse, requireFinanceClient } from "@/lib/finance-server";
import { todayCaracas } from "@/lib/fx/fx-dates";
import { normalizeRateText, pickFxStatus } from "@/lib/fx/latest";

type FxRow = {
  rate: unknown;
  effective_date: unknown;
  published_at: unknown;
  source: unknown;
  verification_method: unknown;
};

function unauthorized() {
  return NextResponse.json(
    { error: "Tu sesión ha expirado o no es válida. Recarga la página para iniciar sesión.", code: "no-auth" },
    { status: 401 }
  );
}

function badRequest() {
  return NextResponse.json({ error: "Los datos no son válidos.", code: "validacion" }, { status: 400 });
}

const PAIR = { base: "USD", quote: "VES" } as const;

function paramsOf(url: string) {
  const u = new URL(url);
  return {
    base: u.searchParams.get("base") ?? PAIR.base,
    quote: u.searchParams.get("quote") ?? PAIR.quote,
    at: u.searchParams.get("at") ?? todayCaracas(),
    limit: Math.min(Math.max(Number(u.searchParams.get("limit") ?? 30) || 30, 1), 90),
  };
}

function validPair(base: string, quote: string): boolean {
  return base === PAIR.base && quote === PAIR.quote;
}

function validDate(v: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(v);
}

export async function GET(request: Request) {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return unauthorized();
    const { base, quote } = paramsOf(request.url);
    if (!validPair(base, quote)) return badRequest();
    const { data, error } = await client
      .from("fx_rates")
      .select("rate,effective_date,published_at,source,verification_method")
      .eq("base_currency", base)
      .eq("quote_currency", quote)
      .order("effective_date", { ascending: false })
      .limit(400);
    if (error) return repoErrorResponse(error);
    const rows = ((data ?? []) as FxRow[])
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
    const today = todayCaracas();
    const at = paramsOf(request.url).at;
    if (!validDate(at)) return badRequest();
    return NextResponse.json(pickFxStatus(rows, at, today));
  } catch (error) {
    return repoErrorResponse(error);
  }
}
