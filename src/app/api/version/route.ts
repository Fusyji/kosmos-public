import { CURRENT_VERSION } from "@/lib/releases";
import { connection } from "next/server";

export async function GET() {
  await connection();
  return Response.json({ version: CURRENT_VERSION }, {
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}
