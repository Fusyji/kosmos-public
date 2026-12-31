import { Suspense } from "react";
import { VerifyEmailView } from "@/modules/auth/verify-email-view";

export default function VerificarCorreoPage() {
  return (
    <Suspense fallback={<div className="flex min-h-dvh items-center justify-center">Cargando...</div>}>
      <VerifyEmailView />
    </Suspense>
  );
}
