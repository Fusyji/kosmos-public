import { NextResponse, type NextRequest } from "next/server";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Única escritura exenta, por ruta Y método: el cron se autentica con CRON_SECRET en su handler
 * (sin cookies ni Origin). No se deriva de SERVER_AUTHED_ROUTES para que una ruta futura no quede
 * exenta sin querer.
 */
const EXEMPT_WRITES = new Set(["POST /api/finance/fx/sync"]);

/**
 * Defensa CSRF: toda escritura a /api/* debe traer `Origin` idéntico (comparación exacta) al propio.
 * Origin ausente, `null` o ajeno => 403. Devuelve null si la petición puede seguir.
 */
export function originGuard(request: NextRequest): NextResponse | null {
  const { pathname, origin } = request.nextUrl;
  const method = request.method.toUpperCase();
  if (!pathname.startsWith("/api/") || SAFE_METHODS.has(method)) return null;
  if (EXEMPT_WRITES.has(`${method} ${pathname.replace(/\/+$/, "")}`)) return null;

  const sent = request.headers.get("origin");
  if (sent !== null && sent === origin) return null;
  return NextResponse.json(
    { error: "Solicitud no permitida desde este origen.", code: "origen-no-permitido" },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}
