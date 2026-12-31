import { NextResponse } from "next/server";
import { getProviderUser } from "@/lib/auth-server";
import { cookies } from "next/headers";
import { APP_SESSION_COOKIE, appSessionStatus, securityEnabled } from "@/lib/security-store";

// Un fallo temporal no es un cierre de sesión: el cliente ignora la respuesta y vuelve a preguntar.
const unavailable = () => NextResponse.json({ error: "No se pudo comprobar tu sesión.", code: "no-disponible" }, { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } });

export async function GET() {
  let pinEnabled = false;
  let pinRemainingMs: number | null = null;
  let user: Awaited<ReturnType<typeof getProviderUser>>;
  if (securityEnabled()) {
    try {
      // Usuario del proveedor y estado de la sesión de app en paralelo (una sola ida y vuelta).
      const token = (await cookies()).get(APP_SESSION_COOKIE)?.value;
      const [provider, status] = await Promise.all([getProviderUser(true), appSessionStatus(token)]);
      user = provider;
      if (!user || !status.valid || status.user_id !== user.id) user = null;
      if (user && status.locked) return NextResponse.json({ user: null, locked: true }, { headers: { "Cache-Control": "no-store, max-age=0" } });
      pinEnabled = !!status.enabled;
      pinRemainingMs = status.remaining_ms ?? null;
    } catch { return unavailable(); }
  } else {
    try { user = await getProviderUser(true); } catch { return unavailable(); }
  }
  return NextResponse.json({
    user: user
      ? {
          id: user.id,
          email: user.email,
        }
      : null,
    pinEnabled,
    pinRemainingMs,
  }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}
