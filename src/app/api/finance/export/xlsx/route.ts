/**
 * EXPORT E01 — Descarga Excel de los datos propios (BFF).
 *
 * Seguridad:
 *  - Sesión obligatoria; la identidad sale SOLO de la sesión (nunca de un
 *    parámetro, cabecera o cuerpo). No se acepta user_id del cliente.
 *  - Los datos provienen de la RPC get_snapshot, sujeta a RLS: cada usuario
 *    recibe exclusivamente sus propios registros. NO se usa project_admin ni
 *    BYPASSRLS en ninguna ruta de exportación personal.
 *  - Sin archivos temporales en disco y sin registro de datos financieros.
 */

import { NextResponse } from "next/server";
import { buildXlsx, XLSX_MIME } from "@/lib/export/xlsx";
import { buildFinanceSheets, exportFileName } from "@/lib/export/finance-sheets";
import { repoErrorResponse, requireFinanceClient } from "@/lib/finance-server";
import { snapshotToAppData } from "@/repositories/transport";
import { readPendingIncome } from "@/lib/pending-income-server";
import { readEstimatedExpenses } from "@/lib/estimated-expenses-server";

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
    let appData;
    try {
      appData = snapshotToAppData(data);
    } catch {
      // Diagnóstico solo en logs del servidor (tipos/campos, sin valores).
      return repoErrorResponse({ statusCode: 502 });
    }
    const [pending, estimated] = await Promise.all([readPendingIncome(client), readEstimatedExpenses(client)]);
    const bytes = buildXlsx(buildFinanceSheets(appData, { userId: user.id, generatedAt: new Date().toISOString() }, pending, estimated));
    // Blob: cuerpo binario tipado y compatible con el runtime (sin cast de Uint8Array).
    return new NextResponse(new Blob([bytes], { type: XLSX_MIME }), {
      status: 200,
      headers: {
        "Content-Type": XLSX_MIME,
        "Content-Disposition": `attachment; filename="${exportFileName()}"`,
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return repoErrorResponse(error);
  }
}
