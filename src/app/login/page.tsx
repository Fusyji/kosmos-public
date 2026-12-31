import { Suspense } from "react";
import { LoginView } from "@/modules/auth/login-view";

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh flex items-center justify-center">Cargando...</div>}>
      <LoginView />
    </Suspense>
  );
}
