import { NextResponse } from "next/server";
import { repoErrorResponse, requireFinanceClient } from "@/lib/finance-server";
import { RepoError, diagnoseSnapshot, sanitizeSnapshot, snapshotToAppData } from "@/repositories/transport";

export async function GET() {
  try {
    const { user, client } = await requireFinanceClient();
    if (!user || !client) {
      return NextResponse.json(
        { error: "Tu sesión ha expirado o no es válida. Recarga la página para iniciar sesión.", code: "no-auth" },
        { status: 401 }
      );
    }
    const { data, error } = await client.rpc("get_snapshot");
    if (error || !data) return repoErrorResponse(error);
    try {
      // Tripwire: valida el contrato crudo y registra el primer campo anomalo.
      // Se devuelve el payload CRUDO: la conversion a AppData ocurre una sola
      // vez, en el cliente (doble conversion rompería los numericos ya
      // convertidos). El cliente conserva el mensaje generico.
      snapshotToAppData(data);
    } catch (err) {
      // Diagnostico solo en logs del servidor (ruta + tipos, sin valores).
      if (err instanceof RepoError) {
        console.error("[snapshot-contrato]", JSON.stringify(diagnoseSnapshot(data)));
      }
      return repoErrorResponse({ statusCode: 502 });
    }
    return NextResponse.json(sanitizeSnapshot(data));
  } catch (error) {
    return repoErrorResponse(error);
  }
}
