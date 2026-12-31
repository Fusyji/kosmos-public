import { redirect } from "next/navigation";
import { readPendingMfa } from "@/lib/security-server";
import { MfaView } from "@/modules/auth/mfa-view";
import { Suspense } from "react";

async function PendingMfa() {
  if (!await readPendingMfa()) redirect("/login");
  return <MfaView />;
}

export default function MfaPage() {
  return <Suspense fallback={<p className="p-8" role="status">Comprobando acceso…</p>}><PendingMfa /></Suspense>;
}
