import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getProviderUser } from "@/lib/auth-server";
import { securityHash } from "@/lib/security-crypto";
import { APP_SESSION_COOKIE, pinRpc, securityEnabled } from "@/lib/security-store";

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return NextResponse.json({ error: "Solicitud inválida" }, { status: 403 });
  if (!securityEnabled()) return NextResponse.json({ enabled: false });
  try {
    const user = await getProviderUser();
    const token = (await cookies()).get(APP_SESSION_COOKIE)?.value;
    if (!user || !token || !/^[a-f0-9]{64}$/.test(token)) return NextResponse.json({ error: "Sesión no válida" }, { status: 401 });
    const result = await pinRpc<{ valid: boolean; locked?: boolean; enabled?: boolean }>("activity", user.id, { token_hash: securityHash(token) });
    if (!result.valid) return NextResponse.json({ error: "Sesión no válida" }, { status: 401 });
    return NextResponse.json(result, { status: result.locked ? 423 : 200, headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ error: "Servicio no disponible" }, { status: 503 }); }
}
