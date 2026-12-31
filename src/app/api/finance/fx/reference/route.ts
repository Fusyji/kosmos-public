import { NextResponse } from "next/server";
import { repoErrorResponse, requireFinanceClient } from "@/lib/finance-server";
import { normalizeRateText } from "@/lib/fx/latest";
import { buildReference } from "@/lib/fx/reference";

/**
 * MULTIMONEDA 01B — Referencia histórica USD/VES para el formulario de
 * transferencias. Solo lectura, con la SESIÓN del usuario (RLS): nunca
 * `project_admin` ni BYPASSRLS, y nunca proveedores externos desde el cliente.
 *
 * Reglas (PASO 2):
 *  - Para una operación con fecha D devuelve la tasa con `effective_date <= D`
 *    más reciente (el par es único por fecha en `fx_rates`, sin empates).
 *  - Nunca una cotización con fecha futura respecto de D y nunca inventa
 *    registros: si no hay ninguno, `status: "ausente"`.
 *  - Indica fecha, valor, fuente y método de verificación.
 *  - `stale` avisa si la referencia es de una fecha ANTERIOR a la operación.
 *  - `compatible: false` si la tasa supera los 8 decimales significativos que
 *    admite el motor de transferencias: se informa con el valor COMPLETO,
 *    sin redondearla en silencio.
 *  - `at` debe ser una fecha ISO real; se recorta como máximo a mañana (el
 *    límite de `save_transaction`). Aun con `at` forjado, la persistencia de la
 *    referencia posterior al movimiento la impide el trigger en servidor.
 */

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

function validDate(v: string): boolean {
  // Formato ISO estricto Y fecha real (2026-13-45 no es una fecha: se descarta
  // antes de tocar la base de datos).
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
}

export async function GET(request: Request) {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) return unauthorized();
    const u = new URL(request.url);
    const atParam = u.searchParams.get("at") ?? new Date().toISOString().slice(0, 10); // UTC
    if (!validDate(atParam)) return badRequest();
    // Tope superior: como mucho mañana, el propio límite de `save_transaction`
    // (movimientos hasta current_date + 1). Un `at` lejano se recorta (el orden
    // lexicográfico de las fechas ISO es el cronológico) y, aun así, el trigger
    // en servidor impide persistir una referencia posterior al movimiento.
    const maxAt = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const at = atParam > maxAt ? maxAt : atParam;
    const { data, error } = await client
      .from("fx_rates")
      .select("id,rate,effective_date,published_at,source,verification_method")
      .eq("base_currency", PAIR.base)
      .eq("quote_currency", PAIR.quote)
      .lte("effective_date", at) // nunca una cotización futura respecto de D
      .order("effective_date", { ascending: false })
      .limit(1);
    if (error) return repoErrorResponse(error);
    const r = ((data ?? []) as Record<string, unknown>[])[0];
    if (!r || typeof r.id !== "string" || typeof r.effective_date !== "string") {
      return NextResponse.json(buildReference(null, at));
    }
    const rate = normalizeRateText(r.rate);
    if (!rate) return NextResponse.json(buildReference(null, at)); // registro corrupto: no se ofrece
    return NextResponse.json(
      buildReference(
        {
          id: r.id,
          rate,
          effectiveDate: r.effective_date,
          publishedAt: typeof r.published_at === "string" ? r.published_at : null,
          source: typeof r.source === "string" ? r.source : null,
          verificationMethod: typeof r.verification_method === "string" ? r.verification_method : null,
        },
        at
      )
    );
  } catch (error) {
    return repoErrorResponse(error);
  }
}
