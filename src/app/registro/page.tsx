import { Suspense } from "react";
import { RegisterView } from "@/modules/auth/register-view";

export default function RegistroPage() {
  return (
    <Suspense fallback={<div className="flex min-h-dvh items-center justify-center">Cargando...</div>}>
      <RegisterView />
    </Suspense>
  );
}
