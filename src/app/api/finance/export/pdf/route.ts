/**
 * EXPORT E02 — Descarga PDF de los datos propios (BFF).
 *
 * Mismas garantías que el endpoint Excel (EXPORT E01):
 *  - Sesión obligatoria; identidad SOLO de la sesión (nunca user_id del cliente).
 *  - Datos mediante la RPC get_snapshot sujeta a RLS: únicamente registros propios.
 *  - Sin project_admin ni BYPASSRLS, sin archivos temporales y sin logs de datos.
 */

import { NextResponse } from "next/server";
import { PDF_MIME, buildPdfFromSheets, pdfFileName } from "@/lib/export/pdf-sections";
import { buildFinanceSheets } from "@/lib/export/finance-sheets";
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
      return repoErrorResponse({ statusCode: 502 });
    }
    const [pending, estimated] = await Promise.all([readPendingIncome(client), readEstimatedExpenses(client)]);
    const bytes = await buildPdfFromSheets(buildFinanceSheets(appData, { userId: user.id, generatedAt: new Date().toISOString() }, pending, estimated), {
      userId: user.id,
      generatedAt: new Date().toISOString(),
    });
    // Blob: cuerpo binario tipado y compatible con el runtime (sin cast de Uint8Array).
    return new NextResponse(new Blob([bytes], { type: PDF_MIME }), {
      status: 200,
      headers: {
        "Content-Type": PDF_MIME,
        "Content-Disposition": `attachment; filename="${pdfFileName()}"`,
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return repoErrorResponse(error);
  }
}
